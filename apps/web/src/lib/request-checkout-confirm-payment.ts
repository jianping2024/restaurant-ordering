import type { SessionCollectedPayment } from '@/lib/checkout-session-payments';
import type {
  BillSyncPaymentLine,
  BillSyncPaymentMethod,
} from '@/lib/bill-sync-payload';
import type { SplitResult } from '@/types';

export async function requestCheckoutConfirmPayment(params: {
  slug: string;
  billSplitId: string;
  partyId: string;
  paymentMethod: BillSyncPaymentMethod;
  paymentLines?: BillSyncPaymentLine[] | null;
  collectedAmount?: number;
  /** Stable across retries of one collect attempt (see `collect-attempt-ids`). */
  clientRequestId: string;
  receiptPrinterId?: string;
}): Promise<
  | {
      ok: true;
      all_paid: boolean;
      result: SplitResult[];
      final_amount: number;
      collection: SessionCollectedPayment | null;
    }
  | { ok: false; error: string }
> {
  const {
    slug,
    billSplitId,
    partyId,
    paymentMethod,
    paymentLines,
    collectedAmount,
    clientRequestId,
    receiptPrinterId,
  } = params;
  try {
    const res = await fetch(
      `/api/restaurants/${encodeURIComponent(slug)}/checkout/confirm-payment`,
      {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bill_split_id: billSplitId,
          party_id: partyId,
          client_request_id: clientRequestId,
          payment_method: paymentMethod,
          ...(paymentLines ? { payment_lines: paymentLines } : {}),
          ...(collectedAmount != null ? { collected_amount: collectedAmount } : {}),
          ...(receiptPrinterId ? { receipt_printer_id: receiptPrinterId } : {}),
        }),
      },
    );
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      all_paid?: boolean;
      result?: SplitResult[];
      final_amount?: number;
      collection?: SessionCollectedPayment | null;
    };
    if (!res.ok) {
      return { ok: false, error: data.error || 'confirm_failed' };
    }
    return {
      ok: true,
      all_paid: !!data.all_paid,
      result: (data.result || []) as SplitResult[],
      final_amount: Number(data.final_amount) || 0,
      collection: data.collection ?? null,
    };
  } catch {
    return { ok: false, error: 'network_error' };
  }
}

export async function requestCheckoutConfirmRemainingPayments(params: {
  slug: string;
  billSplitId: string;
  paymentMethod: 'CASH' | 'MULTIBANCO';
  collectedAmount: number;
  clientRequestId: string;
}): Promise<
  | {
      ok: true;
      all_paid: boolean;
      result: SplitResult[];
      final_amount: number;
      collected_total: number;
      collected_count: number;
      collected_party_ids: string[];
      collection: SessionCollectedPayment | null;
      collections: SessionCollectedPayment[];
    }
  | { ok: false; error: string }
> {
  const { slug, billSplitId, paymentMethod, collectedAmount, clientRequestId } = params;
  try {
    const res = await fetch(
      `/api/restaurants/${encodeURIComponent(slug)}/checkout/confirm-payment`,
      {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bill_split_id: billSplitId,
          collect_remaining: true,
          client_request_id: clientRequestId,
          payment_method: paymentMethod,
          collected_amount: collectedAmount,
        }),
      },
    );
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      all_paid?: boolean;
      result?: SplitResult[];
      final_amount?: number;
      collected_total?: number;
      collected_count?: number;
      collected_party_ids?: string[];
      collection?: SessionCollectedPayment | null;
      collections?: SessionCollectedPayment[];
    };
    if (!res.ok) {
      return { ok: false, error: data.error || 'confirm_failed' };
    }
    return {
      ok: true,
      all_paid: !!data.all_paid,
      result: (data.result || []) as SplitResult[],
      final_amount: Number(data.final_amount) || 0,
      collected_total: Number(data.collected_total) || 0,
      collected_count: Number(data.collected_count) || 0,
      collected_party_ids: Array.isArray(data.collected_party_ids)
        ? data.collected_party_ids
        : [],
      collection: data.collection ?? null,
      collections: Array.isArray(data.collections) ? data.collections : [],
    };
  } catch {
    return { ok: false, error: 'network_error' };
  }
}
