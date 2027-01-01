import type { SupabaseClient } from '@supabase/supabase-js';
import { markBillSplitStaffCheckout } from '@/lib/bill-split-staff-checkout';
import { checkoutErrorStatus } from '@/lib/checkout-error-codes';
import type { CheckoutInvoiceTicket } from '@/lib/checkout-invoice-ticket';
import {
  buildCollectionInvoiceTicket,
  loadCheckoutCollectContext,
  type CheckoutCollectContext,
} from '@/lib/checkout-invoice-ticket-server';
import type { SplitResult } from '@/types';
import {
  SESSION_COLLECTED_PAYMENT_SELECT,
  parseSessionCollectedPayments,
  type SessionCollectedPayment,
} from '@/lib/checkout-session-payments';
import { changeBillCoupons } from '@/lib/coupons/bill-coupons-server';
import { AUDIT_EVENT, scheduleRecordAudit, type AuditActor } from '@/lib/audit';
import { purgeTablePartyMembership } from '@/lib/table-party-groups-server';
import { notifyOnlineTakeawayOrdersForSession } from '@/lib/online-takeaway/online-takeaway-server';
import { enqueueCashDrawerOpen } from '@/lib/cash-drawer-enqueue';
import {
  formatBillSyncMoney,
  parseBillSyncPaymentLines,
  parseBillSyncPaymentMethod,
  shouldOpenCashDrawerForTender,
  type BillSyncPaymentLine,
  type BillSyncPaymentMethod,
} from '@/lib/bill-sync-payload';
import { deriveBillView } from '@/lib/customer-bill-sync';
import {
  buildByItemAllocationsFromPersons,
  getByItemLineStatusFromShares,
  isByItemLineComplete,
} from '@/lib/bill-split-by-item';
import { parseOptionalPartyId, splitPartyKey } from '@/lib/split-party-id';

export type ConfirmPaymentCollectionRecord = SessionCollectedPayment;

export type ConfirmPaymentResult =
  | {
      ok: true;
      all_paid: boolean;
      result: SplitResult[];
      final_amount: number;
      collection: ConfirmPaymentCollectionRecord | null;
    }
  | {
      ok: false;
      status: number;
      code: string;
      message?: string;
    };

export type ConfirmRemainingPaymentsResult =
  | {
      ok: true;
      all_paid: boolean;
      result: SplitResult[];
      final_amount: number;
      collected_total: number;
      collected_count: number;
      collection: ConfirmPaymentCollectionRecord | null;
      collections: ConfirmPaymentCollectionRecord[];
    }
  | {
      ok: false;
      status: number;
      code: string;
      message?: string;
    };

type ConfirmBillSplitRemainingPaymentsRpc = {
  ok: boolean;
  code?: string;
  message?: string;
  all_paid?: boolean;
  result?: SplitResult[];
  final_amount?: number;
  session_id?: string | null;
  table_id?: string;
  display_name?: string;
  order_ids?: unknown;
  collected_total?: number;
  collected_gross_total?: number;
  collected_count?: number;
  collected_party_ids?: unknown;
  primary_collected_payment_id?: string | null;
  invoice_ticket_id?: string | null;
  payment_method?: string | null;
  newly_paid?: boolean;
  should_close_session?: boolean;
};

type ConfirmBillSplitPaymentRpc = {
  ok: boolean;
  code?: string;
  message?: string;
  all_paid?: boolean;
  result?: SplitResult[];
  final_amount?: number;
  session_id?: string | null;
  table_id?: string;
  display_name?: string;
  order_ids?: unknown;
  row_name?: string;
  row_amount?: number;
  row_gross_amount?: number;
  row_coupon_amount?: number;
  collected_payment_id?: string | null;
  invoice_ticket_id?: string | null;
  confirmed_party_id?: string | null;
  confirmed_person_index?: number | null;
  payment_method?: string | null;
  newly_paid?: boolean;
  should_print_split?: boolean;
  should_print_final?: boolean;
  should_close_session?: boolean;
};

function parseCollectionRecord(
  payload: ConfirmBillSplitPaymentRpc,
): ConfirmPaymentCollectionRecord | null {
  if (typeof payload.collected_payment_id !== 'string' || !payload.collected_payment_id) {
    return null;
  }
  const partyId = parseOptionalPartyId(payload.confirmed_party_id) ?? null;
  const personIndex = payload.confirmed_person_index;
  const indexOk =
    typeof personIndex === 'number' && Number.isInteger(personIndex) && personIndex >= 0
      ? personIndex
      : null;
  if (!partyId && indexOk == null) {
    return null;
  }
  return {
    id: payload.collected_payment_id,
    party_id: partyId,
    person_index: indexOk,
    person_name: payload.row_name ?? '',
    amount: Number(payload.row_amount) || 0,
    gross_amount: Number(payload.row_gross_amount) || 0,
    coupon_amount: Number(payload.row_coupon_amount) || 0,
    created_at: new Date().toISOString(),
    payment_method: parseBillSyncPaymentMethod(payload.payment_method),
    payment_lines: parseBillSyncPaymentLines(
      (payload as { payment_lines?: unknown }).payment_lines,
    ),
    invoice_ticket_id: payload.invoice_ticket_id ?? null,
  };
}

