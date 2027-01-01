import type { SupabaseClient } from '@supabase/supabase-js';
import { parseRestaurantTimeZone } from '@/lib/zoned-time';
import type { BillSplit, Order, OrderItem, PrintJobType } from '@/types';
import { enqueueConsultaJob } from '@/lib/bill-sync-enqueue';
import { loadActiveBillSplitForSession } from '@/lib/checkout-active-bill-split';
import { billCouponTotal } from '@/lib/coupons/bill-coupons';
import { attachBillCoupons, loadRedeemedCoupons } from '@/lib/coupons/bill-coupons-server';
import {
  formatBuffetReceiptQtyLabel,
} from '@/lib/buffet-order';
import {
  formatBillSyncVatRate,
  type BillSyncPaymentLine,
} from '@/lib/bill-sync-payload';
import { billableLineAmount, buildPaperBillableSessionItems } from '@/lib/billable-session-lines';
import { isBuffetBaseItem } from '@/lib/order-items';
import { isRestaurantFeatureEnabled } from '@/lib/restaurant-features';
import {
  byItemPersonGrossLines,
  grossLineQuantityLabel,
} from '@/lib/checkout-split-person-lines';
import { normalizePrintLocale, type PrintLocale } from '@/lib/i18n';
import { couponRewardLabel } from '@/lib/i18n/coupon-messages';
import {
  EMPTY_ORDER_LINE_VAT_RATES,
  loadOrderLineVatRates,
  vatPercentForOrderItem,
  type OrderLineVatRates,
} from '@/lib/order-line-vat';
import { orderItemReceiptLineLabel } from '@/lib/menu-print-label';
import { centsToEuros } from '@/lib/money-allocation';
import { checkoutPayableAmount } from '@/lib/checkout-split-math';
import { receiptPayerNameForPrint } from '@/lib/receipt-payer-label';
import { resolveReceiptPrinterId } from '@/lib/restaurant-receipt-printers-server';
import {
  formatStationTicketOrderTime,
  guestCountFromTableOrders,
  stationTicketOrderTimeIso,
} from '@/lib/table-guest-count';
export type ReceiptVariant = 'pre_bill' | 'checkout_bill' | 'split_payment' | 'final';

/** Who triggered the print — only `automatic` is gated by bill_receipt_print. */
export type ReceiptPrintSource = 'automatic' | 'staff_manual';

/** Variants triggered by customer checkout flows; gated when printSource is automatic. */
const AUTOMATIC_BILL_RECEIPT_VARIANTS = new Set<ReceiptVariant>([
  'pre_bill',
  'split_payment',
  'final',
]);

export type OrderReceiptJobPayload = {
  order_id: string;
  locale: 'zh' | 'en' | 'pt';
  /** Agent routing id: cashier | station:{print_station_id} */
  receipt_printer_id?: string;
  receipt_variant: ReceiptVariant;
  table_id: string;
  display_name: string;
  guest_count?: number;
  payer_name?: string;
  order_time?: string;
  print_time?: string;
  /** Before coupons and discount; `amount_due` = what is really to pay. */
  subtotal: number;
  /** Coupons by name, each with what it takes off. */
  discounts?: Array<{ label: string; amount: number }>;
  amount_due: number;
  amount_paid?: number;
  payment_method?: string;
  /** Sole multi-tender rows (never one-line MIXED on ticket). */
  payment_lines?: BillSyncPaymentLine[];
  ordered_by?: string;
  /** Checkout confirm dedup; ignored by print agent */
  idempotency_key?: string;
  /** Chinese bitmap TrueType size (px); agent default 24 when omitted. */
  lines: Array<{
    item_index: number;
    display_name: string;
    qty: number;
    unit_price: number;
    note?: string;
    /** Snapshot IVA percent string e.g. "13.00" (fail-closed when missing at enqueue). */
    vat_rate?: string;
    /** by_item split receipts: person's share of dish qty (e.g. 1/3) for thermal Qty column */
    share_qty_label?: string;
  }>;
};

function buffetReceiptShareQtyLabel(item: OrderItem): string | undefined {
  if (!isBuffetBaseItem(item)) return undefined;
  const label = formatBuffetReceiptQtyLabel(item.adult_count ?? 0, item.child_count ?? 0);
  return label || undefined;
}

function receiptLineFromOrderItem(
  item: OrderItem,
  itemIndex: number,
  locale: PrintLocale,
  vatRate?: string,
): OrderReceiptJobPayload['lines'][number] {
  const share_qty_label = buffetReceiptShareQtyLabel(item);
  return {
    item_index: itemIndex,
    display_name: orderItemReceiptLineLabel(item, locale),
    qty: item.qty,
    unit_price: item.price,
    ...(vatRate ? { vat_rate: vatRate } : {}),
    ...(share_qty_label ? { share_qty_label } : {}),
  };
}

