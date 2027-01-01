import { auditMoney } from '@/lib/audit/money';
import { sessionRevenue } from '@/lib/analytics/qualifying';
import {
  buildCheckoutSettlementSummary,
  hasCheckoutCollections,
  type CheckoutSettlementSummary,
} from '@/lib/checkout-settlement';
import {
  clampCheckoutDiscountRate,
  checkoutPayableAmount,
} from '@/lib/checkout-split-math';
import {
  totalCollectedAmount,
  totalCouponAmount,
  type SessionCollectedPayment,
} from '@/lib/checkout-session-payments';
import type { OrderHistoryBillSplitSummary } from '@/lib/order-history-bill-splits';
import { countOrderListItems } from '@/lib/order-list-display';
import { sessionOrderLineConsumption } from '@/lib/order-history/session-order-consumption';
import { resolveSettledSessionPayable } from '@/lib/settled-session-payable';
import { isSettledCloseReason } from '@/lib/table-session/operational-close-reasons';
import type { Order } from '@/types';
import type {
  OrderHistoryCloseOutcome,
  OrderHistoryListAmountKind,
  OrderHistorySessionSettlement,
} from '@/lib/order-history/types';

const OPERATIONAL_SOURCE_SETTLEMENT: OrderHistorySessionSettlement = {
  outcome: 'closed_without_billing',
  summary: null,
  showFinancialDetails: false,
  collectedPayments: [],
  listAmount: null,
  listAmountKind: null,
  paidRevenue: null,
  canPrintBill: false,
};

/** Source-table operational closes (merged / transferred out). */
export function buildOperationalSourceSessionSettlement(): OrderHistorySessionSettlement {
  return OPERATIONAL_SOURCE_SETTLEMENT;
}

const MONEY_EPSILON = 0.004;

function asBillSplit(split: OrderHistoryBillSplitSummary) {
  return split as Parameters<typeof buildCheckoutSettlementSummary>[0];
}

function isNearZero(amount: number): boolean {
  return Math.abs(amount) < MONEY_EPSILON;
}

function hasCollectionActivity(
  split: OrderHistoryBillSplitSummary | undefined,
  collectedPayments: SessionCollectedPayment[],
): boolean {
  if (collectedPayments.length > 0) return true;
  if (!split) return false;
  return hasCheckoutCollections(asBillSplit(split), collectedPayments);
}

/**
 * One close-outcome resolver: paid ledger OR settled closed_reason → fully_paid.
 * Paths are disjoint in production; force/nightly without paid ledger stays unpaid / without-billing.
 */
export function resolveOrderHistoryCloseOutcome(
  split: OrderHistoryBillSplitSummary | undefined,
  collectedPayments: SessionCollectedPayment[],
  closedReason?: string | null,
): OrderHistoryCloseOutcome {
  if (split?.status === 'paid') return 'fully_paid';
  if (isSettledCloseReason(closedReason)) return 'fully_paid';

  if (hasCollectionActivity(split, collectedPayments)) {
    return 'partially_collected_closed';
  }

  if (split) return 'unpaid_closed';
  return 'closed_without_billing';
}

export function resolveOrderHistoryCanPrintBill(
  outcome: OrderHistoryCloseOutcome,
  orders: Order[],
): boolean {
  return outcome === 'fully_paid' && countOrderListItems(orders) > 0;
}

function payableFromSplitOrConsumption(
  split: OrderHistoryBillSplitSummary,
  consumption: number,
): number {
  const discountRate = split.discount_rate ?? 0;
  const fromRows = checkoutPayableAmount(asBillSplit(split), discountRate);
  if (!isNearZero(fromRows)) return fromRows;

  const factor = 1 - clampCheckoutDiscountRate(discountRate) / 100;
  return auditMoney(consumption * factor);
}