/**
 * By-item partial collect must not close the table and must stamp staff takeover.
 * Hold when other result rows (not the one being collected) are still unpaid, or the
 * pool still has unallocated dishes. Fail closed when the bill cannot be read.
 * Even / non-by_item return false.
 */
function shouldHoldSessionOpen(context: CheckoutCollectContext | null, partyId: string): boolean {
  if (!context) return true;
  const { split, orders } = context;
  if (split.split_mode !== 'by_item') return false;
  const want = splitPartyKey(partyId, '');
  const personIndex = split.result.findIndex(
    (row) => splitPartyKey(row.party_id, row.name) === want || row.party_id === partyId,
  );
  if (split.result.some((row, index) => index !== personIndex && !row.paid)) return true;
  const { lineSpecs } = deriveBillView(orders);
  const allocations = buildByItemAllocationsFromPersons(split.persons ?? [], lineSpecs);
  return lineSpecs.some(
    (spec) => !isByItemLineComplete(getByItemLineStatusFromShares(spec, allocations[spec.key] ?? [])),
  );
}

type CollectRpcAnswer<Payload> = { data: Payload | null; error: { message: string } | null };

/**
 * Read the bill → build the ticket → collect. The payment function refuses with `bill_changed` when
 * the ticket is not for exactly what is owed; the bill is then read once more. Without a ticket it
 * can only replay an attempt that already collected. Coupons the bill no longer satisfies are given
 * back instead of collecting: staff confirm the new amount first.
 */
async function collectWithInvoiceTicket<Payload extends { ok: boolean; code?: string }>(params: {
  admin: SupabaseClient;
  restaurantId: string;
  billSplitId: string;
  /** Null = every seat that still owes. */
  partyId: string | null;
  collectedAmount: number;
  paymentMethod: BillSyncPaymentMethod;
  paymentLines: BillSyncPaymentLine[];
  collect: (
    ticket: CheckoutInvoiceTicket | null,
    context: CheckoutCollectContext | null,
  ) => PromiseLike<CollectRpcAnswer<Payload>>;
}): Promise<CollectRpcAnswer<Payload>> {
  const attempt = async (): Promise<CollectRpcAnswer<Payload>> => {
    let context: CheckoutCollectContext | null = null;
    let ticket: CheckoutInvoiceTicket | null = null;
    try {
      context = await loadCheckoutCollectContext(params);
      const unfit = (context?.split.coupons ?? []).filter((coupon) => coupon.discount_eur <= 0);
      if (unfit.length > 0) {
        const released = await changeBillCoupons(params.admin, {
          restaurantId: params.restaurantId,
          billSplitId: params.billSplitId,
          addIds: [],
          removeIds: unfit.map((coupon) => coupon.coupon_id),
          customerId: null,
          replaceDiscount: false,
          handler: null,
        });
        const code = released.ok ? 'coupon_released_bill_changed' : released.error;
        return { data: { ok: false, code } as Payload, error: null };
      }
      ticket = context && (await buildCollectionInvoiceTicket({ ...params, context }));
    } catch (err) {
      console.warn('[confirm-payment] bill could not be read', err instanceof Error ? err.message : err);
    }
    return params.collect(ticket, context);
  };
  const first = await attempt();
  return first.data?.code === 'bill_changed' ? attempt() : first;
}

