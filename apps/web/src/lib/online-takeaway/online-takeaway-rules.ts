import {
  restaurantDayWindows,
  type RestaurantBusinessHours,
  type RestaurantWeekdayKey,
} from '@/lib/restaurant-business-hours';
import {
  calendarDateInTimezone,
  getZonedCalendarParts,
  type RestaurantTimeZone,
} from '@/lib/zoned-time';

function weekdayKeyFromYmd(ymd: string): RestaurantWeekdayKey {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1, 12, 0, 0));
  const keys: RestaurantWeekdayKey[] = ['7', '1', '2', '3', '4', '5', '6'];
  return keys[dt.getUTCDay()] ?? '1';
}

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

export function normalizeOnlineTakeawaySettings(raw: unknown): OnlineTakeawaySettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_ONLINE_TAKEAWAY_SETTINGS };
  const r = raw as Record<string, unknown>;
  const pref = r.delivery_provider_preference ?? r.deliveryProviderPreference;
  const deliveryProviderPreference: DeliveryProviderPreference =
    pref === 'uber_direct' || pref === 'glovo' || pref === 'cheapest' ? pref : 'cheapest';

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
      5,
      120,
      DEFAULT_ONLINE_TAKEAWAY_SETTINGS.prepMinutes,
    ),
    cutoffBeforeCloseMinutes: clampInt(
      r.cutoff_before_close_minutes ?? r.cutoffBeforeCloseMinutes,
      0,
      180,
      DEFAULT_ONLINE_TAKEAWAY_SETTINGS.cutoffBeforeCloseMinutes,
    ),
    minDeliveryOrderEur: Number(
      clampNumber(
        r.min_delivery_order_eur ?? r.minDeliveryOrderEur,
        0,
        500,
        DEFAULT_ONLINE_TAKEAWAY_SETTINGS.minDeliveryOrderEur,
      ).toFixed(2),
    ),
    maxDeliveryDistanceKm: Number(
      clampNumber(
        r.max_delivery_distance_km ?? r.maxDeliveryDistanceKm,
        1,
        50,
        DEFAULT_ONLINE_TAKEAWAY_SETTINGS.maxDeliveryDistanceKm,
      ).toFixed(1),
    ),
    packagingFeeEur: Number(
      clampNumber(
        r.packaging_fee_eur ?? r.packagingFeeEur,
        0,
        50,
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

export function isValidPortuguesePhone(raw: string): boolean {
  return /^\+[1-9][0-9]{7,14}$/.test(raw.trim());
}

export function isValidPortugueseNif(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  return /^[0-9]{9}$/.test(trimmed);
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function fromMinutes(total: number): string {
  const h = Math.floor(total / 60) % 24;
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Available pickup slots for today in the store's timezone.
 * Respects `prepMinutes` lead time and `cutoffBeforeCloseMinutes`.
 */
export function onlineTakeawayTodayPickupSlots(
  hours: RestaurantBusinessHours,
  timeZone: RestaurantTimeZone,
  settings: OnlineTakeawaySettings,
  now = new Date(),
): string[] {
  const dateStr = calendarDateInTimezone(now, timeZone);
  const windows = restaurantDayWindows(hours, weekdayKeyFromYmd(dateStr));
  if (windows.length === 0) return [];

  const parts = getZonedCalendarParts(now, timeZone);
  const nowMinutes = parts.hour * 60 + parts.minute;
  const earliest = nowMinutes + settings.prepMinutes;
  const slots: string[] = [];

  for (const w of windows) {
    const startMin = toMinutes(w.open);
    const endMin = toMinutes(w.close);
    const lastOrderMin = endMin - settings.cutoffBeforeCloseMinutes;
    if (lastOrderMin < startMin) continue;

    // Round first candidate up to a 15-min boundary
    let cursor = Math.max(startMin + settings.prepMinutes, Math.ceil(earliest / 15) * 15);
    while (cursor <= lastOrderMin) {
      slots.push(fromMinutes(cursor));
      cursor += 15;
    }
  }
  return slots;
}

/** Whether the store is currently accepting online takeaway orders (open window minus cutoff). */
export function isStoreOpenForOnlineTakeaway(
  hours: RestaurantBusinessHours,
  timeZone: RestaurantTimeZone,
  settings: OnlineTakeawaySettings,
  now = new Date(),
): boolean {
  if (!settings.pickupEnabled && !settings.deliveryEnabled) return false;
  return onlineTakeawayTodayPickupSlots(hours, timeZone, settings, now).length > 0;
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
  guest_name: string;
  guest_phone: string;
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
  payment_method: 'mbway' | 'card' | 'mock';
  payment_status: 'unpaid' | 'pending' | 'paid' | 'failed' | 'refunded';
  subtotal_eur: number;
  packaging_fee_eur: number;
  delivery_fee_eur: number;
  total_eur: number;
  items_snapshot: OnlineTakeawayOrderItemSnapshot[];
  tracking_token: string;
  source: string | null;
  merchant_note: string | null;
  handled_by_name: string | null;
  handled_at: string | null;
  accepted_at: string | null;
  ready_at: string | null;
  completed_at: string | null;
  created_at: string;
};
