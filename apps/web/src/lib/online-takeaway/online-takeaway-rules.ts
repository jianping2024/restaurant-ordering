import {
  restaurantDayWindows,
  type RestaurantBusinessHours,
  type RestaurantHoursWindow,
  type RestaurantNextOpen,
  type RestaurantWeekdayKey,
} from '@/lib/restaurant-business-hours';
import {
  zonedWeekdayMinutes,
  type RestaurantTimeZone,
} from '@/lib/zoned-time';

export type DeliveryProviderPreference = 'cheapest' | 'uber_direct' | 'glovo';

export type OnlineTakeawaySettings = {
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  prepMinutes: number;
  cutoffBeforeCloseMinutes: number;
  minDeliveryOrderEur: number;
  maxDeliveryDistanceKm: number;
  packagingFeeEur: number;
  deliveryProviderPreference: DeliveryProviderPreference;
  whatsappPhone: string | null;
};

export const ONLINE_TAKEAWAY_SETTINGS_BOUNDS = {
  prepMinutes: { min: 5, max: 120 },
  cutoffBeforeCloseMinutes: { min: 0, max: 180 },
  minDeliveryOrderEur: { min: 0, max: 500 },
  maxDeliveryDistanceKm: { min: 1, max: 50 },
  packagingFeeEur: { min: 0, max: 50 },
} as const;

export const ONLINE_TAKEAWAY_CUTOFF_PRESETS = [0, 15, 30, 45, 60] as const;

export const DEFAULT_ONLINE_TAKEAWAY_SETTINGS: OnlineTakeawaySettings = {
  pickupEnabled: true,
  deliveryEnabled: true,
  prepMinutes: 20,
  cutoffBeforeCloseMinutes: 30,
  minDeliveryOrderEur: 10,
  maxDeliveryDistanceKm: 8,
  packagingFeeEur: 0,
  deliveryProviderPreference: 'cheapest',
  whatsappPhone: null,
};

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  return Math.round(clampNumber(value, min, max, fallback));
}

function readBoundedNumber(
  raw: unknown,
  min: number,
  max: number,
  integer: boolean,
): number | null {
  if (raw === '' || raw === null || raw === undefined || typeof raw === 'boolean') return null;
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  if (integer && !Number.isInteger(n)) return null;
  return n;
}

export function normalizeOnlineTakeawaySettings(raw: unknown): OnlineTakeawaySettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_ONLINE_TAKEAWAY_SETTINGS };
  const r = raw as Record<string, unknown>;
  const pref = r.delivery_provider_preference ?? r.deliveryProviderPreference;
  const deliveryProviderPreference: DeliveryProviderPreference =
    pref === 'uber_direct' || pref === 'glovo' || pref === 'cheapest' ? pref : 'cheapest';
  const b = ONLINE_TAKEAWAY_SETTINGS_BOUNDS;

  return {
    pickupEnabled:
      typeof (r.pickup_enabled ?? r.pickupEnabled) === 'boolean'
        ? Boolean(r.pickup_enabled ?? r.pickupEnabled)
        : DEFAULT_ONLINE_TAKEAWAY_SETTINGS.pickupEnabled,
    deliveryEnabled:
      typeof (r.delivery_enabled ?? r.deliveryEnabled) === 'boolean'
        ? Boolean(r.delivery_enabled ?? r.deliveryEnabled)
        : DEFAULT_ONLINE_TAKEAWAY_SETTINGS.deliveryEnabled,
    prepMinutes: clampInt(
      r.prep_minutes ?? r.prepMinutes,
      b.prepMinutes.min,
      b.prepMinutes.max,
      DEFAULT_ONLINE_TAKEAWAY_SETTINGS.prepMinutes,
    ),
    cutoffBeforeCloseMinutes: clampInt(
      r.cutoff_before_close_minutes ?? r.cutoffBeforeCloseMinutes,
      b.cutoffBeforeCloseMinutes.min,
      b.cutoffBeforeCloseMinutes.max,
      DEFAULT_ONLINE_TAKEAWAY_SETTINGS.cutoffBeforeCloseMinutes,
    ),
    minDeliveryOrderEur: Number(
      clampNumber(
        r.min_delivery_order_eur ?? r.minDeliveryOrderEur,
        b.minDeliveryOrderEur.min,
        b.minDeliveryOrderEur.max,
        DEFAULT_ONLINE_TAKEAWAY_SETTINGS.minDeliveryOrderEur,
      ).toFixed(2),
    ),
    maxDeliveryDistanceKm: Number(
      clampNumber(
        r.max_delivery_distance_km ?? r.maxDeliveryDistanceKm,
        b.maxDeliveryDistanceKm.min,
        b.maxDeliveryDistanceKm.max,
        DEFAULT_ONLINE_TAKEAWAY_SETTINGS.maxDeliveryDistanceKm,
      ).toFixed(1),
    ),
    packagingFeeEur: Number(
      clampNumber(
        r.packaging_fee_eur ?? r.packagingFeeEur,
        b.packagingFeeEur.min,
        b.packagingFeeEur.max,
        DEFAULT_ONLINE_TAKEAWAY_SETTINGS.packagingFeeEur,
      ).toFixed(2),
    ),
    deliveryProviderPreference,
    whatsappPhone:
      typeof (r.whatsapp_phone ?? r.whatsappPhone) === 'string' &&
      String(r.whatsapp_phone ?? r.whatsappPhone).trim()
        ? String(r.whatsapp_phone ?? r.whatsappPhone).trim().slice(0, 32)
        : null,
  };
}

