import { isWholeTableSplit } from '@/lib/checkout-split-intent';
import { eurosToCents } from '@/lib/money-allocation';
import {
  parseBillSyncPaymentLines,
  parseBillSyncPaymentMethod,
  type BillSyncPaymentLine,
} from '@/lib/bill-sync-payload';
import { parseOptionalPartyId, splitPartyKey, splitResultTicketKey } from '@/lib/split-party-id';
import type { BillSplit, SplitResult } from '@/types';

/** Obligation minus prior collections for this index (never negative, cent exact). */
export function outstandingAmount(obligation: number, priorCollected: number): number {
  return Math.max(0, eurosToCents(obligation) - eurosToCents(priorCollected)) / 100;
}

export type SessionCollectedPayment = {
  id: string;
  /** Stable seat/ticket id; authoritative when set (see checkout-ledger-party-id). */
  party_id: string | null;
  /** Legacy only when party_id is null. */
  person_index: number | null;
  person_name: string;
  amount: number;
  /** Menu price of the dishes this payment covered (= amount without discount). */
  gross_amount: number;
  /** Paid with coupons, on top of `amount`. Settled = amount + coupon_amount. */
  coupon_amount: number;
  created_at: string;
  /** Tender at confirm; null on legacy rows. */
  payment_method: import('@/lib/bill-sync-payload').BillSyncPaymentMethod | null;
  /** Sole multi-tender split; required for MIXED when present. */
  payment_lines?: BillSyncPaymentLine[] | null;
  /** Ticket this payment is invoiced from; null = collected before tickets existed. */
  invoice_ticket_id: string | null;
  /** Member linked at checkout; null when guest was not a member or before phase 4. */
  customer_id?: string | null;
  /** Resolved display name for order history; not stored on the payment row. */
  customer_name?: string | null;
};

export const SESSION_COLLECTED_PAYMENT_SELECT =
  'id, session_id, party_id, person_index, person_name, amount, gross_amount, coupon_amount, created_at, payment_method, payment_lines, invoice_ticket_id, customer_id' as const;

function parseLedgerPartyId(raw: unknown): string | null {
  return parseOptionalPartyId(raw) ?? null;
}

type SessionCollectedPaymentRow = {
  id: unknown;
  session_id?: unknown;
  party_id?: unknown;
  person_index?: unknown;
  person_name: unknown;
  amount: unknown;
  gross_amount: unknown;
  coupon_amount: unknown;
  created_at: unknown;
  payment_method?: unknown;
  payment_lines?: unknown;
  invoice_ticket_id?: unknown;
  customer_id?: unknown;
};

function parseSessionCollectedPayment(row: SessionCollectedPaymentRow): SessionCollectedPayment {
  return {
    id: row.id as string,
    party_id: parseLedgerPartyId(row.party_id),
    person_index:
      typeof row.person_index === 'number' && Number.isInteger(row.person_index)
        ? row.person_index
        : null,
    person_name: row.person_name as string,
    amount: Number(row.amount),
    gross_amount: Number(row.gross_amount),
    coupon_amount: Number(row.coupon_amount),
    created_at: row.created_at as string,
    payment_method: parseBillSyncPaymentMethod(
      typeof row.payment_method === 'string' ? row.payment_method : null,
    ),
    payment_lines: parseBillSyncPaymentLines(row.payment_lines),
    invoice_ticket_id: typeof row.invoice_ticket_id === 'string' ? row.invoice_ticket_id : null,
    customer_id: typeof row.customer_id === 'string' ? row.customer_id : null,
  };
}

export function parseSessionCollectedPayments(
  data: SessionCollectedPaymentRow[] | null,
): SessionCollectedPayment[] {
  return (data ?? []).map(parseSessionCollectedPayment);
}

export type SessionCollectedPaymentWithSession = SessionCollectedPayment & {
  session_id: string;
};

export function parseSessionCollectedPaymentsWithSession(
  data: SessionCollectedPaymentRow[] | null,
): SessionCollectedPaymentWithSession[] {
  return (data ?? []).map((row) => ({
    ...parseSessionCollectedPayment(row),
    session_id: row.session_id as string,
  }));
}

/**
 * Sole ticket key for one ledger payment (checkout-ledger-party-id):
 * party_id set → id key; else person_index on roster; else name (legacy display rows).
 * Never prefer a stale index when party_id is present.
 */
