import { shareQtyLabel } from '@/lib/bill-split-by-item';
import { formatBuffetReceiptQtyLabel } from '@/lib/buffet-order';
import {
  buildCheckoutSeatGrossLines,
  type CheckoutGrossLine,
} from '@/lib/checkout-invoice-ticket';
import { checkoutLinesFromOrders } from '@/lib/checkout-session-lines';
import type { UILanguage } from '@/lib/i18n';
import { centsToEuros } from '@/lib/money-allocation';
import type { BillSplit, Order } from '@/types';

/** Staff checkout detail row (prefers menu-code label when available). */
export type CheckoutPersonShareLine = {
  key: string;
  label: string;
  quantityLabel: string;
  shareAmount: number;
};

/** One by-item payer's dishes before discount (receipt + history). Empty for other modes. */
export function byItemPersonGrossLines(
  split: BillSplit,
  personIndex: number,
  orders: Order[],
): CheckoutGrossLine[] {
  const seat = split.result?.[personIndex];
  if (split.split_mode !== 'by_item' || !seat) return [];
  return buildCheckoutSeatGrossLines(split, orders, [seat]);
}

/** `1/3` for a dish share, `A2` / `C1` for buffet heads. */
export function grossLineQuantityLabel(line: CheckoutGrossLine): string {
  const heads = line.qty.num / line.qty.den;
  if (line.guestType === 'adult') return formatBuffetReceiptQtyLabel(heads, 0);
  if (line.guestType === 'child') return formatBuffetReceiptQtyLabel(0, heads);
  return shareQtyLabel(line.qty);
}

/** Staff-facing labels for one by_item person (pending or collected expand). */
export function buildCheckoutPersonShareLines(
  split: BillSplit,
  personIndex: number,
  orders: Order[],
  lang: UILanguage,
  itemCodeByMenuId: Record<string, string> = {},
): CheckoutPersonShareLine[] {
  const labelByKey = new Map(
    checkoutLinesFromOrders(orders, lang, itemCodeByMenuId).map((line) => [line.key, line.label]),
  );
  return byItemPersonGrossLines(split, personIndex, orders).map((line) => ({
    key: line.lineKey,
    label: labelByKey.get(line.catalogLine.key) ?? '',
    quantityLabel: grossLineQuantityLabel(line),
    shareAmount: centsToEuros(line.cents),
  }));
}
