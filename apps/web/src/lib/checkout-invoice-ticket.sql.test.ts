/**
 * Tickets in the database: a payment and its ticket are saved together or not at all, and the
 * money of a saved ticket never changes.
 * Needs local Docker Supabase with migrations applied; everything is rolled back.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import { localPsql, sqlJson } from './local-psql.test-helper';

const SEATS = [randomUUID(), randomUUID(), randomUUID()];
const [restaurantId, tableId] = localPsql(
  `select t.restaurant_id, t.id from public.restaurant_tables t
   where not exists (select 1 from public.table_sessions s where s.table_id = t.id and s.status <> 'closed')
   limit 1;`,
)[0]!.split('|');

type Row = Record<string, unknown>;

function ticket(gross: number, options: { discount?: number; partyId?: string | null; line?: Row } = {}) {
  const discount = options.discount ?? 0;
  const paid = (gross - discount).toFixed(2);
  return {
    party_id: options.partyId ?? null,
    lines: [
      {
        line_key: 'dish-1::10',
        item_code: null,
        name: 'Prato',
        vat_rate: '13.00',
        qty: '1',
        unit_price_gross: gross.toFixed(2),
        line_before_discount: gross.toFixed(2),
        discount_amount: discount.toFixed(2),
        line_gross: paid,
        ...options.line,
      },
    ],
    gross_before_discount: gross.toFixed(2),
    discount_total: discount.toFixed(2),
    gross_total: paid,
    payment_method: 'CASH',
    payment_lines: [{ method: 'CASH', amount: paid }],
  };
}

/** One bill of three €10 seats; `steps` run in order and return the rows they select. */
function onBill(steps: (ids: { splitId: string; sessionId: string }) => string[], rate = 0): string[] {
  const splitId = randomUUID();
  const sessionId = randomUUID();
  const result = SEATS.map((party_id, i) => ({ name: `G${i}`, party_id, amount: 10 }));
  return localPsql(
    [
      'begin;',
      `insert into public.table_sessions (id, restaurant_id, table_id, status)
       values ('${sessionId}', '${restaurantId}', '${tableId}', 'billing');`,
      `insert into public.bill_splits (id, restaurant_id, table_id, session_id, display_name,
         split_mode, persons, result, total_amount, status, discount_rate)
       values ('${splitId}', '${restaurantId}', '${tableId}', '${sessionId}', 'x', 'even',
         ${sqlJson(result)}, ${sqlJson(result)}, 30, 'requested', ${rate});`,
      ...steps({ splitId, sessionId }),
      'rollback;',
    ].join('\n'),
  );
}

function confirmOne(
  splitId: string,
  ticketJson: unknown,
  options: { amount?: number; requestId?: string; seat?: number } = {},
): string {
  return `select r - 'result' from public.confirm_bill_split_payment(
    p_restaurant_id => '${restaurantId}', p_bill_split_id => '${splitId}',
    p_party_id => '${SEATS[options.seat ?? 0]}', p_invoice_ticket => ${sqlJson(ticketJson)},
    p_collected_amount => ${options.amount ?? 10}, p_payment_method => 'CASH', p_hold_open => true,
    p_client_request_id => '${options.requestId ?? randomUUID()}') as r;`;
}

const counts = (sessionId: string) =>
  `select (select count(*) from public.session_collected_payments where session_id = '${sessionId}'),
          (select count(*) from public.checkout_invoice_tickets where session_id = '${sessionId}');`;

