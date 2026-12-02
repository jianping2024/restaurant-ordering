import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  isKitchenPrepRequestTimeout,
  KITCHEN_PREP_REQUEST_TIMEOUT_MS,
  kitchenPrepRequestSignal,
} from './kitchen-prep-request';

describe('kitchenPrepRequestSignal', () => {
  it('exposes a positive sole timeout budget', () => {
    assert.equal(KITCHEN_PREP_REQUEST_TIMEOUT_MS, 20_000);
    const signal = kitchenPrepRequestSignal(5);
    assert.equal(signal.aborted, false);
  });

  it('classifies abort/timeout errors', async () => {
    const signal = kitchenPrepRequestSignal(1);
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(signal.aborted, true);
    assert.equal(isKitchenPrepRequestTimeout(new DOMException('Aborted', 'AbortError')), true);
    assert.equal(isKitchenPrepRequestTimeout(new DOMException('Timeout', 'TimeoutError')), true);
    assert.equal(isKitchenPrepRequestTimeout(new Error('other')), false);
  });
});
