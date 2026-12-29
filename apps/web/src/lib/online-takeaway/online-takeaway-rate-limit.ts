type Bucket = { count: number; windowStart: number };

const ipBuckets = new Map<string, Bucket>();
const phoneBuckets = new Map<string, Bucket>();
const trackBuckets = new Map<string, Bucket>();

const WINDOW_MS = 10 * 60_000;
const IP_MAX_PER_WINDOW = 10;
const PHONE_MAX_PER_WINDOW = 5;
const TRACK_WINDOW_MS = 60_000;
const TRACK_MAX_PER_WINDOW = 60;

function touch(
  store: Map<string, Bucket>,
  key: string,
  windowMs: number,
  max: number,
): { ok: true } | { ok: false; retryAfterSec: number } {
  const now = Date.now();
  let bucket = store.get(key);
  if (!bucket || now - bucket.windowStart > windowMs) {
    bucket = { count: 0, windowStart: now };
    store.set(key, bucket);
  }
  if (bucket.count >= max) {
    return {
      ok: false,
      retryAfterSec: Math.max(1, Math.ceil((windowMs - (now - bucket.windowStart)) / 1000)),
    };
  }
  bucket.count += 1;
  return { ok: true };
}

/**
 * Lightweight abuse guard for public takeaway order creation.
 * Limits both source IP and normalized guest phone per 10-minute window.
 */
export function onlineTakeawayRateLimitCheck(
  ip: string,
  guestPhone: string,
): { ok: true } | { ok: false; retryAfterSec: number } {
  const ipRes = touch(ipBuckets, ip || 'unknown', WINDOW_MS, IP_MAX_PER_WINDOW);
  if (!ipRes.ok) return ipRes;

  const phoneKey = guestPhone.replace(/\D/g, '');
  if (phoneKey) {
    return touch(phoneBuckets, phoneKey, WINDOW_MS, PHONE_MAX_PER_WINDOW);
  }
  return { ok: true };
}

/** Lightweight abuse guard for public order tracking reads (60 req/min per IP). */
export function onlineTakeawayTrackRateLimitCheck(
  ip: string,
): { ok: true } | { ok: false; retryAfterSec: number } {
  return touch(trackBuckets, ip || 'unknown', TRACK_WINDOW_MS, TRACK_MAX_PER_WINDOW);
}
