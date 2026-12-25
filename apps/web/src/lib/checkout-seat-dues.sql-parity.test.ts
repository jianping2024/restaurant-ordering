/**
 * "How much does each seat owe" exists twice: on the web and in the database. This runs random
 * bills through the real confirm function and expects the same cents from both.
 * Needs local Docker Supabase with migrations applied; everything is rolled back.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { SessionCollectedPayment } from './checkout-session-payments';
import { resolveCheckoutSeatDues } from './checkout-split-settlement';
import { allocateProportionalCents } from './money-allocation';

const CONTAINER = 'supabase_db_restaurant-ordering';
const RATES = [0, 5, 7.5, 10, 15, 33.33, 50, 99];
const BILLS = 250;

function psql(sql: string): string[] {
  return execFileSync(
    'docker',
    ['exec', '-i', CONTAINER, 'psql', '-U', 'postgres', '-qAt', '-v', 'ON_ERROR_STOP=1'],
    { input: sql, maxBuffer: 1 << 28 },
  )
    .toString()
    .trim()
    .split('\n');
}

/** Repeatable generator (mulberry32). Another run: PARITY_SEED=2. */
let state = Number(process.env.PARITY_SEED ?? 1) * 7919;
function random(): number {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const int = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));

test('allocateProportionalCents = allocate_proportional_cents', () => {
  const cases = Array.from({ length: 8000 }, () => ({
    total: int(0, 60000),
    // Repeated weights produce exact ties.
    weights: Array.from({ length: int(1, 16) }, () =>
      random() < 0.15 ? 0 : random() < 0.3 ? 1000 : int(1, 20000),
    ),
  }));
  const rows = psql(
    cases
      .map(
        ({ total, weights }) =>
          `select array_to_json(public.allocate_proportional_cents(${total}, array[${weights}]::bigint[]));`,
      )
      .join('\n'),
  );
  cases.forEach(({ total, weights }, i) =>
    assert.deepEqual(
      JSON.parse(rows[i]!),
      allocateProportionalCents(total, weights),
      JSON.stringify({ total, weights }),
    ),
  );
});

test('resolveCheckoutSeatDues = checkout_seat_dues through confirm_bill_split_payment', () => {
  const [table] = psql('select restaurant_id, id from public.restaurant_tables limit 1;');
  const [restaurantId, tableId] = table!.split('|');
  const sql = ['begin;'];
  const checks: Array<(row: string) => void> = [];
  const query = (statement: string, check: (row: string) => void) => {
    sql.push(statement);
    checks.push(check);
  };

  for (let bill = 0; bill < BILLS; bill += 1) {
    const sessionId = randomUUID();
    const splitId = randomUUID();
    const rate = RATES[int(0, RATES.length - 1)]!;
    const seats = Array.from({ length: int(1, 14) }, (_, i) => ({
      name: `G${i}`,
      party_id: randomUUID(),
      cents: int(1, 9000),
    }));
    let unclaimedCents = random() < 0.5 ? int(1, 8000) : 0;
    const payments: SessionCollectedPayment[] = [];
    const rows = () =>
      seats.map(({ name, party_id, cents }) => ({ name, party_id, amount: cents / 100 }));
    const total = () => seats.reduce((sum, seat) => sum + seat.cents, unclaimedCents) / 100;

    sql.push(
      `insert into public.table_sessions (id, restaurant_id, table_id, status)
       values ('${sessionId}', '${restaurantId}', '${tableId}', 'closed');`,
      `insert into public.bill_splits (id, restaurant_id, table_id, session_id, display_name,
         split_mode, persons, result, total_amount, status, discount_rate)
       values ('${splitId}', '${restaurantId}', '${tableId}', '${sessionId}', 'x',
         'by_item', '[]', '${JSON.stringify(rows())}', ${total()}, 'requested', ${rate});`,
    );

    for (let step = 0; step < seats.length + 4; step += 1) {
      if (random() < 0.2) {
        seats[int(0, seats.length - 1)]!.cents += int(1, 3000);
        if (random() < 0.5) unclaimedCents = int(0, 3000);
        sql.push(
          `update public.bill_splits set result = '${JSON.stringify(rows())}',
             total_amount = ${total()} where id = '${splitId}';`,
        );
      }
      const dues = resolveCheckoutSeatDues({
        resultRows: rows(),
        payments,
        discountRate: rate,
        billTotalAmount: total(),
      });
      query(
        `select json_agg(json_build_array(unpaid_gross, due) order by seat_index)
         from public.checkout_seat_dues('${restaurantId}', '${sessionId}',
           '${JSON.stringify(rows())}', ${total()}, ${rate});`,
        (row) => assert.deepEqual(JSON.parse(row), dues.map((d) => [d.unpaidGross, d.due])),
      );

      const open = dues.flatMap((seat, index) => (seat.due > 0 ? [index] : []));
      if (open.length === 0) continue;
      const index = open[int(0, open.length - 1)]!;
      const { due, unpaidGross } = dues[index]!;
      const partyId = seats[index]!.party_id;
      const confirm = (amount: number) =>
        `select r - 'result' from public.confirm_bill_split_payment('${restaurantId}',
           '${splitId}', '${partyId}', ${amount}, null, 'CASH', true, null, '${randomUUID()}') as r;`;

      if (due > 0.01) {
        query(confirm(Math.round(due * 100 - 1) / 100), (row) =>
          assert.equal(JSON.parse(row).code, 'invalid_collected_amount', row),
        );
      }
      query(confirm(due), (row) => {
        const paid = JSON.parse(row);
        assert.deepEqual([paid.ok, paid.row_amount, paid.row_gross_amount], [true, due, unpaidGross], row);
      });
      payments.push({
        id: `${bill}-${step}`,
        party_id: partyId,
        person_index: index,
        person_name: '',
        amount: due,
        gross_amount: unpaidGross,
        created_at: '',
        payment_method: 'CASH',
      });
    }
  }

  const results = psql([...sql, 'rollback;'].join('\n'));
  assert.equal(results.length, checks.length);
  checks.forEach((check, i) => check(results[i]!));
});
