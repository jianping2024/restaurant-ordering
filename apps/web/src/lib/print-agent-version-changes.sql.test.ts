/**
 * Every version change a device reports is kept, and nothing else is.
 * Needs local Docker Supabase with migrations applied; everything is rolled back.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { it } from 'node:test';
import { localPsql } from './local-psql.test-helper';

const deviceId = randomUUID();
const report = (set: string) => `update public.print_agent_devices set ${set} where id = '${deviceId}';`;
const changes = `select coalesce(from_version, '-') || '>' || to_version
  from public.print_agent_version_changes where device_id = '${deviceId}' order by id;`;

function onDevice(...steps: string[]): string[] {
  return localPsql(
    [
      'begin;',
      `insert into public.print_agent_devices (id, restaurant_id, valid_until)
       select '${deviceId}', id, now() + interval '1 day' from public.restaurants limit 1;`,
      ...steps,
      'rollback;',
    ].join('\n'),
  );
}

it('records the first version, upgrades and downgrades in order', () => {
  assert.deepEqual(
    onDevice(
      report(`agent_version = '0.5.78'`),
      report(`agent_version = '0.5.79'`),
      report(`agent_version = '0.5.78'`),
      changes,
    ),
    ['->0.5.78', '0.5.78>0.5.79', '0.5.79>0.5.78'],
  );
});

it('ignores heartbeats that report the same version or none', () => {
  assert.deepEqual(
    onDevice(
      report(`agent_version = '0.5.79', last_seen = now()`),
      report(`agent_version = '0.5.79', last_seen = now()`),
      report(`last_seen = now()`),
      changes,
    ),
    ['->0.5.79'],
  );
});

it('is closed to browsers', () => {
  for (const role of ['anon', 'authenticated']) {
    assert.throws(() => onDevice(`set local role ${role};`, changes), /permission denied/);
  }
});
