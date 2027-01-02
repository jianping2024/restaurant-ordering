import 'server-only';

import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { EmailDeliveryError } from '@mesa/shared';
import {
  isStoreAppleWalletAvailable,
  notifyCustomerApplePassesUpdated,
} from '@/lib/customers/apple-wallet-server';
import { operatorArgs } from '@/lib/customers/customers-server';
import {
  loadStoreCustomerKey,
  memberEmailHmac,
  memberOtpHash,
  memberPassToken,
  newMemberOtp,
  newMemberSecret,
  sha256Hex,
} from '@/lib/customers/member-crypto';
import {
  buildMemberCodeEmail,
  buildMemberEmailChangedNotice,
  type MemberMailStore,
} from '@/lib/customers/member-email';
import {
  MEMBER_PRIVACY_VERSION,
  parseMemberLocale,
  type IdentifiedCustomer,
  type MemberIdentifyMethod,
  type MemberJoinInput,
  type MemberLinkPreview,
  type MemberProfileInput,
  type MemberState,
  type PhoneCheck,
} from '@/lib/customers/member-rules';
import { sendEmail } from '@/lib/email/resend';
import type { ReservationGuestLocale } from '@/lib/reservations/reservation-rules';
import { configuredPublicOrigin } from '@/lib/site-origin';
import type { StaffHandler } from '@/lib/store-staff-context';

type Failure = { ok: false; status: number; error: string };
const fail = (status: number, error: string): Failure => ({ ok: false, status, error });
const KEY_MISSING = fail(503, 'customer_key_unavailable');

/** Renew a session at most once a day; the 180 days start again each time. */
const SESSION_RENEW_AFTER_MS = 24 * 60 * 60_000;
const SESSION_DAYS = 180;
export const MEMBER_SESSION_MAX_AGE_SECONDS = SESSION_DAYS * 24 * 60 * 60;

function logDbError(step: string, error: { message: string }) {
  console.error(`[member] ${step} failed:`, error.message);
}

async function loadMailStore(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<(MemberMailStore & { slug: string }) | null> {
  const { data, error } = await admin
    .from('restaurants')
    .select('name, slug, address, phone, logo_url')
    .eq('id', restaurantId)
    .maybeSingle();
  if (error || !data) {
    if (error) logDbError('store read', error);
    return null;
  }
  return {
    name: data.name as string,
    slug: data.slug as string,
    address: (data.address as string | null) || null,
    phone: (data.phone as string | null) || null,
    logoUrl: (data.logo_url as string | null) || null,
    publicOrigin: configuredPublicOrigin(),
  };
}

/** A link is only sent when it opens from anywhere over https (or on this computer in development). */
function confirmLink(store: { slug: string; publicOrigin: string | null }, secret: string): string | null {
  if (!store.publicOrigin) return null;
  const { protocol, hostname } = new URL(store.publicOrigin);
  if (protocol !== 'https:' && hostname !== 'localhost') return null;
  // After `#`: browsers never send it to a server, so it stays out of access logs.
  return `${store.publicOrigin}/${encodeURIComponent(store.slug)}/member/confirm#${secret}`;
}

/**
 * Send a verification e-mail. Guests (join / find): always the same answer, whoever the address
 * belongs to. `change` = the store rebinding this member's address after checking them in person.
 */
export async function sendMemberCode(
  admin: SupabaseClient,
  restaurantId: string,
  input: {
    email: string;
    /** Page language; an e-mail change uses the member's own language instead. */
    locale: ReservationGuestLocale;
    /** Guest form values shown again on the confirm page. */
    name?: string | null;
    source?: string | null;
    change?: { customerId: string; handler: StaffHandler };
  },
): Promise<{ ok: true } | Failure> {
  const [key, store] = await Promise.all([
    loadStoreCustomerKey(admin, restaurantId),
    loadMailStore(admin, restaurantId),
  ]);
  if (!key) return KEY_MISSING;
  if (!store) return fail(500, 'member_request_failed');

  const code = newMemberOtp();
  const secret = newMemberSecret();
  const handler = input.change?.handler;
  const { data, error } = await admin.rpc('request_customer_auth', {
    p_restaurant_id: restaurantId,
    p_email: input.email,
    p_otp_hash: memberOtpHash(key, input.email, code),
    p_token_hash: sha256Hex(secret),
    p_draft: handler
      ? {
          operator_id: handler.userId,
          operator_name: handler.displayName,
          operator_role: handler.role,
        }
      : { name: input.name ?? null, source: input.source ?? null },
    p_change_customer_id: input.change?.customerId ?? null,
  });
  if (error) {
    logDbError('request', error);
    return fail(500, 'member_request_failed');
  }
  const { status, locale } = data as {
    status: 'send' | 'silent' | 'rate_limited' | 'email_taken' | 'not_found';
    locale?: ReservationGuestLocale | null;
  };
  if (status === 'rate_limited') return fail(429, 'rate_limited');
  if (status === 'email_taken') return fail(409, 'email_taken');
  if (status === 'not_found') return fail(404, 'customer_not_found');
  if (status === 'silent') return { ok: true };

  try {
    await sendEmail({
      to: input.email,
      fromName: `${store.name} via OULIN`,
      ...buildMemberCodeEmail({
        locale: locale ?? input.locale,
        store,
        code,
        link: confirmLink(store, secret),
      }),
      idempotencyKey: `member-auth-${sha256Hex(secret).slice(0, 32)}`,
      tags: { kind: 'member_auth' },
      purpose: 'member_auth',
    });
  } catch (err) {
    const reason = err instanceof EmailDeliveryError ? err.code : 'email_unavailable';
    console.error('[member] verification e-mail failed:', reason);
    return reason === 'auth_email_platform_limit'
      ? fail(429, 'rate_limited')
      : fail(503, 'email_unavailable');
  }
  return { ok: true };
}

/** What a link would do. Opening it changes nothing: mail scanners open links too. */
export async function previewMemberLink(
  admin: SupabaseClient,
  restaurantId: string,
  secret: string,
): Promise<MemberLinkPreview | null> {
  const { data, error } = await admin
    .from('customer_auth_tokens')
    .select('email, purpose, pending_payload, used_at, expires_at')
    .eq('restaurant_id', restaurantId)
    .eq('token_hash', sha256Hex(secret))
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data || data.used_at || new Date(data.expires_at as string).getTime() <= Date.now()) {
    return null;
  }
  const kinds = { enroll_verify: 'join', magic_login: 'find', email_change: 'email_change' } as const;
  const kind = kinds[data.purpose as keyof typeof kinds];
  return {
    email: data.email as string,
    kind,
    name: kind === 'join' ? ((data.pending_payload as { name?: string | null } | null)?.name ?? null) : null,
  };
}

