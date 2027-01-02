/**
 * Sole source of checkout ticket money: one collection → one ticket → at most one invoice.
 * See docs/technical/checkout-invoice-ticket-plan.zh.md §3–§4.
 *
 * {@link buildCheckoutSeatGrossLines} = what one seat ate, before discount (receipt + history).
 * {@link buildCheckoutInvoiceTicket} = the same lines minus earlier tickets, with the discount
 * spread per line and every total proven equal to the amount collected.
 * {@link buildConsultaBill} = the whole meal before payment, priced by the same line step.
 */
import {
  allocateByItemShareAmounts,
  buffetShareUnitPrice,
  buildByItemAllocationsFromPersons,
  type BuffetGuestType,
} from '@/lib/bill-split-by-item';
import {
  buildByItemLineSpecs,
  buildByItemSplitOrderLines,
  byItemSplitLineFromOrderLine,
  type BillSplitOrderLine,
} from '@/lib/bill-split-by-item-lines';
import {
  formatBillSyncVatRate,
  validatePaymentLinesForMethod,
  type BillSyncPaymentLine,
  type BillSyncPaymentMethod,
} from '@/lib/bill-sync-payload';
import {
  billableLineAmount,
  billableRowFromCatalogLine,
  byItemSplitTargetQty,
  chargeableShareOf,
} from '@/lib/billable-session-lines';
import { coerceCartPrice } from '@/lib/cart-totals';
import type { SessionCollectedPayment } from '@/lib/checkout-session-payments';
import { discountedObligationAmount } from '@/lib/checkout-split-math';
import { resolveCheckoutSeatDues } from '@/lib/checkout-split-settlement';
import { buildTakeawayChargeItem, TAKEAWAY_ITEM_CODE } from '@/lib/checkout-takeaway';
import {
  billCouponTotal,
  resolveCouponDiscounts,
  type BillCoupon,
  type CouponBillLine,
} from '@/lib/coupons/bill-coupons';
import type { CouponReward } from '@/lib/coupons/coupon-rules';
import { resolveMenuItemCode } from '@/lib/menu-item-code';
import { resolveMenuItemLocalizedName } from '@/lib/menu-item-display';
import { allocateProportionalCents, centsToEuros, eurosToCents } from '@/lib/money-allocation';
import { isBuffetBaseItem, isTakeawayChargeItem } from '@/lib/order-items';
import { vatPercentForOrderItem, type OrderLineVatRates } from '@/lib/order-line-vat';
import {
  addRationals,
  normalizeRational,
  rationalFromInt,
  rationalFromNumber,
  type Rational,
} from '@/lib/rational-qty';
import { splitResultTicketKey } from '@/lib/split-party-id';
import type { BillSplit, Order, OrderItem, SplitPerson, SplitResult } from '@/types';

export type CheckoutTicketSplit = Pick<
  BillSplit,
  'split_mode' | 'persons' | 'result' | 'total_amount' | 'discount_rate' | 'coupons'
>;

/** One dish (or one buffet guest band) of a seat, before discount. */
export type CheckoutGrossLine = {
  /** Catalog key; buffet adds `:adult` / `:child` because the two bands price differently. */
  lineKey: string;
  catalogLine: BillSplitOrderLine;
  guestType?: BuffetGuestType;
  qty: Rational;
  /** Menu price — read from the order, never derived from an amount. */
  unitPrice: number;
  cents: number;
};

export type CheckoutInvoiceTicketLine = {
  line_key: string;
  /** Null when the dish has no code yet; collection must not be blocked by it. */
  item_code: string | null;
  name: string;
  /** Percent points ("13.00"); null when the dish has no rate yet. */
  vat_rate: string | null;
  /** Up to 4 decimals. */
  qty: string;
  unit_price_gross: string;
  line_before_discount: string;
  discount_amount: string;
  line_gross: string;
};

/** Dishes and totals, whether paid (ticket) or not yet (pre-bill). */
export type CheckoutBillContent = {
  lines: CheckoutInvoiceTicketLine[];
  gross_before_discount: string;
  discount_total: string;
  gross_total: string;
};

