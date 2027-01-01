import type { SupabaseClient } from '@supabase/supabase-js';
import { markBillSplitStaffCheckout } from '@/lib/bill-split-staff-checkout';
import {
  checkoutPayloadFromBillSplit,
  loadActiveBillSplitForSession,
} from '@/lib/checkout-active-bill-split';
import { checkoutErrorStatus, checkoutFailure } from '@/lib/checkout-error-codes';
import {
  changedFractionLineKeys,
  fractionCutChangedLineKeys,
  fractionUnitConflictLineKeys,
} from '@/lib/by-item-fraction-unit';
import {
  EVEN_SPLIT_EDIT_LOCKED,
  isEvenSplitEditLocked,
  validateCheckoutContinuation,
} from '@/lib/checkout-split-continuation';
import { eurosToCents } from '@/lib/money-allocation';
import { validateSubmittedCheckoutSplit } from '@/lib/checkout-request-submit';
import { loadCustomerSessionOrders } from '@/lib/customer-session-context';
import {
  parseSessionCollectedPayments,
  SESSION_COLLECTED_PAYMENT_SELECT,
} from '@/lib/checkout-session-payments';
import {
  buildWholeTableCheckoutPayload,
  normalizeCheckoutRequestPayload,
} from '@/lib/checkout-split-intent';
import type { CheckoutRequestPayload } from '@/lib/checkout-split-intent';
import { billSplitHasCoupons, checkCouponsFitBill } from '@/lib/coupons/bill-coupons-server';
import { enqueueReceiptPrint } from '@/lib/order-receipt-enqueue';
import { isPartyMemberCountAllowedForCheckout } from '@/lib/table-party-groups';
import { countPartyMembersForTable } from '@/lib/table-party-groups-server';
import type { BillSplit, SplitResult } from '@/types';

export type { CheckoutRequestPayload } from '@/lib/checkout-split-intent';

export type CheckoutRequestResult =
  | {
      ok: true;
      bill_split_id: string;
      result: SplitResult[];
      total_amount: number;
      session_id: string;
      table_name: string;
      split_mode: string;
    }
  | { ok: false; error: string; status: number; message?: string; lineKeys?: string[] };

/** Same pattern as confirm-payment automatic receipts: never block checkout on print. */
function scheduleCallBillPreBillPrint(params: {
  admin: SupabaseClient;
  restaurantId: string;
  sessionId: string;
  tableId: string;
  tableDisplayName: string;
  billSplitId: string;
}): void {
  const { admin, restaurantId, sessionId, tableId, tableDisplayName, billSplitId } = params;
  void (async () => {
    const { data: rest } = await admin
      .from('restaurants')
      .select('print_locale')
      .eq('id', restaurantId)
      .maybeSingle();
    await enqueueReceiptPrint({
      admin,
      restaurantId,
      printLocale: (rest?.print_locale as string | null) ?? null,
      sessionId,
      tableId,
      tableDisplayName,
      variant: 'pre_bill',
      printSource: 'automatic',
      billSplitId,
    });
  })().catch(() => {});
}

