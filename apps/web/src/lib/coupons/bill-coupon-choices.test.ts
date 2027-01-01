import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { couponChoices } from './bill-coupon-choices';
import type { CouponBillLine } from './bill-coupons';
import type { CouponReward, CouponTableLimits, GuestCoupon } from './coupon-rules';

const line = (menuItemId: string, units: number, unitCents: number): CouponBillLine => ({
  lineKey: menuItemId, menuItemId, units, unitCents, cents: units * unitCents,
});
const own = (id: string, reward: CouponReward): GuestCoupon => ({
  ...reward, id, campaign_name: null, dish_missing: false, valid_until: '2027-12-31', state: 'usable',
});
const five = own('five', { reward_type: 'cash', amount: 5, reward_payload: {} });
const ten = own('ten', { reward_type: 'cash', amount: 10, reward_payload: { min_spend_eur: 50 } });
const coke = own('coke', { reward_type: 'menu_item', amount: null, reward_payload: { menu_item_id: 'coke', qty: 1 } });
const one: CouponTableLimits = {
  max_cash_coupons_per_table: 1, max_menu_item_coupons_per_table: 1, max_buffet_headcount_coupons_per_table: 1,
};
const bill = [line('coke', 1, 300), line('steak', 1, 3700)];
const choose = (selectedIds: string[], o: Partial<Parameters<typeof couponChoices>[0]> = {}) =>
  couponChoices({ lines: bill, limits: one, kept: [], coupons: [five, ten, coke], selectedIds, inUseIds: [], ...o })
    .map(({ coupon, state, discountEur }) => [coupon.id, state, discountEur]);

describe('couponChoices', () => {
  it('shows what each coupon would take off, and which cannot be used', () => {
    assert.deepEqual(choose([]), [['five', 'available', 5], ['ten', 'not_applicable', 0], ['coke', 'available', 3]]);
  });

  it('the limit is per kind and counts coupons of other members', () => {
    assert.deepEqual(choose(['five']), [['five', 'selected', 5], ['ten', 'limit', 0], ['coke', 'available', 3]]);
    assert.deepEqual(choose(['five', 'coke'], { kept: [five] }), [['five', 'limit', 0], ['ten', 'limit', 0], ['coke', 'selected', 3]]);
    assert.deepEqual(choose([], { limits: { ...one, max_cash_coupons_per_table: 0 } })[0], ['five', 'limit', 0]);
  });

  it('a picked coupon the bill no longer satisfies is not selected any more', () => {
    assert.deepEqual(choose(['coke'], { lines: [line('steak', 1, 3700)] })[2], ['coke', 'not_applicable', 0]);
  });

  it('a coupon waiting on another table cannot be picked', () => {
    assert.deepEqual(choose(['five'], { inUseIds: ['five'] })[0], ['five', 'in_use', 0]);
  });

  it('something always stays to pay', () => {
    assert.deepEqual(choose(['coke'], { lines: [line('coke', 1, 300), line('tea', 1, 400)] }), [
      ['five', 'not_applicable', 0], ['ten', 'not_applicable', 0], ['coke', 'selected', 3],
    ]);
  });
});