export type CheckoutInvoiceTicket = CheckoutBillContent & {
  /** Null for whole-table and for several seats collected at once. */
  party_id: string | null;
  payment_method: BillSyncPaymentMethod;
  payment_lines: BillSyncPaymentLine[];
  /** Redeemed by this collection; their amounts are already in the lines' discounts. */
  coupons: Array<{ coupon_id: string; amount: number }>;
};

export type CheckoutInvoiceTicketError =
  /** `partyIds` is empty, repeated, or not on this bill. */
  | 'seat_not_found'
  /** Buffet line amount ≠ heads × adult/child price. */
  | 'buffet_price_mismatch'
  /** Dishes no longer add up to the bill total. */
  | 'bill_total_mismatch'
  /** A seat's dishes do not add up to that seat's stored amount. */
  | 'seat_total_mismatch'
  /** A share's amount is not its portion × menu price. */
  | 'line_price_mismatch'
  /** Earlier tickets do not cover exactly the dishes this seat already paid for. */
  | 'prior_tickets_mismatch'
  /** A selected coupon does not fit this bill any more. */
  | 'coupon_not_satisfied'
  | 'nothing_due'
  /** Amount being collected ≠ amount due. */
  | 'collected_amount_mismatch'
  | 'payment_lines_mismatch';

export type BuildCheckoutInvoiceTicketInput = {
  split: CheckoutTicketSplit;
  orders: Order[];
  /** Seats paid by this collection (`result[].party_id`). */
  partyIds: readonly string[];
  /** Every payment already collected in this session. */
  collectedPayments: SessionCollectedPayment[];
  /** Tickets already stored for these same seats. */
  priorTickets?: ReadonlyArray<Pick<CheckoutInvoiceTicket, 'lines'>>;
  collectedAmount: number;
  paymentMethod: BillSyncPaymentMethod;
  paymentLines: BillSyncPaymentLine[];
} & InvoiceItemCatalog;

/** Where item codes and VAT rates come from. */
export type InvoiceItemCatalog = {
  itemCodeByMenuId: Record<string, string>;
  vatRates: OrderLineVatRates;
};

export type BuildCheckoutInvoiceTicketResult =
  | { ok: true; ticket: CheckoutInvoiceTicket }
  | { ok: false; error: CheckoutInvoiceTicketError };

/**
 * Sole fiscal item_code for a billable line (menu snapshot, buffet_base, or take-away).
 * Buffet: stable `BF` + first 8 hex of buffet uuid + `A`|`C` (adult|child).
 * Never mint a bare BF######## — adult/child must not share one code.
 */
function resolveBillSyncItemCode(
  item: OrderItem,
  itemCodeByMenuId: Record<string, string>,
  buffetGuest?: BuffetGuestType | null,
): string {
  if (isTakeawayChargeItem(item)) return TAKEAWAY_ITEM_CODE;
  const fromMenu = (resolveMenuItemCode(item, itemCodeByMenuId) ?? '').trim();
  if (fromMenu) return fromMenu;
  if (!isBuffetBaseItem(item)) return '';
  if (buffetGuest !== 'adult' && buffetGuest !== 'child') return '';
  const buffetId = (item.buffet_id || item.id.replace(/^buffet:/, '')).replace(/-/g, '');
  if (buffetId.length < 8) return '';
  const suffix = buffetGuest === 'child' ? 'C' : 'A';
  return `BF${buffetId.slice(0, 8).toUpperCase()}${suffix}`;
}

/** Quantities are stored with 4 decimals; compare them as integers. */
const QTY_SCALE = 10_000;
/** Below this (0.001 portion) a quantity change is only the 4-decimal rounding. */
const QTY_ROUNDING = 10;

function scaledQty(qty: Rational): number {
  return Math.round((qty.num * QTY_SCALE) / qty.den);
}

function formatScaledQty(scaled: number): string {
  return String(scaled / QTY_SCALE);
}

function formatCents(cents: number): string {
  return centsToEuros(cents).toFixed(2);
}

function sumCents(lines: ReadonlyArray<{ cents: number }>): number {
  return lines.reduce((sum, line) => sum + line.cents, 0);
}

function sumSeatCents(seats: readonly SplitResult[]): number {
  return seats.reduce((sum, seat) => sum + eurosToCents(seat.amount), 0);
}

