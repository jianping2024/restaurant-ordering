import { sumBillableSessionTotal } from '@/lib/billable-session-lines';
import { billCouponTotal } from '@/lib/coupons/bill-coupons';
import {
  checkoutPayableAmount,
  resolveCheckoutDiscountMoneyView,
} from '@/lib/checkout-split-math';
import {
  outstandingAmount,
  totalCollectedAmount,
  totalCouponAmount,
  totalSettledAmount,
  hasConfirmedPerson,
  type SessionCollectedPayment,
} from '@/lib/checkout-session-payments';
import type { BillSplit, Order, SplitMode } from '@/types';

export type CheckoutSettlementSummary = {
  consumption: number;
  payable: number;
  discountRate: number;
  /** Euro amount removed by discount (0 when rate is 0). */
  discountSaved: number;
  /** Euro amount covered by coupons, selected or already redeemed. */
  couponSaved: number;
  collected: number;
  pending: number;
};

/**
 * Sole summary「待收」:应收（折扣、优惠券之后）− 已收台账. Person collect uses obligation − prior only.
 * Pass `split_mode` other than whole-table and the selected coupons no longer count.
 */
export function buildCheckoutSettlementSummary(
  request: BillSplit,
  discountRate: number,
  collectedPayments: SessionCollectedPayment[],
): CheckoutSettlementSummary {
  const consumption = Number(request.total_amount);
  const discount = resolveCheckoutDiscountMoneyView(consumption, discountRate);
  const couponSaved = outstandingAmount(
    billCouponTotal(request.coupons) + totalCouponAmount(collectedPayments),
    0,
  );
  const payable = outstandingAmount(checkoutPayableAmount(request, discountRate), couponSaved);
  const collected = totalCollectedAmount(collectedPayments);
  return {
    consumption,
    payable,
    discountRate: discount.rate,
    discountSaved: discount.savedAmount,
    couponSaved,
    collected,
    pending: outstandingAmount(payable, collected),
  };
}

/**
 * Uncollected (尚欠) for one live open|billing session — sole dashboard「未收」basis.
 * Active `requested` bill_split → same pending as checkout queue
 * (`buildCheckoutSettlementSummary.pending`); else billable − ledger collected.
 */
export function liveSessionUncollectedAmount(params: {
  orders: Order[];
  billSplit: BillSplit | null | undefined;
  collectedPayments: SessionCollectedPayment[];
}): number {
  const { orders, billSplit, collectedPayments } = params;
  if (billSplit?.status === 'requested') {
    return buildCheckoutSettlementSummary(
      billSplit,
      billSplit.discount_rate ?? 0,
      collectedPayments,
    ).pending;
  }
  return outstandingAmount(
    sumBillableSessionTotal(orders),
    totalSettledAmount(collectedPayments),
  );
}

/**
 * Sole guest/staff-assisted bill-card rows under 合计 when something was collected or coupons are on
 * the bill. Null otherwise (UI keeps a single 合计 row).
 * Pending = {@link liveSessionUncollectedAmount}; payable only when a discount or coupon lowers it.
 */
export function resolveGuestBillCollectionFooter(params: {
  orders: Order[];
  billSplit: BillSplit | null | undefined;
  collectedPayments: SessionCollectedPayment[];
}): {
  collected: number;
  pending: number;
  payable: number | null;
  discountRate: number;
  discountSaved: number;
  couponSaved: number;
} | null {
  const collected = totalCollectedAmount(params.collectedPayments);
  const split = params.billSplit;
  const hasCoupons = billCouponTotal(split?.coupons) > 0;
  if (collected <= 0 && !hasCoupons) return null;
  const pending = liveSessionUncollectedAmount(params);
  if (split?.status === 'requested' && ((split.discount_rate ?? 0) > 0 || hasCoupons)) {
    const summary = buildCheckoutSettlementSummary(
      split,
      split.discount_rate ?? 0,
      params.collectedPayments,
    );
    return {
      collected,
      pending,
      payable: summary.payable,
      discountRate: summary.discountRate,
      discountSaved: summary.discountSaved,
      couponSaved: summary.couponSaved,
    };
  }
  return {
    collected,
    pending,
    payable: null,
    discountRate: 0,
    discountSaved: 0,
    couponSaved: 0,
  };
}

/**
 * Sole checkout-queue collection progress label: bill「已收 / 应收」from the same
 * summary as SettlementBar. Never person-count N/N (that lied when the by-item pool
 * was still open). Null until something is collected.
 */
export function formatCheckoutBillCollectionProgressLabel(
  summary: Pick<CheckoutSettlementSummary, 'collected' | 'payable'>,
  template: string,
): string | null {
  if (summary.collected <= 0) return null;
  return template
    .replace('{collected}', summary.collected.toFixed(2))
    .replace('{payable}', summary.payable.toFixed(2));
}

export function hasCheckoutCollections(
  request: BillSplit,
  collectedPayments: SessionCollectedPayment[],
): boolean {
  if (collectedPayments.length > 0) return true;
  return hasConfirmedPerson(request);
}

export function checkoutSplitModeLabel(
  splitMode: SplitMode | string | null | undefined,
  labels: { even: string; byItem: string; wholeTable: string },
): string {
  if (splitMode === 'whole_table') return labels.wholeTable;
  if (splitMode === 'by_item') return labels.byItem;
  if (splitMode === 'even') return labels.even;
  return labels.wholeTable;
}

export function formatCheckoutWaitDuration(
  createdAt: string,
  labels: { durationJustNow: string; durationMinutes: string },
): string {
  const ms = Date.now() - new Date(createdAt).getTime();
  const mins = Math.floor(ms / 60_000);
  if (mins < 1) return labels.durationJustNow;
  return labels.durationMinutes.replace('{n}', String(mins));
}

export function groupCollectedPaymentsBySession(
  rows: Array<SessionCollectedPayment & { session_id: string }>,
): Map<string, SessionCollectedPayment[]> {
  const map = new Map<string, SessionCollectedPayment[]>();
  for (const { session_id, ...payment } of rows) {
    const list = map.get(session_id) ?? [];
    list.push(payment);
    map.set(session_id, list);
  }
  return map;
}
