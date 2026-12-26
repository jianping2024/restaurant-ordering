import assert from 'node:assert/strict';
import { it } from 'node:test';
import { newestDispatchableReleaseId, resolveTargetReleaseId } from './fleet-release-target.ts';

const release = (releaseId: string, over: { signed?: boolean; withdrawnAt?: string } = {}) => ({
  releaseId,
  signed: true,
  withdrawnAt: null,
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