export async function confirmBillSplitPayment(params: {
  admin: SupabaseClient;
  restaurantId: string;
  billSplitId: string;
  partyId: string;
  paymentMethod: BillSyncPaymentMethod;
  paymentLines?: BillSyncPaymentLine[] | null;
  collectedAmount: number;
  /** One collect attempt; a retry with the same id replays the stored payment (never collects twice). */
  clientRequestId: string;
  createdByUserId?: string;
  actor?: AuditActor;
}): Promise<ConfirmPaymentResult> {
  const {
    admin,
    restaurantId,
    billSplitId,
    partyId,
    paymentMethod,
    paymentLines = null,
    collectedAmount,
    clientRequestId,
    createdByUserId,
    actor,
  } = params;

  // A single tender is one line, so every payment says how it was paid the same way.
  const tenderLines =
    paymentMethod === 'MIXED'
      ? (paymentLines ?? [])
      : [{ method: paymentMethod, amount: formatBillSyncMoney(collectedAmount) }];
  let holdSessionOpen = true;
  const { data: payload, error: rpcErr } =
    await collectWithInvoiceTicket<ConfirmBillSplitPaymentRpc>({
      admin,
      restaurantId,
      billSplitId,
      partyId,
      collectedAmount,
      paymentMethod,
      paymentLines: tenderLines,
      collect: (ticket, context) => {
        holdSessionOpen = shouldHoldSessionOpen(context, partyId);
        return admin.rpc('confirm_bill_split_payment', {
          p_restaurant_id: restaurantId,
          p_bill_split_id: billSplitId,
          p_party_id: partyId,
          p_invoice_ticket: ticket,
          p_collected_amount: collectedAmount,
          p_created_by_user_id: createdByUserId ?? null,
          p_payment_method: paymentMethod,
          p_hold_open: holdSessionOpen,
          p_payment_lines: tenderLines,
          p_client_request_id: clientRequestId,
        });
      },
    });

  if (rpcErr) {
    return {
      ok: false,
      status: 500,
      code: 'bill_update_failed',
      message: rpcErr.message,
    };
  }

  if (!payload?.ok) {
    const code = payload?.code ?? 'bill_update_failed';
    return {
      ok: false,
      status: checkoutErrorStatus(code),
      code,
      message: payload?.message,
    };
  }

  const result = (payload.result || []) as SplitResult[];
  const allPaid = !!payload.all_paid;
  if (holdSessionOpen && !allPaid) {
    const marked = await markBillSplitStaffCheckout(admin, restaurantId, billSplitId);
    if (!marked.ok) {
      console.warn('[confirm-payment] mark staff checkout failed', marked.message);
    }
  }
  const finalAmount = Number(payload.final_amount) || 0;
  const rowAmount = Number(payload.row_amount) || 0;
  const collectedPaymentId =
    typeof payload.collected_payment_id === 'string' ? payload.collected_payment_id : null;
  const collection = parseCollectionRecord(payload);
  const tableName =
    typeof payload.display_name === 'string' && payload.display_name.trim()
      ? payload.display_name.trim()
      : '—';
  const sessionId =
    typeof payload.session_id === 'string' && payload.session_id ? payload.session_id : null;

  if (actor && payload.newly_paid) {
    scheduleRecordAudit(admin, AUDIT_EVENT.PAYMENT_CONFIRMED, {
      restaurantId,
      actor,
      context: {
        billSplitId,
        tableName,
        personName: collection?.person_name || payload.row_name || '—',
        amount: rowAmount,
        allPaid,
        sessionId,
      },
    });

    if (payload.should_close_session && sessionId) {
      scheduleRecordAudit(admin, AUDIT_EVENT.TABLE_CLOSED, {
        restaurantId,
        actor,
        context: {
          sessionId,
          tableName,
          closeKind: 'paid',
          amount: finalAmount,
        },
      });
    }
  }

  if (payload.should_close_session && typeof payload.table_id === 'string' && payload.table_id) {
    await purgeTablePartyMembership(admin, restaurantId, payload.table_id);
    if (sessionId) {
      await notifyOnlineTakeawayOrdersForSession(admin, restaurantId, sessionId).catch(() => {});
    }
  }

  if (
    payload.newly_paid &&
    shouldOpenCashDrawerForTender(paymentMethod, paymentLines)
  ) {
    void enqueueCashDrawerOpen({
      admin,
      restaurantId,
      sessionId:
        typeof payload.session_id === 'string' && payload.session_id
          ? payload.session_id
          : null,
      collectedPaymentId,
    });
  }

  return {
    ok: true,
    all_paid: allPaid,
    result,
    final_amount: finalAmount,
    collection,
  };
}

/**
 * Atomically collects all remaining unpaid seats of an even split using a single
 * non-mixed tender (CASH or MULTIBANCO), firing cash drawer / audit / table close once.
 */