export type OnlineTakeawaySettingsField = keyof typeof ONLINE_TAKEAWAY_SETTINGS_BOUNDS | 'whatsappPhone';

/** Strict PATCH body parser: rejects invalid or out-of-range values instead of silently clamping. */
export function parseOnlineTakeawaySettingsBody(
  raw: unknown,
  current: OnlineTakeawaySettings,
): { ok: true; settings: OnlineTakeawaySettings } | { ok: false; field: OnlineTakeawaySettingsField } {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const b = ONLINE_TAKEAWAY_SETTINGS_BOUNDS;
  const next: OnlineTakeawaySettings = { ...current };

  const pickupRaw = r.pickupEnabled ?? r.pickup_enabled;
  if (typeof pickupRaw === 'boolean') next.pickupEnabled = pickupRaw;

  const deliveryRaw = r.deliveryEnabled ?? r.delivery_enabled;
  if (typeof deliveryRaw === 'boolean') next.deliveryEnabled = deliveryRaw;

  const prepRaw = r.prepMinutes ?? r.prep_minutes;
  if (prepRaw !== undefined) {
    const n = readBoundedNumber(prepRaw, b.prepMinutes.min, b.prepMinutes.max, true);
    if (n === null) return { ok: false, field: 'prepMinutes' };
    next.prepMinutes = n;
  }

  const cutoffRaw = r.cutoffBeforeCloseMinutes ?? r.cutoff_before_close_minutes;
  if (cutoffRaw !== undefined) {
    const n = readBoundedNumber(
      cutoffRaw,
      b.cutoffBeforeCloseMinutes.min,
      b.cutoffBeforeCloseMinutes.max,
      true,
    );
    if (n === null) return { ok: false, field: 'cutoffBeforeCloseMinutes' };
    next.cutoffBeforeCloseMinutes = n;
  }

  const minOrderRaw = r.minDeliveryOrderEur ?? r.min_delivery_order_eur;
  if (minOrderRaw !== undefined) {
    const n = readBoundedNumber(
      minOrderRaw,
      b.minDeliveryOrderEur.min,
      b.minDeliveryOrderEur.max,
      false,
    );
    if (n === null) return { ok: false, field: 'minDeliveryOrderEur' };
    next.minDeliveryOrderEur = Number(n.toFixed(2));
  }

  const maxDistRaw = r.maxDeliveryDistanceKm ?? r.max_delivery_distance_km;
  if (maxDistRaw !== undefined) {
    const n = readBoundedNumber(
      maxDistRaw,
      b.maxDeliveryDistanceKm.min,
      b.maxDeliveryDistanceKm.max,
      false,
    );
    if (n === null) return { ok: false, field: 'maxDeliveryDistanceKm' };
    next.maxDeliveryDistanceKm = Number(n.toFixed(1));
  }

  const feeRaw = r.packagingFeeEur ?? r.packaging_fee_eur;
  if (feeRaw !== undefined) {
    const n = readBoundedNumber(feeRaw, b.packagingFeeEur.min, b.packagingFeeEur.max, false);
    if (n === null) return { ok: false, field: 'packagingFeeEur' };
    next.packagingFeeEur = Number(n.toFixed(2));
  }

  const prefRaw = r.deliveryProviderPreference ?? r.delivery_provider_preference;
  if (prefRaw === 'cheapest' || prefRaw === 'uber_direct' || prefRaw === 'glovo') {
    next.deliveryProviderPreference = prefRaw;
  }

  if ('whatsappPhone' in r || 'whatsapp_phone' in r) {
    const phoneRaw = 'whatsappPhone' in r ? r.whatsappPhone : r.whatsapp_phone;
    if (phoneRaw === null || phoneRaw === undefined || phoneRaw === '') {
      next.whatsappPhone = null;
    } else if (typeof phoneRaw === 'string') {
      const trimmed = phoneRaw.trim();
      next.whatsappPhone = trimmed ? trimmed.slice(0, 32) : null;
    } else {
      return { ok: false, field: 'whatsappPhone' };
    }
  }

  return { ok: true, settings: next };
}

