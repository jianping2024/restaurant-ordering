import { NextRequest, NextResponse } from 'next/server';
import { loadCustomerRestaurantGate } from '@/lib/customer-restaurant-gate';
import { onlineTakeawayTrackRateLimitCheck } from '@/lib/online-takeaway/online-takeaway-rate-limit';
import { isOnlineTakeawayUuid } from '@/lib/online-takeaway/online-takeaway-rules';
import { getGuestOnlineTakeawayOrderByToken } from '@/lib/online-takeaway/online-takeaway-server';
import { clientIpFromRequest } from '@/lib/request-client-ip';
import { createAdminClient } from '@/lib/supabase/admin';

const TRACKING_HEADERS = {
  'Cache-Control': 'no-store, private',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
} as const;

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string; id: string }> },
) {
  const { slug, id } = await context.params;
  const token = req.nextUrl.searchParams.get('token')?.trim() ?? '';
  if (!token) {
    return NextResponse.json({ error: 'missing_token' }, { status: 400, headers: TRACKING_HEADERS });
  }
  if (!isOnlineTakeawayUuid(id) || !isOnlineTakeawayUuid(token)) {
    return NextResponse.json({ error: 'invalid_tracking_ref' }, { status: 400, headers: TRACKING_HEADERS });
  }

  const rateLimit = onlineTakeawayTrackRateLimitCheck(clientIpFromRequest(req));
  if (!rateLimit.ok) {
    return NextResponse.json(
      { error: 'rate_limited' },
      {
        status: 429,
        headers: { ...TRACKING_HEADERS, 'Retry-After': String(rateLimit.retryAfterSec) },
      },
    );
  }

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return NextResponse.json({ error: 'server_misconfigured' }, { status: 503, headers: TRACKING_HEADERS });
  }

  const gate = await loadCustomerRestaurantGate(admin, slug);
  if (gate.kind !== 'found') {
    return NextResponse.json({ error: 'store_unavailable' }, { status: 404, headers: TRACKING_HEADERS });
  }

  const order = await getGuestOnlineTakeawayOrderByToken(admin, gate.restaurant.id, id, token);
  if (!order) {
    return NextResponse.json({ error: 'order_not_found' }, { status: 404, headers: TRACKING_HEADERS });
  }

  return NextResponse.json({ order }, { headers: TRACKING_HEADERS });
}
