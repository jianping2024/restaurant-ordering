import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { BillSplit } from '@/types';
import {
  buildCheckoutSettlementSummary,
  formatCheckoutBillCollectionProgressLabel,
  checkoutSplitModeLabel,
  groupCollectedPaymentsBySession,
  hasCheckoutCollections,
  liveSessionUncollectedAmount,
  resolveGuestBillCollectionFooter,
} from './checkout-settlement';

function billSplit(overrides: Partial<BillSplit> = {}): BillSplit {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    restaurant_id: '11111111-1111-4111-8111-111111111111',
    order_ids: [],
    split_mode: 'even',
    persons: [],
    result: [
      { name: 'John', amount: 30 },
      { name: 'Mary', amount: 30 },
    ],
    total_amount: 60,
    status: 'requested',
    created_at: '2026-05-29T00:00:00.000Z',
    session_id: '44444444-4444-4444-8444-444444444444',
    table_id: '33333333-3333-4333-8333-333333333333',
    display_name: 'A-01',
    ...overrides,
  };
}

const modeLabels = {
  even: '均摊',
  byItem: '按菜',
  wholeTable: '整桌',
};

describe('buildCheckoutSettlementSummary', () => {
  it('pending is payable minus collected for multi-person splits', () => {
    const summary = buildCheckoutSettlementSummary(
      billSplit(),
      0,
      [{ id: '1', party_id: null, person_index: 0, person_name: 'John', amount: 30, gross_amount: 30, coupon_amount: 0, created_at: '', payment_method: null,
      payment_lines: null }],
    );
    assert.equal(summary.payable, 60);
    assert.equal(summary.collected, 30);
    assert.equal(summary.pending, 30);
  });

  it('includes unallocated by-item pool in pending (not only person outstanding)', () => {
    // Assigned rows sum to ~70; table total 83.20; collected 69.17 → pending 14.03
    // (person-outstanding-only would under-count the unassigned pool)
    const summary = buildCheckoutSettlementSummary(
      billSplit({
        split_mode: 'by_item',
        total_amount: 83.2,
        result: [
          { name: '客人 1', amount: 28.12, paid: true },
          { name: '客人 2', amount: 34.87, paid: true },
          { name: '客人 3', amount: 2.38, paid: true },
          { name: '客人 4', amount: 1.47, paid: true },
          { name: '客人 5', amount: 1.46, paid: true },
          { name: '客人 6', amount: 1.25, paid: true },
          { name: '客人 7', amount: 0 },
        ],
      }),
      0,
      [
        {
          id: '1',
          party_id: null,
          person_index: 0,
          person_name: '客人 1',
          amount: 69.17,
          gross_amount: 69.17, coupon_amount: 0,
          created_at: '',
          payment_method: 'CASH',
        },
      ],
    );
    assert.equal(summary.payable, 83.2);
    assert.equal(summary.collected, 69.17);
    assert.equal(summary.pending, 14.03);
  });
});

describe('liveSessionUncollectedAmount', () => {
  it('uses checkout pending when requested split exists', () => {
    const amount = liveSessionUncollectedAmount({
      orders: [],
      billSplit: billSplit({ discount_rate: 10 }),
      collectedPayments: [
        { id: '1', party_id: null, person_index: 0, person_name: 'John', amount: 27, gross_amount: 27, coupon_amount: 0, created_at: '', payment_method: null,
      payment_lines: null },
      ],
    });
    // payable 54 after 10% off; John paid 27 → Mary still 27
    assert.equal(amount, 27);
  });

  it('falls back to billable minus collected without requested split', () => {
    const amount = liveSessionUncollectedAmount({
      orders: [
        {
          id: 'o1',
          restaurant_id: 'r1',
          table_id: 't1',
          display_name: '1',
          status: 'pending',
          items: [
            {
              id: 'd1',
              name: 'Cola',
              name_pt: 'Cola',
              qty: 2,
              price: 5,
              emoji: '🥤',
            },
          ],
          total_amount: 99,
          created_at: '',
          updated_at: '',
        },
      ],
      billSplit: null,
      collectedPayments: [
        { id: '1', party_id: null, person_index: null, person_name: '', amount: 3, gross_amount: 3, coupon_amount: 0, created_at: '', payment_method: null,
      payment_lines: null },
      ],
    });
    assert.equal(amount, 7);
  });
});

describe('resolveGuestBillCollectionFooter', () => {
  it('is null when nothing collected', () => {
    assert.equal(
      resolveGuestBillCollectionFooter({
        orders: [],
        billSplit: billSplit(),
        collectedPayments: [],
      }),
      null,
    );
  });

  it('exposes collected + pending without payable when no discount', () => {
    const footer = resolveGuestBillCollectionFooter({
      orders: [],
      billSplit: billSplit(),
      collectedPayments: [
        {
          id: '1',
          party_id: null,
          person_index: 0,
          person_name: 'John',
          amount: 30,
          gross_amount: 30, coupon_amount: 0,
          created_at: '',
          payment_method: null,
          payment_lines: null,
        },
      ],
    });
    assert.deepEqual(footer, {
      collected: 30,
      pending: 30,
      payable: null,
      discountRate: 0,
      discountSaved: 0,
      couponSaved: 0,
    });
  });

  it('includes payable when requested split has discount', () => {
    const footer = resolveGuestBillCollectionFooter({
      orders: [],
      billSplit: billSplit({ discount_rate: 10 }),
      collectedPayments: [
        {
          id: '1',
          party_id: null,
          person_index: 0,
          person_name: 'John',
          amount: 27,
          gross_amount: 27, coupon_amount: 0,
          created_at: '',
          payment_method: null,
          payment_lines: null,
        },
      ],
    });
    assert.equal(footer?.collected, 27);
    assert.equal(footer?.pending, 27);
    assert.equal(footer?.payable, 54);
    assert.equal(footer?.discountRate, 10);
    assert.equal(footer?.discountSaved, 6);
  });
});