/** Every charged line of the bill, buffet split into adult / child. */
function buildBillGrossLines(orders: Order[]): CheckoutGrossLine[] {
  return buildByItemSplitOrderLines(orders).flatMap((catalogLine): CheckoutGrossLine[] => {
    if (isBuffetBaseItem(catalogLine)) {
      return (['adult', 'child'] as const).flatMap((guestType) => {
        const heads = (guestType === 'adult' ? catalogLine.adult_count : catalogLine.child_count) ?? 0;
        const unitPrice = buffetShareUnitPrice(catalogLine, guestType);
        if (heads <= 0) return [];
        return [
          {
            lineKey: `${catalogLine.key}:${guestType}`,
            catalogLine,
            guestType,
            qty: rationalFromInt(heads),
            unitPrice,
            cents: eurosToCents(unitPrice * heads),
          },
        ];
      });
    }
    const row = billableRowFromCatalogLine(catalogLine);
    return [
      {
        lineKey: catalogLine.key,
        catalogLine,
        qty: rationalFromNumber(byItemSplitTargetQty(row)),
        unitPrice: menuUnitPrice(catalogLine),
        cents: eurosToCents(billableLineAmount(row)),
      },
    ];
  });
}

function couponLine(line: CheckoutGrossLine): CouponBillLine {
  return {
    lineKey: line.lineKey,
    menuItemId: line.catalogLine.id,
    guestType: line.guestType,
    units: Math.floor(line.qty.num / line.qty.den),
    unitCents: eurosToCents(line.unitPrice),
    cents: line.cents,
  };
}

/** The bill as coupons see it. */
export function buildCouponBillLines(orders: Order[]): CouponBillLine[] {
  return buildBillGrossLines(orders).map(couponLine);
}

/** Sushi limited dishes bill the over-limit price; every other dish its own price. */
function menuUnitPrice(catalogLine: BillSplitOrderLine): number {
  return chargeableShareOf(catalogLine)?.unitPrice ?? coerceCartPrice(catalogLine.price);
}

/** By-item: the shares these seats claimed. Unclaimed portions belong to nobody. */
function buildByItemGrossLines(
  persons: SplitPerson[],
  orders: Order[],
  seats: ReadonlyArray<Pick<SplitResult, 'name' | 'party_id'>>,
): CheckoutGrossLine[] {
  const seatKeys = new Set(seats.map(splitResultTicketKey));
  const catalogLines = buildByItemSplitOrderLines(orders);
  const allocations = buildByItemAllocationsFromPersons(
    persons,
    buildByItemLineSpecs(catalogLines),
  );
  const merged = new Map<string, CheckoutGrossLine>();

  for (const catalogLine of catalogLines) {
    const shares = (allocations[catalogLine.key] ?? []).filter((share) => share.qty.num > 0);
    const amounts = allocateByItemShareAmounts(byItemSplitLineFromOrderLine(catalogLine, ''), shares);
    const isBuffet = isBuffetBaseItem(catalogLine);

    shares.forEach((share, index) => {
      if (!seatKeys.has(splitResultTicketKey(share))) return;
      const guestType = isBuffet ? (share.guestType ?? 'adult') : undefined;
      const lineKey = guestType ? `${catalogLine.key}:${guestType}` : catalogLine.key;
      const cents = eurosToCents(amounts[index] ?? 0);
      const existing = merged.get(lineKey);
      if (existing) {
        existing.qty = addRationals(existing.qty, share.qty);
        existing.cents += cents;
        return;
      }
      merged.set(lineKey, {
        lineKey,
        catalogLine,
        ...(guestType ? { guestType } : {}),
        qty: share.qty,
        unitPrice: guestType
          ? buffetShareUnitPrice(catalogLine, guestType)
          : menuUnitPrice(catalogLine),
        cents,
      });
    });
  }

  return Array.from(merged.values());
}

