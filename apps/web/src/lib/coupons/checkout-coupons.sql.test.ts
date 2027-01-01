/**
 * Coupons on a table's bill: selecting, automatic release, and redeeming with the payment.
 * Needs local Docker Supabase with migrations applied; everything is rolled back.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import { localPsql, sqlJson } from '../local-psql.test-helper';

const [A, TABLE, TABLE2] = localPsql(
  `select t.restaurant_id, (array_agg(t.id order by t.id))[1], (array_agg(t.id order by t.id))[2]
   from public.restaurant_tables t
   where t.deleted_at is null and not exists (
     select 1 from public.table_sessions s where s.table_id = t.id and s.status <> 'closed')
   group by 1 having count(*) > 1 limit 1;`,
)[0]!.split('|') as [string, string, string];
const OP = `(select id from auth.users limit 1), 'Tester', 'owner'`;
const id = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const [M1, M2, S1, S2, B1, B2, SEAT, SEAT2] = [1, 2, 11, 12, 21, 22, 31, 32].map(id) as [
  string, string, string, string, string, string, string, string,
];
/** Cash €5 (M1, M1, M2), dish (M1), expired cash (M1). */
const [C1, C2, C3, DISH, OLD] = [41, 42, 43, 44, 45].map(id) as [string, string, string, string, string];

const coupon = (couponId: string, owner: string, o: { dish?: boolean; expired?: boolean } = {}) =>
  `insert into public.coupons (id, restaurant_id, customer_id, source, reward_type, amount, reward_payload, valid_until, client_request_id)
   values ('${couponId}', '${A}', '${owner}', 'manual', ${o.dish ? `'menu_item', null, '{"menu_item_id":"${id(99)}","qty":1}'` : `'cash', 5, '{}'`},
     ${o.expired ? 'current_date - 3' : 'current_date + 30'}, gen_random_uuid());`;
const bill = (split: string, session: string, table: string, seat: string, total = 40) => [
  `insert into public.table_sessions (id, restaurant_id, table_id, status) values ('${session}', '${A}', '${table}', 'billing');`,
  `insert into public.bill_splits (id, restaurant_id, table_id, session_id, display_name, split_mode, order_ids, persons, result, total_amount, status)
   values ('${split}', '${A}', '${table}', '${session}', 'T', 'whole_table', array[gen_random_uuid()], '[{"name":"__whole_table__","party_id":"${seat}"}]',
     '[{"name":"__whole_table__","party_id":"${seat}","amount":${total}}]', ${total}, 'requested');`,
];

function run(steps: string[]): string[] {
  return localPsql(
    [
      'begin;',
      `update public.restaurants set customer_program_enabled = true where id = '${A}';`,
      `delete from public.customer_program_settings where restaurant_id = '${A}';`,
      ...[M1, M2].map(
        (m, i) => `insert into public.customers (id, restaurant_id, enrollment_status, status, member_code, name, email, email_verified_at, email_hmac)
         values ('${m}', '${A}', 'member', 'active', 'ZZZZZ${i + 2}', 'M${i}', 'zz${i}@x.pt', now(), 'zz${i}');`,
      ),
      coupon(C1, M1), coupon(C2, M1), coupon(C3, M2), coupon(DISH, M1, { dish: true }), coupon(OLD, M1, { expired: true }),
      ...bill(B1, S1, TABLE, SEAT),
      ...steps,
      'rollback;',
    ].join('\n'),
  ).filter(Boolean);
}

const change = (add: string[], o: { remove?: string[]; member?: string; split?: string; clear?: boolean } = {}) =>
  `select public.change_checkout_coupons('${A}', '${o.split ?? B1}', array[${add.map((c) => `'${c}'`)}]::uuid[],
    array[${(o.remove ?? []).map((c) => `'${c}'`)}]::uuid[], '${o.member ?? M1}', 'staff', ${o.clear ?? false}, ${OP});`;
