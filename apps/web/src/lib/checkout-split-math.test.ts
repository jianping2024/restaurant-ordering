import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { BillSplit } from '@/types';
import {
  checkoutPayableAmount,
  clampCheckoutDiscountRate,
  discountedObligationAmount,
  formatCheckoutCollectDiscountDetail,
  formatCheckoutDiscountLabel,
  resolveCheckoutDiscountMoneyView,
  resolveCheckoutDiscountedShareDisplay,
} from './checkout-split-math';

const BILL_SPLIT_ID = '22222222-2222-4222-8222-222222222222';

function billSplit(overrides: Partial<BillSplit> = {}): BillSplit {
  return {
    id: BILL_SPLIT_ID,
    restaurant_id: '11111111-1111-4111-8111-111111111111',
    order_ids: [],
    split_mode: 'even',
    persons: [],
    result: [],
    total_amount: 0,
    status: 'requested',
    created_at: '2026-05-29T00:00:00.000Z',
    session_id: null,
    table_id: '33333333-3333-4333-8333-333333333333',
    display_name: 'A-01',
    ...overrides,
  };
}

describe('checkout-split-math', () => {
  it('checkoutPayableAmount applies discount to split total', () => {
    const split = billSplit({ total_amount: 100, result: [{ name: 'Total', amount: 100 }] });
    assert.equal(checkoutPayableAmount(split, 10), 90);
    assert.equal(checkoutPayableAmount(split, 0), 100);
  });

  it('clampCheckoutDiscountRate bounds rate', () => {
    assert.equal(clampCheckoutDiscountRate(-5), 0);
    assert.equal(clampCheckoutDiscountRate(150), 100);
  });

  it('discount rounding matches SQL checkout_round_discount_amount (cents-first)', () => {
    assert.equal(discountedObligationAmount(19.95, 10), 17.96);
    assert.equal(discountedObligationAmount(1.85, 10), 1.67);
    assert.equal(discountedObligationAmount(10.9, 10), 9.81);
    assert.equal(checkoutPayableAmount(billSplit({ total_amount: 21.8 }), 10), 19.62);
    // Half-cent cases a float factor misrounds (UAT 2026-11-09 S5b: table stuck at €0.01).
    assert.equal(checkoutPayableAmount(billSplit({ total_amount: 51.95 }), 30), 36.37);
    assert.equal(discountedObligationAmount(10.75, 6), 10.11);
    assert.equal(discountedObligationAmount(0.45, 30), 0.32);
  });

  it('discount rounding equals exact half-up cents for every integer rate', () => {
    for (let rate = 0; rate <= 100; rate += 1) {
      for (let cents = 0; cents <= 20000; cents += 1) {
        const exact = Math.floor((cents * (100 - rate) + 50) / 100) / 100;
        const got = discountedObligationAmount(cents / 100, rate);
        if (got !== exact) {
          assert.fail(`pre=${cents / 100} rate=${rate}: got ${got}, want ${exact}`);
        }
      }
    }
  });

  it('resolveCheckoutDiscountMoneyView is sole bar/person/collect money view', () => {
    const view = resolveCheckoutDiscountMoneyView(19.95, 10);
    assert.equal(view.payableAmount, 17.96);
    assert.equal(view.savedAmount, 1.99);
    assert.equal(view.active, true);
    assert.equal(resolveCheckoutDiscountMoneyView(19.95, 0).active, false);
    assert.equal(
      formatCheckoutDiscountLabel('折扣 {n}%  −€{amount}', view.rate, view.savedAmount),
      '折扣 10%  −€1.99',
    );
    assert.equal(
      formatCheckoutCollectDiscountDetail('折前 €{pre} · 折扣 {n}%', 19.95, 10),
      '折前 €19.95 · 折扣 10%',
    );
  });

  it('resolveCheckoutDiscountedShareDisplay prefers allocated payable', () => {
    const share = resolveCheckoutDiscountedShareDisplay(18, 10, 16.2);
    assert.equal(share.displayAmount, 16.2);
    assert.equal(share.showPreLine, true);
  });
});