export function onlineTakeawaySettingsToDbJson(s: OnlineTakeawaySettings): Record<string, unknown> {
  return {
    pickup_enabled: s.pickupEnabled,
    delivery_enabled: s.deliveryEnabled,
    prep_minutes: s.prepMinutes,
    cutoff_before_close_minutes: s.cutoffBeforeCloseMinutes,
    min_delivery_order_eur: s.minDeliveryOrderEur,
    max_delivery_distance_km: s.maxDeliveryDistanceKm,
    packaging_fee_eur: s.packagingFeeEur,
    delivery_provider_preference: s.deliveryProviderPreference,
    whatsapp_phone: s.whatsappPhone ?? null,
  };
}

export function parseOnlineTakeawaySource(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  return /^[a-z0-9_-]{1,32}$/.test(trimmed) ? trimmed : null;
}



function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function fromMinutes(total: number): string {
  const normalized = ((total % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

type WindowSpan = {
  startMin: number;
  endMin: number;
  open: string;
  close: string;
};

function toWindowSpan(window: RestaurantHoursWindow, dayOffsetMinutes = 0): WindowSpan {
  const start = toMinutes(window.open);
  const rawEnd = toMinutes(window.close);
  const end = rawEnd > start ? rawEnd : rawEnd + 1440;
  return {
    startMin: start + dayOffsetMinutes,
    endMin: end + dayOffsetMinutes,
    open: window.open,
    close: window.close,
  };
}

/** Last order HH:mm for one business window (`close - cutoffBeforeCloseMinutes`). */
export function onlineTakeawayWindowCutoffTime(
  window: RestaurantHoursWindow,
  cutoffBeforeCloseMinutes: number,
): string {
  const span = toWindowSpan(window);
  const cutoffMin = Math.max(span.startMin, span.endMin - cutoffBeforeCloseMinutes);
  return fromMinutes(cutoffMin);
}

function findActiveTakeawaySpan(
  hours: RestaurantBusinessHours,
  weekday: 1 | 2 | 3 | 4 | 5 | 6 | 7,
  nowMinutes: number,
): WindowSpan | null {
  const yesterday = (weekday === 1 ? 7 : weekday - 1) as 1 | 2 | 3 | 4 | 5 | 6 | 7;
  const spans: WindowSpan[] = [
    ...restaurantDayWindows(hours, String(yesterday) as RestaurantWeekdayKey)
      .map((w) => toWindowSpan(w, -1440))
      .filter((s) => s.endMin > 0),
    ...restaurantDayWindows(hours, String(weekday) as RestaurantWeekdayKey).map((w) =>
      toWindowSpan(w, 0),
    ),
  ];
  return spans.find((s) => nowMinutes >= s.startMin && nowMinutes < s.endMin) ?? null;
}

function findNextTakeawayOpen(
  hours: RestaurantBusinessHours,
  weekday: 1 | 2 | 3 | 4 | 5 | 6 | 7,
  nowMinutes: number,
): RestaurantNextOpen | null {
  for (let offset = 0; offset < 7; offset++) {
    const targetDay = (((weekday - 1 + offset) % 7) + 1) as 1 | 2 | 3 | 4 | 5 | 6 | 7;
    const windows = [...restaurantDayWindows(hours, String(targetDay) as RestaurantWeekdayKey)].sort(
      (a, b) => toMinutes(a.open) - toMinutes(b.open),
    );
    for (const w of windows) {
      if (offset === 0 && toMinutes(w.open) <= nowMinutes) continue;
      return {
        weekday: targetDay,
        open: w.open,
        isToday: offset === 0,
        isTomorrow: offset === 1,
      };
    }
  }
  return null;
}

export type OnlineTakeawayWindowState =
  | { open: true; cutoffTime: string; closeTime: string; openTime: string }
  | {
      open: false;
      reason: 'disabled' | 'cutoff' | 'closed';
      cutoffTime: string | null;
      nextOpen: RestaurantNextOpen | null;
    };

/**
 * Sole online takeaway open check: follows business hours directly.
 * Open iff `open <= now < close - cutoffBeforeCloseMinutes`.
 */
export function resolveOnlineTakeawayWindowState(
  hours: RestaurantBusinessHours,
  timeZone: RestaurantTimeZone,
  settings: Pick<OnlineTakeawaySettings, 'pickupEnabled' | 'deliveryEnabled' | 'cutoffBeforeCloseMinutes'>,
  now = new Date(),
): OnlineTakeawayWindowState {
  if (!settings.pickupEnabled && !settings.deliveryEnabled) {
    return { open: false, reason: 'disabled', cutoffTime: null, nextOpen: null };
  }

  const { weekday, minutes: nowMinutes } = zonedWeekdayMinutes(now, timeZone);
  const active = findActiveTakeawaySpan(hours, weekday, nowMinutes);
  if (!active) {
    return {
      open: false,
      reason: 'closed',
      cutoffTime: null,
      nextOpen: findNextTakeawayOpen(hours, weekday, nowMinutes),
    };
  }

  const cutoffMin = Math.max(active.startMin, active.endMin - settings.cutoffBeforeCloseMinutes);
  const cutoffTime = fromMinutes(cutoffMin);
  if (nowMinutes >= cutoffMin) {
    return {
      open: false,
      reason: 'cutoff',
      cutoffTime,
      nextOpen: findNextTakeawayOpen(hours, weekday, nowMinutes),
    };
  }

  return {
    open: true,
    openTime: active.open,
    closeTime: active.close,
    cutoffTime,
  };
}

/** Optional scheduled pickup slots inside the active window (from now + prep up to close). */
export function onlineTakeawayTodayPickupSlots(
  hours: RestaurantBusinessHours,
  timeZone: RestaurantTimeZone,
  settings: Pick<
    OnlineTakeawaySettings,
    'pickupEnabled' | 'deliveryEnabled' | 'prepMinutes' | 'cutoffBeforeCloseMinutes'
  >,
  now = new Date(),
): string[] {
  const state = resolveOnlineTakeawayWindowState(hours, timeZone, settings, now);
  if (!state.open) return [];

  const { weekday, minutes: nowMinutes } = zonedWeekdayMinutes(now, timeZone);
  const active = findActiveTakeawaySpan(hours, weekday, nowMinutes);
  if (!active) return [];

  const earliest = Math.max(active.startMin + settings.prepMinutes, nowMinutes + settings.prepMinutes);
  let cursor = Math.ceil(earliest / 15) * 15;
  const slots: string[] = [];
  while (cursor <= active.endMin) {
    slots.push(fromMinutes(cursor));
    cursor += 15;
  }
  return slots;
}

export type OnlineTakeawayOrderStatus =
  | 'pending_payment'
  | 'paid'
  | 'accepted'
  | 'preparing'
  | 'ready'
  | 'out_for_delivery'
  | 'completed'
  | 'declined'
  | 'cancelled'
  | 'refunded';

export const ONLINE_TAKEAWAY_PENDING_STATUSES: readonly OnlineTakeawayOrderStatus[] = [
  'pending_payment',
  'paid',
];

/** Sole gate for whether a takeaway order awaits staff confirmation / acceptance. */
export function isOnlineTakeawayOrderPending(status: OnlineTakeawayOrderStatus): boolean {
  return status === 'pending_payment' || status === 'paid';
}

/** Sole gate for whether a takeaway order has been served/dispatched from the kitchen. */
export function isOnlineTakeawayReadyStatus(status: OnlineTakeawayOrderStatus): boolean {
  return status === 'ready' || status === 'out_for_delivery';
}

/** Accepted but unfinished: staff may still cancel it while unpaid (e.g. nobody picked it up). */
export function isOnlineTakeawayOrderActive(status: OnlineTakeawayOrderStatus): boolean {
  return status === 'accepted' || status === 'preparing' || isOnlineTakeawayReadyStatus(status);
}

/** Sole pickup/kitchen short label for an accepted independent online takeaway order. */
export function formatOnlineTakeawayPickupCode(dailySeq: number): string {
  return String(Math.max(1, Math.floor(dailySeq))).padStart(2, '0');
}

export function formatOnlineTakeawayDailyLabel(
  dailySeq: number,
  locale: string = 'zh',
): string {
  const code = formatOnlineTakeawayPickupCode(dailySeq);
  if (locale === 'zh') return `外卖 ${code}`;
  return `Takeaway ${code}`;
}

/** Terminal statuses stop live tracking subscriptions so closed orders never hold sockets open. */
export function isOnlineTakeawayOrderTerminal(status: OnlineTakeawayOrderStatus): boolean {
  return (
    status === 'completed' ||
    status === 'declined' ||
    status === 'cancelled' ||
    status === 'refunded'
  );
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isOnlineTakeawayUuid(raw: string | null | undefined): boolean {
  return typeof raw === 'string' && UUID_RE.test(raw.trim());
}

const TRACKING_TERMINAL_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const TRACKING_MAX_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** Tracking links expire 7 days after completion/close (or 30 days after creation). */
export function isOnlineTakeawayTrackingExpired(
  order: {
    status: OnlineTakeawayOrderStatus;
    created_at: string;
    completed_at?: string | null;
    handled_at?: string | null;
    updated_at?: string | null;
  },
  now: Date = new Date(),
): boolean {
  const nowMs = now.getTime();
  const createdMs = Date.parse(order.created_at);
  if (Number.isFinite(createdMs) && nowMs - createdMs > TRACKING_MAX_TTL_MS) {
    return true;
  }
  if (isOnlineTakeawayOrderTerminal(order.status)) {
    const endRaw = order.completed_at || order.handled_at || order.updated_at || order.created_at;
    const endMs = Date.parse(endRaw);
    if (Number.isFinite(endMs) && nowMs - endMs > TRACKING_TERMINAL_TTL_MS) {
      return true;
    }
  }
  return false;
}

/**
 * Strict public guest tracking projection returned by GET `/customer/online-takeaway/orders/[id]`.
 * Excludes staff identifiers, internal notes, idempotency keys, emails, NIFs, phones, and raw addresses.
 */
export type GuestOnlineTakeawayOrderView = {
  id: string;
  order_code: string;
  fulfillment_type: FulfillmentType;
  status: OnlineTakeawayOrderStatus;
  pickup_time_mode: 'asap' | 'scheduled';
  pickup_slot_time: string | null;
  guest_locale: 'pt' | 'en' | 'zh';
  guest_note: string | null;
  delivery_eta_minutes: number | null;
  delivery_tracking_url: string | null;
  subtotal_eur: number;
  packaging_fee_eur: number;
  delivery_fee_eur: number;
  coupon_amount?: number;
  total_eur: number;
  payment_status?: 'unpaid' | 'pending' | 'paid' | 'failed' | 'refunded';
  daily_seq?: number | null;
  items_snapshot: OnlineTakeawayOrderItemSnapshot[];
  created_at: string;
  accepted_at: string | null;
  ready_at: string | null;
  completed_at: string | null;
  /** Hashed opaque Broadcast topic (never exposes the raw tracking token over WebSocket). */
  realtimeChannel: string;
};

export type FulfillmentType = 'pickup' | 'delivery';

export type OnlineTakeawayDeliveryAddress = {
  formatted: string;
  postalCode?: string | null;
  city?: string | null;
  instructions?: string | null;
  lat?: number | null;
  lng?: number | null;
};

export type OnlineTakeawayOrderItemSnapshot = {
  menuItemId: string;
  name: string;
  namePt: string;
  nameEn: string;
  nameZh: string;
  qty: number;
  unitPriceEur: number;
  lineTotalEur: number;
  vatRate: number;
  selectedChoices: { groupName: string; optionName: string; priceDeltaEur: number }[];
  note: string | null;
};

export type OnlineTakeawayOrderRow = {
  id: string;
  order_code: string;
  fulfillment_type: FulfillmentType;
  status: OnlineTakeawayOrderStatus;
  pickup_time_mode: 'asap' | 'scheduled';
  pickup_slot_time: string | null;
  /** Null once staff cleared the guest info. */
  guest_name: string | null;
  guest_phone: string | null;
  guest_email: string | null;
  guest_nif: string | null;
  guest_locale: 'pt' | 'en' | 'zh';
  guest_note: string | null;
  delivery_address: OnlineTakeawayDeliveryAddress | null;
  delivery_provider: 'none' | 'uber_direct' | 'glovo' | 'mock';
  delivery_quote_id: string | null;
  delivery_external_id: string | null;
  delivery_tracking_url: string | null;
  delivery_status: string | null;
  delivery_eta_minutes: number | null;
  payment_provider: 'ifthenpay' | 'mock';
  payment_method: 'mbway' | 'card' | 'mock' | 'CASH' | 'MULTIBANCO' | 'MIXED';
  payment_status: 'unpaid' | 'pending' | 'paid' | 'failed' | 'refunded';
  payment_lines?: Array<{ method: string; amount: string }> | null;
  paid_at?: string | null;
  collected_by_name?: string | null;
  subtotal_eur: number;
  packaging_fee_eur: number;
  delivery_fee_eur: number;
  coupon_id?: string | null;
  coupon_amount?: number;
  customer_id?: string | null;
  total_eur: number;
  items_snapshot: OnlineTakeawayOrderItemSnapshot[];
  tracking_token: string;
  source: string | null;
  daily_seq?: number | null;
  business_date?: string | null;
  table_session_id: string | null;
  /** Enriched live from `table_sessions` on staff reads (never stored as a stale copy). */
  table_session_status?: 'open' | 'billing' | 'closed' | null;
  table_display_name?: string | null;
  /** Enriched live from `checkout_invoice_tickets` on staff reads (never stored as a stale copy). */
  invoice_ticket_id?: string | null;
  merchant_note: string | null;
  handled_by_name: string | null;
  handled_at: string | null;
  accepted_at: string | null;
  ready_at: string | null;
  completed_at: string | null;
  created_at: string;
};

/**
 * Columns actually read by the staff online-takeaway list page + provider.
 * Keeps `select` narrow instead of `select('*')` (avoids sending unused internal
 * fields like `tracking_token`, `payment_external_id`, `guest_email`, etc.).
 */
export const ONLINE_TAKEAWAY_STAFF_LIST_SELECT = [
  'id',
  'daily_seq',
  'order_code',
  'fulfillment_type',
  'pickup_slot_time',
  'status',
  'table_session_id',
  'payment_status',
  'payment_method',
  'guest_name',
  'guest_phone',
  'guest_nif',
  'delivery_address',
  'guest_note',
  'merchant_note',
  'subtotal_eur',
  'packaging_fee_eur',
  'coupon_id',
  'coupon_amount',
  'total_eur',
  'items_snapshot',
  'created_at',
].join(',');

export type OnlineTakeawayOrderListItem = Pick<
  OnlineTakeawayOrderRow,
  | 'id'
  | 'daily_seq'
  | 'order_code'
  | 'fulfillment_type'
  | 'pickup_slot_time'
  | 'status'
  | 'table_session_id'
  | 'table_session_status'
  | 'table_display_name'
  | 'invoice_ticket_id'
  | 'payment_status'
  | 'payment_method'
  | 'guest_name'
  | 'guest_phone'
  | 'guest_nif'
  | 'delivery_address'
  | 'guest_note'
  | 'merchant_note'
  | 'subtotal_eur'
  | 'packaging_fee_eur'
  | 'coupon_id'
  | 'coupon_amount'
  | 'total_eur'
  | 'items_snapshot'
  | 'created_at'
>;
