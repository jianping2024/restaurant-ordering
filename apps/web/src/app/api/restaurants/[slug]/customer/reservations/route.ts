import { NextResponse } from 'next/server';
import { loadCustomerRestaurantForApi } from '@/lib/customer-restaurant-gate';
import { checkInMemoryRateLimit } from '@/lib/in-memory-rate-limit';
import { clientIpFromRequest } from '@/lib/request-client-ip';
import { parseReservationSubmitBody } from '@/lib/reservations/reservation-rules';
import { submitGuestReservation } from '@/lib/reservations/reservations-server';
import { createAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';

/** Per visitor IP per store: guests retry a typo, bots get cut (plan §8: 限流 only). */
const ipBuckets = new Map<string, { count: number; windowStart: number }>();
const IP_WINDOW_MS = 10 * 60_000;
const IP_MAX_PER_WINDOW = 10;

/** Guest reservation request (no login). Pro + pause + minimum party + slot + ≤2 per phone/day + idempotent. */
export async function POST(req: Request, { params }: { params: { slug: string } }) {
  const slug = params.slug?.trim();
  if (!slug) return NextResponse.json({ error: 'missing_slug' }, { status: 400 });

  const rate = checkInMemoryRateLimit(
    ipBuckets,
    `${slug}:${clientIpFromRequest(req) || 'unknown'}`,
    IP_MAX_PER_WINDOW,
    IP_WINDOW_MS,
  );
  if (!rate.ok) {
    return NextResponse.json(
      { error: 'rate_limited', retry_after_sec: rate.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(rate.retryAfterSec) } },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }
  const parsed = parseReservationSubmitBody(body);
  if (!parsed.ok) {
    return NextResponse.json({ error: 'invalid_reservation', field: parsed.field }, { status: 400 });
  }

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return NextResponse.json({ error: 'server_misconfigured' }, { status: 503 });
  }
  const loaded = await loadCustomerRestaurantForApi(admin, slug);
  if (!loaded.ok) return NextResponse.json({ error: loaded.error }, { status: loaded.status });

  const result = await submitGuestReservation(admin, loaded.restaurant.id, parsed.input);
  if (!result.ok) {
    return NextResponse.json(
      result.error === 'reservation_party_below_min'
        ? { error: result.error, min_party_size: result.minPartySize }
        : { error: result.error },
      { status: result.status },
    );
  }
  return NextResponse.json({ ok: true, id: result.id });
}
