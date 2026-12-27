import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fleetTaskDuration, type FleetTaskTimes } from './fleet-task-duration';

const at = (sec: number) => new Date(Date.UTC(2026, 11, 27, 22, 0, sec)).toISOString();
const task = (over: Partial<FleetTaskTimes>): FleetTaskTimes => ({
  kind: 'upgrade',
  status: 'committed',
  createdAt: at(0),
  claimedAt: at(20),
  stagedAt: at(80),
  applyingAt: at(200),
  updatedAt: at(218),
  ...over,
});
const now = Date.parse(at(50));

test('finished: from click to result, whatever the time is now', () => {
  assert.deepEqual(fleetTaskDuration(task({}), now), {
    totalSeconds: 218,
    steps: [
      { label: '等领取', seconds: 20 },
      { label: '下载', seconds: 60 },
      { label: '等切换', seconds: 120 },
      { label: '切换', seconds: 18 },
    ],
  });
});

test('running: the last step grows with the clock', () => {
  const running = task({ status: 'downloading', stagedAt: null, applyingAt: null, updatedAt: at(20) });
  assert.deepEqual(fleetTaskDuration(running, now), {
    totalSeconds: 50,
    steps: [
      { label: '等领取', seconds: 20 },
      { label: '下载', seconds: 30 },
    ],
  });
});

test('rollback has no download', () => {
  const rollback = task({ kind: 'rollback', claimedAt: null, stagedAt: null });
  assert.deepEqual(fleetTaskDuration(rollback, now)?.steps, [
    { label: '等切换', seconds: 200 },
    { label: '切换', seconds: 18 },
  ]);
});

test('older task without recorded steps: total only', () => {
  const old = task({ claimedAt: null, stagedAt: null, applyingAt: null });
  assert.deepEqual(fleetTaskDuration(old, now), { totalSeconds: 218, steps: [] });
});

test('nothing to time', () => {
  assert.equal(fleetTaskDuration(null, now), null);
  assert.equal(fleetTaskDuration(task({ status: 'cancelled' }), now), null);
});

test('a clock behind the server never shows negative time', () => {
  const queued = task({ status: 'queued', claimedAt: null, stagedAt: null, applyingAt: null });
  assert.equal(fleetTaskDuration(queued, Date.parse(at(0)) - 5000)?.totalSeconds, 0);
});