/** Receipt `vat_rate` string from the sole line IVA lookup; null = unknown. */
function vatRateStringForItem(item: OrderItem, vatRates: OrderLineVatRates): string | null {
  const rate = vatPercentForOrderItem(item, vatRates);
  if (rate == null) return null;
  try {
    return formatBillSyncVatRate(rate);
  } catch {
    return null;
  }
}

/** Merge key for billable menu lines (notes ignored). */
export { billableMenuItemMergeKey as receiptMenuItemMergeKey } from '@/lib/billable-session-lines';

export function buildReceiptLinesFromOrders(
  orders: Order[],
  locale: PrintLocale = 'pt',
  vatRates: OrderLineVatRates = EMPTY_ORDER_LINE_VAT_RATES,
): OrderReceiptJobPayload['lines'] | { error: string } {
  const lines: OrderReceiptJobPayload['lines'] = [];
  let itemIndex = 0;

  for (const row of buildPaperBillableSessionItems(orders)) {
    itemIndex += 1;
    const amount = billableLineAmount(row);
    const qty = Math.max(0, Number(row.item.qty) || 0);
    // One receipt row per dish (no free/overage split); unit carries the billable average.
    const unitPrice = qty > 0 ? amount / qty : 0;
    const item =
      unitPrice === row.item.price ? row.item : { ...row.item, price: unitPrice };
    const vat_rate = vatRateStringForItem(item, vatRates);
    if (!vat_rate) return { error: 'missing_vat_rate' };
    lines.push(receiptLineFromOrderItem(item, itemIndex, locale, vat_rate));
  }

  return lines;
}

/** Lines for one split row (by-item); empty for even → amount-only slip. */
export function buildSplitPersonReceiptLines(
  split: BillSplit,
  personIndex: number,
  orders: Order[],
  locale: PrintLocale = 'pt',
  vatRates: OrderLineVatRates = EMPTY_ORDER_LINE_VAT_RATES,
): OrderReceiptJobPayload['lines'] | { error: string } {
  const lines: OrderReceiptJobPayload['lines'] = [];
  for (const row of byItemPersonGrossLines(split, personIndex, orders)) {
    const vat_rate = vatRateStringForItem(row.catalogLine, vatRates);
    if (!vat_rate) return { error: 'missing_vat_rate' };
    lines.push({
      item_index: lines.length + 1,
      display_name: orderItemReceiptLineLabel(row.catalogLine, locale),
      qty: 1,
      unit_price: centsToEuros(row.cents),
      vat_rate,
      share_qty_label: grossLineQuantityLabel(row),
    });
  }
  return lines;
}

/** Stable key for checkout automatic receipt jobs (call-bill / split / final dedup). */
export function checkoutReceiptIdempotencyKey(
  variant: ReceiptVariant,
  billSplitId: string,
  personIndex?: number,
  collectedPaymentId?: string | null,
  /** A new call with other coupons is another sheet. */
  couponIds: readonly string[] = [],
): string | undefined {
  if (variant === 'pre_bill') {
    return ['checkout', billSplitId, 'pre_bill', ...couponIds].join(':');
  }
  if (variant === 'split_payment' && personIndex != null && personIndex >= 0) {
    const paymentSuffix = collectedPaymentId?.trim()
      ? `:payment:${collectedPaymentId.trim()}`
      : '';
    return `checkout:${billSplitId}:split:${personIndex}${paymentSuffix}`;
  }
  if (variant === 'final') {
    return `checkout:${billSplitId}:final`;
  }
  return undefined;
}

async function findCheckoutReceiptJobId(
  admin: SupabaseClient,
  restaurantId: string,
  idempotencyKey: string,
  jobType: PrintJobType,
): Promise<string | null> {
  const { data, error } = await admin
    .from('print_jobs')
    .select('id')
    .eq('restaurant_id', restaurantId)
    .eq('type', jobType)
    .in('status', ['pending', 'processing', 'done'])
    .eq('payload->>idempotency_key', idempotencyKey)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !data?.id) return null;
  return data.id as string;
}

type EnqueueParams = {
  admin: SupabaseClient;
  restaurantId: string;
  printLocale: string | null;
  sessionId: string;
  tableId: string;
  tableDisplayName: string;
  variant: ReceiptVariant;
  payerName?: string;
  personAmount?: number;
  billSplitId?: string;
  personIndex?: number;
  amountPaid?: number;
  paymentMethod?: string;
  paymentLines?: BillSyncPaymentLine[] | null;
  /** From checkout picker: `cashier` or `station:{print_station_id}` */
  receiptPrinterId?: string;
  /** Bill snapshot order ids; falls back to bill_splits.order_ids when billSplitId is set */
  orderIds?: string[];
  /** Ledger row id for split_payment dedup across continuation collections */
  collectedPaymentId?: string | null;
  /** Checkout dashboard discount % for checkout_bill (matches「应收」). */
  discountRate?: number;
  /** Default `automatic` — staff dashboard manual print passes `staff_manual`. */
  printSource?: ReceiptPrintSource;
};