/**
 * Prove an address with the code or the link. Success joins, finds the card, or completes an
 * e-mail change. `session: false` = the store types the code for the member (no login here).
 */
export async function verifyMember(
  admin: SupabaseClient,
  restaurantId: string,
  input: {
    email: string;
    proof: { code: string } | { linkSecret: string };
    join?: MemberJoinInput;
    session: { userAgent: string | null } | null;
    changeCustomerId?: string;
  },
): Promise<{ ok: true; sessionSecret: string | null } | Failure> {
  const key = await loadStoreCustomerKey(admin, restaurantId);
  if (!key) return KEY_MISSING;
  const sessionSecret = input.session ? newMemberSecret() : null;
  const { data, error } = await admin.rpc('verify_customer_auth', {
    p_restaurant_id: restaurantId,
    p_email: input.email,
    p_email_hmac: memberEmailHmac(key, restaurantId, input.email),
    p_otp_hash: 'code' in input.proof ? memberOtpHash(key, input.email, input.proof.code) : null,
    p_token_hash: 'linkSecret' in input.proof ? sha256Hex(input.proof.linkSecret) : null,
    p_profile: {
      name: input.join?.name ?? null,
      locale: input.join?.locale ?? null,
      marketing_opt_in: input.join?.marketingOptIn ?? false,
      privacy_version: MEMBER_PRIVACY_VERSION,
    },
    p_session_hash: sessionSecret ? sha256Hex(sessionSecret) : null,
    p_user_agent: input.session?.userAgent ?? null,
    p_change_customer_id: input.changeCustomerId ?? null,
  });
  if (error) {
    logDbError('verify', error);
    return fail(500, 'member_verify_failed');
  }
  const result = data as
    | { status: 'ok'; previous_email: string | null; locale: string | null }
    | { status: 'invalid' | 'profile_required' | 'member_disabled' | 'email_taken' };
  if (result.status === 'invalid') return fail(400, 'code_invalid');
  if (result.status !== 'ok') return fail(409, result.status);
  if (result.previous_email) {
    await notifyPreviousEmail(admin, restaurantId, result.previous_email, parseMemberLocale(result.locale));
  }
  return { ok: true, sessionSecret };
}