export async function submitCheckoutRequestForTable(
  admin: SupabaseClient,
  restaurantId: string,
  tableId: string,
  payload: CheckoutRequestPayload,
  options?: {
    /** Fiscal sync-and-close ensure must not enqueue automatic pre_bill. */
    skipAutomaticPreBill?: boolean;
    /** Staff per-person by-item collect. Guest callers must not set this. */
    allowPartialByItem?: boolean;
    /**
     * Staff by-item collect write only: this write may change a dish's fraction cut that the
     * stored plan already holds (first called guest's). Every other write keeps it.
     */
    allowCutChange?: boolean;
    /** Staff floor reopen of preserved active plan. Guest must not set this. */
    staffReopenActivePlan?: boolean;
    /** Guest whole-table call: this member's own coupons, saved together with the call. */
    guestCoupons?: { customerId: string; couponIds: string[] };
  },
): Promise<CheckoutRequestResult> {
  const normalizedPayload = normalizeCheckoutRequestPayload(payload);

  const { data: tableRow, error: tableErr } = await admin
    .from('restaurant_tables')
    .select('id, display_name')
    .eq('restaurant_id', restaurantId)
    .eq('id', tableId)
    .is('deleted_at', null)
    .maybeSingle();
  if (tableErr || !tableRow) {
    return checkoutFailure('table_not_available');
  }

  const { data: session, error: sessionErr } = await admin
    .from('table_sessions')
    .select('id, status')
    .eq('restaurant_id', restaurantId)
    .eq('table_id', tableId)
    .in('status', ['open', 'billing'])
    .order('opened_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (sessionErr) {
    return {
      ok: false,
      error: 'session_lookup_failed',
      status: 500,
      message: sessionErr.message,
    };
  }
  if (!session?.id) {
    return checkoutFailure('no_active_session');
  }

  const sessionId = session.id as string;
  const orders = await loadCustomerSessionOrders({
    admin,
    restaurantId,
    sessionId,
    ascending: true,
  });
  const { orderLines, lineSpecs, total, validation } = validateSubmittedCheckoutSplit(
    orders,
    normalizedPayload,
    {
      allowPartialByItem: options?.allowPartialByItem,
      staffReopenActivePlan: options?.staffReopenActivePlan,
    },
  );
  // Sole whole-table amount: billable session total (ignore client amount:0 placeholders).
  const payloadForPersist =
    normalizedPayload.splitMode === 'whole_table'
      ? normalizeCheckoutRequestPayload(normalizedPayload, {
          authoritativeWholeTableTotal: total,
        })
      : normalizedPayload;
  if (orderLines.length === 0) {
    return checkoutFailure('empty_session');
  }

  let partyMemberCount: number;
  try {
    partyMemberCount = await countPartyMembersForTable(admin, restaurantId, tableId);
  } catch (err) {
    return {
      ok: false,
      error: 'party_lookup_failed',
      status: 500,
      message: err instanceof Error ? err.message : String(err),
    };
  }
  if (!isPartyMemberCountAllowedForCheckout(partyMemberCount)) {
    return checkoutFailure('party_merge_required');
  }

  if (!validation.ok) {
    return checkoutFailure(validation.issue);
  }

  const existingSplitRow = await loadActiveBillSplitForSession({
    admin,
    restaurantId,
    sessionId,
  });

  // Staff writes follow the same first-come fraction unit as guest calls — only on lines
  // this write touched, so an old mixed plan never blocks collecting untouched dishes.
  if (payloadForPersist.splitMode === 'by_item') {
    const unitLines = fractionUnitConflictLineKeys(
      payloadForPersist.persons,
      changedFractionLineKeys(
        (existingSplitRow as BillSplit | null)?.persons ?? [],
        payloadForPersist.persons,
      ),
    );
    if (unitLines.length > 0) {
      return { ...checkoutFailure('by_item_unit_mismatch'), lineKeys: unitLines };
    }
    if (!options?.allowCutChange) {
      const cutLines = fractionCutChangedLineKeys(
        (existingSplitRow as BillSplit | null)?.persons ?? [],
        payloadForPersist.persons,
      );
      if (cutLines.length > 0) {
        return { ...checkoutFailure('by_item_cut_change_at_collect'), lineKeys: cutLines };
      }
    }
  }

  const { count: collectedCount } = await admin
    .from('session_collected_payments')
    .select('id', { count: 'exact', head: true })
    .eq('restaurant_id', restaurantId)
    .eq('session_id', sessionId);

  let collectedPayments = parseSessionCollectedPayments(null);
  if ((collectedCount ?? 0) > 0) {
    const { data: collectedRows } = await admin
      .from('session_collected_payments')
      .select(SESSION_COLLECTED_PAYMENT_SELECT)
      .eq('restaurant_id', restaurantId)
      .eq('session_id', sessionId);
    collectedPayments = parseSessionCollectedPayments(collectedRows);
  }

  if (existingSplitRow) {
    const continuation = validateCheckoutContinuation({
      existing: existingSplitRow as BillSplit,
      payload: payloadForPersist,
      lineSpecs,
      hasCollectedLedger: collectedPayments.length > 0,
      collectedPayments,
    });
    if (!continuation.ok) {
      return checkoutFailure(continuation.issue);
    }
    // Frozen even bill: the session total must still be the one the seats were split on.
    if (
      isEvenSplitEditLocked(existingSplitRow as BillSplit, collectedPayments.length > 0) &&
      eurosToCents(total) !== eurosToCents(Number((existingSplitRow as BillSplit).total_amount))
    ) {
      return checkoutFailure(EVEN_SPLIT_EDIT_LOCKED);
    }
  }

  const guestCoupons = options?.guestCoupons;
  if (guestCoupons) {
    if (payloadForPersist.splitMode !== 'whole_table') {
      return checkoutFailure('coupon_whole_table_only');
    }
    const fit = await checkCouponsFitBill(admin, {
      restaurantId,
      orders,
      kept: [],
      addIds: guestCoupons.couponIds,
    });
    if (!fit.ok) return fit;
  } else if (
    existingSplitRow &&
    payloadForPersist.splitMode !== 'whole_table' &&
    (await billSplitHasCoupons(admin, existingSplitRow.id))
  ) {
    return checkoutFailure('coupon_release_required');
  }

  const call = {
    p_restaurant_id: restaurantId,
    p_session_id: sessionId,
    p_table_id: tableId,
    p_display_name: tableRow.display_name as string,
    p_order_ids: orders.map((order) => order.id),
    p_persons: payloadForPersist.persons,
    p_result: payloadForPersist.result,
    p_total_amount: total,
  };
  const { data: rpcData, error: rpcErr } = guestCoupons
    ? await admin.rpc('request_whole_table_checkout_with_coupons', {
        ...call,
        p_coupon_ids: guestCoupons.couponIds,
        p_customer_id: guestCoupons.customerId,
      })
    : await admin.rpc('upsert_bill_split_request', {
        ...call,
        p_split_mode: payloadForPersist.splitMode,
        // Unused since tax numbers live on invoices only; still sent so PostgREST picks this overload.
        p_customer_nif: null,
      });

  if (rpcErr) {
    return { ok: false, error: 'upsert_failed', status: 500, message: rpcErr.message };
  }

  const rpcPayload = rpcData as {
    ok?: boolean;
    code?: string;
    message?: string;
    bill_split_id?: string;
    result?: SplitResult[];
    total_amount?: number;
  } | null;

  if (!rpcPayload?.ok) {
    const code = rpcPayload?.code ?? 'upsert_failed';
    return { ok: false, error: code, status: checkoutErrorStatus(code), message: rpcPayload?.message };
  }

  const billSplitId = rpcPayload.bill_split_id as string;
  if (!options?.skipAutomaticPreBill) {
    scheduleCallBillPreBillPrint({
      admin,
      restaurantId,
      sessionId,
      tableId,
      tableDisplayName: tableRow.display_name as string,
      billSplitId,
    });
  }

  return {
    ok: true,
    bill_split_id: billSplitId,
    result: (rpcPayload.result || payloadForPersist.result) as SplitResult[],
    total_amount: rpcPayload.total_amount ?? total,
    session_id: sessionId,
    table_name: tableRow.display_name as string,
    split_mode: payloadForPersist.splitMode,
  };
}

