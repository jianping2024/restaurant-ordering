/**
 * Customer files and guest-info clearing in the database.
 * Needs local Docker Supabase with migrations applied; everything is rolled back.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import { localPsql } from '../local-psql.test-helper';

const [A, B] = localPsql(`select id from public.restaurants order by id limit 2;`) as [string, string];
const PHONE = '+351900000017';
const OP = `(select id from auth.users limit 1), 'Tester', 'owner'`;

/** Two stores with every earlier guest record removed inside the transaction. */
function run(steps: string[], enabled = true): string[] {
  return localPsql(
    [
      'begin;',
      `delete from public.coupons; delete from public.online_takeaway_orders; delete from public.reservations; delete from public.customers;`,
      `delete from public.operation_logs where restaurant_id in ('${A}', '${B}');`,
      `update public.restaurants set customer_program_enabled = ${enabled} where id in ('${A}', '${B}');`,
      ...steps,
      'rollback;',
    ].join('\n'),
  );
}

type Opts = { store?: string; id?: string; phone?: string; days?: number; on?: number; status?: string; name?: string };

/** `days` = submitted that many days ago; `on` = booking date relative to today. */
function reservation(o: Opts = {}): string {
  return `insert into public.reservations (id, restaurant_id, client_request_id, reservation_date, slot_time,
      party_size, guest_name, guest_phone, guest_email, guest_note, merchant_note, guest_locale, status, created_at)
    values ('${o.id ?? randomUUID()}', '${o.store ?? A}', '${randomUUID()}', current_date + ${o.on ?? 10}, '20:00',
      2, '${o.name ?? 'Ana'}', '${o.phone ?? PHONE}', 'ana@example.com', 'nota', 'loja', 'pt',
      '${o.status ?? 'confirmed'}', now() - interval '${o.days ?? 0} days');`;
}

function takeaway(o: Opts = {}): string {
  return `insert into public.online_takeaway_orders (id, restaurant_id, client_request_id, order_code, fulfillment_type,
      guest_name, guest_phone, guest_email, guest_nif, guest_note, delivery_address, guest_locale,
      subtotal_eur, total_eur, items_snapshot, status, created_at)
    values ('${o.id ?? randomUUID()}', '${o.store ?? A}', '${randomUUID()}', 'T${randomUUID().slice(0, 6)}', 'pickup',
      '${o.name ?? 'Ana'}', '${o.phone ?? PHONE}', 'ana@example.com', '123456789', 'nota', '{"line1":"Rua"}', 'pt',
      10, 12.5, '[{"name":"Prato"}]', '${o.status ?? 'completed'}', now() - interval '${o.days ?? 0} days');`;
}

const ageCustomers = (days: number) =>
  `update public.customers set created_at = now() - interval '${days} days';`;
const customerId = `(select id from public.customers where restaurant_id = '${A}' and phone = '${PHONE}')`;
const anonymize = (execute: boolean, unlinked = false) =>
  `public.anonymize_customer('${A}', ${customerId}, ${execute}, ${unlinked}, ${OP})`;

describe('guest customer files', () => {
  it('one file per phone and store, shared by bookings and takeaway', () => {
    assert.deepEqual(
      run([
        reservation(),
        takeaway({ name: 'Other' }),
        reservation({ store: B }),
        `select count(*), count(distinct restaurant_id) from public.customers;`,
        `select name, email is null, acquisition_source from public.customers where restaurant_id = '${A}';`,
        `select count(*) from public.reservations r join public.online_takeaway_orders o using (customer_id);`,
      ]),
      ['2|2', 'Ana|t|reservation', '1'],
    );
  });

  it('switch off: records are saved, no file is created', () => {
    assert.deepEqual(
      run(
        [
          reservation(),
          takeaway(),
          `select (select count(*) from public.customers),
                  (select count(*) from public.reservations where customer_id is null),
                  (select count(*) from public.online_takeaway_orders where customer_id is null);`,
        ],
        false,
      ),
      ['0|1|1'],
    );
  });

  it('a broken customer file never blocks a booking or an order', () => {
    assert.deepEqual(
      run([
        `create or replace function public.ensure_guest_customer(
           p_restaurant_id uuid, p_phone text, p_name text, p_locale text, p_source text
         ) returns uuid language plpgsql as $$ begin raise exception 'boom'; end $$;`,
        reservation(),
        takeaway(),
        `select (select count(*) from public.reservations where customer_id is null),
                (select count(*) from public.online_takeaway_orders where customer_id is null);`,
      ]),
      ['1|1'],
    );
  });

  it('browser roles cannot read customers or call the clearing functions', () => {
    assert.deepEqual(
      run([
        `select r, has_table_privilege(r, 'public.customers', 'select'),
           has_function_privilege(r, 'public.anonymize_customer(uuid,uuid,boolean,boolean,uuid,text,text)', 'execute'),
           has_function_privilege(r, 'public.clear_expired_guest_info(uuid,boolean,uuid,text,text)', 'execute')
         from unnest(array['anon', 'authenticated']) r;`,
      ]),
      ['anon|f|f|f', 'authenticated|f|f|f'],
    );
  });
});

