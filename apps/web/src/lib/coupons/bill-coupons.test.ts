import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { billCouponTotal, resolveCouponDiscounts, type CouponBillLine } from './bill-coupons';
import type { CouponReward } from './coupon-rules';

const line = (lineKey: string, units: number, unitCents: number, o: Partial<CouponBillLine> = {}): CouponBillLine => ({
  lineKey, menuItemId: lineKey, units, unitCents, cents: units * unitCents, ...o,
});
const cash = (amount: number, min?: number): CouponReward => ({
  reward_type: 'cash', amount, reward_payload: min ? { min_spend_eur: min } : {},
});
const dish = (menu_item_id: string, qty = 1): CouponReward => ({
  reward_type: 'menu_item', amount: null, reward_payload: { menu_item_id, qty },
});
const heads = (side: 'adult' | 'child', count = 1): CouponReward => ({
  reward_type: 'buffet_headcount', amount: null, reward_payload: { side, count },
});

describe('resolveCouponDiscounts', () => {
  it('cash is spread over the lines by price and adds up to the cent', () => {
    assert.deepEqual(resolveCouponDiscounts([line('a', 1, 3000), line('b', 1, 1000)], [cash(5)]), {
      couponCents: [500], lineCents: [375, 125],
    });
    const odd = resolveCouponDiscounts([line('a', 1, 333), line('b', 1, 333), line('c', 1, 334)], [cash(1)]);
    assert.equal(odd.lineCents.reduce((s, c) => s + c, 0), 100);
  });

  it('cash needs the minimum spend and must leave something to pay', () => {
    const bill = [line('a', 1, 2000)];
    const off = (reward: CouponReward) => resolveCouponDiscounts(bill, [reward]).couponCents[0];
    assert.deepEqual([off(cash(5, 20)), off(cash(5, 20.01)), off(cash(19.99)), off(cash(20)), off(cash(25))], [500, 0, 1999, 0, 0]);
  });

  it('a dish coupon takes whole portions of that dish, across lines of different price', () => {
    const bill = [
      line('coke::3', 1, 300, { menuItemId: 'coke' }),
      line('coke::2.5', 2, 250, { menuItemId: 'coke' }),
      line('steak', 1, 2000),
    ];
    assert.deepEqual(resolveCouponDiscounts(bill, [dish('coke', 2)]), { couponCents: [550], lineCents: [300, 250, 0] });
    assert.deepEqual(resolveCouponDiscounts(bill, [dish('coke', 4)]).couponCents, [0]);
    assert.deepEqual(resolveCouponDiscounts(bill, [dish('tea')]).couponCents, [0]);
  });

  it('two coupons never take the same portion, and half or free portions do not count', () => {
    const steak = line('steak', 1, 2000);
    assert.deepEqual(resolveCouponDiscounts([line('coke', 1, 300), steak], [dish('coke'), dish('coke')]).couponCents, [300, 0]);
    assert.deepEqual(resolveCouponDiscounts([line('coke', 0, 300, { cents: 150 }), steak], [dish('coke')]).couponCents, [0]);
    assert.deepEqual(resolveCouponDiscounts([line('coke', 1, 0), steak], [dish('coke')]).couponCents, [0]);
  });

  it('headcount coupons take the adult or the child price', () => {
    const bill = [
      line('b:adult', 2, 1590, { menuItemId: 'buffet', guestType: 'adult' }),
      line('b:child', 1, 890, { menuItemId: 'buffet', guestType: 'child' }),
    ];
    assert.deepEqual(resolveCouponDiscounts(bill, [heads('adult')]), { couponCents: [1590], lineCents: [1590, 0] });
    assert.deepEqual(resolveCouponDiscounts(bill, [heads('child')]).lineCents, [0, 890]);
    assert.deepEqual(resolveCouponDiscounts(bill, [heads('child', 2)]).couponCents, [0]);
    assert.deepEqual(resolveCouponDiscounts(bill, [dish('buffet')]).couponCents, [0]);
  });

  it('dish first, then cash on what is left; minimum spend looks at the bill before discounts', () => {
    const bill = [line('coke', 1, 300), line('steak', 1, 1700)];
    assert.deepEqual(resolveCouponDiscounts(bill, [cash(5, 20), dish('coke')]), { couponCents: [500, 300], lineCents: [300, 500] });
  });

  it('a coupon that would bring the bill to zero counts for nothing', () => {
    assert.deepEqual(resolveCouponDiscounts([line('coke', 1, 300)], [dish('coke')]).couponCents, [0]);
    assert.deepEqual(resolveCouponDiscounts([line('a', 1, 1000)], [cash(6), cash(4)]).couponCents, [600, 0]);
    assert.deepEqual(resolveCouponDiscounts([], [cash(1)]), { couponCents: [0], lineCents: [] });
  });
});

it('billCouponTotal adds in cents', () => {
  assert.equal(billCouponTotal([{ discount_eur: 0.1 }, { discount_eur: 0.2 }]), 0.3);
  assert.equal(billCouponTotal(undefined), 0);
});