const selected = `select coalesce(string_agg(right(coupon_id::text, 2), ',' order by coupon_id), '-') from public.checkout_coupon_selections;`;
const limits = (cash: number, dish = 1) =>
  `insert into public.customer_program_settings (restaurant_id, max_cash_coupons_per_table, max_menu_item_coupons_per_table) values ('${A}', ${cash}, ${dish})
   on conflict (restaurant_id) do update set max_cash_coupons_per_table = ${cash}, max_menu_item_coupons_per_table = ${dish};`;

const pay = (coupons: Array<[string, number]>, o: { gross?: number; amount?: number; request?: string } = {}) => {
  const gross = o.gross ?? 40;
  const off = coupons.reduce((sum, [, amount]) => sum + amount, 0);
  const paid = gross - off;
  const ticket = {
    lines: [{ line_before_discount: gross.toFixed(2), discount_amount: off.toFixed(2), line_gross: paid.toFixed(2) }],
    gross_before_discount: gross.toFixed(2),
    discount_total: off.toFixed(2),
    gross_total: paid.toFixed(2),
    payment_method: 'CASH',
    payment_lines: [{ method: 'CASH', amount: paid.toFixed(2) }],
    coupons: coupons.map(([coupon_id, amount]) => ({ coupon_id, amount })),
  };
  return `select coalesce(r->>'code', 'paid'), r->>'row_amount', r->>'row_coupon_amount', r->>'all_paid', r->>'message'
    from public.confirm_bill_split_payment('${A}', '${B1}', '${SEAT}', ${sqlJson(ticket)}, ${o.amount ?? paid},
      null, 'CASH', false, null, '${o.request ?? randomUUID()}') as r;`;
};

describe('selecting coupons', () => {
  it('one per kind by default; the limit counts the whole table and only when selecting', () => {
    assert.deepEqual(
      run([
        change([C1]),
        change([C2]),
        change([C3], { member: M2 }),
        change([DISH]),
        selected,
        change([C2], { remove: [C1] }),
        selected,
        limits(2),
        change([C3], { member: M2 }),
        limits(0, 0),
        selected,
        change([], { remove: [C2, C3, DISH] }),
        change([C1]),
        selected,
      ]),
      ['done', 'coupon_limit_reached', 'coupon_limit_reached', 'done', '41,44', 'done', '42,44', 'done', '42,43,44', 'done', 'coupon_limit_reached', '-'],
    );
  });

  it('refuses expired, foreign and occupied coupons; nothing of a refused change is kept', () => {
    assert.deepEqual(
      run([
        ...bill(B2, S2, TABLE2, SEAT2),
        limits(5),
        change([C1, OLD]),
        change([C1, C3]),
        change([randomUUID()]),
        selected,
        change([C1], { split: B2 }),
        change([C1]),
        change([C1], { split: B2 }),
        `select count(*) from public.operation_logs where action_type = 'CHECKOUT_COUPONS_CHANGED' and entity_id = '${B2}';`,
      ]),
      ['coupon_expired', 'coupon_unavailable', 'coupon_unavailable', '-', 'done', 'coupon_in_use', 'done', '1'],
    );
  });

  it('only a whole-table bill, without payments, by an active member while the switch is on', () => {
    assert.deepEqual(
      run([
        `update public.bill_splits set split_mode = 'even' where id = '${B1}';`,
        change([C1]),
        `update public.bill_splits set split_mode = 'whole_table' where id = '${B1}';`,
        `update public.customers set status = 'disabled' where id = '${M1}';`,
        change([C1]),
        `update public.customers set status = 'active' where id = '${M1}';`,
        `update public.restaurants set customer_program_enabled = false where id = '${A}';`,
        change([C1]),
        `update public.restaurants set customer_program_enabled = true where id = '${A}';`,
        `insert into public.session_collected_payments (restaurant_id, session_id, person_index, person_name, amount, gross_amount, bill_split_id) values ('${A}', '${S1}', 0, 'x', 1, 1, '${B1}');`,
        change([C1]),
      ]),
      ['coupon_whole_table_only', 'member_not_active', 'customer_program_disabled', 'coupon_after_payment'],
    );
  });

  it('a staff discount blocks coupons until staff confirm replacing it; a new discount releases them', () => {
    assert.deepEqual(
      run([
        `update public.bill_splits set discount_rate = 10, discount_reason = 'x' where id = '${B1}';`,
        change([C1]),
        change([C1], { clear: true }),
        `select discount_rate, discount_reason is null from public.bill_splits where id = '${B1}';`,
        `update public.bill_splits set discount_rate = 10 where id = '${B1}';`,
        selected,
      ]),
      ['coupon_discount_active', 'done', '0|t', '-'],
    );
  });

  it('every change reaches the till and the phones', () => {
    assert.deepEqual(
      run([
        `create temp table r as select revision from public.bill_splits where id = '${B1}';`,
        change([C1]),
        `select b.revision > r.revision, (select count(*) from public.table_checkout_signals where session_id = '${S1}') from public.bill_splits b, r where b.id = '${B1}';`,
      ]),
      ['done', 't|1'],
    );
  });
});