/** Even: the seats' stored amount is fixed first, then spread over the dishes by price. */
function buildEvenGrossLines(
  split: CheckoutTicketSplit,
  orders: Order[],
  seats: readonly SplitResult[],
): CheckoutGrossLine[] {
  const billLines = buildBillGrossLines(orders);
  const cents = allocateProportionalCents(
    sumSeatCents(seats),
    billLines.map((line) => line.cents),
    (index) => billLines[index]!.lineKey,
  );
  const seatCount = split.result.length;
  return billLines.map((line, index) => ({
    ...line,
    qty: normalizeRational({
      num: line.qty.num * seats.length,
      den: line.qty.den * seatCount,
    }),
    cents: cents[index]!,
  }));
}

/**
 * Sole "which dishes, how much, before discount" for one or more seats of a bill.
 * Everything these seats have on the bill, including what they already paid.
 */
export function buildCheckoutSeatGrossLines(
  split: CheckoutTicketSplit,
  orders: Order[],
  seats: readonly SplitResult[],
): CheckoutGrossLine[] {
  const lines =
    split.split_mode === 'by_item'
      ? buildByItemGrossLines(split.persons ?? [], orders, seats)
      : split.split_mode === 'even'
        ? buildEvenGrossLines(split, orders, seats)
        : buildBillGrossLines(orders);
  return lines.filter((line) => line.cents > 0);
}

type TicketGrossLine = Omit<CheckoutGrossLine, 'qty'> & { scaledQty: number };

/** Drop what earlier tickets already covered. Null = earlier tickets do not fit these dishes. */
function subtractPriorTickets(
  lines: readonly CheckoutGrossLine[],
  priorTickets: BuildCheckoutInvoiceTicketInput['priorTickets'] = [],
): TicketGrossLine[] | null {
  const prior = new Map<string, { scaledQty: number; cents: number }>();
  for (const line of priorTickets.flatMap((ticket) => ticket.lines)) {
    const sum = prior.get(line.line_key) ?? { scaledQty: 0, cents: 0 };
    sum.scaledQty += Math.round(Number(line.qty) * QTY_SCALE);
    sum.cents += eurosToCents(Number(line.line_before_discount));
    prior.set(line.line_key, sum);
  }

  const fresh: TicketGrossLine[] = [];
  for (const { qty, ...line } of lines) {
    const paid = prior.get(line.lineKey) ?? { scaledQty: 0, cents: 0 };
    prior.delete(line.lineKey);
    const newQty = scaledQty(qty) - paid.scaledQty;
    const newCents = line.cents - paid.cents;
    const sameQty = Math.abs(newQty) <= QTY_ROUNDING;
    if (sameQty && newCents === 0) continue;
    if (sameQty || newQty < 0 || newCents < 0) return null;
    fresh.push({ ...line, scaledQty: newQty, cents: newCents });
  }
  return prior.size > 0 ? null : fresh.filter((line) => line.cents > 0);
}

function invoiceFieldsOf(
  line: Pick<CheckoutGrossLine, 'catalogLine' | 'guestType'>,
  catalog: InvoiceItemCatalog,
): Pick<CheckoutInvoiceTicketLine, 'item_code' | 'vat_rate'> {
  const vat = vatPercentForOrderItem(line.catalogLine, catalog.vatRates);
  return {
    item_code:
      resolveBillSyncItemCode(line.catalogLine, catalog.itemCodeByMenuId, line.guestType) || null,
    vat_rate: vat == null ? null : formatBillSyncVatRate(vat),
  };
}

/** Lines that had no code or VAT rate when collected, completed from today's menu. Money is untouched. */
export function fillInvoiceTicketLines(
  lines: readonly CheckoutInvoiceTicketLine[],
  orders: Order[],
  catalog: InvoiceItemCatalog,
): CheckoutInvoiceTicketLine[] {
  const billLines = new Map(buildBillGrossLines(orders).map((line) => [line.lineKey, line]));
  return lines.map((line) => {
    const billLine = billLines.get(line.line_key);
    if (!billLine || !isInvoiceLineIncomplete(line)) return line;
    const fields = invoiceFieldsOf(billLine, catalog);
    return {
      ...line,
      item_code: line.item_code ?? fields.item_code,
      vat_rate: line.vat_rate ?? fields.vat_rate,
    };
  });
}

export function isInvoiceLineIncomplete(
  line: Pick<CheckoutInvoiceTicketLine, 'item_code' | 'vat_rate'>,
): boolean {
  return line.item_code == null || line.vat_rate == null;
}

