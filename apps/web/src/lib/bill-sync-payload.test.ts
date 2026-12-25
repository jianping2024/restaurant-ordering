import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatBillSyncVatRate } from './bill-sync-payload';

describe('formatBillSyncVatRate', () => {
  it('formats percent points with two decimals', () => {
    assert.equal(formatBillSyncVatRate(13), '13.00');
    assert.equal(formatBillSyncVatRate(23), '23.00');
  });
});