export function ledgerPaymentTicketKey(
  payment: Pick<SessionCollectedPayment, 'party_id' | 'person_index' | 'person_name'>,
  roster: ReadonlyArray<Pick<SplitResult, 'name' | 'party_id'>> = [],
): string {
  const payParty = parseOptionalPartyId(payment.party_id);
  if (payParty) return splitPartyKey(payParty, payment.person_name);
  if (payment.person_index != null && payment.person_index >= 0) {
    return splitResultTicketKey(roster[payment.person_index] ?? { name: '' });
  }
  return splitPartyKey(undefined, payment.person_name);
}

/**
 * Sole "which ledger payments belong to this seat" (SQL twin: `session_seat_payments`):
 * payment.party_id set → match seat party_id; else legacy person_index.
 */
export function paymentsForResultSeat(
  payments: SessionCollectedPayment[],
  resultRows: ReadonlyArray<SplitResult>,
  rowIndex: number,
): SessionCollectedPayment[] {
  const seatParty = parseOptionalPartyId(resultRows[rowIndex]?.party_id);
  return payments.filter((payment) => {
    const payParty = parseOptionalPartyId(payment.party_id);
    return payParty ? payParty === seatParty : payment.person_index === rowIndex;
  });
}

/** Money received. What the guests still owe uses {@link totalSettledAmount}. */
export function totalCollectedAmount(payments: readonly SessionCollectedPayment[]): number {
  return payments.reduce((sum, payment) => sum + Number(payment.amount), 0);
}

export function totalCouponAmount(payments: readonly SessionCollectedPayment[]): number {
  return payments.reduce((sum, payment) => sum + Number(payment.coupon_amount), 0);
}

/** Sole「已结清」: money received + what coupons covered (SQL `checkout_seat_dues`). */
export function totalSettledAmount(payments: readonly SessionCollectedPayment[]): number {
  return totalCollectedAmount(payments) + totalCouponAmount(payments);
}

/** Menu price of everything these payments covered. */
export function totalCollectedGross(payments: SessionCollectedPayment[]): number {
  return payments.reduce((sum, payment) => sum + Number(payment.gross_amount), 0);
}

export function collectedPersonNames(
  payments: SessionCollectedPayment[],
): ReadonlySet<string> {
  const names = new Set<string>();
  for (const payment of payments) {
    const key = payment.person_name.trim().toLowerCase();
    if (key) names.add(key);
  }
  return names;
}

export function hasConfirmedPerson(split: BillSplit): boolean {
  return (split.result || []).some(
    (row) => !!row.paid && eurosToCents(Number(row.amount) || 0) > 0,
  );
}

export type ResumeCheckoutBlockReason =
  | 'whole_table_paid'
  | 'individual_session'
  | 'even_session';

export type ResumeOrderingConfirmVariant =
  | 'preserve_by_item'
  | 'preserve_with_collections'
  | 'cancel_no_collections';

/**
 * Sole staff gate: by_item plans are per-ticket (unlock vs session resume).
 * Even has no session footer resume (same omit as by_item; no ticket unlock).
 * Whole-table alone may offer session「恢复点单」.
 * Call-row hydrate is separate (`individual_tickets`); unlock keys need those rows.
 */
export function isByItemPerTicketCheckoutPlan(
  split: Pick<BillSplit, 'split_mode'>,
): boolean {
  return split.split_mode === 'by_item';}

/** Sole UI omit: session footer「恢复点单」absent (not disabled). */
export function omitsSessionResumeOrdering(
  reason: ResumeCheckoutBlockReason | null | undefined,
): boolean {
  return reason === 'individual_session' || reason === 'even_session';
}

export function resumeOrderingConfirmVariant(
  split: BillSplit,
  collectedPayments: SessionCollectedPayment[],
): ResumeOrderingConfirmVariant {
  if (split.split_mode === 'by_item') return 'preserve_by_item';
  if (hasConfirmedPerson(split) || collectedPayments.length > 0) {
    return 'preserve_with_collections';
  }
  return 'cancel_no_collections';
}

export function resumeCheckoutBlockReason(
  split: BillSplit,
  collectedPayments: SessionCollectedPayment[],
): ResumeCheckoutBlockReason | null {
  // By-item: ticket unlock only — never session「恢复点单」in the checkout footer.
  if (isByItemPerTicketCheckoutPlan(split)) {
    return 'individual_session';
  }
  // Even: frozen after the first collection (new orders → new table); unpaid even may resume
  // (RPC cancels the plan, guests re-call after ordering).
  if (split.split_mode === 'even') {
    return hasConfirmedPerson(split) || collectedPayments.length > 0 ? 'even_session' : null;
  }
  if (!isWholeTableSplit(split)) return null;
  if (hasConfirmedPerson(split)) return 'whole_table_paid';
  if (collectedPayments.length > 0) return 'whole_table_paid';
  return null;
}