function paymentLinesMatch(
  method: BillSyncPaymentMethod,
  lines: BillSyncPaymentLine[],
  dueCents: number,
): boolean {
  const total = lines.reduce((sum, line) => sum + eurosToCents(Number(line.amount)), 0);
  if (total !== dueCents) return false;
  if (method !== 'MIXED') return lines.every((line) => line.method === method);
  return validatePaymentLinesForMethod(method, lines, centsToEuros(dueCents)) === null;
}

/** Buffet lines whose adult / child bands do not add up to what the bill charges for them. */
function buffetPricesAddUp(orders: Order[], billLines: readonly CheckoutGrossLine[]): boolean {
  return buildByItemSplitOrderLines(orders)
    .filter(isBuffetBaseItem)
    .every((catalogLine) => {
      const bands = billLines.filter((line) => line.catalogLine.key === catalogLine.key);
      const amount = billableLineAmount(billableRowFromCatalogLine(catalogLine));
      return sumCents(bands) === eurosToCents(amount);
    });
}

/**
 * Sole lines → document content: coupons first take their part of each dish (`couponCents`, same
 * order as `lines`), the staff discount is spread over what is left; writes code, VAT and amounts.
 */
function billContent(
  lines: readonly TicketGrossLine[],
  couponCents: readonly number[],
  dueCents: number,
  catalog: InvoiceItemCatalog,
): CheckoutBillContent {
  const beforeCents = sumCents(lines);
  const discountCents = beforeCents - dueCents;
  const discounts = allocateProportionalCents(
    discountCents - couponCents.reduce((sum, cents) => sum + cents, 0),
    lines.map((line, index) => line.cents - couponCents[index]!),
    (index) => lines[index]!.lineKey,
  ).map((cents, index) => cents + couponCents[index]!);
  return {
    lines: lines.map((line, index) => {
      const { item_code, vat_rate } = invoiceFieldsOf(line, catalog);
      return {
        line_key: line.lineKey,
        item_code,
        name: resolveMenuItemLocalizedName(line.catalogLine, 'pt'),
        vat_rate,
        qty: formatScaledQty(line.scaledQty),
        unit_price_gross: formatCents(eurosToCents(line.unitPrice)),
        line_before_discount: formatCents(line.cents),
        discount_amount: formatCents(discounts[index]!),
        line_gross: formatCents(line.cents - discounts[index]!),
      };
    }),
    gross_before_discount: formatCents(beforeCents),
    discount_total: formatCents(discountCents),
    gross_total: formatCents(dueCents),
  };
}

/** The whole meal as it stands now, before payment. Payments already taken do not shorten it. */
export function buildConsultaBill(
  input: {
    orders: Order[];
    discountRate: number;
    /** Selected for this bill; one the bill does not satisfy takes nothing off. */
    coupons: readonly BillCoupon[];
  } & InvoiceItemCatalog,
):
  | { ok: true; bill: CheckoutBillContent }
  | { ok: false; error: 'nothing_due' | 'buffet_price_mismatch' } {
  const billLines = buildBillGrossLines(input.orders);
  if (!buffetPricesAddUp(input.orders, billLines)) {
    return { ok: false, error: 'buffet_price_mismatch' };
  }
  const chargedLines = billLines.filter((line) => line.cents > 0);
  const coupons = resolveCouponDiscounts(chargedLines.map(couponLine), input.coupons);
  const charged = chargedLines.map(({ qty, ...line }) => ({ ...line, scaledQty: scaledQty(qty) }));
  const dueCents =
    eurosToCents(
      discountedObligationAmount(centsToEuros(sumCents(charged)), input.discountRate),
    ) - coupons.lineCents.reduce((sum, cents) => sum + cents, 0);
  if (dueCents <= 0) return { ok: false, error: 'nothing_due' };
  return { ok: true, bill: billContent(charged, coupons.lineCents, dueCents, input) };
}

