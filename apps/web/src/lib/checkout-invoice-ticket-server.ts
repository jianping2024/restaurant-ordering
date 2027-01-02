/**
 * Server reads around the invoice ticket: what a collection needs to build one, and the saved one
 * an invoice is issued from. Money lives in {@link buildCheckoutInvoiceTicket} only.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  type BillSyncPaymentLine,
  type BillSyncPaymentMethod,
} from '@/lib/bill-sync-payload';
import {
  buildCheckoutInvoiceTicket,
  buildConsultaBill,
  buildOnlineTakeawayInvoiceTicket,
  buildOrdersFromOnlineTakeawaySnapshot,
  fillInvoiceTicketLines,
  isInvoiceLineIncomplete,
  type BuildCheckoutInvoiceTicketResult,
  type CheckoutInvoiceTicket,
  type CheckoutInvoiceTicketLine,
  type CheckoutTicketSplit,
  type InvoiceItemCatalog,
  type OnlineTakeawayTicketSource,
} from '@/lib/checkout-invoice-ticket';
import { formatOnlineTakeawayDailyLabel } from '@/lib/online-takeaway/online-takeaway-rules';
import { loadActiveBillSplitForSession } from '@/lib/checkout-active-bill-split';
import {
  SESSION_COLLECTED_PAYMENT_SELECT,
  parseSessionCollectedPayments,
  paymentsForResultSeat,
  type SessionCollectedPayment,
} from '@/lib/checkout-session-payments';
import { resolveCheckoutSeatDues } from '@/lib/checkout-split-settlement';
import { billCouponTotal } from '@/lib/coupons/bill-coupons';
import { attachBillCoupons } from '@/lib/coupons/bill-coupons-server';
import { loadCustomerSessionOrders } from '@/lib/customer-session-context';
import { distinctMenuItemIdsFromOrders, menuItemCodeLookupFromRows } from '@/lib/menu-item-code';
import { loadOrderLineVatRates } from '@/lib/order-line-vat';
import { parseOptionalPartyId } from '@/lib/split-party-id';
import type { Order, SplitPerson, SplitResult } from '@/types';

export type CheckoutCollectContext = {
  split: CheckoutTicketSplit;
  orders: Order[];
  collectedPayments: SessionCollectedPayment[];
};

type Scope = { admin: SupabaseClient; restaurantId: string };

export async function loadInvoiceItemCatalog(
  { admin, restaurantId }: Scope,
  orders: Order[],
): Promise<InvoiceItemCatalog> {
  const menuIds = distinctMenuItemIdsFromOrders(orders);
  const [menu, vatRates] = await Promise.all([
    menuIds.length > 0
      ? admin
          .from('menu_items')
          .select('id, item_code')
          .eq('restaurant_id', restaurantId)
          .in('id', menuIds)
      : { data: [] },
    loadOrderLineVatRates(admin, restaurantId, orders),
  ]);
  return { itemCodeByMenuId: menuItemCodeLookupFromRows(menu.data ?? []), vatRates };
}

/** The bill as it stands now; null when it cannot be read. */
export async function loadCheckoutCollectContext(
  scope: Scope & { billSplitId: string },
): Promise<CheckoutCollectContext | null> {
  const { admin, restaurantId, billSplitId } = scope;
  const { data } = await admin
    .from('bill_splits')
    .select('session_id, split_mode, persons, result, total_amount, discount_rate')
    .eq('id', billSplitId)
    .eq('restaurant_id', restaurantId)
    .maybeSingle();
  if (!data?.session_id) return null;
  const sessionId = data.session_id as string;

  const [orders, payments] = await Promise.all([
    loadCustomerSessionOrders({ admin, restaurantId, sessionId }),
    admin
      .from('session_collected_payments')
      .select(SESSION_COLLECTED_PAYMENT_SELECT)
      .eq('restaurant_id', restaurantId)
      .eq('session_id', sessionId)
      .order('created_at', { ascending: true }),
  ]);
  if (payments.error) return null;
  const [withCoupons] = await attachBillCoupons(
    admin,
    [{ id: billSplitId, restaurant_id: restaurantId, session_id: sessionId }],
    { orders },
  );
  return {
    split: {
      coupons: withCoupons!.coupons,
      split_mode: data.split_mode as CheckoutTicketSplit['split_mode'],
      persons: Array.isArray(data.persons) ? (data.persons as SplitPerson[]) : [],
      result: Array.isArray(data.result) ? (data.result as SplitResult[]) : [],
      total_amount: Number(data.total_amount) || 0,
      discount_rate: Number(data.discount_rate) || 0,
    },
    orders,
    collectedPayments: parseSessionCollectedPayments(payments.data),
  };
}

