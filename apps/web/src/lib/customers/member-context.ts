import 'server-only';

import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { loadCustomerRestaurantForApi } from '@/lib/customer-restaurant-gate';
import type { CustomerRestaurantRow } from '@/lib/customer-session-context';
import { isCustomerProgramEnabled } from '@/lib/customers/customers-server';
import {
  loadMemberSession,
  MEMBER_SESSION_MAX_AGE_SECONDS,
  type MemberSession,
} from '@/lib/customers/members-server';
import { DEPENDENCY_UNAVAILABLE } from '@/lib/dependency-unavailable';
import { checkInMemoryRateLimit } from '@/lib/in-memory-rate-limit';
import { clientIpFromRequest } from '@/lib/request-client-ip';
import { createAdminClient } from '@/lib/supabase/admin';

/**
 * Per network address per store. Generous: every guest in the room shares one WiFi address; the
 * real limits (per e-mail, per store, per code) live in the database.
 */
const ipBuckets = new Map<string, { count: number; windowStart: number }>();
const IP_WINDOW_MS = 10 * 60_000;
const IP_MAX_PER_WINDOW = 120;

type MemberApiContext = {
  admin: SupabaseClient;
  restaurant: CustomerRestaurantRow;
  session: MemberSession | null;
};

/** Guest membership API gate: store open, Ops switch on, and who this browser is. */
export async function requireMemberApi(
  req: Request,
  slug: string,
): Promise<MemberApiContext | NextResponse> {
  const rate = checkInMemoryRateLimit(
    ipBuckets,
    `${slug}:${clientIpFromRequest(req)}`,
    IP_MAX_PER_WINDOW,
    IP_WINDOW_MS,
  );
  if (!rate.ok) {
    return NextResponse.json(
      { error: 'rate_limited' },
      { status: 429, headers: { 'Retry-After': String(rate.retryAfterSec) } },
    );
  }
  let admin: SupabaseClient;
  try {
    admin = createAdminClient();
  } catch {
    return NextResponse.json({ error: 'server_misconfigured' }, { status: 503 });
  }
  const loaded = await loadCustomerRestaurantForApi(admin, slug);
  if (!loaded.ok) return NextResponse.json({ error: loaded.error }, { status: loaded.status });
  const { restaurant } = loaded;
  try {
    if (!(await isCustomerProgramEnabled(admin, restaurant.id))) {
      return NextResponse.json({ error: 'customer_program_disabled' }, { status: 404 });
    }
    const session = await loadMemberSession(
      admin,
      restaurant.id,
      cookies().get(cookieName(restaurant.id))?.value,
    );
    return { admin, restaurant, session };
  } catch (err) {
    console.error('[member] context read failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: DEPENDENCY_UNAVAILABLE }, { status: 503 });
  }
}

/** Same gate, for an active member only. */
export async function requireActiveMemberApi(
  req: Request,
  slug: string,
): Promise<(MemberApiContext & { session: MemberSession }) | NextResponse> {
  const ctx = await requireMemberApi(req, slug);
  if (ctx instanceof NextResponse) return ctx;
  if (ctx.session?.status !== 'active') {
    return NextResponse.json({ error: 'member_required' }, { status: 401 });
  }
  return { ...ctx, session: ctx.session };
}

/** Active member session for public routes (e.g. online takeaway) where login is optional. */
export async function loadOptionalActiveMemberSession(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<MemberSession | null> {
  const secret = cookies().get(cookieName(restaurantId))?.value;
  if (!secret) return null;
  const session = await loadMemberSession(admin, restaurantId, secret);
  return session?.status === 'active' ? session : null;
}

/** One card per store: on a shared domain two stores must not overwrite each other's cookie. */
function cookieName(restaurantId: string): string {
  return `mesa_customer_session_${restaurantId}`;
}

/** `null` removes the cookie. */
export function setMemberCookie(
  res: NextResponse,
  restaurantId: string,
  secret: string | null,
): NextResponse {
  res.cookies.set(cookieName(restaurantId), secret ?? '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: secret ? MEMBER_SESSION_MAX_AGE_SECONDS : 0,
  });
  return res;
}

/** Extend the browser cookie together with a session that was just renewed. */
export function renewMemberCookie(
  res: NextResponse,
  restaurantId: string,
  session: MemberSession | null,
): NextResponse {
  const secret = session?.renewed ? cookies().get(cookieName(restaurantId))?.value : undefined;
  return secret ? setMemberCookie(res, restaurantId, secret) : res;
}
