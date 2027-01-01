import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createEmptyBadgeArrivalState,
  evaluateBadgeChannelArrival,
} from './dashboard-queue-badges';

test('first load establishes baseline and never rings', () => {
  const state = createEmptyBadgeArrivalState();
  const res = evaluateBadgeChannelArrival(
    state,
    [{ id: 'a', createdAt: '2027-01-01T00:00:05.000Z' }],
    '2027-01-01T00:00:10.000Z',
  );
  assert.deepEqual(res, { hasNewArrival: false, listChanged: false });
});

test('one handled and one new with same count still rings and marks changed', () => {
  const state = createEmptyBadgeArrivalState();
  evaluateBadgeChannelArrival(
    state,
    [{ id: 'a', createdAt: '2027-01-01T00:00:05.000Z' }],
    '2027-01-01T00:00:10.000Z',
  );
  const res = evaluateBadgeChannelArrival(
    state,
    [{ id: 'b', createdAt: '2027-01-01T00:00:12.000Z' }],
    '2027-01-01T00:00:15.000Z',
  );
  assert.deepEqual(res, { hasNewArrival: true, listChanged: true });
});

test('same id and createdAt does not ring again or mark changed', () => {
  const state = createEmptyBadgeArrivalState();
  evaluateBadgeChannelArrival(
    state,
    [{ id: 'a', createdAt: '2027-01-01T00:00:05.000Z' }],
    '2027-01-01T00:00:10.000Z',
  );
  const res = evaluateBadgeChannelArrival(
    state,
    [{ id: 'a', createdAt: '2027-01-01T00:00:05.000Z' }],
    '2027-01-01T00:00:20.000Z',
  );
  assert.deepEqual(res, { hasNewArrival: false, listChanged: false });
});

test('reopened old item created before baseline does not ring even if unseen, but marks changed', () => {
  const state = createEmptyBadgeArrivalState();
  evaluateBadgeChannelArrival(state, [], '2027-01-01T00:00:10.000Z');
  const res = evaluateBadgeChannelArrival(
    state,
    [{ id: 'old-1', createdAt: '2026-12-31T23:59:00.000Z' }],
    '2027-01-01T00:00:20.000Z',
  );
  assert.deepEqual(res, { hasNewArrival: false, listChanged: true });
});

test('item disappearing and reappearing after seen does not ring again', () => {
  const state = createEmptyBadgeArrivalState();
  evaluateBadgeChannelArrival(state, [], '2027-01-01T00:00:10.000Z');
  assert.equal(
    evaluateBadgeChannelArrival(
      state,
      [{ id: 'new-1', createdAt: '2027-01-01T00:00:11.000Z' }],
      '2027-01-01T00:00:12.000Z',
    ).hasNewArrival,
    true,
  );
  assert.deepEqual(
    evaluateBadgeChannelArrival(state, [], '2027-01-01T00:00:15.000Z'),
    { hasNewArrival: false, listChanged: true },
  );
  assert.deepEqual(
    evaluateBadgeChannelArrival(
      state,
      [{ id: 'new-1', createdAt: '2027-01-01T00:00:11.000Z' }],
      '2027-01-01T00:00:20.000Z',
    ),
    { hasNewArrival: false, listChanged: true },
  );
});
