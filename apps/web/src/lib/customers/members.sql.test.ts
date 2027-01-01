/**
 * Member sign-up, login, card, phone verification and e-mail change in the database.
 * Needs local Docker Supabase with migrations applied; everything is rolled back.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import { localPsql } from '../local-psql.test-helper';

const [A, B] = localPsql(`select id from public.restaurants order by id limit 2;`) as [string, string];
const PHONE = '+351900000017';
const OP = `(select id from auth.users limit 1), 'Tester', 'owner'`;

function run(steps: string[]): string[] {
  return localPsql(
    [
      'begin;',
      `delete from public.coupons; delete from public.online_takeaway_orders; delete from public.reservations; delete from public.customers;`,
      `delete from public.customer_auth_tokens; delete from public.customer_auth_attempts;`,
      `delete from public.customer_program_settings; delete from public.platform_auth_email_usage;`,
      `delete from public.operation_logs where restaurant_id in ('${A}', '${B}');`,
      `update public.restaurants set customer_program_enabled = true where id in ('${A}', '${B}');`,
      ...steps,
      'rollback;',
    ].join('\n'),
  );
}

const member = (email: string) => `(select id from public.customers where restaurant_id = '${A}' and email = '${email}')`;
const ask = (email: string, n: string, o: { store?: string; change?: string } = {}) =>
  `select public.request_customer_auth('${o.store ?? A}', '${email}', 'otp-${n}', 'link-${n}',
     jsonb_build_object('name', 'Ana', 'source', 'uber', 'operator_id', (select id from auth.users limit 1),
       'operator_name', 'Chefe', 'operator_role', 'owner'), ${o.change ?? 'null'})->>'status';`;
const verify = (
  email: string,
  cred: { otp?: string; link?: string },
  o: { name?: string | null; session?: string; change?: string; optIn?: boolean } = {},
) =>
  `select public.verify_customer_auth('${A}', '${email}', 'hmac-${email}',
     ${cred.otp ? `'otp-${cred.otp}'` : 'null'}, ${cred.link ? `'link-${cred.link}'` : 'null'},
     ${o.name === null ? `'{}'` : `'{"name":"${o.name ?? 'Ana'}","locale":"pt","marketing_opt_in":${o.optIn ?? false},"privacy_version":"v1"}'`}::jsonb,
     ${o.session ? `'${o.session}'` : 'null'}, 'UA', ${o.change ?? 'null'})->>'status';`;
const join = (email: string, n = email) => [ask(email, n), verify(email, { otp: n }, { session: `s-${n}` })];
const JOINED = ['send', 'ok'];
const verifyPhone = (id: string, execute: boolean, release = false, phone = PHONE) =>
  `public.verify_member_phone('${A}', ${id}, '${phone}', ${execute}, ${release}, ${OP})`;
const booking = (o: { on?: number } = {}) =>
  `insert into public.reservations (restaurant_id, client_request_id, reservation_date, slot_time, party_size,
     guest_name, guest_phone, guest_locale, status)
   values ('${A}', '${randomUUID()}', current_date + ${o.on ?? 5}, '20:00', 2, 'Rui', '${PHONE}', 'pt', 'confirmed');`;

describe('join and sign in', () => {
  it('no customer row before the code is right; then one member with code and session', () => {
    assert.deepEqual(
      run([
        ask('a@x.pt', '1'),
        `select count(*) from public.customers;`,
        verify('a@x.pt', { otp: 'bad' }, { session: 's' }),
        verify('a@x.pt', { otp: '1' }, { session: 's' }),
        verify('a@x.pt', { otp: '1' }, { session: 's2' }),
        `select enrollment_status, member_code ~ '^[A-HJ-NP-Z2-9]{6}$', email_hmac, acquisition_source,
           marketing_email_opt_in_at is null, privacy_version from public.customers;`,
        `select token_hash from public.customer_sessions;`,
      ]),
      ['send', '0', 'invalid', 'ok', 'invalid', 'member|t|hmac-a@x.pt|uber|t|v1', 's'],
    );
  });

  it('five wrong codes kill the code; a new code kills the old one; an expired code fails', () => {
    assert.deepEqual(
      run([
        ask('a@x.pt', '1'),
        ...Array.from({ length: 5 }, () => verify('a@x.pt', { otp: 'bad' })),
        verify('a@x.pt', { otp: '1' }),
        ask('a@x.pt', '2'),
        verify('a@x.pt', { link: '1' }),
        `update public.customer_auth_tokens set expires_at = now() - interval '1 second';`,
        verify('a@x.pt', { otp: '2' }),
      ]),
      ['send', ...Array<string>(6).fill('invalid'), 'send', 'invalid', 'invalid'],
    );
  });

  it('a missing name keeps the code usable; the link uses the opt-in ticked at confirmation', () => {
    assert.deepEqual(
      run([
        ask('a@x.pt', '1'),
        verify('a@x.pt', { link: '1' }, { name: null }),
        verify('a@x.pt', { link: '1' }, { optIn: true }),
        `select marketing_email_opt_in_at is not null from public.customers;`,
      ]),
      ['send', 'profile_required', 'ok', 't'],
    );
  });

  it('an existing e-mail signs in to the same card; the other store is separate', () => {
    assert.deepEqual(
      run([
        ...join('a@x.pt', '1'),
        ask('a@x.pt', '2'),
        verify('a@x.pt', { otp: '2' }, { name: 'Other', session: 's2' }),
        `select count(*), min(name) from public.customers;`,
        ask('a@x.pt', '3', { store: B }),
        `select purpose from public.customer_auth_tokens where restaurant_id = '${B}';`,
      ]),
      [...JOINED, 'send', 'ok', '1|Ana', 'send', 'enroll_verify'],
    );
  });

  it('caps: 3 per address in 15 minutes, 10 a day, store total; the platform counter stops at its limit', () => {
    const spread = `update public.customer_auth_attempts set created_at = created_at - interval '20 minutes';`;
    assert.deepEqual(
      run([
        ...['1', '2', '3', '4'].map((n) => ask('a@x.pt', n)),
        ...['5', '6', '7'].map((n) => spread + ask('a@x.pt', n)),
        ...['8', '9', '10', '11', '12'].map((n) => spread + ask('a@x.pt', n)),
        `insert into public.customer_program_settings (restaurant_id, auth_email_daily_limit) values ('${A}', 11);`,
        ask('b@x.pt', '20'),
        ask('c@x.pt', '21'),
        `select string_agg(public.take_platform_auth_email(2)::text, ',') from generate_series(1, 3);`,
      ]),
      [
        'send', 'send', 'send', 'rate_limited',
        'send', 'send', 'send', 'send', 'send', 'send', 'send', 'rate_limited',
        'send', 'rate_limited', 'true,true,false',
      ],
    );
  });

  it('browser roles reach none of it', () => {
    assert.deepEqual(
      run([
        `select bool_or(has_table_privilege(r, 'public.' || t, 'select'))
         from unnest(array['anon', 'authenticated']) r,
              unnest(array['customer_program_settings', 'customer_auth_tokens', 'customer_auth_attempts',
                'customer_sessions', 'customer_wallet_passes', 'platform_auth_email_usage']) t;`,
        `select bool_or(has_function_privilege(r, p.oid, 'execute'))
         from unnest(array['anon', 'authenticated']) r, pg_proc p
         where p.pronamespace = 'public'::regnamespace and p.proname in ('lock_store_customers', 'new_member_code',
           'revoke_member_access', 'log_customer_change', 'take_platform_auth_email', 'request_customer_auth',
           'verify_customer_auth', 'ensure_customer_web_pass', 'update_member_profile', 'report_member_card_lost',
           'verify_member_phone', 'set_member_disabled', 'set_member_birthday');`,
      ]),
      ['f', 'f'],
    );
  });
});

describe('card, loss, disabling, e-mail change', () => {
  const pass = (hash: string) =>
    `select public.ensure_customer_web_pass('${A}', ${member('a@x.pt')}, '${randomUUID()}', '${hash}') is not null;`;

  it('one live card; loss ends cards and sessions and changes the code', () => {
    assert.deepEqual(
      run([
        ...join('a@x.pt', '1'),
        pass('p1'),
        pass('p2'),
        `create temp table old as select member_code from public.customers;`,
        `select public.report_member_card_lost('${A}', ${member('a@x.pt')});`,
        pass('p3'),
        `select string_agg(pass_token_hash || ':' || (revoked_at is null), ',' order by created_at, pass_token_hash) from public.customer_wallet_passes;`,
        `select (select count(*) from public.customer_sessions), c.member_code <> old.member_code from public.customers c, old;`,
      ]),
      [...JOINED, 't', 't', 't', 't', 'p1:false,p3:true', '0|t'],
    );
  });

  it('disabled: same answer, no e-mail, no new member, session kept for re-enabling', () => {
    const set = (disabled: boolean) =>
      `select public.set_member_disabled('${A}', ${member('a@x.pt')}, ${disabled}, ${OP});`;
    assert.deepEqual(
      run([
        ...join('a@x.pt', '1'),
        ask('a@x.pt', '2'),
        set(true),
        verify('a@x.pt', { otp: '2' }),
        ask('a@x.pt', '3'),
        `select (select count(*) from public.customer_auth_tokens where used_at is null),
                (select count(*) from public.customers), (select count(*) from public.customer_sessions);`,
        set(false),
        ask('a@x.pt', '4'),
        `select string_agg(action_type, ',' order by action_type) from public.operation_logs where restaurant_id = '${A}';`,
      ]),
      [...JOINED, 'send', 't', 'invalid', 'silent', '0|1|1', 't', 'rate_limited', 'CUSTOMER_DISABLED,CUSTOMER_ENABLED'],
    );
  });

  it('e-mail change: taken address refused, old access ends, initiator is logged without the address', () => {
    const a = member('a@x.pt');
    assert.deepEqual(
      run([
        ...join('a@x.pt', '1'),
        ...join('b@x.pt', '2'),
        ask('b@x.pt', '3', { change: a }),
        ask('new@x.pt', '4', { change: a }),
        verify('new@x.pt', { otp: '4' }),
        verify('new@x.pt', { otp: '4' }, { change: a }),
        `select email_hmac, (select count(*) from public.customer_sessions s where s.customer_id = c.id)
         from public.customers c where email = 'new@x.pt';`,
        `select operator_name, after_data = '{}' from public.operation_logs where action_type = 'CUSTOMER_EMAIL_CHANGED' and restaurant_id = '${A}';`,
      ]),
      [...JOINED, ...JOINED, 'email_taken', 'send', 'invalid', 'ok', 'hmac-new@x.pt|0', 'Chefe|t'],
    );
  });
});

describe('phone verification', () => {
  const a = member('a@x.pt');

  it('merges the guest file: bookings, tags, note, source and change log move; the guest row is gone', () => {
    assert.deepEqual(
      run([
        booking(),
        `update public.customers set created_at = now() - interval '1 day';`,
        `select public.update_customer_staff_notes('${A}', (select id from public.customers), array['gluten'], 'janela', ${OP});`,
        ...join('a@x.pt', '1'),
        `select public.update_member_profile('${A}', ${a}, 'Ana', '${PHONE}', '1990-02-03', false);`,
        `select count(*) from public.reservations where customer_id = ${a};`,
        `select r->>'status', r->'guest'->>'name', r->'holder' from ${verifyPhone(a, false)} r;`,
        `select ${verifyPhone(a, true)}->>'status';`,
        `select enrollment_status, phone, phone_verified_at is not null, tags, preference_note, acquisition_source from public.customers;`,
        `select count(*) from public.reservations where customer_id = ${a};`,
        `select string_agg(action_type, ',' order by action_type) from public.operation_logs where entity_id = ${a};`,
        booking(),
        `select count(*), count(distinct customer_id) from public.reservations;`,
        `select public.update_member_profile('${A}', ${a}, 'Ana B', '+351911111111', '2000-01-01', true);`,
        `select name, phone, birthday from public.customers;`,
      ]),
      [
        't', ...JOINED, 't', '0', 'ready|Rui|null', 'done',
        `member|${PHONE}|t|{gluten}|janela|reservation`, '1',
        'CUSTOMER_PHONE_VERIFIED,CUSTOMER_UPDATED', '2|1', 't', `Ana B|${PHONE}|1990-02-03`,
      ],
    );
  });

  it('notes that do not fit are never cut: the merge is refused', () => {
    assert.deepEqual(
      run([
        booking(),
        `update public.customers set preference_note = repeat('x', 400);`,
        ...join('a@x.pt', '1'),
        `update public.customers set preference_note = repeat('y', 400) where email = 'a@x.pt';`,
        `select ${verifyPhone(a, true)}->>'status';`,
        `select count(*) from public.customers;`,
      ]),
      [...JOINED, 'notes_too_long', '2'],
    );
  });

  it('a number verified for another member moves; open records are unlinked only when chosen', () => {
    const b = member('b@x.pt');
    for (const release of [false, true]) {
      assert.deepEqual(
        run([
          ...join('a@x.pt', '1'),
          ...join('b@x.pt', '2'),
          `select ${verifyPhone(b, true)}->>'status';`,
          booking(),
          booking({ on: -3 }),
          `select r->'holder'->>'name', r->'holder'->>'open_records' from ${verifyPhone(a, false)} r;`,
          `select ${verifyPhone(a, true, release)}->>'status';`,
          `select (select phone from public.customers where id = ${a}), (select phone is null from public.customers where id = ${b}),
                  (select count(*) from public.reservations where customer_id = ${b});`,
        ]),
        [...JOINED, ...JOINED, 'done', 'Ana|1', 'done', `${PHONE}|t|${release ? 1 : 2}`],
      );
    }
  });

  it('only a changed birthday marks the year', () => {
    const set = (d: string) => `select public.set_member_birthday('${A}', ${a}, '${d}', ${OP});`;
    assert.deepEqual(
      run([
        ...join('a@x.pt', '1'),
        set('1990-01-01'),
        `select birthday_modified_year is null from public.customers;`,
        set('1990-01-02'),
        `select birthday_modified_year = extract(year from now()) from public.customers;`,
      ]),
      [...JOINED, 't', 't', 't', 't'],
    );
  });
});

describe('erasing', () => {
  it('anonymize removes sessions, cards, codes and send records, keeps the e-mail fingerprint', () => {
    assert.deepEqual(
      run([
        ...join('a@x.pt', '1'),
        `select public.ensure_customer_web_pass('${A}', ${member('a@x.pt')}, '${randomUUID()}', 'p1') is not null;`,
        ask('a@x.pt', '2'),
        `select public.anonymize_customer('${A}', ${member('a@x.pt')}, true, false, ${OP})->>'status';`,
        `select status, num_nonnulls(name, phone, email, member_code, birthday), email_hmac from public.customers;`,
        `select (select count(*) from public.customer_sessions), (select count(*) from public.customer_auth_tokens),
                (select count(*) from public.customer_auth_attempts),
                (select count(*) from public.customer_wallet_passes where revoked_at is null);`,
        ask('a@x.pt', '3'),
        verify('a@x.pt', { otp: '3' }),
        `select count(*) from public.customers where email_hmac = 'hmac-a@x.pt';`,
      ]),
      [...JOINED, 't', 'send', 'anonymized', 'anonymized|0|hmac-a@x.pt', '0|0|0|0', 'send', 'ok', '2'],
    );
  });

  it('delivery wipe removes all member data of this store only', () => {
    assert.deepEqual(
      run([
        ...join('a@x.pt', '1'),
        ask('z@x.pt', '2'),
        ask('z@x.pt', '3', { store: B }),
        `select public.clear_restaurant_business_data('${A}')->>'ok';`,
        `select (select count(*) from public.customer_sessions where restaurant_id = '${A}'),
                (select count(*) from public.customer_auth_tokens where restaurant_id = '${A}'),
                (select count(*) from public.customer_auth_attempts where restaurant_id = '${A}'),
                (select count(*) from public.customer_auth_tokens where restaurant_id = '${B}');`,
      ]),
      [...JOINED, 'send', 'send', 'true', '0|0|0|1'],
    );
  });
});
