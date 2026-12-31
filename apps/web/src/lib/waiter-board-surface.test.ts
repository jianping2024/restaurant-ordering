import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  initialWaiterBoardSurface,
  surfaceAfterRefreshFailure,
  surfaceAfterRefreshSuccess,
  surfaceForRefreshStart,
} from './waiter-board-surface';

describe('waiter-board-surface', () => {
  it('seeds ready only when floor static is present', () => {
    assert.deepEqual(initialWaiterBoardSurface(true), { phase: 'ready', staleReason: null });
    assert.deepEqual(initialWaiterBoardSurface(false), { phase: 'loading' });
  });

  it('retry from failed enters loading; ready stays ready', () => {
    assert.deepEqual(surfaceForRefreshStart({ phase: 'failed', reason: 'network' }), {
      phase: 'loading',
    });
    assert.deepEqual(surfaceForRefreshStart({ phase: 'ready', staleReason: 'network' }), {
      phase: 'ready',
      staleReason: 'network',
    });
    assert.deepEqual(surfaceForRefreshStart({ phase: 'loading' }), { phase: 'loading' });
  });

  it('full success promotes to ready; any success clears staleReason on ready', () => {
    assert.deepEqual(surfaceAfterRefreshSuccess('full', { phase: 'loading' }), {
      phase: 'ready',
      staleReason: null,
    });
    assert.deepEqual(surfaceAfterRefreshSuccess('full', { phase: 'failed', reason: 'network' }), {
      phase: 'ready',
      staleReason: null,
    });
    assert.deepEqual(surfaceAfterRefreshSuccess('live', { phase: 'loading' }), {
      phase: 'loading',
    });
    assert.deepEqual(
      surfaceAfterRefreshSuccess('live', { phase: 'ready', staleReason: 'network' }),
      { phase: 'ready', staleReason: null },
    );
  });

  it('keeps ready with staleReason on refresh failure; cold path records failure reason', () => {
    assert.deepEqual(
      surfaceAfterRefreshFailure({ phase: 'ready', staleReason: null }, 'network'),
      { phase: 'ready', staleReason: 'network' },
    );
    assert.deepEqual(
      surfaceAfterRefreshFailure({ phase: 'ready', staleReason: null }, 'failed'),
      { phase: 'ready', staleReason: 'failed' },
    );
    assert.deepEqual(surfaceAfterRefreshFailure({ phase: 'loading' }, 'network'), {
      phase: 'failed',
      reason: 'network',
    });
    assert.deepEqual(
      surfaceAfterRefreshFailure({ phase: 'failed', reason: 'network' }, 'failed'),
      { phase: 'failed', reason: 'failed' },
    );
    assert.equal(surfaceAfterRefreshFailure({ phase: 'loading' }, 'unauthorized'), 'auth-exit');
  });
});
