import { displaySplitPersonName } from '@/lib/split-person-identity';
import {
  allocateProportionalCents,
  centsToEuros,
  eurosToCents,
} from '@/lib/money-allocation';
import { discountedObligationAmount } from '@/lib/checkout-split-math';
import {
  paymentsForResultSeat,
  totalCollectedAmount,
  totalCollectedGross,
  totalSettledAmount,
  type SessionCollectedPayment,
} from '@/lib/checkout-session-payments';
import type { SplitResult } from '@/types';

export type SplitSettlementStatus = 'due' | 'partial' | 'settled';

export type SplitSettlementRow = {
  index: number;
  name: string;
  obligationAmount: number;
  collectedAmount: number;
  outstandingAmount: number;
  settlementStatus: SplitSettlementStatus;
};

export type CheckoutSeatDue = {
  /** Menu price of this seat's dishes that no payment covers yet. */
  unpaidGross: number;
  /** Money to collect for them now, after the bill discount. */
  due: number;
  collected: number;
};

/**
 * Sole "how much does each seat still owe" (SQL twin: `checkout_seat_dues`).
 * Only dishes no payment covers yet share what is left of the discounted bill. Unclaimed dishes
 * hold their own share, and a seat with nothing unpaid owes nothing whatever others order later.
 */
export function resolveCheckoutSeatDues(params: {
  resultRows: ReadonlyArray<SplitResult>;
  /** Every payment of the session, not only the seats being collected. */
  payments: SessionCollectedPayment[];
  discountRate: number;
  billTotalAmount: number;
  /** Coupons selected for this (whole-table) collection, not redeemed yet. */
  selectedCouponAmount?: number;
}): CheckoutSeatDue[] {
  const { resultRows, payments, discountRate, billTotalAmount, selectedCouponAmount = 0 } = params;
  const seats = resultRows.map((row, index) => {
    const seatPayments = paymentsForResultSeat(payments, resultRows, index);
    return {
      unpaidCents: Math.max(
        0,
        eurosToCents(row.amount) - eurosToCents(totalCollectedGross(seatPayments)),
      ),
      collectedCents: eurosToCents(totalCollectedAmount(seatPayments)),
    };
  });
  const claimedCents = resultRows.reduce((sum, row) => sum + eurosToCents(row.amount), 0);
  const unclaimedCents = Math.max(0, eurosToCents(billTotalAmount) - claimedCents);
  const openCents = seats.reduce((sum, seat) => sum + seat.unpaidCents, unclaimedCents);
  const billCents = eurosToCents(totalCollectedGross(payments)) + openCents;
  const dues = allocateProportionalCents(
    eurosToCents(discountedObligationAmount(centsToEuros(billCents), discountRate)) -
      eurosToCents(totalSettledAmount(payments)) -
      eurosToCents(selectedCouponAmount),
    [...seats.map((seat) => seat.unpaidCents), unclaimedCents],
  );
  return seats.map((seat, index) => ({
    unpaidGross: centsToEuros(seat.unpaidCents),
    due: centsToEuros(dues[index]!),
    collected: centsToEuros(seat.collectedCents),
  }));
}

/** Settled only when the ledger actually collected money and nothing is due. */
function splitSettlementStatus(seat: CheckoutSeatDue): SplitSettlementStatus {
  if (seat.collected <= 0) return 'due';
  return seat.due > 0 ? 'partial' : 'settled';
}

/**
 * Per-person settlement from split obligations and session ledger (ledger is authoritative).
 * `resultRows[].amount` stays pre-discount; obligation = collected + {@link resolveCheckoutSeatDues}.
 */
export function buildSplitSettlementRows(
  resultRows: SplitResult[],
  collectedPayments: SessionCollectedPayment[],
  discountRate: number,
  billTotalAmount: number,
  selectedCouponAmount = 0,
): SplitSettlementRow[] {
  return resolveCheckoutSeatDues({
    resultRows,
    payments: collectedPayments,
    discountRate,
    billTotalAmount,
    selectedCouponAmount,
  }).map((seat, index) => ({
    index,
    name: displaySplitPersonName(resultRows[index]!.name),
    obligationAmount: centsToEuros(eurosToCents(seat.collected) + eurosToCents(seat.due)),
    collectedAmount: seat.collected,
    outstandingAmount: seat.due,
    settlementStatus: splitSettlementStatus(seat),
  }));
}

/** Amount shown for one row (outstanding when partially collected). */
export function splitSettlementCollectAmount(
  row: Pick<SplitSettlementRow, 'settlementStatus' | 'outstandingAmount' | 'obligationAmount'>,
): number {
  return row.settlementStatus === 'partial' ? row.outstandingAmount : row.obligationAmount;
}

/** Still has money to collect. Zero-obligation unpaid rows are not pending. */
export function isSplitSettlementPending(
  row: Pick<SplitSettlementRow, 'outstandingAmount'>,
): boolean {
  return row.outstandingAmount > 0;
}

/** Matches RPC should_print_split: only multi-person splits get per-person receipts. */
export function isMultiPersonSplitBill(request: { result?: SplitResult[] | null }): boolean {
  return (request.result?.length ?? 0) > 1;
}