/** Sole ticket builder. Any amount that does not add up is an error, never adjusted to fit. */
export function buildCheckoutInvoiceTicket(
  input: BuildCheckoutInvoiceTicketInput,
): BuildCheckoutInvoiceTicketResult {
  const { split, orders, partyIds, priorTickets = [] } = input;
  const fail = (error: CheckoutInvoiceTicketError) => ({ ok: false as const, error });

  const seatIndexes = partyIds.map((id) => split.result.findIndex((row) => row.party_id === id));
  if (
    seatIndexes.length === 0 ||
    seatIndexes.includes(-1) ||
    new Set(seatIndexes).size !== seatIndexes.length
  ) {
    return fail('seat_not_found');
  }
  const seats = seatIndexes.map((index) => split.result[index]!);

  const billLines = buildBillGrossLines(orders);
  if (!buffetPricesAddUp(orders, billLines)) return fail('buffet_price_mismatch');
  const billCents = sumCents(billLines);
  if (billCents !== eurosToCents(split.total_amount)) return fail('bill_total_mismatch');

  const seatLines = buildCheckoutSeatGrossLines(split, orders, seats);
  const resultCents = sumSeatCents(split.result);
  if (
    sumCents(seatLines) !== sumSeatCents(seats) ||
    (split.split_mode === 'by_item' ? resultCents > billCents : resultCents !== billCents)
  ) {
    return fail('seat_total_mismatch');
  }
  // Rounding only: one cent for the dish itself, one per seat, one per earlier payment.
  const priced = (line: CheckoutGrossLine) =>
    Math.abs((line.unitPrice * 100 * line.qty.num) / line.qty.den - line.cents) <=
    seats.length + priorTickets.length + 1;
  if (!seatLines.every(priced)) return fail('line_price_mismatch');

  const coupons = split.coupons ?? [];
  const { couponCents, lineCents } = resolveCouponDiscounts(seatLines.map(couponLine), coupons);
  if (couponCents.includes(0)) return fail('coupon_not_satisfied');
  const couponCentsByLine = new Map(
    seatLines.map((line, index) => [line.lineKey, lineCents[index]!]),
  );

  const dues = resolveCheckoutSeatDues({
    resultRows: split.result,
    payments: input.collectedPayments,
    discountRate: split.discount_rate ?? 0,
    billTotalAmount: split.total_amount,
    selectedCouponAmount: billCouponTotal(coupons),
  });
  const sumDues = (field: 'due' | 'unpaidGross') =>
    seatIndexes.reduce((sum, index) => sum + eurosToCents(dues[index]![field]), 0);
  const dueCents = sumDues('due');
  if (dueCents <= 0) return fail('nothing_due');
  if (dueCents !== eurosToCents(input.collectedAmount)) return fail('collected_amount_mismatch');
  if (!paymentLinesMatch(input.paymentMethod, input.paymentLines, dueCents)) {
    return fail('payment_lines_mismatch');
  }

  const ticketLines = subtractPriorTickets(seatLines, priorTickets);
  if (!ticketLines) return fail('prior_tickets_mismatch');
  if (sumCents(ticketLines) !== sumDues('unpaidGross')) return fail('prior_tickets_mismatch');

  return {
    ok: true,
    ticket: {
      party_id: split.split_mode !== 'whole_table' && seats.length === 1 ? partyIds[0]! : null,
      ...billContent(
        ticketLines,
        ticketLines.map((line) => couponCentsByLine.get(line.lineKey) ?? 0),
        dueCents,
        input,
      ),
      payment_method: input.paymentMethod,
      payment_lines: input.paymentLines,
      coupons: coupons.map((coupon, index) => ({
        coupon_id: coupon.coupon_id,
        amount: centsToEuros(couponCents[index]!),
      })),
    },
  };
}

export type OnlineTakeawayTicketLineSnapshot = {
  menuItemId: string;
  name: string;
  namePt: string;
  nameEn: string;
  nameZh: string;
  qty: number;
  unitPriceEur: number;
};

export type OnlineTakeawayTicketSource = {
  id: string;
  items_snapshot: readonly OnlineTakeawayTicketLineSnapshot[];
  packaging_fee_eur: number;
  total_eur: number;
  created_at: string;
  coupon?: CouponReward | null;
  coupon_amount?: number;
};

