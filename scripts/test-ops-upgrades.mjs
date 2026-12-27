#!/usr/bin/env node
/**
 * Store upgrades end to end against a local Ops server: plays both the operator and the stores.
 * Creates throwaway stores, versions and an admin, and removes them afterwards.
 *
 *   OPS_TEST_BASE_URL=http://localhost:3012 node scripts/test-ops-upgrades.mjs
 *   … --seed <file>    only create the data and write the login to <file>, for a browser test
 *   … --clean          remove everything a previous run left
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const BASE = process.env.OPS_TEST_BASE_URL || 'http://localhost:3001';
const PREFIX = 'ops-upg-test';
const V1 = `${PREFIX}-v1`;
const V2 = `${PREFIX}-v2`;

const env = Object.fromEntries(
  fs
    .readFileSync('.env.local.dev', 'utf8')
    .split('\n')
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]),
);
const url = env.NEXT_PUBLIC_SUPABASE_URL;
for (const target of [url, BASE]) {
  if (!/^(127\.|10\.|172\.|192\.168\.|localhost$)/.test(new URL(target).hostname)) {
    throw new Error(`refusing to run against ${target}: local only`);
  }
}
const sb = createClient(url, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const must = async (query) => {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
};

let failed = 0;
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed += 1;
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}${ok ? '' : ` — got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`}`);
}

async function clean() {
  const stores = await must(sb.from('restaurants').select('id').like('slug', `${PREFIX}-%`));
  await must(sb.from('fleet_rollouts').delete().like('target_release_id', `${PREFIX}-%`));
  if (stores.length) await must(sb.from('restaurants').delete().in('id', stores.map((s) => s.id)));
  await must(sb.from('fleet_releases').delete().like('release_id', `${PREFIX}-%`));
  const admins = await must(sb.from('platform_admin_accounts').select('user_id').eq('display_name', PREFIX));
  for (const { user_id: userId } of admins) {
    // Deleting the account also deletes its admin row; its own audit rows would block that.
    await must(sb.from('platform_admin_audit_log').delete().eq('actor_user_id', userId));
    await must(sb.auth.admin.deleteUser(userId));
  }
}

async function seed() {
  const now = Date.now();
  await must(
    sb.from('fleet_releases').insert([
      { release_id: V1, signed: true, created_at: new Date(now - 7200e3).toISOString() },
      { release_id: V2, signed: true, created_at: new Date(now - 3600e3).toISOString() },
    ]),
  );
  const stores = [];
  for (const [name, version] of [['A', V1], ['B', V2], ['C', V1], ['D', V1]]) {
    const secret = randomBytes(24).toString('hex');
    const r = await must(
      sb
        .from('restaurants')
        .insert({ name: `升级测试 ${name}`, slug: `${PREFIX}-${name.toLowerCase()}`, deployment_mode: 'on_prem' })
        .select('id')
        .single(),
    );
    await must(
      sb.from('restaurant_installations').insert({
        restaurant_id: r.id,
        install_code_hash: randomUUID(),
        checkin_secret_hash: createHash('sha256').update(secret).digest('hex'),
        status: 'claimed',
        expires_at: new Date(now + 86400e3).toISOString(),
        last_seen_at: new Date(now).toISOString(),
        current_release_id: version,
      }),
    );
    stores.push({ id: r.id, secret, version });
  }
  const email = `${PREFIX}-${now}@test.mesa.local`;
  const password = randomBytes(12).toString('base64url');
  const { data, error } = await sb.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  await must(sb.from('platform_admin_accounts').insert({ user_id: data.user.id, role: 'admin', display_name: PREFIX }));
  return { stores, email, password };
}

async function run({ stores, email, password }) {
  const [a, b, c, d] = stores;
  const login = await fetch(`${BASE}/api/ops/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  check('admin signs in', login.status, 200);
  const cookie = login.headers.getSetCookie().map((x) => x.split(';')[0]).join('; ');
  const ops = async (method, path, body) => {
    const res = await fetch(`${BASE}/api/ops/upgrades${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: body && JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
  const upgrade = (store, target) =>
    ops('POST', '/actions', { restaurantId: store.id, kind: 'upgrade', targetReleaseId: target, requestId: randomUUID() });
  const beat = async (store, taskReport, rollback) => {
    const res = await fetch(`${BASE}/api/platform/upgrade/heartbeat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${store.secret}` },
      body: JSON.stringify({ currentReleaseId: store.version, taskReport, rollback }),
    });
    return res.json();
  };
  /** The store takes its task and ends it with `status`, as fleet-agent.sh does. */
  const finish = async (store, status) => {
    const { activeTask: t } = await beat(store);
    if (!t) throw new Error('store has no task');
    await beat(store, { taskId: t.id, attemptId: t.attempt_id, seq: t.seq + 1, status: 'applying' });
    await beat(store, { taskId: t.id, attemptId: t.attempt_id, seq: t.seq + 2, status });
    if (status === 'committed') store.version = t.target_release_id;
  };
  const task = async (store) => (await beat(store)).activeTask?.target_release_id ?? null;
  const version = async (store) =>
    (await must(sb.from('restaurant_installations').select('current_release_id').eq('restaurant_id', store.id).single()))
      .current_release_id;
  const rollout = async (id) => {
    const r = (await ops('GET', '')).body.rollouts.find((x) => x.id === id);
    return [r.status, r.currentRing, r.rings.map((x) => `${x.done}/${x.total} f${x.failed}`).join(' ')];
  };

  console.log('== which upgrades are allowed ==');
  check('same version refused', (await upgrade(b, V2)).body.detail, '门店已是该版本');
  check('older version refused', (await upgrade(b, V1)).body.detail, '门店的版本比它新，不能升级到旧版本');
  check('newer version accepted', (await upgrade(a, V2)).status, 201);

  console.log('== cancel ==');
  const taskId = (await beat(a)).activeTask.id;
  check('second task refused while one is active', (await upgrade(a, V2)).status, 409);
  check('unknown change refused', (await ops('PATCH', '/actions', { taskId })).status, 400);
  check('promote', (await ops('PATCH', '/actions', { taskId, action: 'promote' })).status, 200);
  check('store sees it need not wait', (await beat(a)).activeTask.force_apply, true);
  check('cancel', (await ops('PATCH', '/actions', { taskId, action: 'cancel' })).status, 200);
  check('store has no task', await task(a), null);
  check('cancel again refused', (await ops('PATCH', '/actions', { taskId, action: 'cancel' })).status, 409);
  const late = await beat(a, { taskId, seq: 50, status: 'applying' });
  check('late report is refused, so the store does not switch', late.taskUpdateAccepted, false);
  check('can be sent again', (await upgrade(a, V2)).status, 201);
  const again = (await beat(a)).activeTask;
  await beat(a, { taskId: again.id, attemptId: again.attempt_id, seq: 1, status: 'applying' });
  check('cannot cancel once switching', (await ops('PATCH', '/actions', { taskId: again.id, action: 'cancel' })).status, 409);

  console.log('== step times and page refreshes ==');
  const lastBump = async () =>
    (await must(sb.from('fleet_upgrade_signals').select('bumped_at').eq('id', 1).single())).bumped_at;
  await upgrade(c, V2);
  const timed = (await beat(c)).activeTask;
  const step = async (seq, status) => {
    const before = await lastBump();
    await beat(c, { taskId: timed.id, attemptId: timed.attempt_id, seq, status });
    check(`'${status}' refreshes open pages at once`, (await lastBump()) > before, true);
    const t = (await ops('GET', '')).body.stores.find((x) => x.restaurantId === c.id).latestTask;
    return [t.claimedAt, t.stagedAt, t.applyingAt];
  };
  const [claimed, ...notYet] = await step(1, 'downloading');
  check('download started, later steps not', [claimed !== null, ...notYet], [true, null, null]);
  check('a repeated report keeps the time', (await step(2, 'downloading'))[0], claimed);
  await step(3, 'staged');
  const times = await step(4, 'applying');
  check('steps are in order', times, [...times].sort());
  check('the result keeps them', await step(5, 'failed'), times);
  const quiet = await lastBump();
  await beat(c);
  check('a heartbeat without news does not', await lastBump(), quiet);
  await must(sb.from('fleet_upgrade_signals').update({ bumped_at: new Date(Date.now() - 200e3).toISOString() }).eq('id', 1));
  const old = await lastBump();
  await beat(c);
  check('except once every 3 minutes', (await lastBump()) > old, true);

  console.log('== version after an automatic rollback ==');
  await beat(a, { taskId: again.id, attemptId: again.attempt_id, seq: 2, status: 'rolled_back' });
  check('store stays on the old version', await version(a), V1);

  console.log('== rollout: A,B then C,D ==');
  const create = () =>
    ops('POST', '/rollouts', { targetReleaseId: V2, pilotRestaurantIds: [a.id, b.id], restRestaurantIds: [c.id, d.id] });
  const id = (await create()).body.rollout.id;
  check('store already on it counts as done', await rollout(id), ['active', 0, '1/2 f0 0/2 f0']);
  check('and gets no task', await task(b), null);
  await finish(a, 'failed');
  check('failure pauses', await rollout(id), ['paused', 0, '1/2 f1 0/2 f0']);
  check('next ring untouched', await task(c), null);
  check('continue', (await ops('PATCH', '/rollouts', { rolloutId: id, action: 'resume' })).status, 200);
  check('failed store is tried again', await task(a), V2);
  // D gets there by hand before its ring starts.
  await upgrade(d, V2);
  await finish(a, 'committed');
  check('moves to the next ring', await rollout(id), ['active', 1, '2/2 f0 0/2 f0']);
  check('version recorded', await version(a), V2);
  await finish(c, 'committed');
  check('waits for the last store', (await rollout(id))[0], 'active');
  await finish(d, 'committed');
  check('a store upgraded by hand completes it', await rollout(id), ['completed', 1, '2/2 f0 2/2 f0']);
  check('a finished rollout cannot continue', (await ops('PATCH', '/rollouts', { rolloutId: id, action: 'resume' })).status, 409);
  check('nothing left to roll out', (await create()).body.error, 'nothing_to_upgrade');

  console.log('== cancelling a rollout task ==');
  await must(sb.from('restaurant_installations').update({ current_release_id: V1 }).eq('restaurant_id', a.id));
  a.version = V1;
  const id2 = (await create()).body.rollout.id;
  await ops('PATCH', '/actions', { taskId: (await beat(a)).activeTask.id, action: 'cancel' });
  check('pauses the rollout', (await rollout(id2))[0], 'paused');
  check('and does not send it again', await task(a), null);

  console.log('== rollback ==');
  const rollback = (store, target) =>
    ops('POST', '/actions', { restaurantId: store.id, kind: 'rollback', targetReleaseId: target, requestId: randomUUID() });
  const hold = (store) => ops('PATCH', '/stores', { restaurantId: store.id, action: 'release_hold' });
  const row = async (store) => {
    const s = (await ops('GET', '')).body.stores.find((x) => x.restaurantId === store.id);
    return [s.currentReleaseId, s.previousReleaseId, s.rollbackBlock, s.upgradesHeld];
  };
  await ops('PATCH', '/rollouts', { rolloutId: id2, action: 'abort' });
  check('refused before the store reports a version', (await rollback(b, V1)).status, 409);
  await beat(b, undefined, { releaseId: null, block: 'new_migrations' });
  check('refused when the database does not allow it', (await rollback(b, V1)).body.detail, '数据库已更新，上一版不兼容；请发布修复版本');
  await beat(b, undefined, { releaseId: V1, block: null });
  check('store offers v1', await row(b), [V2, V1, null, false]);
  check('any other version refused', (await rollback(b, V2)).status, 409);
  check('accepted', (await rollback(b, V1)).status, 201);
  check('store is told it is a rollback', (await beat(b)).activeTask.kind, 'rollback');
  await finish(b, 'committed');
  check('runs v1, on hold', await row(b), [V1, null, null, true]);

  console.log('== upgrades on hold ==');
  check('upgrade refused', (await upgrade(b, V2)).body.detail, '门店回滚后已暂停升级，先恢复升级');
  const id3 = (await ops('POST', '/rollouts', { targetReleaseId: V2, pilotRestaurantIds: [b.id, a.id], restRestaurantIds: [] })).body.rollout.id;
  check('rollout leaves it out', await task(b), null);
  await finish(a, 'committed');
  check('and does not wait for it', (await rollout(id3))[0], 'completed');
  check('released', (await hold(b)).status, 200);
  check('released twice refused', (await hold(b)).status, 409);
  check('can be upgraded again', (await upgrade(b, V2)).status, 201);

  console.log('== cancel and "switching" arrive together ==');
  for (let i = 0; i < 5; i += 1) {
    const t = (await beat(b)).activeTask;
    const [cancelled, report] = await Promise.all([
      ops('PATCH', '/actions', { taskId: t.id, action: 'cancel' }),
      beat(b, { taskId: t.id, attemptId: t.attempt_id, seq: t.seq + 1, status: 'applying' }),
    ]);
    check('exactly one wins', (cancelled.status === 200) !== report.taskUpdateAccepted, true);
    if (report.taskUpdateAccepted) {
      await beat(b, { taskId: t.id, attemptId: t.attempt_id, seq: t.seq + 2, status: 'failed' });
    }
    await upgrade(b, V2);
  }
}

if (process.argv.includes('--clean')) {
  await clean();
} else {
  await clean();
  const data = await seed();
  const out = process.argv[process.argv.indexOf('--seed') + 1];
  if (process.argv.includes('--seed')) {
    fs.writeFileSync(out, JSON.stringify(data), { mode: 0o600 });
  } else {
    try {
      await run(data);
    } finally {
      await clean();
    }
    console.log(failed ? `${failed} failed` : 'all passed');
    process.exit(failed ? 1 : 0);
  }
}