/** Seats of the bill, with the paying seat's id on the one row without an id (same as the payment SQL). */
function resultWithSeat(split: CheckoutTicketSplit, partyId: string): SplitResult[] {
  if (split.result.length === 0) {
    return [{ name: 'Total', amount: split.total_amount, party_id: partyId }];
  }
  if (split.result.some((row) => row.party_id === partyId)) return split.result;
  const withoutId = split.result.filter((row) => !parseOptionalPartyId(row.party_id));
  if (withoutId.length !== 1) return split.result;
  return split.result.map((row) => (row === withoutId[0] ? { ...row, party_id: partyId } : row));
}

/** Seats of the bill that still owe money. */
function unpaidPartyIds({ split, collectedPayments }: CheckoutCollectContext): string[] {
  const dues = resolveCheckoutSeatDues({
    resultRows: split.result,
    payments: collectedPayments,
    discountRate: split.discount_rate ?? 0,
    billTotalAmount: split.total_amount,
    selectedCouponAmount: billCouponTotal(split.coupons),
  });
  return split.result.flatMap((row, index) =>
    row.party_id && dues[index]!.due > 0 ? [row.party_id] : [],
  );
}

/** Ticket for one collection; null when the bill no longer matches what is being collected. */
export async function buildCollectionInvoiceTicket(
  params: Scope & {
    context: CheckoutCollectContext;
    /** Null = every seat that still owes. */
    partyId: string | null;
    collectedAmount: number;
    paymentMethod: BillSyncPaymentMethod;
    paymentLines: BillSyncPaymentLine[];
  },
): Promise<CheckoutInvoiceTicket | null> {
  const { admin, restaurantId, context, partyId } = params;
  const { orders, collectedPayments } = context;
  const split = partyId
    ? { ...context.split, result: resultWithSeat(context.split, partyId) }
    : context.split;
  const partyIds = partyId ? [partyId] : unpaidPartyIds(context);

  const priorTicketIds = new Set(
    split.result.flatMap((row, index) =>
      row.party_id && partyIds.includes(row.party_id)
        ? paymentsForResultSeat(collectedPayments, split.result, index).flatMap(
            (payment) => payment.invoice_ticket_id ?? [],
          )
        : [],
    ),
  );
  const [prior, catalog] = await Promise.all([
    priorTicketIds.size > 0
      ? admin
          .from('checkout_invoice_tickets')
          .select('id, lines')
          .eq('restaurant_id', restaurantId)
          .in('id', Array.from(priorTicketIds))
      : { data: [] },
    loadInvoiceItemCatalog(params, orders),
  ]);

  const built = buildCheckoutInvoiceTicket({
    split,
    orders,
    partyIds,
    collectedPayments,
    priorTickets: (prior.data ?? []) as Array<Pick<CheckoutInvoiceTicket, 'lines'>>,
    collectedAmount: params.collectedAmount,
    paymentMethod: params.paymentMethod,
    paymentLines: params.paymentLines,
    ...catalog,
  });
  if (built.ok) return built.ticket;
  console.warn('[confirm-payment] invoice ticket not built', built.error);
  return null;
}

/** A meal's bill as it stands now, for the pre-bill; the discount is the one set at checkout. */
export async function buildSessionConsultaBill(
  params: Scope & { sessionId: string },
): Promise<ReturnType<typeof buildConsultaBill>> {
  const [orders, split] = await Promise.all([
    loadCustomerSessionOrders(params),
    loadActiveBillSplitForSession(params),
  ]);
  const [withCoupons] = split ? await attachBillCoupons(params.admin, [split], { orders }) : [];
  return buildConsultaBill({
    orders,
    discountRate: Number(split?.discount_rate) || 0,
    coupons: withCoupons?.coupons ?? [],
    ...(await loadInvoiceItemCatalog(params, orders)),
  });
}

