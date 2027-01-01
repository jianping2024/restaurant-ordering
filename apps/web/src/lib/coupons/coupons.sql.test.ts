/**
 * Coupon campaigns, issuing, voiding and dish deletion in the database.
 * Needs local Docker Supabase with migrations applied; everything is rolled back.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import { localPsql } from '../local-psql.test-helper';

const [A, B] = localPsql(`select id from public.restaurants order by id limit 2;`) as [string, string];
const OP = `(select id from auth.users limit 1), 'Tester', 'owner'`;
const M = [1, 2, 3].map((n) => `00000000-0000-4000-8000-00000000000${n}`) as [string, string, string];
const GUEST = '00000000-0000-4000-8000-000000000009';
const DISH = '00000000-0000-4000-8000-0000000000d1';
const CAMPAIGN = '00000000-0000-4000-8000-0000000000c1';

const customer = (id: string, n: string, o: { kind?: string; status?: string } = {}) =>
  `insert into public.customers (id, restaurant_id, enrollment_status, status, member_code, name, email, email_verified_at, email_hmac, phone)
   values ('${id}', '${A}', '${o.kind ?? 'member'}', '${o.status ?? 'active'}', ${
     o.kind === 'guest' ? `null, 'M${n}', null, null, null, '+35191000000${n}'` : `'AAAAA${n}', 'M${n}', 'm${n}@x.pt', now(), 'h${n}', null`
   });`;

function run(steps: string[]): string[] {
  return localPsql(
    [
      'begin;',
      `select set_config('session_replication_role', 'replica', true) where false;`,
      `delete from public.coupons; delete from public.coupon_campaigns; delete from public.customer_program_settings;`,
      `delete from public.online_takeaway_orders; delete from public.reservations; delete from public.customers;`,
      `delete from public.operation_logs where restaurant_id in ('${A}', '${B}');`,
      `update public.restaurants set customer_program_enabled = true where id = '${A}';`,
      customer(M[0], '2'),
      customer(M[1], '3'),
      customer(M[2], '4', { status: 'disabled' }),
      `insert into public.menu_items (id, restaurant_id, name_pt, name_zh, item_code, price, category, vat_rate)
       values ('${DISH}', '${A}', 'Cola', '可乐', 'CPN-T', 2, 'x', 23);`,
      ...steps,
      'rollback;',
    ].join('\n'),
  );
}

type Issue = {
  to?: string[] | null;
  campaign?: string;
  type?: string;
  amount?: number | null;
  payload?: object;
  days?: number;
  limit?: number;
  unlimited?: boolean;
  request?: string;
  execute?: boolean;
};
const issue = (o: Issue = {}, field = 'status') => {
  const ids = o.to === null ? 'null' : `array[${(o.to ?? [M[0]]).map((id) => `'${id}'`).join(',')}]::uuid[]`;
  const type = o.type ?? 'cash';
  const amount = o.amount === undefined ? (type === 'cash' ? 5 : null) : o.amount;
  return `select r->>'status' || coalesce('|' || (r->>'${field}'), '') from public.issue_coupons('${A}', ${ids},
    ${o.campaign ? `'${o.campaign}'` : 'null'}, '${type}', ${amount}, '${JSON.stringify(o.payload ?? {})}',
    ${o.days ?? 30}, ${o.limit ?? 'null'}, ${o.unlimited ?? false}, '${o.request ?? randomUUID()}',
    ${o.execute ?? true}, ${OP}) as r;`;
};
const campaign = (o: { type?: string; amount?: number | null; payload?: object; from?: string; store?: string } = {}) =>
  `select public.save_coupon_campaign('${o.store ?? A}', '${CAMPAIGN}', '{"pt":"Natal"}', ${o.from ?? 'null'}, null,
    '${o.type ?? 'cash'}', ${o.amount === undefined ? 5 : o.amount}, '${JSON.stringify(o.payload ?? {})}', 30, false, ${OP})->>'status';`;
const toggle = (on: boolean) =>
  `select public.set_coupon_campaign_enabled('${A}', '${CAMPAIGN}', ${on}, false, ${OP})->>'status';`;
const COLA = { menu_item_id: DISH, qty: 1 };

describe('issue_coupons', () => {
  it('previews, then issues to every active member; disabled members and guests never get one', () => {
    assert.deepEqual(
      run([
        customer(GUEST, '9', { kind: 'guest' }),
        issue({ to: null, execute: false }, 'total'),
        `select count(*) from public.coupons;`,
        issue({ to: null }, 'count'),
        `select string_agg(customer_id::text, ',' order by customer_id), min(valid_until) = (now() at time zone public.restaurant_timezone('${A}'))::date + 30 from public.coupons;`,
        issue({ to: [M[0], M[2]] }),
        issue({ to: [GUEST] }),
        `select entity_type, after_data->>'total' from public.operation_logs where action_type = 'COUPONS_ISSUED' and restaurant_id = '${A}';`,
      ]),
      ['ready|10', '0', 'done|2', `${M[0]},${M[1]}|t`, 'member_not_active|member_not_active', 'member_not_active|member_not_active', 'restaurant|10'],
    );
  });

  it('over the batch total: nobody gets anything', () => {
    assert.deepEqual(
      run([
        issue({ to: null, limit: 9.99 }, 'total'),
        `select count(*) from public.coupons;`,
        issue({ to: null, limit: 10 }, 'count'),
        issue({ to: null, type: 'menu_item', payload: COLA, limit: 1 }, 'total'),
      ]),
      ['over_total_limit|10', '0', 'done|2', 'over_total_limit|2'],
    );
  });

  it('the same request issues once; a reused number with other content is refused', () => {
    const request = randomUUID();
    assert.deepEqual(
      run([
        issue({ request }, 'count'),
        issue({ request }, 'count'),
        issue({ request, amount: 6 }, 'count'),
        issue({ request, to: [M[1]] }, 'count'),
        `select count(*) from public.coupons;`,
        `select count(*) from public.operation_logs where action_type = 'COUPONS_ISSUED' and entity_type = 'customer' and entity_id = '${M[0]}';`,
      ]),
      ['done|1', 'done|1', 'request_conflict', 'request_conflict', '1', '1'],
    );
  });

  it('per-coupon limits for all three kinds; coupon settings holders are exempt', () => {
    const head = (count: number) => ({ type: 'buffet_headcount', payload: { side: 'adult', count } });
    assert.deepEqual(
      run([
        issue({ amount: 100.01 }, 'limit'),
        issue({ amount: 100 }, 'count'),
        issue({ amount: 100.01, unlimited: true }, 'count'),
        issue(head(2), 'limit'),
        issue({ type: 'menu_item', payload: { ...COLA, qty: 2 } }, 'limit'),
        `select public.save_coupon_settings('${A}', 20, 50, 2, 3, ${OP});`,
        issue({ amount: 51 }, 'limit'),
        issue(head(3), 'count'),
        issue({ type: 'menu_item', payload: { ...COLA, qty: 2 } }, 'count'),
      ]).filter(Boolean),
      ['over_coupon_limit|100', 'done|1', 'done|1', 'over_coupon_limit|1', 'over_coupon_limit|1', 'over_coupon_limit|50.00', 'done|1', 'done|1'],
    );
  });

  it('rejects impossible rewards and dishes of another store', () => {
    assert.deepEqual(
      run([
        issue({ amount: 0 }),
        issue({ payload: { min_spend_eur: 0 } }),
        issue({ type: 'menu_item', amount: 5, payload: COLA }),
        issue({ type: 'buffet_headcount', payload: { side: 'dog', count: 1 } }),
        issue({ type: 'menu_item', payload: { menu_item_id: randomUUID(), qty: 1 } }),
        `update public.menu_items set restaurant_id = '${B}' where id = '${DISH}';`,
        issue({ type: 'menu_item', payload: COLA }),
      ]).map((row) => row.split('|')[0]),
      ['invalid_reward', 'invalid_reward', 'invalid_reward', 'invalid_reward', 'dish_not_found', 'dish_not_found'],
    );
  });
});

describe('theme campaigns', () => {
  it('one per member; issuing again only reaches new members', () => {
    assert.deepEqual(
      run([
        campaign(),
        issue({ campaign: CAMPAIGN }, 'count'),
        issue({ campaign: CAMPAIGN, to: null }, 'skipped'),
        issue({ campaign: CAMPAIGN, to: null }, 'skipped'),
        `select count(*), min(source) from public.coupons;`,
      ]),
      ['done', 'done|1', 'done|1', 'no_recipients|2', '2|theme'],
    );
  });

  it('erasing a member voids unused coupons; the same e-mail cannot collect the campaign again', () => {
    assert.deepEqual(
      run([
        campaign(),
        issue({ campaign: CAMPAIGN }, 'count'),
        `select public.anonymize_customer('${A}', '${M[0]}', true, false, ${OP})->>'status';`,
        `select status, void_reason, customer_email_hmac from public.coupons;`,
        customer(GUEST, '2'),
        issue({ campaign: CAMPAIGN, to: [GUEST] }, 'skipped'),
      ]),
      ['done', 'done|1', 'anonymized', 'voided|customer_erased|h2', 'no_recipients|1'],
    );
  });

  it('stopped, not started and foreign campaigns issue nothing; issued coupons stay', () => {
    assert.deepEqual(
      run([
        campaign(),
        issue({ campaign: CAMPAIGN }, 'count'),
        toggle(false),
        issue({ campaign: CAMPAIGN, to: [M[1]] }),
        toggle(true),
        campaign({ from: 'current_date + 2' }),
        issue({ campaign: CAMPAIGN, to: [M[1]] }),
        campaign({ store: B }),
        issue({ campaign: randomUUID() }),
        `select count(*) from public.coupons where status = 'issued';`,
      ]).map((row) => row.split('|')[0]),
      ['done', 'done', 'done', 'campaign_inactive', 'done', 'done', 'campaign_inactive', 'campaign_not_found', 'campaign_not_found', '1'],
    );
  });
});

describe('dishes, voiding, listing', () => {
  it('deleting a dish stops its campaign, keeps coupons and marks them', () => {
    assert.deepEqual(
      run([
        campaign({ type: 'menu_item', amount: null, payload: COLA }),
        issue({ type: 'menu_item', payload: COLA }, 'count'),
        `select * from public.menu_items_coupon_usage('${A}', array['${DISH}']::uuid[]);`,
        `select dish_missing, reward_payload->'name_snapshot'->>'zh' from public.search_coupons('${A}', null, '', null, 10, 0);`,
        `select public.delete_menu_items('${A}', array['${DISH}']::uuid[])->>'ok';`,
        `select dish_missing, state from public.search_coupons('${A}', null, '', null, 10, 0);`,
        `select enabled from public.coupon_campaigns;`,
        toggle(true),
      ]),
      ['done', 'done|1', '1|1', 'f|可乐', 'true', 't|usable', 'f', 'dish_not_found'],
    );
  });

  it('voids once, in its own store only', () => {
    const coupon = `(select id from public.coupons limit 1)`;
    assert.deepEqual(
      run([
        issue({}, 'count'),
        `select public.void_coupon('${B}', ${coupon}, 'x', ${OP});`,
        `select public.void_coupon('${A}', ${coupon}, 'engano', ${OP});`,
        `select public.void_coupon('${A}', ${coupon}, 'outra', ${OP});`,
        `select state, void_reason from public.search_coupons('${A}', null, '', null, 10, 0);`,
        `select count(*) from public.operation_logs where action_type = 'COUPON_VOIDED' and entity_id = '${M[0]}';`,
      ]),
      ['done|1', 'not_found', 'done', 'done', 'voided|engano', '1'],
    );
  });

  it('filters by member, state and expiry; valid_until is the last usable day', () => {
    const list = (states: string, q = '') =>
      `select count(*) from public.search_coupons('${A}', null, '${q}', ${states}, 10, 0);`;
    const today = `(now() at time zone public.restaurant_timezone('${A}'))::date`;
    assert.deepEqual(
      run([
        issue({ to: null }, 'count'),
        issue({ days: 7 }, 'count'),
        list(`array['usable']`),
        list(`array['expiring']`),
        list('null', 'm3@x'),
        `update public.coupons set valid_until = ${today};`,
        list(`array['usable']`),
        `update public.coupons set valid_until = ${today} - 1;`,
        list(`array['expired']`),
        `select count(*) from public.search_coupons('${B}', null, '', null, 10, 0);`,
      ]),
      ['done|2', 'done|1', '3', '1', '1', '3', '3', '0'],
    );
  });

  it('wiping the store and deleting the restaurant both take coupons along', () => {
    assert.deepEqual(
      run([
        campaign(),
        issue({ campaign: CAMPAIGN }, 'count'),
        `select public.clear_restaurant_business_data('${A}')->>'ok';`,
        `select (select count(*) from public.coupons), (select count(*) from public.coupon_campaigns);`,
        customer(M[0], '2'),
        issue({}, 'count'),
        `select conname, confdeltype from pg_constraint where conrelid = 'public.coupons'::regclass and contype = 'f' and confrelid = 'public.customers'::regclass;`,
      ]),
      ['done', 'done|1', 'true', '0|1', 'done|1', 'coupons_customer_id_fkey|a'],
    );
  });

  it('browser roles can neither read the tables nor call the functions', () => {
    assert.deepEqual(
      run([
        `select bool_or(has_table_privilege(r, t, 'select')) from unnest(array['anon','authenticated']) r, unnest(array['public.coupons','public.coupon_campaigns']) t;`,
        `select bool_or(has_function_privilege(r, p.oid, 'execute')) from unnest(array['anon','authenticated']) r, pg_proc p
         where p.pronamespace = 'public'::regnamespace and p.proname ~ 'coupon';`,
      ]),
      ['f', 'f'],
    );
  });
});