describe('clearing guest info', () => {
  it('create_reservation no longer clears old bookings', () => {
    assert.deepEqual(
      run([
        reservation({ days: 200, on: -199 }),
        `select public.create_reservation('${A}', '${randomUUID()}', current_date + 3, '20:00', 2, 'Rui',
           '+351900000018', null, 'pt', null, null)->>'status';`,
        `select count(*) from public.reservations where guest_phone = '${PHONE}';`,
      ]),
      ['created', '1'],
    );
  });

  it('single record: refused while open, other store not found, money and dishes kept', () => {
    const open = randomUUID();
    const done = randomUUID();
    const clear = (store: string, id: string) =>
      `select public.clear_guest_info('${store}', 'online_takeaway_order', '${id}', ${OP})->>'status';`;
    assert.deepEqual(
      run([
        takeaway({ id: open, status: 'ready' }),
        takeaway({ id: done }),
        clear(A, open),
        clear(B, done),
        clear(A, done),
        clear(A, done),
        `select num_nonnulls(guest_name, guest_phone, guest_email, guest_nif, guest_note, delivery_address),
           total_eur, items_snapshot->0->>'name' from public.online_takeaway_orders where id = '${done}';`,
        `select count(*) from public.operation_logs where restaurant_id = '${A}' and action_type = 'GUEST_INFO_CLEARED';`,
      ]),
      ['not_finished', 'not_found', 'cleared', 'cleared', '0|12.50|Prato', '1'],
    );
  });

  it('bulk: preview equals execution; recent, open and future records stay', () => {
    const bulk = (execute: boolean) =>
      `select r->>'reservations', r->>'takeaways', r->>'customers'
       from public.clear_expired_guest_info('${A}', ${execute}, ${OP}) r;`;
    const p = (n: number) => `+35190000010${n}`;
    assert.deepEqual(
      run([
        reservation({ phone: p(1), days: 100, on: -91 }),
        takeaway({ phone: p(1), days: 91 }),
        reservation({ phone: p(2), days: 89, on: -80 }),
        reservation({ phone: p(3), days: 91, on: 5 }),
        takeaway({ phone: p(4), days: 91, status: 'ready' }),
        reservation({ store: B, phone: p(1), days: 91, on: -90 }),
        ageCustomers(91),
        bulk(false),
        bulk(true),
        bulk(true),
        `select string_agg(right(phone, 1), ',' order by phone) from public.customers where restaurant_id = '${A}' and status = 'active';`,
        `select count(*) from public.reservations where restaurant_id = '${B}' and guest_name is not null;`,
        `select count(*) from public.operation_logs where restaurant_id = '${A}' and action_type = 'GUEST_INFO_BULK_CLEARED';`,
      ]),
      ['1|1|1', '1|1|1', '0|0|0', '2,3,4', '1', '1'],
    );
  });
});

describe('anonymize customer', () => {
  it('blocked by an open order', () => {
    assert.deepEqual(
      run([
        takeaway({ status: 'preparing' }),
        `select r->>'status', jsonb_array_length(r->'takeaways') from ${anonymize(true)} r;`,
        `select status from public.customers;`,
      ]),
      ['in_progress|1', 'active'],
    );
  });

  it('works with the switch off; unlinked same-phone records only when chosen', () => {
    for (const includeUnlinked of [false, true]) {
      assert.deepEqual(
        run([
          takeaway(),
          `update public.restaurants set customer_program_enabled = false where id = '${A}';`,
          reservation({ on: -5 }),
          `create temp table target as select ${customerId} as id;`,
          `select r->>'status', jsonb_array_length(r->'unlinked') from ${anonymize(false)} r;`,
          `select ${anonymize(true, includeUnlinked)}->>'status';`,
          `select status, num_nonnulls(name, phone, email, nif, address) from public.customers;`,
          `select count(*) from public.online_takeaway_orders where guest_name is not null;`,
          `select count(*) from public.reservations where guest_name is not null;`,
          `select count(*) from public.operation_logs, target where entity_id = target.id and action_type = 'CUSTOMER_ANONYMIZED';`,
        ]),
        ['ready|1', 'anonymized', 'anonymized|0', '0', includeUnlinked ? '0' : '1', '1'],
      );
    }
  });

  it('the same phone gets a new file afterwards', () => {
    assert.deepEqual(
      run([
        takeaway(),
        `select ${anonymize(true)}->>'status';`,
        takeaway(),
        `select count(*), count(*) filter (where status = 'active') from public.customers;`,
      ]),
      ['anonymized', '2|1'],
    );
  });
});

describe('staff notes, search, delivery wipe', () => {
  it('logs changed field names only, and nothing when unchanged', () => {
    const save = `select public.update_customer_staff_notes('${A}', ${customerId}, array['janela'], 'segredo', ${OP});`;
    assert.deepEqual(
      run([
        takeaway(),
        save,
        save,
        `select after_data from public.operation_logs where restaurant_id = '${A}' and action_type = 'CUSTOMER_UPDATED';`,
      ]),
      ['t', 't', '{"fields": ["tags", "preference_note"]}'],
    );
  });

  it('search by name, phone digits and booking e-mail; wildcards are literal', () => {
    const count = (q: string) => `select count(*) from public.search_customers('${A}', '${q}', 20, 0);`;
    assert.deepEqual(
      run([takeaway(), ...['an', '900 000 017', 'ana@ex', '%', 'zzz'].map(count)]),
      ['1', '1', '1', '0', '0'],
    );
  });

  it('delivery wipe removes this store only', () => {
    assert.deepEqual(
      run([
        reservation(),
        takeaway(),
        takeaway({ store: B }),
        `select public.clear_restaurant_business_data('${A}')->>'ok';`,
        `select (select count(*) from public.customers where restaurant_id = '${A}'),
                (select count(*) from public.reservations where restaurant_id = '${A}'),
                (select count(*) from public.online_takeaway_orders where restaurant_id = '${A}'),
                (select count(*) from public.customers where restaurant_id = '${B}');`,
      ]),
      ['true', '0|0|0|1'],
    );
  });
});