/** The change is already done: a failed notice is logged and never undoes it. */
async function notifyPreviousEmail(
  admin: SupabaseClient,
  restaurantId: string,
  to: string,
  locale: ReservationGuestLocale,
): Promise<void> {
  const store = await loadMailStore(admin, restaurantId);
  if (!store) return;
  try {
    await sendEmail({
      to,
      fromName: `${store.name} via OULIN`,
      ...buildMemberEmailChangedNotice({ locale, store }),
      idempotencyKey: `member-email-changed-${randomUUID()}`,
      tags: { kind: 'member_email_changed' },
    });
  } catch (err) {
    console.error(
      '[member] change notice failed:',
      err instanceof EmailDeliveryError ? err.code : 'email_unavailable',
    );
  }
}

export type MemberSession = {
  id: string;
  customerId: string;
  status: 'active' | 'disabled';
  /** Renewed just now: send the cookie again with a fresh lifetime. */
  renewed: boolean;
};

/** Who this browser is. Throws on read failure, so an outage never looks like "no card". */
export async function loadMemberSession(
  admin: SupabaseClient,
  restaurantId: string,
  secret: string | undefined,
): Promise<MemberSession | null> {
  if (!secret) return null;
  const now = Date.now();
  const { data, error } = await admin
    .from('customer_sessions')
    .select('id, customer_id, last_seen_at, customers!inner(status)')
    .eq('restaurant_id', restaurantId)
    .eq('token_hash', sha256Hex(secret))
    .gt('expires_at', new Date(now).toISOString())
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const { status } = data.customers as unknown as { status: 'active' | 'disabled' };
  const renewed = now - new Date(data.last_seen_at as string).getTime() > SESSION_RENEW_AFTER_MS;
  if (renewed) {
    const { error: renewError } = await admin
      .from('customer_sessions')
      .update({
        last_seen_at: new Date(now).toISOString(),
        expires_at: new Date(now + MEMBER_SESSION_MAX_AGE_SECONDS * 1000).toISOString(),
      })
      .eq('id', data.id);
    if (renewError) throw new Error(renewError.message);
  }
  return { id: data.id as string, customerId: data.customer_id as string, status, renewed };
}

export async function endMemberSession(admin: SupabaseClient, sessionId: string): Promise<boolean> {
  const { error } = await admin.from('customer_sessions').delete().eq('id', sessionId);
  if (error) logDbError('sign out', error);
  return !error;
}

/** The member's own card. Staff tags, notes and older records are never part of it. */
export async function loadMemberState(
  admin: SupabaseClient,
  restaurantId: string,
  session: MemberSession | null,
): Promise<{ ok: true; state: MemberState } | Failure> {
  if (!session) return { ok: true, state: { state: 'anonymous' } };
  if (session.status === 'disabled') return { ok: true, state: { state: 'disabled' } };
  const key = await loadStoreCustomerKey(admin, restaurantId);
  if (!key) return KEY_MISSING;
  const newPassId = randomUUID();
  const [customer, pass, appleWalletAvailable] = await Promise.all([
    admin
      .from('customers')
      .select('name, email, phone, phone_verified_at, birthday, marketing_email_opt_in_at, member_code')
      .eq('restaurant_id', restaurantId)
      .eq('id', session.customerId)
      .single(),
    admin.rpc('ensure_customer_web_pass', {
      p_restaurant_id: restaurantId,
      p_customer_id: session.customerId,
      p_new_id: newPassId,
      p_new_token_hash: sha256Hex(memberPassToken(key, newPassId)),
    }),
    isStoreAppleWalletAvailable(),
  ]);
  const error = customer.error ?? pass.error;
  if (error || typeof pass.data !== 'string') {
    logDbError('card', error ?? { message: 'no pass' });
    return fail(500, 'member_load_failed');
  }
  const row = customer.data as {
    name: string;
    email: string;
    phone: string | null;
    phone_verified_at: string | null;
    birthday: string | null;
    marketing_email_opt_in_at: string | null;
    member_code: string;
  };
  return {
    ok: true,
    state: {
      state: 'member',
      member: {
        name: row.name,
        email: row.email,
        phone: row.phone,
        phone_verified: row.phone_verified_at !== null,
        birthday: row.birthday,
        marketing_opt_in: row.marketing_email_opt_in_at !== null,
        member_code: row.member_code,
        pass_token: memberPassToken(key, pass.data),
        apple_wallet_available: appleWalletAvailable,
      },
    },
  };
}

export async function updateMemberProfile(
  admin: SupabaseClient,
  restaurantId: string,
  customerId: string,
  input: MemberProfileInput,
): Promise<{ ok: true } | Failure> {
  const { data, error } = await admin.rpc('update_member_profile', {
    p_restaurant_id: restaurantId,
    p_customer_id: customerId,
    p_name: input.name,
    p_phone: input.phone,
    p_birthday: input.birthday,
    p_marketing_opt_in: input.marketingOptIn,
  });
  if (error) {
    logDbError('profile', error);
    return fail(500, 'member_update_failed');
  }
  return data === true ? { ok: true } : fail(401, 'member_required');
}