export async function confirmBillSplitRemainingPayments(params: {
  admin: SupabaseClient;
  restaurantId: string;
  billSplitId: string;
  paymentMethod: BillSyncPaymentMethod;
  collectedAmount: number;
  clientRequestId: string;
  createdByUserId?: string;
  actor?: AuditActor;
}): Promise<ConfirmRemainingPaymentsResult> {
  const {
    admin,
    restaurantId,
    billSplitId,
    paymentMethod,
    collectedAmount,
    clientRequestId,
    createdByUserId,
    actor,
  } = params;

  if (paymentMethod !== 'CASH' && paymentMethod !== 'MULTIBANCO') {
    return {
      ok: false,
      status: 400,
      code: 'invalid_payment_method',
    };
  }

  const { data: payload, error: rpcErr } =
    await collectWithInvoiceTicket<ConfirmBillSplitRemainingPaymentsRpc>({
      admin,
      restaurantId,
      billSplitId,
      partyId: null,
      collectedAmount,
      paymentMethod,
      paymentLines: [{ method: paymentMethod, amount: formatBillSyncMoney(collectedAmount) }],
      collect: (ticket) =>
        admin.rpc('confirm_bill_split_remaining_payments', {
          p_restaurant_id: restaurantId,
          p_bill_split_id: billSplitId,
          p_invoice_ticket: ticket,
          p_collected_amount: collectedAmount,
          p_created_by_user_id: createdByUserId ?? null,
          p_payment_method: paymentMethod,
          p_client_request_id: clientRequestId,
        }),
    });

  if (rpcErr) {
    return {
      ok: false,
      status: 500,
      code: 'bill_update_failed',
      message: rpcErr.message,
    };
  }

  if (!payload?.ok) {
    const code = payload?.code ?? 'bill_update_failed';
    return {
      ok: false,
      status: checkoutErrorStatus(code),
      code,
      message: payload?.message,
    };
  }

  const result = (payload.result || []) as SplitResult[];
  const allPaid = !!payload.all_paid;
  const finalAmount = Number(payload.final_amount) || 0;
  const collectedTotal = Number(payload.collected_total) || 0;
  const collectedCount = Number(payload.collected_count) || 0;
  const collectedPartyIds = Array.isArray(payload.collected_party_ids)
    ? payload.collected_party_ids
        .map((item) => parseOptionalPartyId(item))
        .filter((item): item is string => Boolean(item))
    : [];
  const primaryId =
    typeof payload.primary_collected_payment_id === 'string' &&
    payload.primary_collected_payment_id
      ? payload.primary_collected_payment_id
      : null;
  const resolvedMethod = parseBillSyncPaymentMethod(payload.payment_method) ?? paymentMethod;
  const lineMethod: 'CASH' | 'MULTIBANCO' =
    resolvedMethod === 'MULTIBANCO' ? 'MULTIBANCO' : 'CASH';
  const collection: ConfirmPaymentCollectionRecord | null = primaryId
    ? {
        id: primaryId,
        party_id: collectedPartyIds[0] ?? null,
        person_index: 0,
        person_name: '',
        amount: collectedTotal,
        gross_amount: Number(payload.collected_gross_total) || 0,
        coupon_amount: 0,
        created_at: new Date().toISOString(),
        payment_method: resolvedMethod,
        payment_lines: [{ method: lineMethod, amount: collectedTotal.toFixed(2) }],
        invoice_ticket_id: payload.invoice_ticket_id ?? null,
      }
    : null;

  const tableName =
    typeof payload.display_name === 'string' && payload.display_name.trim()
      ? payload.display_name.trim()
      : '—';
  const sessionId =
    typeof payload.session_id === 'string' && payload.session_id ? payload.session_id : null;

  let collections: ConfirmPaymentCollectionRecord[] = [];
  if (sessionId && collectedPartyIds.length > 0) {
    const { data: ledgerRows } = await admin
      .from('session_collected_payments')
      .select(SESSION_COLLECTED_PAYMENT_SELECT)
      .eq('restaurant_id', restaurantId)
      .eq('session_id', sessionId)
      .in('party_id', collectedPartyIds)
      .order('created_at', { ascending: true });
    collections = parseSessionCollectedPayments(ledgerRows);
  }

  if (actor && payload.newly_paid) {
    scheduleRecordAudit(admin, AUDIT_EVENT.PAYMENT_CONFIRMED, {
      restaurantId,
      actor,
      context: {
        billSplitId,
        tableName,
        personName: `even_batch(${collectedCount})`,
        amount: collectedTotal,
        allPaid,
        sessionId,
      },
    });

    if (payload.should_close_session && sessionId) {
      scheduleRecordAudit(admin, AUDIT_EVENT.TABLE_CLOSED, {
        restaurantId,
        actor,
        context: {
          sessionId,
          tableName,
          closeKind: 'paid',
          amount: finalAmount,
        },
      });
    }
  }

  if (payload.should_close_session && typeof payload.table_id === 'string' && payload.table_id) {
    await purgeTablePartyMembership(admin, restaurantId, payload.table_id);
    if (sessionId) {
      await notifyOnlineTakeawayOrdersForSession(admin, restaurantId, sessionId).catch(() => {});
    }
  }

  if (payload.newly_paid && shouldOpenCashDrawerForTender(resolvedMethod, null)) {
    void enqueueCashDrawerOpen({
      admin,
      restaurantId,
      sessionId,
      collectedPaymentId: primaryId,
    });
  }

  return {
    ok: true,
    all_paid: allPaid,
    result,
    final_amount: finalAmount,
    collected_total: collectedTotal,
    collected_count: collectedCount,
    collection,
    collections,
  };
}