/**
 * Convert a standalone online takeaway order snapshot into synthetic `Order[]` so the sole
 * {@link buildBillGrossLines} / {@link billContent} pipeline prices and labels it identically to dine-in.
 * Deliberately ignores snapshot `vatRate` so missing menu VAT stays null until filled from `menu_items`.
 */
export function buildOrdersFromOnlineTakeawaySnapshot(
  source: Pick<OnlineTakeawayTicketSource, 'id' | 'items_snapshot' | 'packaging_fee_eur' | 'created_at'>,
): Order[] {
  const items: OrderItem[] = source.items_snapshot.map((line) => ({
    id: line.menuItemId,
    name: line.namePt || line.name,
    name_pt: line.namePt || line.name,
    name_en: line.nameEn || undefined,
    name_zh: line.nameZh || undefined,
    qty: line.qty,
    price: Number(line.unitPriceEur),
    emoji: '🍽️',
    item_status: 'done',
    batch_id: `takeaway:${source.id}`,
    added_at: source.created_at,
  }));
  const packagingFee = Number(source.packaging_fee_eur);
  if (Number.isFinite(packagingFee) && packagingFee > 0) {
    items.push(
      buildTakeawayChargeItem({
        lineId: `${source.id}-packaging`,
        amount: packagingFee,
        qty: 1,
        batchId: `takeaway:${source.id}`,
        addedAt: source.created_at,
      }),
    );
  }
  return [
    {
      id: `takeaway:${source.id}`,
      restaurant_id: '',
      table_id: '',
      display_name: '',
      items,
      status: 'done',
      total_amount: 0,
      created_at: source.created_at,
      updated_at: source.created_at,
    },
  ];
}

/** Sole ticket builder for standalone online takeaway orders. Delivery fee is never invoiced. */
export function buildOnlineTakeawayInvoiceTicket(
  input: {
    order: OnlineTakeawayTicketSource;
    paymentMethod: BillSyncPaymentMethod;
    paymentLines: BillSyncPaymentLine[];
  } & InvoiceItemCatalog,
): BuildCheckoutInvoiceTicketResult {
  const fail = (error: CheckoutInvoiceTicketError) => ({ ok: false as const, error });
  const dueCents = eurosToCents(Number(input.order.total_eur));
  if (dueCents <= 0) return fail('nothing_due');
  if (!paymentLinesMatch(input.paymentMethod, input.paymentLines, dueCents)) {
    return fail('payment_lines_mismatch');
  }

  const orders = buildOrdersFromOnlineTakeawaySnapshot(input.order);
  const billLines = buildBillGrossLines(orders).filter((line) => line.cents > 0);
  if (billLines.length === 0) return fail('nothing_due');

  const packagingFeeCents = eurosToCents(Number(input.order.packaging_fee_eur));
  const foodLines = billLines.filter(
    (line) => !isTakeawayChargeItem(line.catalogLine),
  );
  const expectedCouponCents = eurosToCents(Number(input.order.coupon_amount ?? 0));
  let lineDiscounts = billLines.map(() => 0);

  if (expectedCouponCents > 0) {
    if (!input.order.coupon || input.order.coupon.reward_type === 'buffet_headcount') {
      return fail('coupon_not_satisfied');
    }
    const { couponCents, lineCents } = resolveCouponDiscounts(
      foodLines.map(couponLine),
      [input.order.coupon],
    );
    if (couponCents[0] !== expectedCouponCents) return fail('coupon_not_satisfied');
    let foodIndex = 0;
    lineDiscounts = billLines.map((line) => {
      if (isTakeawayChargeItem(line.catalogLine)) return 0;
      const discount = lineCents[foodIndex]!;
      foodIndex += 1;
      return discount;
    });
  } else if (packagingFeeCents < 0) {
    return fail('bill_total_mismatch');
  }

  if (sumCents(billLines) - expectedCouponCents !== dueCents) return fail('bill_total_mismatch');

  const ticketLines = billLines.map(({ qty, ...line }) => ({ ...line, scaledQty: scaledQty(qty) }));
  return {
    ok: true,
    ticket: {
      party_id: null,
      ...billContent(ticketLines, lineDiscounts, dueCents, input),
      payment_method: input.paymentMethod,
      payment_lines: input.paymentLines,
      coupons: [],
    },
  };
}