export async function reportMemberCardLost(
  admin: SupabaseClient,
  restaurantId: string,
  customerId: string,
): Promise<{ ok: true } | Failure> {
  const { data, error } = await admin.rpc('report_member_card_lost', {
    p_restaurant_id: restaurantId,
    p_customer_id: customerId,
  });
  if (error) {
    logDbError('card loss', error);
    return fail(500, 'member_update_failed');
  }
  if (data !== true) return fail(401, 'member_required');
  void notifyCustomerApplePassesUpdated(admin, restaurantId, customerId, { includeRevoked: true });
  return { ok: true };
}

// ---- staff ------------------------------------------------------------------------------------

/** Scanned card, typed code or phone number → customer. An unverified phone never identifies a member. */
export async function identifyCustomer(
  admin: SupabaseClient,
  restaurantId: string,
  input: { method: MemberIdentifyMethod; value: string },
): Promise<{ ok: true; customer: IdentifiedCustomer } | Failure> {
  let customerId: string | null = null;
  if (input.method === 'card') {
    const { data, error } = await admin
      .from('customer_wallet_passes')
      .select('customer_id, revoked_at')
      .eq('restaurant_id', restaurantId)
      .eq('pass_token_hash', sha256Hex(input.value))
      .maybeSingle();
    if (error) return fail(500, 'customer_load_failed');
    if (!data) return fail(404, 'customer_not_found');
    if (data.revoked_at) return fail(410, 'card_revoked');
    customerId = data.customer_id as string;
  }
  let query = admin
    .from('customers')
    .select('id, name, enrollment_status, status')
    .eq('restaurant_id', restaurantId)
    .neq('status', 'anonymized');
  if (customerId) query = query.eq('id', customerId);
  else if (input.method === 'code') query = query.eq('member_code', input.value);
  else {
    query = query
      .eq('phone', input.value)
      .or('enrollment_status.eq.guest,phone_verified_at.not.is.null');
  }
  const { data, error } = await query.maybeSingle();
  if (error) return fail(500, 'customer_load_failed');
  if (!data) return fail(404, 'customer_not_found');
  return {
    ok: true,
    customer: { ...(data as Omit<IdentifiedCustomer, 'method'>), method: input.method },
  };
}

/** Phone checked in person. `execute: false` only says which files it would touch. */
export async function verifyMemberPhone(
  admin: SupabaseClient,
  restaurantId: string,
  customerId: string,
  input: { phone: string; execute: boolean; releaseOpen: boolean },
  handler: StaffHandler,
): Promise<{ ok: true; result: PhoneCheck } | Failure> {
  const { data, error } = await admin.rpc('verify_member_phone', {
    p_restaurant_id: restaurantId,
    p_customer_id: customerId,
    p_phone: input.phone,
    p_execute: input.execute,
    p_release_open: input.releaseOpen,
    ...operatorArgs(handler),
  });
  if (error) {
    logDbError('phone', error);
    return fail(500, 'customer_update_failed');
  }
  const result = data as PhoneCheck | { status: 'not_found' };
  return result.status === 'not_found'
    ? fail(404, 'customer_not_found')
    : { ok: true, result };
}

export async function setMemberDisabled(
  admin: SupabaseClient,
  restaurantId: string,
  customerId: string,
  disabled: boolean,
  handler: StaffHandler,
): Promise<{ ok: true } | Failure> {
  const { data, error } = await admin.rpc('set_member_disabled', {
    p_restaurant_id: restaurantId,
    p_customer_id: customerId,
    p_disabled: disabled,
    ...operatorArgs(handler),
  });
  if (error) {
    logDbError('disable', error);
    return fail(500, 'customer_update_failed');
  }
  return data === true ? { ok: true } : fail(404, 'customer_not_found');
}

export async function setMemberBirthday(
  admin: SupabaseClient,
  restaurantId: string,
  customerId: string,
  birthday: string,
  handler: StaffHandler,
): Promise<{ ok: true } | Failure> {
  const { data, error } = await admin.rpc('set_member_birthday', {
    p_restaurant_id: restaurantId,
    p_customer_id: customerId,
    p_birthday: birthday,
    ...operatorArgs(handler),
  });
  if (error) {
    logDbError('birthday', error);
    return fail(500, 'customer_update_failed');
  }
  return data === true ? { ok: true } : fail(404, 'customer_not_found');
}
