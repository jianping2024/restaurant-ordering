import 'server-only';
import { createHash } from 'node:crypto';

import { fetchInPostgrestChunks } from '@/lib/waiter-board-active-orders';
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
  pickUpcomingWaiterReservationHint,
  resolveReservationTimeWindow,
  WAITER_RESERVATION_HINT_GRACE_MINUTES,
  WAITER_RESERVATION_HINT_LEAD_MINUTES,
  type AssignableTable,
  type AssignedTableRef,
  type BuffetTimeSlotWindow,
  type WaiterTableReservationHint,
} from '@/lib/reservations/reservation-table-assignment';
import {
  firstBookableReservationDate,
  normalizeReservationSettings,
  reservationSettingsToDbJson,
  reservationSlots,
  type PastReservation,
  type PastReservationsResult,
  type ReservationRow,
  type ReservationSettings,
  type ReservationSubmitInput,
  type ReservationUpdateInput,
  type StaffReservationCreateInput,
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
  'id, reservation_date, slot_time, party_size, guest_name, guest_phone, guest_email, guest_locale, guest_note, status, merchant_note, handled_by_name, handled_at, email_status, email_sent_at, email_error, last_emailed_status, source, created_at, duration_minutes';

type ReservationStore = {
  restaurantId: string;
  plan: string | null;
  pro_valid_until: string | null;
  license_valid_until: string | null;
  timeZone: RestaurantTimeZone;
  hours: RestaurantBusinessHours;
  settings: ReservationSettings;
  onlinePaused: boolean;
  /** True when the store has at least one active buffet package. */
  isBuffetStore: boolean;
  buffetTimeSlots: BuffetTimeSlotWindow[];
};

/** One store's reservation state (tier fields for the Pro gate + hours + settings + pause + buffet slots). */
export async function loadReservationStore(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<ReservationStore | null> {
  const [{ data, error }, { data: buffetRows }, { data: slotRows }] = await Promise.all([
    admin
      .from('restaurants')
      .select(
        'id, plan, pro_valid_until, license_valid_until, timezone, business_hours, reservation_settings, reservation_online_paused',
      )
      .eq('id', restaurantId)
      .maybeSingle(),
    admin
      .from('buffets')
      .select('id')
      .eq('restaurant_id', restaurantId)
      .eq('is_active', true)
      .limit(1),
    admin
      .from('buffet_time_slots')
      .select('start_time, end_time, weekdays')
      .eq('restaurant_id', restaurantId)
      .order('sort_order', { ascending: true }),
  ]);
  if (error) throw new Error(`reservation store read failed: ${error.message}`);
  if (!data) return null;
  const timeZone = parseRestaurantTimeZone(data.timezone);
  const buffetTimeSlots: BuffetTimeSlotWindow[] = (slotRows ?? []).map((row) => ({
    startTime: String(row.start_time ?? '').slice(0, 5),
    endTime: String(row.end_time ?? '').slice(0, 5),
    weekdays: Array.isArray(row.weekdays)
      ? (row.weekdays as unknown[]).filter((d): d is number => typeof d === 'number')
      : [],
  }));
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
    isBuffetStore: (buffetRows?.length ?? 0) > 0,
    buffetTimeSlots,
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

/** Guest write: pause/Pro/minimum party/slot re-checked server-side, then the sole RPC (idempotent + caps). */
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

/** Load dining tables + group metadata for assignment and timeline views. */
export async function loadAssignableReservationTables(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<{ allById: Map<string, AssignedTableRef>; assignable: AssignableTable[] }> {
  const [{ data: tableRows }, { data: groupRows }, { data: memberRows }] = await Promise.all([
    admin
      .from('restaurant_tables')
      .select('id, display_name, seat_min, seat_max, sort_order, deleted_at')
      .eq('restaurant_id', restaurantId)
      .order('sort_order', { ascending: true }),
    admin
      .from('restaurant_table_groups')
      .select('id, name, is_takeaway, sort_order')
      .eq('restaurant_id', restaurantId)
      .order('sort_order', { ascending: true }),
    admin
      .from('restaurant_table_group_members')
      .select('group_id, table_id')
      .eq('restaurant_id', restaurantId),
  ]);

  const groupById = new Map<string, { id: string; name: string; isTakeaway: boolean }>();
  for (const g of groupRows ?? []) {
    groupById.set(g.id as string, {
      id: g.id as string,
      name: String(g.name ?? ''),
      isTakeaway: g.is_takeaway === true,
    });
  }
  const groupIdByTableId = new Map<string, string>();
  for (const m of memberRows ?? []) {
    groupIdByTableId.set(m.table_id as string, m.group_id as string);
  }

  const allById = new Map<string, AssignedTableRef>();
  const assignable: AssignableTable[] = [];

  for (const row of tableRows ?? []) {
    const id = row.id as string;
    const deleted = row.deleted_at != null;
    const ref: AssignedTableRef = {
      id,
      displayName: String(row.display_name ?? ''),
      seatMin: Number(row.seat_min ?? 2),
      seatMax: Number(row.seat_max ?? 4),
      ...(deleted ? { deleted: true } : {}),
    };
    allById.set(id, ref);
    if (deleted) continue;

    const gid = groupIdByTableId.get(id) ?? null;
    const group = gid ? groupById.get(gid) ?? null : null;
    assignable.push({
      id,
      displayName: ref.displayName,
      seatMin: ref.seatMin,
      seatMax: ref.seatMax,
      sortOrder: Number(row.sort_order ?? 0),
      groupId: group?.id ?? null,
      groupName: group?.name ?? null,
      isTakeaway: group?.isTakeaway === true,
    });
  }

  return { allById, assignable };
}

async function hydrateAssignedTables(
  admin: SupabaseClient,
  restaurantId: string,
  rows: Omit<ReservationRow, 'assigned_tables'>[],
  tableRefById?: Map<string, AssignedTableRef>,
): Promise<ReservationRow[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [{ data: assignRows }, refMap] = await Promise.all([
    fetchInPostgrestChunks<{ reservation_id: string; table_id: string }>(ids, (chunk) =>
      admin
        .from('reservation_tables')
        .select('reservation_id, table_id')
        .eq('restaurant_id', restaurantId)
        .in('reservation_id', chunk),
    ),
    tableRefById
      ? Promise.resolve(tableRefById)
      : loadAssignableReservationTables(admin, restaurantId).then((res) => res.allById),
  ]);

  const byReservation = new Map<string, AssignedTableRef[]>();
  for (const a of assignRows ?? []) {
    const rId = a.reservation_id as string;
    const tId = a.table_id as string;
    const ref = refMap.get(tId);
    if (!ref) continue;
    const list = byReservation.get(rId);
    if (list) list.push(ref);
    else byReservation.set(rId, [ref]);
  }
  for (const list of Array.from(byReservation.values())) {
    list.sort((a, b) => a.displayName.localeCompare(b.displayName, undefined, { numeric: true }));
  }

  return rows.map((row) => ({
    ...row,
    duration_minutes: typeof row.duration_minutes === 'number' ? row.duration_minutes : null,
    assigned_tables: byReservation.get(row.id) ?? [],
  }));
}

/** Staff read model: today onward (store day), date → slot → arrival order, with assigned tables. */
export async function listUpcomingReservations(
  admin: SupabaseClient,
  restaurantId: string,
  timeZone: string,
  now = new Date(),
): Promise<
  | { ok: true; today: string; reservations: ReservationRow[]; tables: AssignableTable[] }
  | { ok: false }
> {
  const today = calendarDateInTimezone(now, timeZone);
  const [{ data, error }, tableData] = await Promise.all([
    admin
      .from('reservations')
      .select(RESERVATION_ROW_SELECT)
      .eq('restaurant_id', restaurantId)
      .gte('reservation_date', today)
      .order('reservation_date', { ascending: true })
      .order('slot_time', { ascending: true })
      .order('created_at', { ascending: true })
      .limit(UPCOMING_LIST_LIMIT),
    loadAssignableReservationTables(admin, restaurantId),
  ]);
  if (error || !data) return { ok: false };
  const reservations = await hydrateAssignedTables(
    admin,
    restaurantId,
    data as Omit<ReservationRow, 'assigned_tables'>[],
    tableData.allById,
  );
  return {
    ok: true,
    today,
    reservations,
    tables: tableData.assignable.filter((t) => !t.isTakeaway),
  };
}

/** Staff read model of past days, newest first, one page (the live list starts at today). */
export async function listPastReservations(
  admin: SupabaseClient,
  restaurantId: string,
  timeZone: string,
  params: { page: number; pageSize: number },
): Promise<PastReservationsResult | null> {
  const from = (params.page - 1) * params.pageSize;
  const { data, error, count } = await admin
    .from('reservations')
    .select('id, reservation_date, slot_time, party_size, guest_name, guest_phone, status', {
      count: 'exact',
    })
    .eq('restaurant_id', restaurantId)
    .lt('reservation_date', calendarDateInTimezone(new Date(), timeZone))
    .order('reservation_date', { ascending: false })
    .order('slot_time', { ascending: false })
    .order('id', { ascending: true })
    .range(from, from + params.pageSize - 1);
  if (error) return null;
  return { items: (data ?? []) as PastReservation[], total: count ?? 0 };
}

/** Status / merchant note; a status change stamps who handled it and when. Declining releases tables. */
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

  const currentRow = current as Omit<ReservationRow, 'assigned_tables'>;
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

  let latestRaw: Omit<ReservationRow, 'assigned_tables'> = currentRow;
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
    latestRaw = data as Omit<ReservationRow, 'assigned_tables'>;
  }

  if (statusChanged && update.status !== 'confirmed') {
    await admin
      .from('reservation_tables')
      .delete()
      .eq('restaurant_id', restaurantId)
      .eq('reservation_id', reservationId);
  }

  const isDecision = latestRaw.status === 'confirmed' || latestRaw.status === 'declined';
  const shouldAutoEmail =
    statusChanged && isDecision && latestRaw.last_emailed_status !== latestRaw.status;
  const shouldResend = update.resendEmail === true && isDecision;

  if ((shouldAutoEmail || shouldResend) && latestRaw.guest_email) {
    const delivery = await deliverDecisionEmail(admin, restaurantId, latestRaw, publicOrigin);
    if (!delivery) return { ok: false, status: 500, error: 'reservation_email_status_save_failed' };
    latestRaw = delivery;
  } else if (update.resendEmail) {
    return { ok: false, status: 409, error: 'reservation_email_not_sendable' };
  }

  const [hydrated] = await hydrateAssignedTables(admin, restaurantId, [latestRaw]);
  return { ok: true, reservation: hydrated! };
}

/**
 * Staff manual reservation creation (`phone` / `walk_in`):
 * - Created immediately as `confirmed` (no online anti-spam cap; idempotent on `client_request_id`).
 * - Optionally assigns tables atomically; a table conflict keeps the confirmed booking intact so
 *   staff never lose entered details.
 * - Optionally sends the confirmation email when `guestEmail` is provided and `sendEmail` is true.
 */
export async function createStaffReservation(
  admin: SupabaseClient,
  restaurantId: string,
  input: StaffReservationCreateInput,
  handler: { userId: string; displayName: string },
  publicOrigin?: string | null,
): Promise<
  | { ok: true; reservation: ReservationRow; duplicate?: boolean; tableError?: string }
  | { ok: false; status: number; error: string }
> {
  const { data: existing } = await admin
    .from('reservations')
    .select(RESERVATION_ROW_SELECT)
    .eq('restaurant_id', restaurantId)
    .eq('client_request_id', input.clientRequestId)
    .maybeSingle();

  if (existing) {
    const [hydrated] = await hydrateAssignedTables(
      admin,
      restaurantId,
      [existing as Omit<ReservationRow, 'assigned_tables'>],
    );
    return { ok: true, reservation: hydrated!, duplicate: true };
  }

  const nowIso = new Date().toISOString();
  const { data: inserted, error: insertError } = await admin
    .from('reservations')
    .insert({
      restaurant_id: restaurantId,
      client_request_id: input.clientRequestId,
      reservation_date: input.date,
      slot_time: input.slotTime,
      party_size: input.partySize,
      guest_name: input.guestName,
      guest_phone: input.guestPhone,
      guest_email: input.guestEmail,
      guest_locale: input.locale,
      guest_note: input.guestNote,
      source: input.source,
      status: 'confirmed',
      handled_by_user_id: handler.userId,
      handled_by_name: handler.displayName || null,
      handled_at: nowIso,
    })
    .select(RESERVATION_ROW_SELECT)
    .maybeSingle();

  if (insertError) {
    // Handle concurrent double-click race on UNIQUE(restaurant_id, client_request_id).
    const { data: raced } = await admin
      .from('reservations')
      .select(RESERVATION_ROW_SELECT)
      .eq('restaurant_id', restaurantId)
      .eq('client_request_id', input.clientRequestId)
      .maybeSingle();
    if (raced) {
      const [hydrated] = await hydrateAssignedTables(
        admin,
        restaurantId,
        [raced as Omit<ReservationRow, 'assigned_tables'>],
      );
      return { ok: true, reservation: hydrated!, duplicate: true };
    }
    return { ok: false, status: 500, error: 'reservation_create_failed' };
  }
  if (!inserted) return { ok: false, status: 500, error: 'reservation_create_failed' };

  let latestRaw = inserted as Omit<ReservationRow, 'assigned_tables'>;
  let tableError: string | undefined;

  if (input.tableIds.length > 0) {
    const assignResult = await assignReservationTables(
      admin,
      restaurantId,
      latestRaw.id,
      { tableIds: input.tableIds, updateDuration: false },
      handler.userId,
    );
    if (!assignResult.ok) {
      tableError = assignResult.error;
    } else {
      const { data: afterAssign } = await admin
        .from('reservations')
        .select(RESERVATION_ROW_SELECT)
        .eq('restaurant_id', restaurantId)
        .eq('id', latestRaw.id)
        .maybeSingle();
      if (afterAssign) latestRaw = afterAssign as Omit<ReservationRow, 'assigned_tables'>;
    }
  }

  if (input.sendEmail && latestRaw.guest_email) {
    const delivery = await deliverDecisionEmail(admin, restaurantId, latestRaw, publicOrigin);
    if (delivery) latestRaw = delivery;
  }

  const [hydrated] = await hydrateAssignedTables(admin, restaurantId, [latestRaw]);
  return {
    ok: true,
    reservation: hydrated!,
    ...(tableError ? { tableError } : {}),
  };
}

/**
 * Atomic table assignment via `assign_reservation_tables` RPC (per-store advisory lock + tstzrange overlap check).
 */
export async function assignReservationTables(
  admin: SupabaseClient,
  restaurantId: string,
  reservationId: string,
  input: {
    tableIds: string[];
    durationMinutes?: number | null;
    updateDuration: boolean;
  },
  actorUserId: string,
): Promise<
  | { ok: true; reservation: ReservationRow }
  | {
      ok: false;
      status: number;
      error: string;
      conflicts?: { table_id: string; reservation_id: string; reservation_date: string; slot_time: string; party_size: number }[];
    }
> {
  const [store, currentRes] = await Promise.all([
    loadReservationStore(admin, restaurantId),
    admin
      .from('reservations')
      .select(RESERVATION_ROW_SELECT)
      .eq('restaurant_id', restaurantId)
      .eq('id', reservationId)
      .maybeSingle(),
  ]);
  if (!store) return { ok: false, status: 500, error: 'reservation_update_failed' };
  if (currentRes.error) return { ok: false, status: 500, error: 'reservation_update_failed' };
  if (!currentRes.data) return { ok: false, status: 404, error: 'reservation_not_found' };

  const currentRow = currentRes.data as Omit<ReservationRow, 'assigned_tables'>;
  if (currentRow.status !== 'confirmed') {
    return { ok: false, status: 409, error: 'reservation_not_confirmed' };
  }

  const effectiveOverride = input.updateDuration
    ? (input.durationMinutes ?? null)
    : (currentRow.duration_minutes ?? null);

  const window = resolveReservationTimeWindow({
    reservationDate: currentRow.reservation_date,
    slotTime: currentRow.slot_time,
    timeZone: store.timeZone,
    durationMinutesOverride: effectiveOverride,
    isBuffetStore: store.isBuffetStore,
    buffetTimeSlots: store.buffetTimeSlots,
    hours: store.hours,
    defaultDurationMinutes: store.settings.defaultDurationMinutes,
  });

  const { data, error } = await admin.rpc('assign_reservation_tables', {
    p_restaurant_id: restaurantId,
    p_reservation_id: reservationId,
    p_table_ids: input.tableIds,
    p_start_at: window.startIso,
    p_end_at: window.endIso,
    p_duration_minutes: effectiveOverride,
    p_update_duration: input.updateDuration,
    p_actor_user_id: actorUserId,
  });
  if (error || !data || typeof data !== 'object') {
    return { ok: false, status: 500, error: 'reservation_table_assign_failed' };
  }

  const result = data as {
    status?: string;
    conflicts?: { table_id: string; reservation_id: string; reservation_date: string; slot_time: string; party_size: number }[];
  };
  if (result.status === 'conflict') {
    return {
      ok: false,
      status: 409,
      error: 'reservation_table_conflict',
      conflicts: result.conflicts ?? [],
    };
  }
  if (result.status === 'not_confirmed') {
    return { ok: false, status: 409, error: 'reservation_not_confirmed' };
  }
  if (result.status === 'not_found') return { ok: false, status: 404, error: 'reservation_not_found' };
  if (result.status === 'invalid_table' || result.status === 'takeaway_table' || result.status === 'invalid_duration') {
    return { ok: false, status: 400, error: `reservation_${result.status}` };
  }
  if (result.status !== 'assigned') {
    return { ok: false, status: 500, error: 'reservation_table_assign_failed' };
  }

  const { data: refreshed } = await admin
    .from('reservations')
    .select(RESERVATION_ROW_SELECT)
    .eq('restaurant_id', restaurantId)
    .eq('id', reservationId)
    .maybeSingle();
  if (!refreshed) return { ok: false, status: 500, error: 'reservation_table_assign_failed' };

  const [hydrated] = await hydrateAssignedTables(
    admin,
    restaurantId,
    [refreshed as Omit<ReservationRow, 'assigned_tables'>],
  );
  return { ok: true, reservation: hydrated! };
}

/**
 * Sanitized upcoming confirmed reservation hints for the waiter floor board (zero guest PII).
 * Fails open to `{}` on any error so reservation issues never block live floor operations.
 */
export async function loadUpcomingWaiterReservationHints(
  admin: SupabaseClient,
  restaurantId: string,
  now = new Date(),
): Promise<Record<string, WaiterTableReservationHint>> {
  try {
    const windowStartIso = new Date(
      now.getTime() - WAITER_RESERVATION_HINT_GRACE_MINUTES * 60_000,
    ).toISOString();
    const windowEndIso = new Date(
      now.getTime() + WAITER_RESERVATION_HINT_LEAD_MINUTES * 60_000,
    ).toISOString();

    const { data, error } = await admin
      .from('reservation_tables')
      .select('table_id, reservation_id, occupied_range, reservations!inner(slot_time, party_size, status)')
      .eq('restaurant_id', restaurantId)
      .eq('reservations.status', 'confirmed')
      .filter('occupied_range', 'ov', `[${windowStartIso},${windowEndIso})`);

    if (error) {
      console.error('[waiter-board] loadUpcomingWaiterReservationHints failed', error);
      return {};
    }
    if (!data || data.length === 0) return {};

    const candidatesByTable = new Map<string, (WaiterTableReservationHint & { startMs: number })[]>();
    for (const row of data as Array<{
      table_id: string;
      reservation_id: string;
      occupied_range: string;
      reservations: { slot_time: string; party_size: number; status: string } | { slot_time: string; party_size: number; status: string }[];
    }>) {
      const res = Array.isArray(row.reservations) ? row.reservations[0] : row.reservations;
      if (!res || res.status !== 'confirmed') continue;
      // Postgres tstzrange wire format: ["2026-12-30 19:30:00+00","2026-12-30 22:30:00+00")
      const lower = String(row.occupied_range ?? '').match(/^[[(]"?([^",]+)"?,/)?.[1];
      const startMs = lower ? Date.parse(lower) : NaN;
      if (!Number.isFinite(startMs)) continue;
      const list = candidatesByTable.get(row.table_id);
      const entry = {
        reservationId: row.reservation_id,
        slotTime: res.slot_time,
        partySize: res.party_size,
        startMs,
      };
      if (list) list.push(entry);
      else candidatesByTable.set(row.table_id, [entry]);
    }

    const out: Record<string, WaiterTableReservationHint> = {};
    const nowMs = now.getTime();
    for (const [tableId, candidates] of Array.from(candidatesByTable.entries())) {
      const picked = pickUpcomingWaiterReservationHint(candidates, nowMs);
      if (picked) out[tableId] = picked;
    }
    return out;
  } catch (err) {
    console.error('[waiter-board] loadUpcomingWaiterReservationHints threw', err);
    return {};
  }
}

async function deliverDecisionEmail(
  admin: SupabaseClient,
  restaurantId: string,
  row: Omit<ReservationRow, 'assigned_tables'>,
  publicOrigin: string | null | undefined,
): Promise<Omit<ReservationRow, 'assigned_tables'> | null> {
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
  return error ? null : (data as Omit<ReservationRow, 'assigned_tables'> | null);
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