describe('guest call with coupons', () => {
  const call = (coupons: string[]) =>
    `select coalesce(r->>'code', 'ok') from public.request_whole_table_checkout_with_coupons('${A}', '${S2}', '${TABLE2}', 'T', '{}',
      '[{"name":"__whole_table__"}]', '[{"name":"__whole_table__","amount":40}]', 40, array[${coupons.map((c) => `'${c}'`)}]::uuid[], '${M1}') as r;`;
  const open = `insert into public.table_sessions (id, restaurant_id, table_id, status) values ('${S2}', '${A}', '${TABLE2}', 'open');`;
  const state = `select s.status, (select count(*) from public.bill_splits b where b.session_id = s.id) from public.table_sessions s where s.id = '${S2}';`;

  it('a refused coupon leaves the table uncalled; after a call nobody can call with coupons again', () => {
    assert.deepEqual(
      run([open, call([C1, C2]), state, call([C1]), state, call([DISH]), selected]),
      ['coupon_limit_reached', 'open|0', 'ok', 'billing|1', 'checkout_already_called', '41'],
    );
  });
});

describe('automatic release', () => {
  const cases: Array<[string, string]> = [
    ['split by person', `update public.bill_splits set split_mode = 'even' where id = '${B1}';`],
    ['plan cancelled', `update public.bill_splits set status = 'cancelled' where id = '${B1}';`],
    ['table closed', `update public.table_sessions set status = 'closed' where id = '${S1}';`],
    ['coupon voided', `do $$ begin perform public.void_coupon('${A}', '${C1}', null, ${OP}); end $$;`],
    ['member disabled', `do $$ begin perform public.set_member_disabled('${A}', '${M1}', true, ${OP}); end $$;`],
    ['card lost', `do $$ begin perform public.report_member_card_lost('${A}', '${M1}'); end $$;`],
    ['e-mail changed', `update public.customers set email = 'new@x.pt' where id = '${M1}';`],
    ['switch off', `update public.restaurants set customer_program_enabled = false where id = '${A}';`],
  ];
  for (const [name, step] of cases) {
    it(name, () => assert.deepEqual(run([change([C1]), step, selected]), ['done', '-']));
  }

  it('merging: the source table gives its coupons back, the target keeps its own', () => {
    const merge = (from: string, to: string) =>
      `do $$ begin perform public.merge_table_sessions('${A}', '${from}', '${to}', (select owner_id from public.restaurants where id = '${A}')); end $$;`;
    assert.deepEqual(
      run([
        ...bill(B2, S2, TABLE2, SEAT2),
        change([C1]),
        change([C3], { member: M2, split: B2 }),
        merge(TABLE, TABLE2),
        selected,
        `select (select count(*) from public.coupons where id = '${C1}' and status = 'issued');`,
      ]),
      ['done', 'done', '43', '1'],
    );
  });

  it('erasing a member waits until the table is settled', () => {
    const erase = `select r->>'status', r->'tables' from public.anonymize_customer('${A}', '${M1}', true, false, ${OP}) as r;`;
    assert.deepEqual(run([change([C1]), erase, change([], { remove: [C1] }), erase]), [
      'done', 'in_progress|["T"]', 'done', 'anonymized|',
    ]);
  });

  it('wiping the store takes selections along', () => {
    assert.deepEqual(
      run([change([C1]), `select public.clear_restaurant_business_data('${A}')->>'ok';`, selected]),
      ['done', 'true', '-'],
    );
  });
});

