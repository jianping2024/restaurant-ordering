/**
 * Sole online-reservation rules (docs/google-reservation-plan.zh.md §3, §5.2, §6, §8):
 * store slot settings, bookable dates/slots in `restaurants.timezone`, guest + staff input
 * parsing. Client-safe (guest page + APIs share it). No capacity, no auto-confirm.
 */

import type { UILanguage } from '@/lib/i18n';
import {
  restaurantDayWindows,
  type RestaurantBusinessHours,
  type RestaurantWeekdayKey,
} from '@/lib/restaurant-business-hours';
import {
  addCalendarDays,
  calendarDateInTimezone,
  zonedWeekdayMinutes,
} from '@/lib/zoned-time';

// ---- settings (restaurants.reservation_settings) --------------------------------------------

export type ReservationNumberSettings = {
  slotIntervalMinutes: number;
  lastSlotBeforeCloseMinutes: number;
  bookingWindowDays: number;
  /** Smallest party a guest can book online; the guest page and the submit check both read it. */
  minPartySize: number;
  /** Only a hint (大桌请求同样可以提交), never blocks. */
  largePartyHintSize: number;
  /** Default seating duration (minutes) for non-Buffet stores (default 180 = 3 hours). */
  defaultDurationMinutes: number;
};

export type ReservationSettings = ReservationNumberSettings & {
  /** Store-local `YYYY-MM-DD` days without online booking (sorted, from today on). */
  closedDates: string[];
};

export const RESERVATION_SETTINGS_DEFAULT: ReservationSettings = {
  slotIntervalMinutes: 30,
  lastSlotBeforeCloseMinutes: 60,
  bookingWindowDays: 90,
  minPartySize: 1,
  largePartyHintSize: 9,
  defaultDurationMinutes: 180,
  closedDates: [],
};

const RESERVATION_PARTY_MIN = 1;
export const RESERVATION_PARTY_MAX = 99;

export const RESERVATION_SETTINGS_BOUNDS: Record<keyof ReservationNumberSettings, { min: number; max: number }> = {
  slotIntervalMinutes: { min: 5, max: 240 },
  lastSlotBeforeCloseMinutes: { min: 0, max: 600 },
  bookingWindowDays: { min: 1, max: 365 },
  minPartySize: { min: RESERVATION_PARTY_MIN, max: 20 },
  largePartyHintSize: { min: 2, max: RESERVATION_PARTY_MAX },
  defaultDurationMinutes: { min: 30, max: 360 },
};

const SETTINGS_DB_KEY: Record<keyof ReservationNumberSettings, string> = {
  slotIntervalMinutes: 'slot_interval_minutes',
  lastSlotBeforeCloseMinutes: 'last_slot_before_close_minutes',
  bookingWindowDays: 'booking_window_days',
  minPartySize: 'min_party_size',
  largePartyHintSize: 'large_party_hint_size',
  defaultDurationMinutes: 'default_duration_minutes',
};

/** Optional keys on settings PUT so Buffet stores / older tabs never 400 when omitted. */
const OPTIONAL_SETTINGS_KEYS = new Set<keyof ReservationNumberSettings>(['defaultDurationMinutes']);

