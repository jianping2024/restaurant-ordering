/** Integer cents ↔ euro helpers (checkout money must stay on cent boundaries). */
export function eurosToCents(amount: number): number {
  return Math.round(Number(amount) * 100);
}

export function centsToEuros(cents: number): number {
  return cents / 100;
}

/**
 * Sole way to spread cents over weights: every slot gets its exact portion rounded to the nearest
 * cent, then single cents move to (or from) the slot that is closest to deserving it.
 * Σ = totalCents always. Taking a paid slot out together with its cents leaves every other slot
 * unchanged. SQL twin: `public.allocate_proportional_cents` — keep both identical.
 * Ties follow `tieKeyForIndex` when given, else slot order.
 */
export function allocateProportionalCents(
  totalCents: number,
  weights: readonly number[],
  tieKeyForIndex?: (index: number) => string,
): number[] {
  const units = weights.map((weight) => Math.max(0, weight));
  const unitSum = units.reduce((sum, unit) => sum + unit, 0);
  if (totalCents <= 0 || unitSum <= 0) return units.map(() => 0);

  const cents = units.map((unit) => Math.floor((2 * totalCents * unit + unitSum) / (2 * unitSum)));
  const order = units.map((_, index) => index);
  if (tieKeyForIndex) {
    const keys = order.map(tieKeyForIndex);
    order.sort((a, b) => keys[a]!.localeCompare(keys[b]!) || a - b);
  }

  let gap = totalCents - cents.reduce((sum, cent) => sum + cent, 0);
  for (; gap > 0; gap -= 1) {
    const next = order
      .filter((index) => units[index]! > 0)
      .reduce((best, index) =>
        units[index]! * (2 * cents[best]! + 1) > units[best]! * (2 * cents[index]! + 1)
          ? index
          : best,
      );
    cents[next]! += 1;
  }
  for (; gap < 0; gap += 1) {
    const next = order
      .filter((index) => cents[index]! > 0)
      .reduce((best, index) =>
        units[index]! * (2 * cents[best]! - 1) <= units[best]! * (2 * cents[index]! - 1)
          ? index
          : best,
      );
    cents[next]! -= 1;
  }
  return cents;
}

/** Even split of totalEuros across names; leftover cents by name order. */
export function allocateEvenAmounts(totalEuros: number, names: readonly string[]): number[] {
  return allocateProportionalCents(
    eurosToCents(totalEuros),
    names.map(() => 1),
    (index) => names[index]!,
  ).map(centsToEuros);
}
