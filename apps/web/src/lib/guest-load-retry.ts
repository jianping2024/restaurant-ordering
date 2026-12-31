/**
 * Automatic reloads after a guest page failed to load on the server.
 * Bounded: after the last delay only the guest's own tap retries. Kept per tab and path,
 * because each retry is a full reload.
 */
const RETRY_DELAYS_MS = [3_000, 6_000, 12_000] as const;
/** A failure this long after the previous retry is a new incident. */
const INCIDENT_WINDOW_MS = 60_000;
const STORAGE_KEY = 'mesa_guest_load_retry';

type GuestLoadRetryState = { path: string; count: number; at: number };

function currentCount(state: GuestLoadRetryState | null, path: string, now: number): number {
  if (!state || state.path !== path || now - state.at > INCIDENT_WINDOW_MS) return 0;
  return state.count;
}

/** Delay before the next automatic reload, or null when none is left. */
export function nextGuestLoadRetry(
  state: GuestLoadRetryState | null,
  path: string,
  now: number,
): { delayMs: number; count: number } | null {
  const count = currentCount(state, path, now);
  const delayMs = RETRY_DELAYS_MS[count];
  return delayMs == null ? null : { delayMs, count: count + 1 };
}

/** Schedules the next automatic reload; returns its cancel, or null when none is left. */
export function scheduleGuestLoadRetry(): (() => void) | null {
  const path = window.location.pathname;
  let state: GuestLoadRetryState | null;
  try {
    state = JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) ?? 'null');
  } catch {
    return null; // Without storage the retries could not be counted.
  }
  const next = nextGuestLoadRetry(state, path, Date.now());
  if (!next) return null;

  const timer = window.setTimeout(() => {
    try {
      const saved: GuestLoadRetryState = { path, count: next.count, at: Date.now() };
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    } catch {
      return;
    }
    window.location.reload();
  }, next.delayMs);
  return () => window.clearTimeout(timer);
}