/**
 * Staff floor「呼叫结账」sole entry:
 * active preserved split → reopen same plan; none → mint whole_table.
 * Do not POST whole_table beside a live by_item/even plan.
 */
export async function ensureStaffCheckoutEntryForTable(
  admin: SupabaseClient,
  restaurantId: string,
  tableId: string,
  options?: { skipAutomaticPreBill?: boolean },
): Promise<CheckoutRequestResult> {
  const { data: session, error: sessionErr } = await admin
    .from('table_sessions')
    .select('id')
    .eq('restaurant_id', restaurantId)
    .eq('table_id', tableId)
    .in('status', ['open', 'billing'])
    .order('opened_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (sessionErr) {
    return {
      ok: false,
      error: 'session_lookup_failed',
      status: 500,
      message: sessionErr.message,
    };
  }
  if (!session?.id) {
    return checkoutFailure('no_active_session');
  }

  const existing = await loadActiveBillSplitForSession({
    admin,
    restaurantId,
    sessionId: session.id as string,
  });

  let submitted: CheckoutRequestResult;
  if (existing) {
    const payload = checkoutPayloadFromBillSplit(existing);
    if (!payload) {
      return checkoutFailure('invalid_existing_split');
    }
    const alreadyRequested = existing.status === 'requested';
    submitted = await submitCheckoutRequestForTable(admin, restaurantId, tableId, payload, {
      skipAutomaticPreBill: options?.skipAutomaticPreBill === true || alreadyRequested,
      staffReopenActivePlan: true,
    });
  } else {
    submitted = await submitCheckoutRequestForTable(
      admin,
      restaurantId,
      tableId,
      buildWholeTableCheckoutPayload(0),
      { skipAutomaticPreBill: options?.skipAutomaticPreBill },
    );
  }
  if (!submitted.ok) return submitted;

  // Staff call must land in the queue even when every ticket is already paid.
  const marked = await markBillSplitStaffCheckout(admin, restaurantId, submitted.bill_split_id);
  if (!marked.ok) {
    return { ok: false, error: 'upsert_failed', status: 500, message: marked.message };
  }
  return submitted;
}