/** Load session orders for receipt printing (no table_number filter — avoids missing merged/transferred orders). */
export async function loadOrdersForReceiptPrint(
  admin: SupabaseClient,
  restaurantId: string,
  sessionId: string,
  orderIds?: string[],
): Promise<{ orders: Order[] | null; error: string | null }> {
  let query = admin
    .from('orders')
    .select('id, status, items, created_at, updated_at')
    .eq('restaurant_id', restaurantId);

  const ids = orderIds?.filter(Boolean);
  if (ids?.length) {
    query = query.in('id', ids);
  } else {
    query = query.eq('session_id', sessionId);
  }

  const { data, error } = await query.order('created_at', { ascending: true });
  if (error) return { orders: null, error: error.message };
  return { orders: (data || []) as Order[], error: null };
}

export async function enqueueReceiptPrint(
  params: EnqueueParams,
): Promise<
  | { ok: true; job_id: string; deduped?: boolean }
  | { ok: true; skipped: true }
  | { ok: false; status: number; code: string; message?: string }
> {
  const {
    admin,
    restaurantId,
    printLocale,
    sessionId,
    tableId,
    tableDisplayName,
    variant,
    payerName,
    personAmount,
    billSplitId,
    personIndex,
    amountPaid,
    paymentMethod,
    paymentLines,
    receiptPrinterId,
    orderIds: orderIdsParam,
    discountRate = 0,
    collectedPaymentId,
    printSource = 'automatic',
  } = params;

  const { data: restaurantRow, error: restaurantErr } = await admin
    .from('restaurants')
    .select('feature_flags, print_agent_config, timezone')
    .eq('id', restaurantId)
    .maybeSingle();
  if (restaurantErr) {
    return {
      ok: false,
      status: 500,
      code: 'restaurant_load_failed',
      message: restaurantErr.message,
    };
  }
  if (
    printSource === 'automatic' &&
    AUTOMATIC_BILL_RECEIPT_VARIANTS.has(variant) &&
    !isRestaurantFeatureEnabled(restaurantRow?.feature_flags, 'bill_receipt_print')
  ) {
    return { ok: true, skipped: true };
  }

  // Store on signed bills: before payment the fiscal agent signs and prints; after it, only invoices.
  if (isRestaurantFeatureEnabled(restaurantRow?.feature_flags, 'consulta_via_fiscal')) {
    if (variant !== 'pre_bill') return { ok: false, status: 409, code: 'unsigned_bill_disabled' };
    return enqueueConsultaJob({
      admin,
      restaurantId,
      sessionId,
      tableDisplayName,
      skipUnchanged: printSource === 'automatic',
    });
  }

  const locale = normalizePrintLocale(printLocale);
  const jobType: PrintJobType = variant === 'pre_bill' ? 'pre_bill' : 'order_receipt';

  let billSplit: BillSplit | null = null;
  if (billSplitId) {
    const { data: split, error: splitErr } = await admin
      .from('bill_splits')
      .select('*')
      .eq('id', billSplitId)
      .eq('restaurant_id', restaurantId)
      .maybeSingle();
    if (splitErr || !split) {
      return { ok: false, status: 404, code: 'bill_split_not_found' };
    }
    billSplit = split as BillSplit;
  }

  const orderIds =
    orderIdsParam?.length ? orderIdsParam : billSplit?.order_ids?.length ? billSplit.order_ids : undefined;

  const { orders, error: oErr } = await loadOrdersForReceiptPrint(
    admin,
    restaurantId,
    sessionId,
    orderIds,
  );

  if (oErr) {
    return { ok: false, status: 500, code: 'orders_load_failed', message: oErr };
  }
  if (!orders?.length) {
    return { ok: false, status: 404, code: 'no_orders' };
  }

  const orderRows = orders as Order[];
  // Coupons belong to the whole table: selected ones before payment, used ones on a reprint.
  const plan = billSplit ?? (await loadActiveBillSplitForSession({ admin, restaurantId, sessionId }));
  const [[priced], redeemed] =
    variant === 'split_payment'
      ? [[], []]
      : await Promise.all([
          attachBillCoupons(admin, plan ? [plan] : [], { orders: orderRows }),
          loadRedeemedCoupons(admin, restaurantId, sessionId),
        ]);
  const coupons = [...(priced?.coupons ?? []), ...redeemed].filter(
    (coupon) => coupon.discount_eur > 0,
  );

  const idempotencyKey =
    billSplitId != null
      ? checkoutReceiptIdempotencyKey(
          variant,
          billSplitId,
          personIndex,
          collectedPaymentId,
          coupons.map((coupon) => coupon.coupon_id),
        )
      : undefined;
  if (idempotencyKey) {
    const existingId = await findCheckoutReceiptJobId(
      admin,
      restaurantId,
      idempotencyKey,
      jobType,
    );
    if (existingId) {
      return { ok: true, job_id: existingId, deduped: true };
    }
  }

  const vatRates = await loadOrderLineVatRates(admin, restaurantId, orderRows);

  const linesResult = buildReceiptLinesFromOrders(orderRows, locale, vatRates);
  if ('error' in linesResult) {
    return { ok: false, status: 400, code: linesResult.error };
  }
  let lines = linesResult;
  let amountDue = lines.reduce((sum, ln) => sum + ln.unit_price * ln.qty, 0);

  if (variant === 'split_payment') {
    if (billSplitId == null || personIndex == null || personIndex < 0) {
      return { ok: false, status: 400, code: 'missing_split_target' };
    }
    if (!billSplit) {
      return { ok: false, status: 404, code: 'bill_split_not_found' };
    }
    const shareLines = buildSplitPersonReceiptLines(
      billSplit,
      personIndex,
      orderRows,
      locale,
      vatRates,
    );
    if ('error' in shareLines) {
      return { ok: false, status: 400, code: shareLines.error };
    }
    lines = shareLines;
    const rowAmount = Number(billSplit.result?.[personIndex]?.amount ?? personAmount ?? 0);
    amountDue = rowAmount;
  }

  if (variant === 'checkout_bill' && billSplit) {
    amountDue = checkoutPayableAmount(billSplit, discountRate);
  }

  if (lines.length === 0 && variant === 'pre_bill') {
    return { ok: false, status: 404, code: 'no_billable_items' };
  }

  // Sole stamp path: explicit → Dashboard default → first mapped station.
  const printerId = await resolveReceiptPrinterId(
    admin,
    restaurantId,
    receiptPrinterId,
    printLocale,
  );
  const explicitPrinter = receiptPrinterId?.trim();
  if (explicitPrinter && !printerId) {
    return { ok: false, status: 400, code: 'invalid_receipt_printer' };
  }

  const guestCount = guestCountFromTableOrders(orderRows);
  const firstOrder = orderRows[0]!;
  const allItems = orderRows.flatMap((o) => o.items || []);
  const orderTimeIso = stationTicketOrderTimeIso(allItems, 'legacy', firstOrder.created_at);
  const timeZone = parseRestaurantTimeZone(restaurantRow?.timezone);
  const orderTime = formatStationTicketOrderTime(orderTimeIso, timeZone);
  const printTime = formatStationTicketOrderTime(new Date().toISOString(), timeZone);

  const subtotal = variant === 'split_payment' ? amountDue : lines.reduce((s, ln) => s + ln.unit_price * ln.qty, 0);
  const due =
    (variant === 'final' && amountPaid != null ? subtotal : amountDue) - billCouponTotal(coupons);

  const splitPayerPrinted =
    variant === 'split_payment'
      ? receiptPayerNameForPrint(
          payerName,
          personIndex != null && personIndex >= 0 ? personIndex : 0,
          printLocale,
        )
      : undefined;

  const payload: OrderReceiptJobPayload = {
    order_id: firstOrder.id,
    locale,
    ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}),
    ...(printerId ? { receipt_printer_id: printerId } : {}),
    receipt_variant: variant,
    table_id: tableId,
    display_name: tableDisplayName,
    ...(guestCount > 0 && variant !== 'split_payment' ? { guest_count: guestCount } : {}),
    ...(splitPayerPrinted ? { payer_name: splitPayerPrinted } : {}),
    ...(orderTime ? { order_time: orderTime } : {}),
    print_time: printTime,
    subtotal,
    ...(coupons.length > 0
      ? {
          discounts: coupons.map((coupon) => ({
            label: couponRewardLabel(locale, coupon),
            amount: coupon.discount_eur,
          })),
        }
      : {}),
    amount_due: due,
    lines,
    ordered_by: 'Customer/Merchant',
    ...(variant !== 'pre_bill' &&
    variant !== 'checkout_bill' &&
    amountPaid != null &&
    amountPaid > 0
      ? {
          amount_paid: amountPaid,
          payment_method: paymentMethod?.trim() || 'CASH',
          ...(paymentLines?.length ? { payment_lines: paymentLines } : {}),
        }
      : {}),
  };

  const { data: inserted, error: insErr } = await admin
    .from('print_jobs')
    .insert({
      restaurant_id: restaurantId,
      type: jobType,
      status: 'pending',
      payload,
    })
    .select('id')
    .single();

  if (insErr || !inserted) {
    return { ok: false, status: 500, code: 'insert_failed', message: insErr?.message };
  }

  return { ok: true, job_id: inserted.id as string };
}
