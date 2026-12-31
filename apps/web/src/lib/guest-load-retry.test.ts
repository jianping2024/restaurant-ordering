import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { nextGuestLoadRetry } from './guest-load-retry';

const path = '/T/ABC123';

describe('nextGuestLoadRetry', () => {
  it('backs off, then leaves retrying to the guest', () => {
    let state = null;
    const delays = [];
    let now = 1_000_000;
    for (;;) {
      const next = nextGuestLoadRetry(state, path, now);
      if (!next) break;
      delays.push(next.delayMs);
      now += next.delayMs;
      state = { path, count: next.count, at: now };
    }
    assert.deepEqual(delays, [3_000, 6_000, 12_000]);
  });

  it('starts over for another page or a later incident', () => {
    const used = { path, count: 3, at: 1_000_000 };
    assert.equal(nextGuestLoadRetry(used, path, 1_001_000), null);
    assert.equal(nextGuestLoadRetry(used, '/store/menu', 1_001_000)?.count, 1);
    assert.equal(nextGuestLoadRetry(used, path, 1_061_000)?.count, 1);
  });
});
