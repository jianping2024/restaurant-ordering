/**
 * Phase 3b: online takeaway coupons + loyalty points.
 * Needs local Docker Supabase with migrations applied; everything is rolled back.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import { localPsql } from '../local-psql.test-helper';

const [A, TABLE] = localPsql(
  `select t.restaurant_id, t.id
   from public.restaurant_tables t
   where t.deleted_at is null and not exists (
     select 1 from public.table_sessions s where s.table_id = t.id and s.status <> 'closed')
   limit 1;`,
)[0]!.split('|') as [string, string];

const OP = `(select id from auth.users limit 1), 'Tester', 'owner'`;
const id = (n: number) => `00000000-0000-4000-9000-0000000000${String(n).padStart(2, '0')}`;
const [M1, S1, B1, SEAT, C_CASH, C_BUFFET, C_OLD] = [1, 11, 21, 31, 41, 42, 43].map(id) as [
  string, string, string, string, string, string, string,
];

function baseSetup(): string[] {
  return [
    'begin;',
    `update public.restaurants set customer_program_enabled = true where id = '${A}';`,
    `insert into public.loyalty_rules (restaurant_id, enabled, earn_mode, points_per_unit, amount_unit_eur, min_spend_eur)
     values ('${A}', true, 'per_amount', 2, 10, 0)
     on conflict (restaurant_id) do update
       set enabled = true, earn_mode = 'per_amount', points_per_unit = 2, amount_unit_eur = 10, min_spend_eur = 0;`,
    `insert into public.customers (id, restaurant_id, enrollment_status, status, member_code, name, email, email_verified_at, email_hmac)
     values ('${M1}', '${A}', 'member', 'active', 'TBZBB2', 'TakeawayMember', 'tb3b@x.pt', now(), 'tb3b_hmac');`,
    `insert into public.coupons (id, restaurant_id, customer_id, source, reward_type, amount, reward_payload, valid_until, client_request_id)
     values ('${C_CASH}', '${A}', '${M1}', 'manual', 'cash', 5, '{}', current_date + 30, gen_random_uuid());`,
    `insert into public.coupons (id, restaurant_id, customer_id, source, reward_type, amount, reward_payload, valid_until, client_request_id)
     values ('${C_BUFFET}', '${A}', '${M1}', 'manual', 'buffet_headcount', null, '{"side":"adult","count":1}', current_date + 30, gen_random_uuid());`,
    `insert into public.coupons (id, restaurant_id, customer_id, source, reward_type, amount, reward_payload, valid_until, client_request_id)
     values ('${C_OLD}', '${A}', '${M1}', 'manual', 'cash', 5, '{}', current_date - 1, gen_random_uuid());`,
  ];
}

function orderJson(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    order_code: 'T3B1',
    fulfillment_type: 'pickup',
    pickup_time_mode: 'asap',
    guest_name: 'Alice',
    guest_phone: '+351910000333',
    guest_locale: 'pt',
    subtotal_eur: 25,
    packaging_fee_eur: 1.5,
    total_eur: 21.5,
    items_snapshot: [
      {
        menuItemId: id(90),
        name: 'Frango',
        namePt: 'Frango',
        nameEn: 'Chicken',
        nameZh: '烤鸡',
        qty: 1,
        unitPriceEur: 25,
        lineTotalEur: 25,
        vatRate: 13,
        selectedChoices: [],
        note: null,
      },
    ],
    client_request_id: randomUUID(),
    ...overrides,
  }).replace(/'/g, "''");
}

function ticketJson(totalEur: number, discountEur: number, beforeEur: number): string {
  return JSON.stringify({
    lines: [
      {
        line_key: 'dish',
        item_code: 'P01',
        name: 'Frango',
        qty: '1',
        unit_price_gross: '25.00',
        line_before_discount: beforeEur.toFixed(2),
        discount_amount: discountEur.toFixed(2),
        line_gross: totalEur.toFixed(2),
        vat_rate: '13.00',
      },
    ],
    gross_before_discount: beforeEur.toFixed(2),
    discount_total: discountEur.toFixed(2),
    gross_total: totalEur.toFixed(2),
    payment_method: 'CASH',
    payment_lines: [{ method: 'CASH', amount: totalEur.toFixed(2) }],
  }).replace(/'/g, "''");
}

describe('online takeaway coupons and loyalty RPCs', () => {
  it('rejects buffet_headcount, expired, and subtotal<=coupon orders', () => {
    const out = localPsql(
      [
        ...baseSetup(),
        `select public.create_online_takeaway_order_with_coupon('${A}','${M1}','${C_BUFFET}',5,'${orderJson()}'::jsonb)->>'error';`,
        `select public.create_online_takeaway_order_with_coupon('${A}','${M1}','${C_OLD}',5,'${orderJson()}'::jsonb)->>'error';`,
        `select public.create_online_takeaway_order_with_coupon('${A}','${M1}','${C_CASH}',5,'${orderJson({ subtotal_eur: 5, packaging_fee_eur: 2, total_eur: 2 })}'::jsonb)->>'error';`,
        'rollback;',
      ].join('\n'),
    );
    assert.deepEqual(out, [
      'coupon_buffet_not_allowed_takeaway',
      'coupon_expired',
      'coupon_not_applicable',
    ]);
  });

  it('blocks double-use, dine-in selection, and void while occupied; releases on decline', () => {
    const out = localPsql(
      [
        ...baseSetup(),
        `insert into public.table_sessions (id, restaurant_id, table_id, status) values ('${S1}', '${A}', '${TABLE}', 'billing');`,
        `insert into public.bill_splits (id, restaurant_id, table_id, session_id, display_name, split_mode, order_ids, persons, result, total_amount, status)
         values ('${B1}', '${A}', '${TABLE}', '${S1}', 'T', 'whole_table', array[gen_random_uuid()], '[{"name":"__whole_table__","party_id":"${SEAT}"}]',
           '[{"name":"__whole_table__","party_id":"${SEAT}","amount":40}]', 40, 'requested');`,
        `select (public.create_online_takeaway_order_with_coupon('${A}','${M1}','${C_CASH}',5,'${orderJson()}'::jsonb)->>'id') as oid \\gset`,
        `select public.create_online_takeaway_order_with_coupon('${A}','${M1}','${C_CASH}',5,'${orderJson()}'::jsonb)->>'error';`,
        `select public.void_coupon('${A}','${C_CASH}','oops',${OP});`,
        `select public.change_checkout_coupons('${A}','${B1}',array['${C_CASH}']::uuid[],'{}'::uuid[],'${M1}','staff',false,${OP});`,
        `update public.online_takeaway_orders set status = 'declined' where id = :'oid'::uuid;`,
        `select public.void_coupon('${A}','${C_CASH}','after_decline',${OP});`,
        'rollback;',
      ].join('\n'),
    );
    assert.deepEqual(out, [
      'coupon_in_use',
      'coupon_in_use_by_takeaway',
      'coupon_in_use',
      'done',
    ]);
  });

  it('collects atomically (ticket + paid + redeem + earn_takeaway on total_eur) even after switch off & member disabled', () => {
    const lines = localPsql(
      [
        ...baseSetup(),
        `select (public.create_online_takeaway_order_with_coupon('${A}','${M1}','${C_CASH}',5,'${orderJson()}'::jsonb)->>'id') as oid \\gset`,
        // Simulate ops switch turned off + member disabled + coupon expired after order was placed
        `update public.restaurants set customer_program_enabled = false where id = '${A}';`,
        `update public.customers set status = 'disabled' where id = '${M1}';`,
        `update public.coupons set valid_until = current_date - 2 where id = '${C_CASH}';`,
        `select public.collect_online_takeaway_payment('${A}',:'oid'::uuid,'CASH','[{"method":"CASH","amount":"21.50"}]'::jsonb,(select id from auth.users limit 1),'Tester','${ticketJson(21.5, 5, 26.5)}'::jsonb) as res \\gset`,
        `select json_build_object(
          'ok', (:'res'::jsonb->>'ok')::boolean,
          'points_awarded', (:'res'::jsonb->>'points_awarded')::int,
          'coupon_status', (select status from public.coupons where id = '${C_CASH}'),
          'coupon_redeemed_amount', (select redeemed_amount_total from public.coupons where id = '${C_CASH}'),
          'ledger_delta', coalesce((select sum(delta) from public.customer_loyalty_ledger where customer_id = '${M1}' and origin_id = :'oid'::uuid), 0),
          'ledger_reason', coalesce((select reason from public.customer_loyalty_ledger where customer_id = '${M1}' and origin_id = :'oid'::uuid limit 1), '')
        );`,
        'rollback;',
      ].join('\n'),
    );
    const row = JSON.parse(lines.at(-1)!) as {
      ok: boolean;
      points_awarded: number;
      coupon_status: string;
      coupon_redeemed_amount: number;
      ledger_delta: number;
      ledger_reason: string;
    };
    assert.equal(row.ok, true);
    // Switch off + member disabled → coupon still redeems, 0 points awarded
    assert.equal(row.points_awarded, 0);
    assert.equal(row.coupon_status, 'redeemed');
    assert.equal(Number(row.coupon_redeemed_amount), 5);
    assert.equal(row.ledger_delta, 0);
    assert.equal(row.ledger_reason, '');
  });

  it('awards earn_takeaway points based on total_eur (including packaging fee minus coupon)', () => {
    const lines = localPsql(
      [
        ...baseSetup(),
        // subtotal 25 + packaging 1.50 - coupon 5 = 21.50 → floor(21.50 / 10) * 2 = 4 pts
        `select (public.create_online_takeaway_order_with_coupon('${A}','${M1}','${C_CASH}',5,'${orderJson()}'::jsonb)->>'id') as oid \\gset`,
        `select public.collect_online_takeaway_payment('${A}',:'oid'::uuid,'CASH','[{"method":"CASH","amount":"21.50"}]'::jsonb,(select id from auth.users limit 1),'Tester','${ticketJson(21.5, 5, 26.5)}'::jsonb) as res \\gset`,
        `select json_build_object(
          'ok', (:'res'::jsonb->>'ok')::boolean,
          'points_awarded', (:'res'::jsonb->>'points_awarded')::int,
          'ledger_delta', (select delta from public.customer_loyalty_ledger where customer_id = '${M1}' and origin_id = :'oid'::uuid),
          'ledger_reason', (select reason from public.customer_loyalty_ledger where customer_id = '${M1}' and origin_id = :'oid'::uuid)
        );`,
        'rollback;',
      ].join('\n'),
    );
    const row = JSON.parse(lines.at(-1)!) as {
      ok: boolean;
      points_awarded: number;
      ledger_delta: number;
      ledger_reason: string;
    };
    assert.equal(row.ok, true);
    assert.equal(row.points_awarded, 4);
    assert.equal(row.ledger_delta, 4);
    assert.equal(row.ledger_reason, 'earn_takeaway');
  });
});
