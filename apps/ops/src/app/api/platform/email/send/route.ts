import { NextResponse } from 'next/server';
import { EmailDeliveryError, parsePlatformEmailSendBody, sendResendEmail } from '@mesa/shared';
import { takePlatformAuthEmail } from '@mesa/shared/member-platform';
import { authenticateOnPremInstallation } from '@/lib/license-control';
import { createAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';

/** Member verification e-mails per day for all store machines together (cloud stores have their own). */
const STORE_AUTH_EMAIL_DAILY_LIMIT = 30;

/**
 * On-prem store -> Central Ops email relay.
 * Auth = Bearer check-in credential (sole store identity, same as check-in / chain sync).
 * Keeps RESEND_API_KEY solely on Ops instead of distributing it to every store host.
 */
export async function POST(req: Request) {
  const authHeader = req.headers.get('authorization') || '';
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';

  const admin = createAdminClient();
  const auth = await authenticateOnPremInstallation(admin, bearer);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error, detail: auth.detail }, { status: auth.status });
  }

  const { data: restaurant, error: restError } = await admin
    .from('restaurants')
    .select('id, suspended_at')
    .eq('id', auth.restaurantId)
    .maybeSingle();
  if (restError || !restaurant) {
    return NextResponse.json({ error: 'restaurant_missing' }, { status: 404 });
  }
  if (restaurant.suspended_at) {
    return NextResponse.json({ error: 'restaurant_suspended' }, { status: 403 });
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }
  const message = parsePlatformEmailSendBody(rawBody);
  if (!message) {
    return NextResponse.json({ error: 'invalid_email_payload' }, { status: 400 });
  }

  if (
    message.purpose === 'member_auth' &&
    !(await takePlatformAuthEmail(admin, STORE_AUTH_EMAIL_DAILY_LIMIT))
  ) {
    return NextResponse.json({ error: 'auth_email_platform_limit' }, { status: 429 });
  }

  const provider = process.env.EMAIL_PROVIDER?.trim();
  if (provider === 'fake' || (!provider && process.env.NODE_ENV === 'test')) {
    return NextResponse.json({
      ok: true,
      provider: 'fake',
      providerMessageId: `fake-ops-${Date.now()}`,
    });
  }

  const apiKey = process.env.RESEND_API_KEY?.trim() || '';
  if (!apiKey) {
    return NextResponse.json({ error: 'email_not_configured' }, { status: 503 });
  }

  try {
    const result = await sendResendEmail(message, {
      apiKey,
      fromEnv: process.env.EMAIL_FROM,
    });
    return NextResponse.json({
      ok: true,
      provider: result.provider,
      providerMessageId: result.providerMessageId,
    });
  } catch (err) {
    const error = err instanceof EmailDeliveryError ? err.code : 'email_unavailable';
    // A provider failure is a structured service error, not a proxy-generated 502 page.
    return NextResponse.json({ error }, { status: 503 });
  }
}