describe('payment and ticket are saved together', () => {
  it('stores the ticket and links the payment to it', () => {
    const [confirmed, saved] = onBill(({ splitId, sessionId }) => [
      confirmOne(splitId, ticket(10, { partyId: SEATS[0] })),
      `select json_build_object('id', t.id, 'party', t.party_id, 'split', t.bill_split_id,
         'gross', t.gross_total, 'line', t.lines->0->>'line_gross', 'linked', p.invoice_ticket_id = t.id)
       from public.checkout_invoice_tickets t join public.session_collected_payments p using (session_id)
       where t.session_id = '${sessionId}';`,
    ]);
    const payment = JSON.parse(confirmed!);
    const row = JSON.parse(saved!);
    assert.equal(payment.ok, true, confirmed);
    assert.equal(payment.invoice_ticket_id, row.id);
    assert.deepEqual([row.party, row.gross, row.line, row.linked], [SEATS[0], 10, '10.00', true]);
  });

  it('a ticket for another amount, or no ticket, saves nothing', () => {
    const refused: unknown[] = [
      ticket(9),
      ticket(12, { discount: 2 }), // paid amount fits, menu price does not
      null,
    ];
    for (const wrong of refused) {
      const [confirmed, saved] = onBill(({ splitId, sessionId }) => [
        confirmOne(splitId, wrong),
        counts(sessionId),
      ]);
      assert.equal(JSON.parse(confirmed!).code, 'bill_changed', confirmed);
      assert.equal(saved, '0|0');
    }
  });

  it('a ticket that does not add up saves nothing', () => {
    const good = ticket(10);
    const broken: unknown[] = [
      ticket(10, { line: { line_gross: '9.00' } }),
      ticket(10, { line: { discount_amount: '-1.00', line_gross: '11.00' } }),
      ticket(10, { line: { line_before_discount: null } }),
      { ...good, lines: [] },
      { ...good, lines: [good.lines[0], good.lines[0]] },
      { ...good, payment_lines: [{ method: 'CASH', amount: '9.99' }] },
      { ...good, payment_lines: [] },
    ];
    for (const wrong of broken) {
      const [confirmed, saved] = onBill(({ splitId, sessionId }) => [
        confirmOne(splitId, wrong),
        counts(sessionId),
      ]);
      assert.equal(JSON.parse(confirmed!).ok, false, JSON.stringify(wrong));
      assert.equal(saved, '0|0', JSON.stringify(wrong));
    }
  });

  it('the same request sent twice returns the first ticket', () => {
    const requestId = randomUUID();
    const [first, second, saved] = onBill(({ splitId, sessionId }) => [
      confirmOne(splitId, ticket(10), { requestId }),
      // The retry cannot build a ticket any more: nothing is due.
      confirmOne(splitId, null, { requestId }),
      counts(sessionId),
    ]);
    const [a, b] = [JSON.parse(first!), JSON.parse(second!)];
    assert.deepEqual([b.ok, b.newly_paid, b.invoice_ticket_id], [true, false, a.invoice_ticket_id]);
    assert.equal(saved, '1|1');
  });

  it('seats collected together share one ticket', () => {
    const requestId = randomUUID();
    const confirm = (splitId: string, json: unknown) =>
      `select r - 'result' from public.confirm_bill_split_remaining_payments(
         p_restaurant_id => '${restaurantId}', p_bill_split_id => '${splitId}',
         p_invoice_ticket => ${sqlJson(json)}, p_collected_amount => 20,
         p_payment_method => 'CASH', p_client_request_id => '${requestId}') as r;`;
    const [, stale, first, second, saved] = onBill(({ splitId, sessionId }) => [
      confirmOne(splitId, ticket(10)),
      confirm(splitId, ticket(19)),
      confirm(splitId, ticket(20)),
      confirm(splitId, null),
      `select count(*), count(distinct invoice_ticket_id) from public.session_collected_payments
       where session_id = '${sessionId}';`,
    ]);
    assert.equal(JSON.parse(stale!).code, 'bill_changed');
    const [a, b] = [JSON.parse(first!), JSON.parse(second!)];
    assert.deepEqual([a.ok, a.collected_count, a.all_paid], [true, 2, true], first);
    assert.deepEqual([b.ok, b.newly_paid, b.invoice_ticket_id], [true, false, a.invoice_ticket_id]);
    assert.equal(saved, '3|2');
  });
});