describe('formatCheckoutBillCollectionProgressLabel', () => {
  it('is null until something is collected', () => {
    assert.equal(
      formatCheckoutBillCollectionProgressLabel(
        { collected: 0, payable: 93.65 },
        '已收 €{collected} / €{payable}',
      ),
      null,
    );
  });

  it('uses bill collected/payable (not person-count) when pool still open', () => {
    // A-01 shape: all result rows settled, €15 unallocated → money badge, never 16/16
    const label = formatCheckoutBillCollectionProgressLabel(
      { collected: 78.65, payable: 93.65 },
      '已收 €{collected} / €{payable}',
    );
    assert.equal(label, '已收 €78.65 / €93.65');
  });
});

describe('hasCheckoutCollections', () => {
  it('is true when ledger or a positive paid obligation exists', () => {
    assert.equal(hasCheckoutCollections(billSplit(), []), false);
    assert.equal(
      hasCheckoutCollections(
        billSplit({
          result: [
            { name: 'Pessoa 1', amount: 0, paid: true },
            { name: 'Pessoa 2', amount: 14.95, paid: false },
          ],
        }),
        [],
      ),
      false,
    );
    assert.equal(
      hasCheckoutCollections(
        billSplit({ result: [{ name: 'John', amount: 30, paid: true }] }),
        [],
      ),
      true,
    );
  });
});

describe('checkoutSplitModeLabel', () => {
  it('maps split modes', () => {
    assert.equal(checkoutSplitModeLabel('whole_table', modeLabels), '整桌');
    assert.equal(checkoutSplitModeLabel('by_item', modeLabels), '按菜');
    assert.equal(checkoutSplitModeLabel(null, modeLabels), '整桌');
  });
});

describe('groupCollectedPaymentsBySession', () => {
  it('groups rows by session_id and keeps payment_method', () => {
    const map = groupCollectedPaymentsBySession([
      {
        id: '1',
        session_id: 's1',
        person_index: 0,
        person_name: 'John',
        amount: 10,
        gross_amount: 10, coupon_amount: 0,
        created_at: '',
        payment_method: 'CASH',
      },
      {
        id: '2',
        session_id: 's2',
        person_index: 1,
        person_name: 'Mary',
        amount: 5,
        gross_amount: 5, coupon_amount: 0,
        created_at: '',
        payment_method: 'MULTIBANCO',
      },
    ]);
    assert.equal(map.get('s1')?.length, 1);
    assert.equal(map.get('s2')?.[0]?.amount, 5);
    assert.equal(map.get('s1')?.[0]?.payment_method, 'CASH');
    assert.equal(map.get('s2')?.[0]?.payment_method, 'MULTIBANCO');
  });
});

describe('coupons in the settlement', () => {
  const coupon = { coupon_id: 'c', customer_id: null, customer_name: null, reward_type: 'cash', amount: 5, reward_payload: {}, discount_eur: 5 } as const;
  const whole = (extra: Partial<BillSplit>) =>
    billSplit({ split_mode: 'whole_table', total_amount: 40, result: [{ name: '__whole_table__', amount: 40 }], ...extra });
  const paid = {
    id: '1', party_id: null, person_index: 0, person_name: '', amount: 35, gross_amount: 40, coupon_amount: 5,
    created_at: '', payment_method: null, payment_lines: null, invoice_ticket_id: null,
  };

  it('€40 with a selected €5 coupon: €35 to pay; paid: nothing left, €35 received', () => {
    const before = buildCheckoutSettlementSummary(whole({ coupons: [{ ...coupon }] }), 0, []);
    assert.deepEqual([before.consumption, before.couponSaved, before.payable, before.pending], [40, 5, 35, 35]);
    const after = buildCheckoutSettlementSummary(whole({}), 0, [paid]);
    assert.deepEqual([after.couponSaved, after.payable, after.collected, after.pending], [5, 35, 35, 0]);
  });

  it('guest bill shows the coupon and what is left to pay before anything is collected', () => {
    const footer = resolveGuestBillCollectionFooter({
      orders: [], billSplit: whole({ coupons: [{ ...coupon }] }), collectedPayments: [],
    });
    assert.deepEqual([footer?.couponSaved, footer?.payable, footer?.pending, footer?.collected], [5, 35, 35, 0]);
    assert.equal(resolveGuestBillCollectionFooter({ orders: [], billSplit: whole({}), collectedPayments: [] }), null);
  });
});
