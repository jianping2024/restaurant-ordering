import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  hasReachedRelease,
  newestDispatchableReleaseId,
  resolveTargetReleaseId,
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

it('upgrades only to a version newer than the one the store runs', () => {
  assert.equal(upgradeBlockReason(older, newer), null);
  assert.equal(upgradeBlockReason(newer, newer), '门店已是该版本');
  assert.equal(upgradeBlockReason(newer, older), '门店的版本比它新，不能升级到旧版本');
  assert.equal(upgradeBlockReason(undefined, newer), null);
  assert.equal(upgradeBlockReason(older, release('v3', withdrawn)), '该版本已停用');
});

it('counts a store as done at the target version or a newer one', () => {
  assert.equal(hasReachedRelease(newer, newer), true);
  assert.equal(hasReachedRelease(newer, older), true);
  assert.equal(hasReachedRelease(older, newer), false);
  assert.equal(hasReachedRelease(undefined, newer), false);
});