describe('a saved ticket', () => {
  /** Runs one update on a saved ticket and says whether the database accepted it. */
  const updated = (assignment: string): string =>
    onBill(({ splitId, sessionId }) => [
      confirmOne(splitId, ticket(10)),
      `create temp table outcome (text text) on commit drop;
       do $$ begin
         update public.checkout_invoice_tickets set ${assignment} where session_id = '${sessionId}';
         insert into outcome values ('ok');
       exception when others then insert into outcome values (sqlerrm); end $$;
       select text from outcome;`,
    ])[1]!;

  it('takes a missing item code once, and nothing else', () => {
    const fill = `lines = jsonb_set(lines, '{0,item_code}', '"006"')`;
    assert.equal(updated(fill), 'ok');
    for (const assignment of [
      `lines = jsonb_set(lines, '{0,vat_rate}', '"23.00"')`,
      `lines = jsonb_set(lines, '{0,name}', '"Outro"')`,
      `lines = lines || lines`,
      `lines = '[]'`,
      `gross_total = 9`,
      `payment_method = 'MULTIBANCO'`,
    ]) {
      assert.match(updated(assignment), /invoice_ticket_immutable/, assignment);
    }
  });

  it('is gone after the store clears its business data', () => {
    const [, , left] = onBill(({ splitId, sessionId }) => [
      confirmOne(splitId, ticket(10)),
      `select public.clear_restaurant_business_data('${restaurantId}')->>'ok';`,
      counts(sessionId),
    ]);
    assert.equal(left, '0|0');
  });

  it('is read only by its own store, and written by nobody but the server', () => {
    const [owner, otherOwner] = [
      `select owner_id from public.restaurants where id = '${restaurantId}'`,
      `select owner_id from public.restaurants r where owner_id is not null
         and owner_id <> (select owner_id from public.restaurants where id = '${restaurantId}')
         and not exists (select 1 from public.restaurant_staff_accounts s
           where s.user_id = r.owner_id and s.restaurant_id = '${restaurantId}') limit 1`,
    ].map((sql) => localPsql(`${sql};`)[0]!);
    const readAs = (role: string, userId: string) =>
      `set local role ${role};
       select set_config('request.jwt.claims', '{"sub":"${userId}","role":"${role}"}', true) is null;
       select count(*) from public.checkout_invoice_tickets where restaurant_id = '${restaurantId}';
       select has_table_privilege('${role}', 'public.checkout_invoice_tickets', 'insert,update,delete');
       reset role;`;
    const [, ...rows] = onBill(({ splitId }) => [
      confirmOne(splitId, ticket(10)),
      readAs('authenticated', owner!),
      readAs('authenticated', otherOwner!),
      `select has_table_privilege('anon', 'public.checkout_invoice_tickets', 'select,insert,update,delete');`,
    ]);
    assert.ok(Number(rows[1]) >= 1, 'own store reads it');
    assert.deepEqual(rows.slice(2), ['f', 'f', '0', 'f', 'f']);
  });
});

describe('one unfinished invoice job per ticket', () => {
  it('a second job is refused until the first one is finished', () => {
    const job = (sessionId: string, status: string) =>
      `insert into public.bill_sync_jobs (restaurant_id, request_id, source_sale_id, table_display_name,
         ticket_id, payload, status)
       select restaurant_id, gen_random_uuid(), bill_split_id, 'x', id, '{}', '${status}'
       from public.checkout_invoice_tickets where session_id = '${sessionId}'
       on conflict do nothing returning status;`;
    const rows = onBill(({ splitId, sessionId }) => [
      confirmOne(splitId, ticket(10)),
      job(sessionId, 'failed'),
      job(sessionId, 'processing'),
      job(sessionId, 'pending'),
      `select count(*) from public.bill_sync_jobs j join public.checkout_invoice_tickets t on t.id = j.ticket_id
       where t.session_id = '${sessionId}';`,
    ]);
    assert.deepEqual(rows.slice(1), ['failed', 'processing', '2']);
  });
});

describe('discount', () => {
  it('must stay under 100%', () => {
    assert.throws(() => onBill(() => [], 100), /bill_splits_discount_rate_range/);
    onBill(() => ['select 1;'], 99.99);
  });
});