/** Ticket for one standalone online takeaway collection. */
export async function buildOnlineTakeawayCollectionTicket(
  params: Scope & {
    order: OnlineTakeawayTicketSource;
    paymentMethod: BillSyncPaymentMethod;
    paymentLines: BillSyncPaymentLine[];
  },
): Promise<BuildCheckoutInvoiceTicketResult> {
  const orders = buildOrdersFromOnlineTakeawaySnapshot(params.order);
  const catalog = await loadInvoiceItemCatalog(params, orders);
  return buildOnlineTakeawayInvoiceTicket({
    order: params.order,
    paymentMethod: params.paymentMethod,
    paymentLines: params.paymentLines,
    ...catalog,
  });
}

export type StoredInvoiceTicket = Omit<CheckoutInvoiceTicket, 'party_id' | 'coupons'> & {
  id: string;
  session_id: string | null;
  bill_split_id: string | null;
  online_takeaway_order_id: string | null;
  source_sale_id: string;
  table_display_name: string;
};

/** Saved ticket, with codes and VAT rates that were missing when collected filled in and stored. */
export async function loadInvoiceTicketForIssue(
  params: Scope & { ticketId: string },
): Promise<StoredInvoiceTicket | null> {
  const { admin, restaurantId, ticketId } = params;
  const { data } = await admin
    .from('checkout_invoice_tickets')
    .select(
      'id, session_id, bill_split_id, online_takeaway_order_id, lines, gross_before_discount, discount_total, gross_total, payment_method, payment_lines, bill_splits(display_name), online_takeaway_orders(id, order_code, daily_seq, items_snapshot, packaging_fee_eur, created_at)',
    )
    .eq('id', ticketId)
    .eq('restaurant_id', restaurantId)
    .maybeSingle();
  if (!data) return null;

  const takeawayOrder = data.online_takeaway_orders as unknown as
    | (Pick<OnlineTakeawayTicketSource, 'id' | 'items_snapshot' | 'packaging_fee_eur' | 'created_at'> & {
        order_code: string;
        daily_seq: number | null;
      })
    | null;

  let lines = data.lines as CheckoutInvoiceTicketLine[];
  if (lines.some(isInvoiceLineIncomplete)) {
    const orders = takeawayOrder
      ? buildOrdersFromOnlineTakeawaySnapshot(takeawayOrder)
      : await loadCustomerSessionOrders({
          admin,
          restaurantId,
          sessionId: data.session_id as string,
        });
    const filled = fillInvoiceTicketLines(
      lines,
      orders,
      await loadInvoiceItemCatalog(params, orders),
    );
    const changed = filled.some(
      (line, index) =>
        line.item_code !== lines[index]!.item_code || line.vat_rate !== lines[index]!.vat_rate,
    );
    if (changed) {
      const { error } = await admin
        .from('checkout_invoice_tickets')
        .update({ lines: filled })
        .eq('id', ticketId)
        .eq('restaurant_id', restaurantId);
      if (error) throw new Error(error.message);
    }
    lines = filled;
  }

  const split = data.bill_splits as unknown as { display_name: string | null } | null;
  const onlineTakeawayOrderId = (data.online_takeaway_order_id as string | null) ?? null;
  const billSplitId = (data.bill_split_id as string | null) ?? null;
  const tableDisplayName = takeawayOrder
    ? takeawayOrder.daily_seq != null
      ? formatOnlineTakeawayDailyLabel(takeawayOrder.daily_seq, 'pt')
      : `#${takeawayOrder.order_code}`
    : split?.display_name?.trim() || '—';

  return {
    id: data.id as string,
    session_id: (data.session_id as string | null) ?? null,
    bill_split_id: billSplitId,
    online_takeaway_order_id: onlineTakeawayOrderId,
    source_sale_id: (onlineTakeawayOrderId ?? billSplitId) as string,
    table_display_name: tableDisplayName,
    lines,
    gross_before_discount: Number(data.gross_before_discount).toFixed(2),
    discount_total: Number(data.discount_total).toFixed(2),
    gross_total: Number(data.gross_total).toFixed(2),
    payment_method: data.payment_method as BillSyncPaymentMethod,
    payment_lines: data.payment_lines as BillSyncPaymentLine[],
  };
}
