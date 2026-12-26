import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  abnormalChangeText,
  decodeChainCursor,
  encodeChainCursor,
  storeWallTime,
} from '@/lib/chain/chain-partner-ledger';
import { sumChainLedgerTotals } from '@/lib/chain/chain-ledger';

const STORE = '00000000-0000-4000-8000-000000000001';

describe('chain partner ledger', () => {
  it('shows the store clock, also just after midnight', () => {
    assert.equal(storeWallTime('2026-12-22T00:58:59.156542+00:00', 'Europe/Lisbon'), '2026-12-22 00:58');
    assert.equal(storeWallTime('2026-12-22T00:58:59.156542+00:00', 'Atlantic/Azores'), '2026-12-21 23:58');
  });

  it('says what changed for every abnormal type', () => {
    const text = (
      type: Parameters<typeof abnormalChangeText>[0]['type'],
      before_data: Record<string, unknown>,
      after_data: Record<string, unknown>,
    ) => abnormalChangeText({ type, before_data, after_data });
    assert.equal(
      text('DISCOUNT_APPLIED', { originalTotal: 30 }, { discountAmount: 3, finalTotal: 27 }),
      '€30.00 → €27.00，优惠 €3.00',
    );
    assert.equal(
      text('ITEM_DELETED', { itemName: '虾', qty: 2, lineAmount: 10 }, { itemStatus: 'voided' }),
      '虾 × 2，€10.00',
    );
    assert.equal(text('ITEM_DELETED', { itemName: '虾', qty: 3 }, { qty: 2, qtyRemoved: 1 }), '虾 · 3→2');
    assert.equal(text('ITEM_DELETED', {}, {}), '—');
    assert.match(text('UNPAID_TABLE_CLOSED', { gap: 4.5 }, {}), /4\.50/);
    assert.match(
      text('GUEST_COUNT_REDUCED', { adultCount: 4, childCount: 1 }, { adultCount: 3, childCount: 1 }),
      /4→3/,
    );
  });

  it('cursor keeps microseconds and rejects anything else', () => {
    const cursor = { at: '2026-12-22T00:58:59.156542+00:00', storeId: STORE, id: STORE };
    assert.deepEqual(decodeChainCursor(encodeChainCursor(cursor)), cursor);
    for (const bad of ['', 'abc', encodeChainCursor({ ...cursor, id: 'x' }), encodeChainCursor({ ...cursor, at: 'now' })]) {
      assert.equal(decodeChainCursor(bad), null);
    }
  });

  it('adds totals without float drift', () => {
    const row = { storeId: STORE, bills: 1, abnormal: 2, high: 1, pending: 1, amountImpact: 0.1 };
    assert.deepEqual(sumChainLedgerTotals([row, { ...row, amountImpact: 0.2 }]), {
      bills: 2,
      abnormal: 4,
      high: 2,
      pending: 2,
      amountImpact: 0.3,
    });
  });
});
