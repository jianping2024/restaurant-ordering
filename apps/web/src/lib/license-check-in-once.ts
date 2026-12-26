/** Opening one dashboard page asks a dozen times at once; one platform answer serves them all. */
const CHECK_IN_REUSE_MS = 30_000;

const latest = new Map<string, { startedAt: number; done: Promise<void> }>();

/**
 * Run a store's platform check-in, or share the one that started within the last 30 s.
 * A failed attempt counts too, so an offline store does not wait for the platform on every page.
 */
export function checkInOnce(
  restaurantId: string,
  checkIn: () => Promise<void>,
  now = Date.now(),
): Promise<void> {
  const last = latest.get(restaurantId);
  if (last && now - last.startedAt < CHECK_IN_REUSE_MS) return last.done;
  const done = checkIn();
  latest.set(restaurantId, { startedAt: now, done });
  return done;
}
