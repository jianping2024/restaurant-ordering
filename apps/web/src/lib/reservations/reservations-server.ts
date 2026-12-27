import 'server-only';
import { createHash } from 'node:crypto';

import type { SupabaseClient } from '@supabase/supabase-js';
import { EmailDeliveryError, type PremiumKey } from '@mesa/shared';
import { loadRestaurantProEntitledKeys, resolvePremiumGate } from '@/lib/premium/access';
import {
  normalizeRestaurantBusinessHours,
  type RestaurantBusinessHours,
} from '@/lib/restaurant-business-hours';
import { sendEmail } from '@/lib/email/resend';
import { buildReservationDecisionEmail } from '@/lib/reservations/reservation-email';
import {
  firstBookableReservationDate,
  normalizeReservationSettings,
  reservationSettingsToDbJson,
  reservationSlots,
  type ReservationRow,
  type ReservationSettings,
  type ReservationSubmitInput,
  type ReservationUpdateInput,
} from '@/lib/reservations/reservation-rules';
import { isOnPremInstallHost } from '@/lib/license-on-prem-host';
import { calendarDateInTimezone, parseRestaurantTimeZone, type RestaurantTimeZone } from '@/lib/zoned-time';

export const RESERVATION_PREMIUM_KEY: PremiumKey = 'online_reservation';

/**
 * Sole guest reservation public link builder for dashboard settings:
 * on-prem hosts use the short `/reserve` path; cloud multi-tenant uses `/{slug}/reserve`.
 */
export function buildReservationPublicLink(origin: string, slug: string): string {
  const path = isOnPremInstallHost() ? '/reserve' : `/${slug}/reserve`;
  return `${origin}${path}`;
}

/** Upcoming list bound (one store; ≤ 2 per phone per day keeps real volume far below). */
const UPCOMING_LIST_LIMIT = 500;

const RESERVATION_ROW_SELECT =
  'id, reservation_date, slot_time, party_size, guest_name, guest_phone, guest_email, guest_locale, guest_note, status, merchant_note, handled_by_name, handled_at, email_status, email_sent_at, email_error, last_emailed_status, source, created_at';

type ReservationStore = {
  restaurantId: string;
  plan: string | null;
  pro_valid_until: string | null;
  license_valid_until: string | null;
  timeZone: RestaurantTimeZone;
  hours: RestaurantBusinessHours;
  settings: ReservationSettings;
  onlinePaused: boolean;
};

