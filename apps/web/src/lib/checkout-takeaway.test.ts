import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { sumBillableSessionTotal } from './billable-session-lines';
import { checkoutLinesFromOrders } from './checkout-session-lines';
import {
  TAKEAWAY_LINE_NAME,
  buildTakeawayChargeItem,
  parseTakeawayAmount,
  parseTakeawayLines,
  parseTakeawayQty,
  parseTakeawayVatRatePatch,
  resolveTakeawayVatRate,
  voidTakeawayChargeInOrders,
} from './checkout-takeaway';
import { countSubmittedDishPortions } from './order-list-display';
import { distinctMenuItemIdsFromOrders } from './menu-item-code';
import { applyOrderItemDecrement } from './order-item-void/decrement-order-item';
import { isMenuCatalogItem, kitchenRelevantItems } from './order-items';
import { buildReceiptLinesFromOrders } from './order-receipt-enqueue';
import { deriveOrderStatusFromItems } from './order-status';
import { vatPercentForOrderItem } from './order-line-vat';
import type { Order, OrderItem } from '@/types';

const MENU_ID = '47cd765c-1443-454a-bd75-e73638c310f5';

function takeaway(amount: number, lineId: string, qty = 1): OrderItem {
  return buildTakeawayChargeItem({
    lineId,
    amount,
    qty,
    batchId: 'b1',
    addedAt: '2026-10-23T17:00:00.000Z',
  });
}

function orderWith(items: OrderItem[]): Order {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    restaurant_id: 'rest-1',
    table_id: 'table-1',
    display_name: 'A-01',
    session_id: 'sess-1',
    status: 'done',
    total_amount: 0,
    created_at: '2026-10-23T16:00:00.000Z',
    updated_at: '2026-10-23T16:00:00.000Z',
    items,
  };
}

const beer: OrderItem = {
  id: MENU_ID,
  name: 'Beer',
  name_pt: 'Cerveja',
  qty: 2,
  price: 2.25,
  emoji: '🍺',
  item_code: '006',
  item_status: 'done',
};

describe('parseTakeawayAmount', () => {
  const cases: Array<[unknown, number | null]> = [
    [5, 5],
    ['3.5', 3.5],
    [0.1, 0.1],
    [12.34, 12.34],
    [0, null],
    [-1, null],
    [1.234, null],
    [1000.01, null],
    ['abc', null],
    [null, null],
  ];
  for (const [raw, want] of cases) {
    it(`${JSON.stringify(raw)} → ${want}`, () => {
      assert.equal(parseTakeawayAmount(raw), want);
    });
  }
});

describe('parseTakeawayQty', () => {
  it('accepts 1..99 integers only', () => {
    assert.equal(parseTakeawayQty(1), 1);
    assert.equal(parseTakeawayQty(99), 99);
    assert.equal(parseTakeawayQty(0), null);
    assert.equal(parseTakeawayQty(1.5), null);
    assert.equal(parseTakeawayQty(100), null);
  });
});

describe('parseTakeawayLines', () => {
  it('sole POST shape lines[{amount,qty}]', () => {
    assert.deepEqual(parseTakeawayLines({ lines: [{ amount: 1.5, qty: 2 }] }), [
      { amount: 1.5, qty: 2 },
    ]);
    assert.equal(parseTakeawayLines({ amounts: [1.5] }), null);
    assert.equal(parseTakeawayLines({ lines: [{ amount: 1.5, qty: 0 }] }), null);
  });
});

describe('takeaway VAT setting', () => {
  it('resolve falls back to 13 and rounds', () => {
    assert.equal(resolveTakeawayVatRate(undefined), 13);
    assert.equal(resolveTakeawayVatRate('23'), 23);
    assert.equal(resolveTakeawayVatRate(101), 13);
  });
  it('patch: undefined when absent, null when invalid', () => {
    assert.equal(parseTakeawayVatRatePatch({}), undefined);
    assert.equal(parseTakeawayVatRatePatch({ takeawayVatRate: 6 }), 6);
    assert.equal(parseTakeawayVatRatePatch({ takeawayVatRate: 6.5 }), null);
    assert.equal(parseTakeawayVatRatePatch({ takeawayVatRate: -1 }), null);
  });
});

