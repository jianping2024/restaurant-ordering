import { auditMoney } from '@/lib/audit/money';
import { coerceCartQty, lineTotal } from '@/lib/cart-totals';
import {
  isBuffetBaseItem,
  isKitchenRemakeItem,
  isMenuCatalogItem,
  isTakeawayChargeItem,
} from '@/lib/order-items';
import { normalizeOrderItemStatus } from '@/lib/order-status';
import {
  allocateSessionSushiLimitedLines,
  sushiLimitedLineKey,
} from '@/lib/sushi-buffet-limits';
import type { Order, OrderItem, OrderItemStatus } from '@/types';

export type DecrementOrderItemCode =
  | 'invalid_index'
  | 'not_decrementable'
  | 'buffet_line';

export type DecrementOrderItemOutcome = 'decremented' | 'voided';

export type DecrementOrderItemSuccess = {
  ok: true;
  nextItems: OrderItem[];
  outcome: DecrementOrderItemOutcome;
  itemIndex: number;
  before: OrderItem;
  after: OrderItem;
  statusBefore: OrderItemStatus;
};

export type DecrementOrderItemResult =
  | DecrementOrderItemSuccess
  | { ok: false; code: DecrementOrderItemCode };

export function canDecrementOrderItem(
  item: OrderItem,
  orderStatus: Order['status'],
): boolean {
  if (isBuffetBaseItem(item)) return false;
  const status = normalizeOrderItemStatus(item, orderStatus);
  // Take-away charge never goes through the kitchen — voidable until voided.
  if (isTakeawayChargeItem(item)) return status !== 'voided';
  return status === 'pending' || status === 'cooking';
}

/**
 * True when determining whether decrementing `item` reduces the bill requires inspecting
 * session-wide orders (sushi limited dish with €0 base price and positive over-limit price).
 */
export function needsSessionOrdersForChargedDishCheck(item: OrderItem): boolean {
  if (!isMenuCatalogItem(item) || isKitchenRemakeItem(item)) return false;
  if (auditMoney(lineTotal({ price: item.price, qty: 1 })) > 0) return false;
  return auditMoney(Number(item.over_limit_unit_price) || 0) > 0;
}

/**
 * Sole charged-dish predicate for staff decrement (UI confirm + backend abnormal audit):
 * returns the positive € unit amount that removing 1 unit reduces from the bill, or 0 for
 * free dishes and non-dish lines (buffet headcount, takeaway/packaging charges).
 */
export function chargedDishDecrementUnitAmount(
  item: OrderItem,
  sessionOrders?: Array<Pick<Order, 'id' | 'items' | 'status'>>,
): number {
  if (!isMenuCatalogItem(item) || isKitchenRemakeItem(item)) return 0;
  const directUnit = auditMoney(lineTotal({ price: item.price, qty: 1 }));
  if (directUnit > 0) return directUnit;
  if (!needsSessionOrdersForChargedDishCheck(item) || !sessionOrders?.length) return 0;
  const overLimitUnit = auditMoney(Number(item.over_limit_unit_price) || 0);
  const allocations = allocateSessionSushiLimitedLines(sessionOrders);
  let totalChargeable = 0;
  for (const order of sessionOrders) {
    const items = order.items || [];
    for (let i = 0; i < items.length; i += 1) {
      if (items[i]?.id !== item.id) continue;
      const alloc = allocations.get(sushiLimitedLineKey(order.id, i));
      if (alloc) totalChargeable += alloc.chargeableQty;
    }
  }
  return totalChargeable > 0 ? overLimitUnit : 0;
}

export function applyOrderItemDecrement(
  items: OrderItem[],
  itemIndex: number,
  orderStatus: Order['status'],
): DecrementOrderItemResult {
  if (itemIndex < 0 || itemIndex >= items.length) {
    return { ok: false, code: 'invalid_index' };
  }

  const before = items[itemIndex];
  if (isBuffetBaseItem(before)) {
    return { ok: false, code: 'buffet_line' };
  }

  const statusBefore = normalizeOrderItemStatus(before, orderStatus);
  if (!canDecrementOrderItem(before, orderStatus)) {
    return { ok: false, code: 'not_decrementable' };
  }

  const qty = coerceCartQty(before.qty);
  if (qty <= 0) {
    return { ok: false, code: 'not_decrementable' };
  }

  // Take-away trash removes the whole charge (qty is part of one cashier line, not peelable).
  if (!isTakeawayChargeItem(before) && qty > 1) {
    const after: OrderItem = { ...before, qty: qty - 1 };
    const nextItems = items.map((item, index) => (index === itemIndex ? after : item));
    return {
      ok: true,
      nextItems,
      outcome: 'decremented',
      itemIndex,
      before,
      after,
      statusBefore,
    };
  }

  const voidedAt = new Date().toISOString();
  const after: OrderItem = {
    ...before,
    // Keep original qty on the voided row for audit / receipt history.
    qty: isTakeawayChargeItem(before) ? qty : 1,
    item_status: 'voided',
    voided_at: voidedAt,
  };
  const nextItems = items.map((item, index) => (index === itemIndex ? after : item));

  return {
    ok: true,
    nextItems,
    outcome: 'voided',
    itemIndex,
    before,
    after,
    statusBefore,
  };
}
