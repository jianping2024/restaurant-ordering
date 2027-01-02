import { NextRequest, NextResponse } from 'next/server';
import { loadCustomerRestaurantForApi } from '@/lib/customer-restaurant-gate';
import { loadOptionalActiveMemberSession } from '@/lib/customers/member-context';
import { onlineTakeawayRateLimitCheck } from '@/lib/online-takeaway/online-takeaway-rate-limit';
import {
  submitGuestOnlineTakeawayOrder,
  type GuestOnlineTakeawaySubmitInput,
} from '@/lib/online-takeaway/online-takeaway-server';
import { parseOnlineTakeawaySource } from '@/lib/online-takeaway/online-takeaway-rules';
import { clientIpFromRequest } from '@/lib/request-client-ip';
import { createAdminClient } from '@/lib/supabase/admin';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return NextResponse.json({ error: 'server_misconfigured' }, { status: 503 });
  }

  const loaded = await loadCustomerRestaurantForApi(admin, slug);
  if (!loaded.ok) {
    return NextResponse.json({ error: loaded.error }, { status: loaded.status });
  }

  let raw: Record<string, unknown>;
  try {
    raw = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  const clientRequestId =
    typeof raw.clientRequestId === 'string' && raw.clientRequestId.trim()
      ? raw.clientRequestId.trim()
      : '';
  if (!clientRequestId) {
    return NextResponse.json({ error: 'missing_client_request_id' }, { status: 422 });
  }

  const localeRaw = raw.guestLocale;
  const guestLocale: 'pt' | 'en' | 'zh' =
    localeRaw === 'en' || localeRaw === 'pt' || localeRaw === 'zh' ? localeRaw : 'pt';

  const guestPhone = typeof raw.guestPhone === 'string' ? raw.guestPhone : '';
  const rateLimit = onlineTakeawayRateLimitCheck(
    clientIpFromRequest(req),
    guestPhone,
  );
  if (!rateLimit.ok) {
    return NextResponse.json(
      { error: 'rate_limited' },
      { status: 429, headers: { 'Retry-After': String(rateLimit.retryAfterSec) } },
    );
  }

  const memberSession = await loadOptionalActiveMemberSession(admin, loaded.restaurant.id);
  const couponId =
    typeof raw.couponId === 'string' && raw.couponId.trim() ? raw.couponId.trim() : null;

  const input: GuestOnlineTakeawaySubmitInput = {
    clientRequestId,
    fulfillmentType: raw.fulfillmentType === 'delivery' ? 'delivery' : 'pickup',
    pickupTimeMode: raw.pickupTimeMode === 'scheduled' ? 'scheduled' : 'asap',
    pickupSlotTime: typeof raw.pickupSlotTime === 'string' ? raw.pickupSlotTime : null,
    guestName: typeof raw.guestName === 'string' ? raw.guestName : '',
    guestPhone,
    guestEmail: typeof raw.guestEmail === 'string' ? raw.guestEmail : null,
    guestNif: typeof raw.guestNif === 'string' ? raw.guestNif : null,
    guestLocale,
    guestNote: typeof raw.guestNote === 'string' ? raw.guestNote : null,
    deliveryAddress:
      raw.deliveryAddress && typeof raw.deliveryAddress === 'object'
        ? (raw.deliveryAddress as GuestOnlineTakeawaySubmitInput['deliveryAddress'])
        : null,
    source: parseOnlineTakeawaySource(typeof raw.source === 'string' ? raw.source : null),
    items: Array.isArray(raw.items) ? (raw.items as GuestOnlineTakeawaySubmitInput['items']) : [],
    couponId,
    authenticatedCustomerId: memberSession?.customerId ?? null,
  };

  const result = await submitGuestOnlineTakeawayOrder(admin, loaded.restaurant.id, input);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json(result);
}
