import type { SessionCollectedPayment } from '@/lib/checkout-session-payments';
import {
  buildSplitSettlementRows,
  type SplitSettlementStatus,
} from '@/lib/checkout-split-settlement';
import { centsToEuros, eurosToCents } from '@/lib/money-allocation';
import type { BillSplit, SplitResult } from '@/types';

export type CustomerSplitRowDisplay = {
  name: string;
  obligationAmount: number;
  collectedAmount: number;
  outstandingAmount: number;
  settlementStatus: SplitSettlementStatus;
  /** By-item table view only: this phone's own ticket. */
  mine?: boolean;
  /** By-item table view only: split ticket key (party_id first). */
  ticketKey?: string;
  /** By-item table view only: ticket call time (ISO); missing = oldest. */
  calledAt?: string;
};

/**
 * Guest phone rows, all at menu price (the phone never shows the staff discount): a ticket is
 * settled once payments cover its dishes, whatever discount was given at the till. Coupons are the
 * guest's own, so the coupons selected for a whole-table call do lower what is still to pay.
 */
export function buildGuestSplitDisplayRows(
  resultRows: SplitResult[],
  collectedPayments: ReadonlyArray<SessionCollectedPayment>,
  billTotalAmount: number,
  selectedCouponAmount = 0,
): CustomerSplitRowDisplay[] {
  return buildSplitSettlementRows(
    resultRows,
    collectedPayments.map((payment) => ({
      ...payment,
      amount: payment.gross_amount - payment.coupon_amount,
    })),
    0,
    billTotalAmount,
    selectedCouponAmount,
  );
}

export type CustomerTableSettlementSummary = {
  /** Whole billable table. */
  table: number;
  /** Money the ledger already collected on called tickets. */
  collected: number;
  /** Called tickets still to collect. */
  called: number;
  /** Dishes nobody has called for yet: table − Σ called obligations (floor 0). */
  unclaimed: number;
};

/** By-item whole-table split of one bill: collected + called + unclaimed = table. */
export function buildCustomerTableSettlementSummary(
  rows: ReadonlyArray<Pick<CustomerSplitRowDisplay, 'obligationAmount' | 'outstandingAmount'>>,
  tableTotal: number,
): CustomerTableSettlementSummary {
  let obligationCents = 0;
  let outstandingCents = 0;
  for (const row of rows) {
    obligationCents += eurosToCents(row.obligationAmount);
    outstandingCents += eurosToCents(row.outstandingAmount);
  }
  return {
    table: tableTotal,
    collected: centsToEuros(obligationCents - outstandingCents),
    called: centsToEuros(outstandingCents),
    unclaimed: centsToEuros(Math.max(0, eurosToCents(tableTotal) - obligationCents)),
  };
}

/**
 * By-item: every euro is on called tickets and someone still owes — nothing left to claim.
 * Sole gate for sending every phone to the existing awaiting-checkout shell (not a new page).
 */
export function guestByItemPoolFullyCalled(
  summary: Pick<CustomerTableSettlementSummary, 'table' | 'unclaimed' | 'called'>,
): boolean {
  return summary.table > 0 && summary.unclaimed <= 0 && summary.called > 0;
}

/** Split + ledger + table total → {@link guestByItemPoolFullyCalled}. */
export function guestByItemPoolFullyCalledFromSplit(params: {
  split: BillSplit | null | undefined;
  collectedPayments: ReadonlyArray<SessionCollectedPayment>;
  tableTotal: number;
}): boolean {
  const split = params.split;
  if (!split || split.split_mode !== 'by_item') return false;
  const rows = buildGuestSplitDisplayRows(
    (split.result ?? []) as SplitResult[],
    params.collectedPayments,
    params.tableTotal,
  );
  return guestByItemPoolFullyCalled(
    buildCustomerTableSettlementSummary(rows, params.tableTotal),
  );
}

/**
 * By-item table view order: this phone's unpaid ticket first, then other unpaid tickets, then
 * settled ones last; inside each band the latest call first (earliest call at the bottom).
 */
export function orderCustomerTableSplitRows<T extends CustomerSplitRowDisplay>(rows: T[]): T[] {
  const band = (row: T) =>
    row.settlementStatus === 'settled' ? 2 : row.mine ? 0 : 1;
  const calledMs = (row: T) => (row.calledAt ? Date.parse(row.calledAt) || 0 : 0);
  return rows
    .map((row, index) => ({ row, index }))
    .sort(
      (a, b) =>
        band(a.row) - band(b.row) ||
        calledMs(b.row) - calledMs(a.row) ||
        a.index - b.index,
    )
    .map(({ row }) => row);
}