/** One store's reservation state (tier fields for the Pro gate + hours + settings + pause). */
export async function loadReservationStore(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<ReservationStore | null> {
  const { data, error } = await admin
    .from('restaurants')
    .select(
      'id, plan, pro_valid_until, license_valid_until, timezone, business_hours, reservation_settings, reservation_online_paused',
    )
    .eq('id', restaurantId)
    .maybeSingle();
  if (error || !data) return null;
  const timeZone = parseRestaurantTimeZone(data.timezone);
  return {
    restaurantId: data.id as string,
    plan: (data.plan as string | null) ?? null,
    pro_valid_until: (data.pro_valid_until as string | null) ?? null,
    license_valid_until: (data.license_valid_until as string | null) ?? null,
    timeZone,
    hours: normalizeRestaurantBusinessHours(data.business_hours),
    settings: normalizeReservationSettings(
      data.reservation_settings,
      calendarDateInTimezone(new Date(), timeZone),
    ),
    onlinePaused: data.reservation_online_paused === true,
  };
}

/** Pro on + `online_reservation` granted (sole commercial gate). */
async function reservationProEnabled(store: ReservationStore): Promise<boolean> {
  const entitled = await loadRestaurantProEntitledKeys(store.restaurantId);
  return resolvePremiumGate(store, RESERVATION_PREMIUM_KEY, entitled).ok;
}

/**
 * Guest link state: `open` only when Pro is on, staff did not pause, and at least one day in
 * the window has a bookable time. Anything else → the friendly «暂停在线订座» page.
 */
export async function resolveGuestReservationOpen(store: ReservationStore, now = new Date()): Promise<boolean> {
  if (store.onlinePaused) return false;
  if (!(await reservationProEnabled(store))) return false;
  return firstBookableReservationDate(store.hours, store.timeZone, store.settings, now) != null;
}

type GuestReservationSubmitResult =
  | { ok: true; id: string }
  | { ok: false; status: number; error: 'reservation_party_below_min'; minPartySize: number }
  | { ok: false; status: number; error: 'reservation_unavailable' | 'reservation_slot_unavailable' | 'reservation_phone_limit' | 'reservation_failed' };

/** Guest write: pause/Pro/minimum party/slot re-checked server-side, then the sole RPC (idempotent + caps + scrub). */
export async function submitGuestReservation(
  admin: SupabaseClient,
  restaurantId: string,
  input: ReservationSubmitInput,
  now = new Date(),
): Promise<GuestReservationSubmitResult> {
  const store = await loadReservationStore(admin, restaurantId);
  if (!store || store.onlinePaused || !(await reservationProEnabled(store))) {
    return { ok: false, status: 409, error: 'reservation_unavailable' };
  }
  if (input.partySize < store.settings.minPartySize) {
    return {
      ok: false,
      status: 422,
      error: 'reservation_party_below_min',
      minPartySize: store.settings.minPartySize,
    };
  }
  if (!reservationSlots(store.hours, store.timeZone, store.settings, input.date, now).includes(input.slotTime)) {
    return { ok: false, status: 422, error: 'reservation_slot_unavailable' };
  }
  const { data, error } = await admin.rpc('create_reservation', {
    p_restaurant_id: restaurantId,
    p_client_request_id: input.clientRequestId,
    p_reservation_date: input.date,
    p_slot_time: input.slotTime,
    p_party_size: input.partySize,
    p_guest_name: input.guestName,
    p_guest_phone: input.guestPhone,
    p_guest_email: input.guestEmail,
    p_guest_locale: input.locale,
    p_guest_note: input.guestNote,
    p_source: input.source,
  });
  if (error || !data || typeof data !== 'object') {
    return { ok: false, status: 500, error: 'reservation_failed' };
  }
  const result = data as { status?: string; id?: string };
  if (result.status === 'phone_limit') {
    return { ok: false, status: 429, error: 'reservation_phone_limit' };
  }
  if ((result.status === 'created' || result.status === 'duplicate') && result.id) {
    return { ok: true, id: result.id };
  }
  return { ok: false, status: 500, error: 'reservation_failed' };
}

/** Staff read model: today onward (store day), date → slot → arrival order. */
export async function listUpcomingReservations(
  admin: SupabaseClient,
  restaurantId: string,
  timeZone: string,
  now = new Date(),
): Promise<{ ok: true; today: string; reservations: ReservationRow[] } | { ok: false }> {
  const today = calendarDateInTimezone(now, timeZone);
  const { data, error } = await admin
    .from('reservations')
    .select(RESERVATION_ROW_SELECT)
    .eq('restaurant_id', restaurantId)
    .gte('reservation_date', today)
    .order('reservation_date', { ascending: true })
    .order('slot_time', { ascending: true })
    .order('created_at', { ascending: true })
    .limit(UPCOMING_LIST_LIMIT);
  if (error || !data) return { ok: false };
  return { ok: true, today, reservations: data as ReservationRow[] };
}

/** Status / merchant note; a status change stamps who handled it and when. */
export async function updateReservation(
  admin: SupabaseClient,
  restaurantId: string,
  reservationId: string,
  update: ReservationUpdateInput,
  handler: { userId: string; displayName: string },
  publicOrigin?: string | null,
): Promise<{ ok: true; reservation: ReservationRow } | { ok: false; status: number; error: string }> {
  const { data: current, error: readError } = await admin
    .from('reservations')
    .select(RESERVATION_ROW_SELECT)
    .eq('restaurant_id', restaurantId)
    .eq('id', reservationId)
    .maybeSingle();
  if (readError) return { ok: false, status: 500, error: 'reservation_update_failed' };
  if (!current) return { ok: false, status: 404, error: 'reservation_not_found' };

  const currentRow = current as ReservationRow;
  const nowIso = new Date().toISOString();
  const patch: Record<string, unknown> = {};
  const statusChanged = update.status !== undefined && update.status !== currentRow.status;

  if (update.merchantNote !== undefined) patch.merchant_note = update.merchantNote;
  if (statusChanged && update.status) {
    patch.status = update.status;
    patch.handled_by_user_id = handler.userId;
    patch.handled_by_name = handler.displayName || null;
    patch.handled_at = nowIso;
  }

  let latest: ReservationRow = currentRow;
  if (Object.keys(patch).length > 0) {
    patch.updated_at = nowIso;
    const { data, error } = await admin
      .from('reservations')
      .update(patch)
      .eq('restaurant_id', restaurantId)
      .eq('id', reservationId)
      .select(RESERVATION_ROW_SELECT)
      .maybeSingle();
    if (error || !data) return { ok: false, status: 500, error: 'reservation_update_failed' };
    latest = data as ReservationRow;
  }

  const isDecision = latest.status === 'confirmed' || latest.status === 'declined';
  const shouldAutoEmail =
    statusChanged && isDecision && latest.last_emailed_status !== latest.status;
  const shouldResend = update.resendEmail === true && isDecision;

  if ((shouldAutoEmail || shouldResend) && latest.guest_email) {
    const delivery = await deliverDecisionEmail(admin, restaurantId, latest, publicOrigin);
    if (!delivery) return { ok: false, status: 500, error: 'reservation_email_status_save_failed' };
    latest = delivery;
  } else if (update.resendEmail) {
    return { ok: false, status: 409, error: 'reservation_email_not_sendable' };
  }

  return { ok: true, reservation: latest };
}

async function deliverDecisionEmail(
  admin: SupabaseClient,
  restaurantId: string,
  row: ReservationRow,
  publicOrigin: string | null | undefined,
): Promise<ReservationRow | null> {
  if ((row.status !== 'confirmed' && row.status !== 'declined') || !row.guest_email) {
    return row;
  }
  const { data: store } = await admin
    .from('restaurants')
    .select('name, address, phone, logo_url')
    .eq('id', restaurantId)
    .maybeSingle();
  const storeName = (store?.name as string | undefined)?.trim() || 'OULIN';

  const mail = buildReservationDecisionEmail({
    kind: row.status,
    locale: row.guest_locale,
    restaurantName: storeName,
    restaurantAddress: (store?.address as string | null | undefined) ?? null,
    restaurantPhone: (store?.phone as string | null | undefined) ?? null,
    logoUrl: (store?.logo_url as string | null | undefined) ?? null,
    publicOrigin,
    guestName: row.guest_name?.trim() || 'Guest',
    reservationDate: row.reservation_date,
    slotTime: row.slot_time,
    partySize: row.party_size,
    merchantNote: row.merchant_note,
  });

  // Retrying identical content (including concurrent clicks) must reuse the provider key.
  // A changed decision/note/recipient produces a new key; never mint a key per attempt.
  const contentKey = createHash('sha256')
    .update(JSON.stringify([row.handled_at, row.guest_email, storeName, mail]))
    .digest('hex');
  const idempotencyKey = `reservation-${row.id}-${contentKey}`;

  let emailPatch: Record<string, unknown>;
  try {
    await sendEmail({
      to: row.guest_email,
      fromName: `${storeName} via OULIN`,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      idempotencyKey,
      tags: { kind: `reservation_${row.status}` },
    });
    emailPatch = {
      email_status: 'sent',
      email_sent_at: new Date().toISOString(),
      email_error: null,
      last_emailed_status: row.status,
    };
  } catch (err) {
    emailPatch = {
      email_status: 'failed',
      email_error: err instanceof EmailDeliveryError ? err.code : 'email_unavailable',
    };
  }

  const { data, error } = await admin
    .from('reservations')
    .update(emailPatch)
    .eq('restaurant_id', restaurantId)
    .eq('id', row.id)
    .eq('status', row.status)
    .select(RESERVATION_ROW_SELECT)
    .maybeSingle();
  return error ? null : (data as ReservationRow | null);
}

export async function setReservationOnlinePaused(
  admin: SupabaseClient,
  restaurantId: string,
  paused: boolean,
): Promise<boolean> {
  const { error } = await admin
    .from('restaurants')
    .update({ reservation_online_paused: paused })
    .eq('id', restaurantId);
  return !error;
}

export async function saveReservationSettings(
  admin: SupabaseClient,
  restaurantId: string,
  settings: ReservationSettings,
): Promise<boolean> {
  const { error } = await admin
    .from('restaurants')
    .update({ reservation_settings: reservationSettingsToDbJson(settings) })
    .eq('id', restaurantId);
  return !error;
}
