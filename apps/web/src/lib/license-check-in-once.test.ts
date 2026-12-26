import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkInOnce } from './license-check-in-once';

describe('checkInOnce', () => {
  it('shares one check-in between simultaneous and following requests, per store', async () => {
    let calls = 0;
    let finish = () => {};
    const run = () => {
      calls += 1;
      return new Promise<void>((resolve) => (finish = resolve));
    };
    const first = checkInOnce('a', run, 1_000);
    const second = checkInOnce('a', run, 1_001);
    assert.equal(calls, 1);
    let secondDone = false;
    void second.then(() => (secondDone = true));
    await Promise.resolve();
    assert.equal(secondDone, false, 'a request waits for the answer it shares');
    finish();
    await Promise.all([first, second]);
    await checkInOnce('a', run, 30_999);
    assert.equal(calls, 1);

    void checkInOnce('b', run, 1_002);
    assert.equal(calls, 2);
    void checkInOnce('a', run, 31_000);
    assert.equal(calls, 3);
  });
});
