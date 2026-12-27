import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  hasReachedRelease,
  newestDispatchableReleaseId,
  resolveTargetReleaseId,
  rollbackBlockReason,
  upgradeBlockReason,
} from './fleet-release-target.ts';

const release = (releaseId: string, over: { signed?: boolean; withdrawnAt?: string; createdAt?: string } = {}) => ({
  releaseId,
  signed: true,
  withdrawnAt: null,
  createdAt: '2026-12-26T10:00:00Z',
  ...over,
});
const withdrawn = { withdrawnAt: '2026-12-26T20:00:00Z' };

it('skips unsigned and withdrawn releases', () => {
  const list = [release('v4', { signed: false }), release('v3', withdrawn), release('v2')];
  assert.equal(newestDispatchableReleaseId(list), 'v2');
  assert.equal(newestDispatchableReleaseId([release('v3', withdrawn)]), null);
});

it('keeps the operator pick only while it can be dispatched', () => {
  assert.equal(resolveTargetReleaseId([release('v3'), release('v2')], 'v2'), 'v2');
  assert.equal(resolveTargetReleaseId([release('v3'), release('v2', withdrawn)], 'v2'), 'v3');
  assert.equal(resolveTargetReleaseId([release('v3')], null), 'v3');
  assert.equal(resolveTargetReleaseId([], null), '');
});

const older = release('v1', { createdAt: '2026-12-25T10:00:00Z' });
const newer = release('v2');

const running = (current: ReturnType<typeof release> | undefined, upgradesHeld = false) => ({ current, upgradesHeld });

it('upgrades only to a version newer than the one the store runs', () => {
  assert.equal(upgradeBlockReason(running(older), newer), null);
  assert.equal(upgradeBlockReason(running(newer), newer), '门店已是该版本');
  assert.equal(upgradeBlockReason(running(newer), older), '门店的版本比它新，不能升级到旧版本');
  assert.equal(upgradeBlockReason(running(undefined), newer), null);
  assert.equal(upgradeBlockReason(running(older), release('v3', withdrawn)), '该版本已停用');
});

it('counts a store as done at the target version or a newer one', () => {
  assert.equal(hasReachedRelease(newer, newer), true);
  assert.equal(hasReachedRelease(newer, older), true);
  assert.equal(hasReachedRelease(older, newer), false);
  assert.equal(hasReachedRelease(undefined, newer), false);
});

it('sends nothing to a store on hold', () => {
  assert.equal(upgradeBlockReason(running(older, true), newer), '门店回滚后已暂停升级，先恢复升级');
});

it('goes back only to a version the store offers and Ops may still send', () => {
  const store = (previousReleaseId: string | null, rollbackBlock: string | null = null) => ({ previousReleaseId, rollbackBlock });
  assert.equal(rollbackBlockReason(store('v1'), older), null);
  assert.equal(rollbackBlockReason(store('v1'), release('v1', withdrawn)), '该版本已停用');
  assert.equal(rollbackBlockReason(store('v1'), undefined), '上一版没有登记');
  assert.match(rollbackBlockReason(store(null, 'new_migrations'), undefined) ?? '', /不兼容/);
  assert.match(rollbackBlockReason(store(null, 'from_a_newer_agent'), undefined) ?? '', /暂时不能回滚/);
  assert.match(rollbackBlockReason(store(null), undefined) ?? '', /还没上报/);
});
