import { eurosToCents, centsToEuros } from '@/lib/money-allocation';
import type { BillSplit } from '@/types';

export function clampCheckoutDiscountRate(discountRate: number): number {
  return Math.min(100, Math.max(0, discountRate));
}

/**
 * Sole discount rounding — SQL `checkout_round_discount_amount`
 * (`round(pre × (1 − rate/100), 2)`, numeric half away from zero). Integer math only: a float
 * factor misrounds half-cents (51.95 × 0.7 → 3636.4999… → 36.36 vs PG 36.37).
 * Rate is kept to 1/100 %.
 * Multi-person bills: {@link resolveCheckoutSeatDues}, never this per person.
 */
export function discountedObligationAmount(
  preDiscountAmount: number,
  discountRate: number,
): number {
  const preCents = eurosToCents(Number(preDiscountAmount));
  const keepBasisPoints = 10000 - Math.round(clampCheckoutDiscountRate(discountRate) * 100);
  const scaled = Math.abs(preCents) * keepBasisPoints;
  const cents = Math.floor((scaled * 2 + 10000) / 20000);
  return centsToEuros(preCents < 0 ? -cents : cents);
}

/** No free bills: a discount is below 100% and leaves something to pay. */
export function checkoutDiscountLeavesPayable(totalAmount: number, discountRate: number): boolean {
  return discountRate <= 0 || discountedObligationAmount(totalAmount, discountRate) > 0;
}

/** Summary bar「应收」: the whole bill after discount. */
export function checkoutPayableAmount(split: BillSplit, discountRate: number): number {
  return discountedObligationAmount(Number(split.total_amount), discountRate);
}

/**
 * Sole money view under bill-level % discount (bar / single amount).
 * Multi-person shares use {@link resolveCheckoutSeatDues} then share display.
 */
export function resolveCheckoutDiscountMoneyView(
  preAmount: number,
  discountRate: number,
): {
  rate: number;
  preAmount: number;
  payableAmount: number;
  savedAmount: number;
  active: boolean;
} {
  const rate = clampCheckoutDiscountRate(discountRate);
  const pre = Number(preAmount);
  const payableAmount = discountedObligationAmount(pre, rate);
  const savedAmount = centsToEuros(eurosToCents(pre) - eurosToCents(payableAmount));
  return {
    rate,
    preAmount: centsToEuros(eurosToCents(pre)),
    payableAmount,
    savedAmount,
    active: rate > 0 && savedAmount > 0,
  };
}

/** Sole「折扣 n% −€x」label (`settlementDiscount` with `{n}` + `{amount}`). */
export function formatCheckoutDiscountLabel(
  template: string,
  rate: number,
  savedAmount: number,
): string {
  return template
    .replace('{n}', String(clampCheckoutDiscountRate(rate)))
    .replace('{amount}', savedAmount.toFixed(2));
}

/**
 * Sole person-share display: primary = allocated 折后; optional muted 折前.
 * Pass `allocatedPayable` from {@link resolveCheckoutSeatDues}.
 */
export function resolveCheckoutDiscountedShareDisplay(
  preAmount: number,
  discountRate: number,
  allocatedPayable?: number,
): { displayAmount: number; preAmount: number; showPreLine: boolean } {
  const rate = clampCheckoutDiscountRate(discountRate);
  const pre = centsToEuros(eurosToCents(Number(preAmount)));
  const displayAmount =
    allocatedPayable != null && Number.isFinite(allocatedPayable)
      ? centsToEuros(eurosToCents(Number(allocatedPayable)))
      : discountedObligationAmount(pre, rate);
  return {
    displayAmount,
    preAmount: pre,
    showPreLine: rate > 0 && eurosToCents(displayAmount) !== eurosToCents(pre),
  };
}

/** Sole collect-modal secondary line (`collectDiscountDetail`: 折前 · 折扣 n%). */
export function formatCheckoutCollectDiscountDetail(
  template: string,
  preAmount: number,
  discountRate: number,
): string | null {
  const view = resolveCheckoutDiscountMoneyView(preAmount, discountRate);
  if (!view.active) return null;
  return template
    .replace('{pre}', view.preAmount.toFixed(2))
    .replace('{n}', String(view.rate));
}