describe('takeaway line classification', () => {
  const line = takeaway(5, 'l1');

  it('fixed name, default qty 1, not a menu dish', () => {
    assert.equal(line.name_pt, TAKEAWAY_LINE_NAME);
    assert.equal(line.qty, 1);
    assert.equal(line.id, 'takeaway:l1');
    assert.equal(isMenuCatalogItem(line), false);
  });

  it('qty multiplies billable total', () => {
    const multi = takeaway(2.5, 'm1', 3);
    assert.equal(multi.qty, 3);
    assert.equal(sumBillableSessionTotal([orderWith([multi])]), 7.5);
    const screen = checkoutLinesFromOrders([orderWith([multi])], 'zh');
    assert.equal(screen[0]?.quantityLabel, '× 3');
    assert.equal(screen[0]?.lineTotal, 7.5);
  });

  it('receipt lines keep unit price and qty for take-away', () => {
    const lines = buildReceiptLinesFromOrders(
      [orderWith([takeaway(2.5, 'r1', 3)])],
      'pt',
      { byMenuId: {}, byBuffetId: {}, takeaway: 13 },
    );
    assert.ok(!('error' in lines));
    if ('error' in lines) return;
    assert.equal(lines.length, 1);
    assert.equal(lines[0]?.qty, 3);
    assert.equal(lines[0]?.unit_price, 2.5);
    assert.match(lines[0]!.display_name, /TAKE AWAY/);
  });

  it('never reaches kitchen or menu_items lookups', () => {
    const orders = [orderWith([beer, line])];
    assert.deepEqual(kitchenRelevantItems([beer, line]), [beer]);
    assert.deepEqual(distinctMenuItemIdsFromOrders(orders), [MENU_ID]);
    assert.equal(countSubmittedDishPortions(orders), 2);
  });

  it('order with only take-away lines is done (nothing to cook)', () => {
    assert.equal(deriveOrderStatusFromItems([line]), 'done');
  });

  it('is billed and removable at checkout', () => {
    const orders = [orderWith([beer, line, takeaway(3.5, 'l2')])];
    assert.equal(sumBillableSessionTotal(orders), 4.5 + 5 + 3.5);
    const rows = checkoutLinesFromOrders(orders, 'zh');
    const ids = rows.map((r) => r.chargeLineId).filter(Boolean);
    assert.deepEqual(ids, ['takeaway:l1', 'takeaway:l2']);

    const removed = applyOrderItemDecrement(orders[0]!.items, 1, 'done');
    assert.equal(removed.ok, true);
    if (!removed.ok) return;
    assert.equal(removed.outcome, 'voided');
    assert.equal(sumBillableSessionTotal([orderWith(removed.nextItems)]), 4.5 + 3.5);
  });

  it('trash voids multi-qty take-away in one step', () => {
    const multi = takeaway(2, 'mq', 4);
    const removed = applyOrderItemDecrement([multi], 0, 'done');
    assert.equal(removed.ok, true);
    if (!removed.ok) return;
    assert.equal(removed.outcome, 'voided');
    assert.equal(sumBillableSessionTotal([orderWith(removed.nextItems)]), 0);
  });

  it('voidTakeawayChargeInOrders drops the line from billable display', () => {
    const orders = [orderWith([beer, takeaway(33, 'opt'), takeaway(55, 'keep')])];
    const next = voidTakeawayChargeInOrders(orders, 'takeaway:opt');
    assert.ok(next);
    assert.equal(sumBillableSessionTotal(next!), 4.5 + 55);
    const ids = checkoutLinesFromOrders(next!, 'zh')
      .map((r) => r.chargeLineId)
      .filter(Boolean);
    assert.deepEqual(ids, ['takeaway:keep']);
    assert.equal(voidTakeawayChargeInOrders(orders, 'takeaway:missing'), null);
  });

  it('VAT comes from the restaurant take-away rate', () => {
    assert.equal(vatPercentForOrderItem(line, { byMenuId: {}, byBuffetId: {}, takeaway: 13 }), 13);
    assert.equal(vatPercentForOrderItem(line, { byMenuId: {}, byBuffetId: {}, takeaway: null }), null);
  });
});