function reconcileHistorySettlementSummary(
  summary: CheckoutSettlementSummary,
  split: OrderHistoryBillSplitSummary | undefined,
  orders: Order[],
): CheckoutSettlementSummary {
  const orderConsumption = sessionOrderLineConsumption(orders);
  const consumption = !isNearZero(summary.consumption)
    ? summary.consumption
    : split && split.total_amount > 0
      ? split.total_amount
      : orderConsumption;

  const discountRate = split?.discount_rate ?? summary.discountRate ?? 0;
  const payable = !isNearZero(summary.payable)
    ? summary.payable
    : split
      ? payableFromSplitOrConsumption(split, consumption)
      : auditMoney(consumption);

  const pending = Math.max(0, Math.round((payable - summary.collected) * 100) / 100);
  const discountSaved =
    summary.discountSaved ??
    Math.max(0, Math.round((consumption - payable - summary.couponSaved) * 100) / 100);

  return {
    consumption,
    payable,
    discountRate,
    discountSaved,
    couponSaved: summary.couponSaved,
    collected: summary.collected,
    pending,
  };
}

/** 历史关台结账记录：应付只认 settled_payable_amount（或同算法 billable 回算）；不虚构已收。 */
function buildSettledPayableSummary(
  orders: Order[],
  settledPayableAmount?: number | null,
): CheckoutSettlementSummary {
  const payable = resolveSettledSessionPayable({ settledPayableAmount, orders });
  return {
    consumption: payable,
    payable,
    discountRate: 0,
    discountSaved: 0,
    couponSaved: 0,
    collected: 0,
    pending: 0,
  };
}

function buildLedgerSummary(
  split: OrderHistoryBillSplitSummary | undefined,
  collectedPayments: SessionCollectedPayment[],
  orders: Order[],
): CheckoutSettlementSummary | null {
  if (split) {
    const base = buildCheckoutSettlementSummary(
      asBillSplit(split),
      split.discount_rate ?? 0,
      collectedPayments,
    );
    return reconcileHistorySettlementSummary(base, split, orders);
  }

  if (collectedPayments.length === 0) return null;

  const collected = totalCollectedAmount(collectedPayments);
  const consumption = sessionOrderLineConsumption(orders);
  const couponSaved = totalCouponAmount(collectedPayments);
  const payable = auditMoney(consumption - couponSaved);
  return {
    consumption,
    payable,
    discountRate: 0,
    discountSaved: 0,
    couponSaved,
    collected,
    pending: Math.max(0, Math.round((payable - collected) * 100) / 100),
  };
}

function listAmountForOutcome(
  outcome: OrderHistoryCloseOutcome,
  summary: CheckoutSettlementSummary | null,
  paidRevenue: number | null,
): { amount: number | null; kind: OrderHistoryListAmountKind | null } {
  if (outcome === 'fully_paid') {
    const amount = paidRevenue ?? summary?.payable ?? null;
    if (amount == null) return { amount: null, kind: null };
    return { amount, kind: 'paid' };
  }
  if (outcome === 'partially_collected_closed' && summary && summary.collected > 0) {
    return { amount: summary.collected, kind: 'collected' };
  }
  return { amount: null, kind: null };
}

export function buildOrderHistorySessionSettlement(input: {
  billSplit?: OrderHistoryBillSplitSummary;
  collectedPayments: SessionCollectedPayment[];
  orders: Order[];
  closedReason?: string | null;
  settledPayableAmount?: number | null;
}): OrderHistorySessionSettlement {
  const { billSplit, collectedPayments, orders, closedReason, settledPayableAmount } = input;
  const outcome = resolveOrderHistoryCloseOutcome(billSplit, collectedPayments, closedReason);

  const ledgerPaid = billSplit?.status === 'paid';
  const settledAttested = !ledgerPaid && isSettledCloseReason(closedReason);

  const summary = settledAttested
    ? buildSettledPayableSummary(orders, settledPayableAmount)
    : buildLedgerSummary(billSplit, collectedPayments, orders);

  const paidRevenue = ledgerPaid
    ? sessionRevenue(totalCouponAmount(collectedPayments), orders, [billSplit!])
    : settledAttested
      ? sessionRevenue(0, orders, [], true, settledPayableAmount)
      : null;

  const { amount: listAmount, kind: listAmountKind } = listAmountForOutcome(
    outcome,
    summary,
    paidRevenue,
  );

  return {
    outcome,
    summary,
    showFinancialDetails: summary != null && !settledAttested,
    collectedPayments,
    listAmount,
    listAmountKind,
    paidRevenue,
    canPrintBill: resolveOrderHistoryCanPrintBill(outcome, orders),
  };
}