describe('redeeming with the payment', () => {
  it('stores what was received and what coupons covered, redeems them and closes the table', () => {
    const request = randomUUID();
    assert.deepEqual(
      run([
        limits(2),
        change([C3], { member: M2 }),
        change([C1]),
        pay([[C1, 5], [C3, 5]], { request }),
        pay([], { request, amount: 30 }),
        `select amount, gross_amount, coupon_amount, customer_id from public.session_collected_payments where session_id = '${S1}';`,
        `select status, redeemed_session_id = '${S1}', redeemed_amount_total from public.coupons where id in ('${C1}', '${C3}');`,
        selected,
        `select s.status, public.coupon_amount(s) from public.table_sessions s where s.id = '${S1}';`,
        `select public.compute_session_payment_gap('${A}', '${S1}')->>'paid_amount';`,
        `select unpaid_gross, due from public.checkout_seat_dues('${A}', '${S1}', '[{"party_id":"${SEAT}","amount":50}]', 50, 0);`,
        `select public.void_coupon('${A}', '${C1}', null, ${OP});`,
        `select state, redeemed_amount_total from public.search_coupons('${A}', '${M2}', '', array['redeemed'], 5, 0);`,
      ]),
      [
        'done', 'done', 'paid|30|10|true|', 'paid|30|10.00|true|',
        `30|40.00|10.00|${M2}`, 'redeemed|t|5.00', 'redeemed|t|5.00', '-',
        'closed|10.00', '40.00', '10.00|10.00', 'redeemed', 'redeemed|5.00',
      ],
    );
  });

  it('an expired coupon that was selected in time still counts', () => {
    assert.deepEqual(
      run([change([C1]), `update public.coupons set valid_until = current_date - 1 where id = '${C1}';`, pay([[C1, 5]])]),
      ['done', 'paid|35|5|true|'],
    );
  });

  it('a ticket that does not match the selected coupons collects nothing', () => {
    const nothing = `select count(*) from public.session_collected_payments where session_id = '${S1}';`;
    assert.deepEqual(
      run([
        change([C1]),
        pay([]),
        pay([[C2, 5]]),
        pay([[C1, 4]]),
        pay([[C1, 5], [C1, 5]]),
        pay([[C1, 5]], { amount: 36 }),
        nothing,
        change([], { remove: [C1] }),
        pay([[C1, 5]]),
        nothing,
        selected,
      ]).map((row) => row.replace(/\|+$/, '')),
      ['done', 'bill_changed', 'bill_changed', 'bill_changed', 'bill_changed', 'invalid_collected_amount', '0', 'done', 'bill_changed', '0', '-'],
    );
  });

  it('coupons never pay the whole bill', () => {
    assert.deepEqual(
      run([
        `update public.bill_splits set total_amount = 5, result = jsonb_set(result, '{0,amount}', '5') where id = '${B1}';`,
        change([C1]),
        pay([[C1, 5]], { gross: 5 }),
      ]).map((row) => row.split('|')[0]),
      ['done', 'bill_changed'],
    );
  });

  it('a payment without coupons is unchanged, with the ticket an older web app sends', () => {
    assert.deepEqual(
      run([
        pay([]).replace(',"coupons":[]', ''),
        `select amount, coupon_amount, customer_id is null from public.session_collected_payments where session_id = '${S1}';`,
      ]),
      ['paid|40|0|true|', '40|0.00|t'],
    );
  });
});

it('browser roles can neither read selections nor call the functions', () => {
  assert.deepEqual(
    run([
      `select bool_or(has_table_privilege(r, 'public.checkout_coupon_selections', 'select')) from unnest(array['anon','authenticated']) r;`,
      `select bool_or(has_function_privilege(r, p.oid, 'execute')) from unnest(array['anon','authenticated']) r, pg_proc p
       where p.pronamespace = 'public'::regnamespace and p.proname ~ 'coupon';`,
    ]),
    ['f', 'f'],
  );
});