const SETTINGS_KEYS = Object.keys(SETTINGS_DB_KEY) as Array<keyof ReservationNumberSettings>;

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar day (`2026-02-30` is not). */
function isCalendarDate(raw: unknown): raw is string {
  if (typeof raw !== 'string' || !YMD_RE.test(raw)) return false;
  const at = new Date(`${raw}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === raw;
}

/** Last day that can be closed: as far ahead as the longest booking window. */
export function reservationClosedDatesLast(today: string): string {
  return addCalendarDays(today, RESERVATION_SETTINGS_BOUNDS.bookingWindowDays.max);
}

/** Sorted, unique, past days dropped. */
function upcomingClosedDates(dates: readonly string[], today: string): string[] {
  return Array.from(new Set(dates)).filter((d) => d >= today).sort();
}

function boundedInt(raw: unknown, key: keyof ReservationNumberSettings): number | null {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() ? Number(raw) : NaN;
  if (!Number.isInteger(n)) return null;
  const { min, max } = RESERVATION_SETTINGS_BOUNDS[key];
  return n >= min && n <= max ? n : null;
}

/** DB jsonb (snake_case) → settings on store-local `today`; invalid / missing keys fall back to defaults. */
export function normalizeReservationSettings(raw: unknown, today: string): ReservationSettings {
  const row = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const out = { ...RESERVATION_SETTINGS_DEFAULT };
  for (const key of SETTINGS_KEYS) {
    const n = boundedInt(row[SETTINGS_DB_KEY[key]], key);
    if (n != null) out[key] = n;
  }
  if (Array.isArray(row.closed_dates)) {
    out.closedDates = upcomingClosedDates(row.closed_dates.filter(isCalendarDate), today);
  }
  return out;
}

export function reservationSettingsToDbJson(settings: ReservationSettings): Record<string, number | string[]> {
  const out: Record<string, number | string[]> = { closed_dates: settings.closedDates };
  for (const key of SETTINGS_KEYS) out[SETTINGS_DB_KEY[key]] = settings[key];
  return out;
}

/** Settings PUT body (camelCase, every key) on store-local `today` → settings or the first bad field. */
export function parseReservationSettingsBody(
  raw: unknown,
  today: string,
): { ok: true; settings: ReservationSettings } | { ok: false; field: keyof ReservationSettings } {
  const row = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const out = { ...RESERVATION_SETTINGS_DEFAULT };
  for (const key of SETTINGS_KEYS) {
    if (OPTIONAL_SETTINGS_KEYS.has(key) && (row[key] === undefined || row[key] === null)) {
      continue;
    }
    const n = boundedInt(row[key], key);
    if (n == null) return { ok: false, field: key };
    out[key] = n;
  }
  const last = reservationClosedDatesLast(today);
  const closed = row.closedDates;
  if (!Array.isArray(closed) || !closed.every((d) => isCalendarDate(d) && d <= last)) {
    return { ok: false, field: 'closedDates' };
  }
  out.closedDates = upcomingClosedDates(closed, today);
  return { ok: true, settings: out };
}

// ---- dates & slots (store wall clock) -------------------------------------------------------

/** Default time the guest page preselects (closest bookable slot to it). */
const RESERVATION_PREFERRED_TIME = '19:30';

const HM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function toMinutes(hm: string): number {
  return Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
}

function toHm(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/** ISO weekday key (1=Mon … 7=Sun) of a `YYYY-MM-DD` calendar date. */
export function reservationWeekdayKey(ymd: string): RestaurantWeekdayKey {
  const day = new Date(`${ymd}T12:00:00Z`).getUTCDay();
  return String(day === 0 ? 7 : day) as RestaurantWeekdayKey;
}

/** First (store today) and last bookable calendar day. */
export function reservationDateRange(
  timeZone: string,
  settings: Pick<ReservationSettings, 'bookingWindowDays'>,
  now: Date,
): { first: string; last: string } {
  const first = calendarDateInTimezone(now, timeZone);
  return { first, last: addCalendarDays(first, settings.bookingWindowDays) };
}

/**
 * Bookable times on `date`, one group per business window of that weekday: from opening every
 * `slotIntervalMinutes` up to close − `lastSlotBeforeCloseMinutes` (an overnight window stops at
 * 23:59 — the date picked is the date of the visit). On store-today only times still ahead.
 * Empty list = not bookable (closed weekday, closed date, past, outside the window).
 */
export function reservationSlotGroups(
  hours: RestaurantBusinessHours,
  timeZone: string,
  settings: ReservationSettings,
  date: string,
  now: Date,
): string[][] {
  if (!YMD_RE.test(date)) return [];
  const { first, last } = reservationDateRange(timeZone, settings, now);
  if (date < first || date > last || settings.closedDates.includes(date)) return [];
  const after = date === first ? zonedWeekdayMinutes(now, timeZone).minutes : -1;
  const groups: string[][] = [];
  for (const window of restaurantDayWindows(hours, reservationWeekdayKey(date))) {
    const open = toMinutes(window.open);
    let close = toMinutes(window.close);
    if (close <= open) close += 24 * 60;
    const lastStart = Math.min(close - settings.lastSlotBeforeCloseMinutes, 24 * 60 - 1);
    const slots: string[] = [];
    for (let t = open; t <= lastStart; t += settings.slotIntervalMinutes) {
      if (t > after) slots.push(toHm(t));
    }
    if (slots.length) groups.push(slots);
  }
  return groups;
}

export function reservationSlots(
  hours: RestaurantBusinessHours,
  timeZone: string,
  settings: ReservationSettings,
  date: string,
  now: Date,
): string[] {
  return reservationSlotGroups(hours, timeZone, settings, date, now).flat();
}

/** The slot closest to `target` (ties → the earlier one); null when there is none. */
export function closestReservationSlot(
  slots: readonly string[],
  target = RESERVATION_PREFERRED_TIME,
): string | null {
  const goal = toMinutes(target);
  let best: string | null = null;
  for (const slot of slots) {
    if (best === null || Math.abs(toMinutes(slot) - goal) < Math.abs(toMinutes(best) - goal)) {
      best = slot;
    }
  }
  return best;
}

/** First day in the window with a bookable time (null = nothing bookable in the window). */
export function firstBookableReservationDate(
  hours: RestaurantBusinessHours,
  timeZone: string,
  settings: ReservationSettings,
  now: Date,
): string | null {
  const { first, last } = reservationDateRange(timeZone, settings, now);
  for (let d = first; d <= last; d = addCalendarDays(d, 1)) {
    if (reservationSlots(hours, timeZone, settings, d, now).length) return d;
  }
  return null;
}

// ---- guest input ----------------------------------------------------------------------------

export type ReservationGuestLocale = 'pt' | 'en' | 'zh';

/** Page language → stored guest language (hidden UI languages fall back to English). */
export function reservationGuestLocale(lang: UILanguage): ReservationGuestLocale {
  return lang === 'pt' || lang === 'zh' ? lang : 'en';
}

import { EMAIL_MAX_LENGTH, isValidEmail } from '@/lib/form-validation';
import { isValidE164Phone } from '@/lib/phone-input';

const SOURCE_RE = /^[a-z0-9_-]{1,32}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const RESERVATION_NAME_MAX = 80;
export const RESERVATION_GUEST_NOTE_MAX = 500;
export const RESERVATION_MERCHANT_NOTE_MAX = 300;

/** `?src=` on the reservation link (e.g. `google`) → stored source, or null. */
export function parseReservationSource(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim().toLowerCase();
  return SOURCE_RE.test(s) ? s : null;
}

/** Sole platform links exposed on the dashboard copy card. */
export const RESERVATION_LINK_CHANNELS = [
  { source: 'google', label: 'Google' },
  { source: 'instagram', label: 'Instagram' },
  { source: 'facebook', label: 'Facebook' },
] as const;

export type ReservationLinkSource = (typeof RESERVATION_LINK_CHANNELS)[number]['source'];

/** Append/replace `?src=<source>` on a public reservation base URL. */
export function buildReservationSourceLink(baseLink: string, source: ReservationLinkSource): string {
  const url = new URL(baseLink);
  url.searchParams.set('src', source);
  return url.toString();
}

export type ReservationSubmitInput = {
  date: string;
  slotTime: string;
  partySize: number;
  guestName: string;
  guestPhone: string;
  guestEmail: string;
  guestNote: string | null;
  locale: ReservationGuestLocale;
  source: string | null;
  clientRequestId: string;
};

export type ReservationSubmitField = 'date' | 'slot' | 'party' | 'name' | 'phone' | 'email' | 'note' | 'request';

function optionalText(raw: unknown, max: number): string | null | false {
  if (raw == null) return null;
  if (typeof raw !== 'string') return false;
  const v = raw.trim();
  if (!v) return null;
  return v.length <= max ? v : false;
}

/** Guest POST body (snake_case wire) → input, or the first bad field. */
export function parseReservationSubmitBody(
  raw: unknown,
): { ok: true; input: ReservationSubmitInput } | { ok: false; field: ReservationSubmitField } {
  const b = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const date = b.date;
  if (!isCalendarDate(date)) return { ok: false, field: 'date' };
  const slotTime = typeof b.slot_time === 'string' ? b.slot_time : '';
  if (!HM_RE.test(slotTime)) return { ok: false, field: 'slot' };
  const partySize = b.party_size;
  if (
    typeof partySize !== 'number' ||
    !Number.isInteger(partySize) ||
    partySize < RESERVATION_PARTY_MIN ||
    partySize > RESERVATION_PARTY_MAX
  ) {
    return { ok: false, field: 'party' };
  }
  const guestName = typeof b.guest_name === 'string' ? b.guest_name.trim() : '';
  if (!guestName || guestName.length > RESERVATION_NAME_MAX) return { ok: false, field: 'name' };
  const guestPhone = typeof b.guest_phone === 'string' ? b.guest_phone.trim() : '';
  if (!isValidE164Phone(guestPhone)) return { ok: false, field: 'phone' };
  const guestEmail = typeof b.guest_email === 'string' ? b.guest_email.trim().toLowerCase() : '';
  if (!guestEmail || !isValidEmail(guestEmail)) {
    return { ok: false, field: 'email' };
  }
  const guestNote = optionalText(b.guest_note, RESERVATION_GUEST_NOTE_MAX);
  if (guestNote === false) return { ok: false, field: 'note' };
  const clientRequestId = typeof b.client_request_id === 'string' ? b.client_request_id : '';
  if (!UUID_RE.test(clientRequestId)) return { ok: false, field: 'request' };
  const locale: ReservationGuestLocale =
    b.locale === 'pt' || b.locale === 'zh' || b.locale === 'en' ? b.locale : 'en';
  return {
    ok: true,
    input: {
      date,
      slotTime,
      partySize,
      guestName,
      guestPhone,
      guestEmail,
      guestNote,
      locale,
      source: parseReservationSource(b.source),
      clientRequestId: clientRequestId.toLowerCase(),
    },
  };
}

// ---- staff ----------------------------------------------------------------------------------

const RESERVATION_STATUSES = ['new', 'confirmed', 'declined'] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

function isReservationStatus(value: unknown): value is ReservationStatus {
  return typeof value === 'string' && (RESERVATION_STATUSES as readonly string[]).includes(value);
}

/** One request as staff see it (API wire = DB columns). `guest_name` null = guest info was cleared. */
export type ReservationRow = {
  id: string;
  reservation_date: string;
  slot_time: string;
  party_size: number;
  guest_name: string | null;
  guest_phone: string | null;
  guest_email: string | null;
  guest_locale: ReservationGuestLocale;
  guest_note: string | null;
  status: ReservationStatus;
  merchant_note: string | null;
  handled_by_name: string | null;
  handled_at: string | null;
  email_status: 'sent' | 'failed' | null;
  email_sent_at: string | null;
  email_error: string | null;
  last_emailed_status: 'confirmed' | 'declined' | null;
  source: string | null;
  created_at: string;
  /** Optional per-booking manual duration override (minutes); null inherits store rule. */
  duration_minutes: number | null;
  /** Assigned dining tables hydrated from `reservation_tables`. */
  assigned_tables: {
    id: string;
    displayName: string;
    seatMin: number;
    seatMax: number;
    deleted?: boolean;
  }[];
};

/** One row of the past-bookings list. */
export type PastReservation = Pick<
  ReservationRow,
  'id' | 'reservation_date' | 'slot_time' | 'party_size' | 'guest_name' | 'guest_phone' | 'status'
>;

export type PastReservationsResult = { items: PastReservation[]; total: number };

export type ReservationUpdateInput = {
  status?: ReservationStatus;
  /** null clears the note. */
  merchantNote?: string | null;
  /** Explicitly retry sending the decision email for an already-handled row. */
  resendEmail?: boolean;
};

/** Staff PATCH body → update, or null when nothing valid to change. */
export function parseReservationUpdateBody(raw: unknown): ReservationUpdateInput | null {
  const b = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const out: ReservationUpdateInput = {};
  if (b.status !== undefined) {
    if (!isReservationStatus(b.status)) return null;
    out.status = b.status;
  }
  if (b.merchant_note !== undefined) {
    const note = optionalText(b.merchant_note, RESERVATION_MERCHANT_NOTE_MAX);
    if (note === false) return null;
    out.merchantNote = note;
  }
  if (b.resend_email === true) {
    out.resendEmail = true;
  }
  return out.status !== undefined || out.merchantNote !== undefined || out.resendEmail ? out : null;
}

/** WhatsApp chat with the guest's number, message prefilled. */
export function reservationWhatsAppUrl(guestPhone: string, text: string): string {
  return `https://wa.me/${guestPhone.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
}

// ---- staff manual create --------------------------------------------------------------------

export type StaffReservationSource = 'phone' | 'walk_in';

/**
 * Clean staff-entered phone numbers (spaces/dashes/parens stripped).
 * A bare 9-digit Portuguese number (e.g. `912 345 678`) is normalized to `+351912345678`.
 * Empty → null; invalid → false.
 */
export function normalizeStaffGuestPhone(raw: unknown): string | null | false {
  if (raw == null) return null;
  if (typeof raw !== 'string') return false;
  const compact = raw.replace(/[\s\-().]+/g, '');
  if (!compact) return null;
  const candidate = /^\d{9}$/.test(compact) ? `+351${compact}` : compact;
  return isValidE164Phone(candidate) ? candidate : false;
}

export type StaffReservationCreateInput = {
  date: string;
  slotTime: string;
  partySize: number;
  guestName: string;
  guestPhone: string | null;
  guestEmail: string | null;
  guestNote: string | null;
  locale: ReservationGuestLocale;
  source: StaffReservationSource;
  sendEmail: boolean;
  tableIds: string[];
  clientRequestId: string;
};

export type StaffReservationCreateField =
  | 'date'
  | 'slot'
  | 'party'
  | 'name'
  | 'phone'
  | 'email'
  | 'note'
  | 'source'
  | 'tables'
  | 'request';

/** Staff POST body (`POST .../reservations`) → validated manual booking input. */
export function parseStaffReservationCreateBody(
  raw: unknown,
  today: string,
):
  | { ok: true; input: StaffReservationCreateInput }
  | { ok: false; field: StaffReservationCreateField } {
  const b = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const date = b.date;
  if (!isCalendarDate(date) || date < today) return { ok: false, field: 'date' };
  const slotTime = typeof b.slot_time === 'string' ? b.slot_time : '';
  if (!HM_RE.test(slotTime)) return { ok: false, field: 'slot' };
  const partySize = b.party_size;
  if (
    typeof partySize !== 'number' ||
    !Number.isInteger(partySize) ||
    partySize < RESERVATION_PARTY_MIN ||
    partySize > RESERVATION_PARTY_MAX
  ) {
    return { ok: false, field: 'party' };
  }
  const guestName = typeof b.guest_name === 'string' ? b.guest_name.trim() : '';
  if (!guestName || guestName.length > RESERVATION_NAME_MAX) return { ok: false, field: 'name' };
  const guestPhone = normalizeStaffGuestPhone(b.guest_phone);
  if (guestPhone === false) return { ok: false, field: 'phone' };
  const emailRaw = optionalText(b.guest_email, EMAIL_MAX_LENGTH);
  if (emailRaw === false) return { ok: false, field: 'email' };
  const guestEmail = emailRaw ? emailRaw.toLowerCase() : null;
  if (guestEmail && !isValidEmail(guestEmail)) return { ok: false, field: 'email' };
  const guestNote = optionalText(b.guest_note, RESERVATION_GUEST_NOTE_MAX);
  if (guestNote === false) return { ok: false, field: 'note' };
  const source: StaffReservationSource = b.source === 'walk_in' ? 'walk_in' : 'phone';
  if (b.source !== undefined && b.source !== 'phone' && b.source !== 'walk_in') {
    return { ok: false, field: 'source' };
  }
  const rawTableIds = b.table_ids ?? [];
  if (!Array.isArray(rawTableIds) || !rawTableIds.every((id) => typeof id === 'string' && UUID_RE.test(id))) {
    return { ok: false, field: 'tables' };
  }
  const clientRequestId = typeof b.client_request_id === 'string' ? b.client_request_id : '';
  if (!UUID_RE.test(clientRequestId)) return { ok: false, field: 'request' };
  const locale: ReservationGuestLocale =
    b.locale === 'pt' || b.locale === 'zh' || b.locale === 'en' ? b.locale : 'pt';
  return {
    ok: true,
    input: {
      date,
      slotTime,
      partySize,
      guestName,
      guestPhone,
      guestEmail,
      guestNote,
      locale,
      source,
      sendEmail: b.send_email === true && guestEmail !== null,
      tableIds: Array.from(new Set((rawTableIds as string[]).map((id) => id.toLowerCase()))),
      clientRequestId: clientRequestId.toLowerCase(),
    },
  };
}
