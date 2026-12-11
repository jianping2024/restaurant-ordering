import {
  PRINT_AGENT_CREDENTIAL_TTL_DAYS_DEFAULT,
  resolvePrintAgentCredentialTtlDays,
} from '@mesa/shared';

export type TimeWindow = { start: string; end: string };

/** Stored schedule windows — wall clock of `restaurants.timezone` (never stored here). */
export type PrintAgentScheduleConfig = {
  weekday?: { windows: TimeWindow[] };
  saturday?: { windows: TimeWindow[] };
  sunday?: { windows: TimeWindow[] };
};

export type PrintAgentPollConfig = {
  idle_interval_sec?: number;
  busy_interval_sec?: number;
  after_print_interval_sec?: number;
  warm_interval_sec?: number;
  warm_after_activity_sec?: number;
  closed_check_sec?: number;
  error_interval_sec?: number;
};

export type PrintAgentCloudConfig = {
  schedule?: PrintAgentScheduleConfig;
  poll?: PrintAgentPollConfig;
  /** Agent JWT lifetime in days after claim; default 365, max 365. */
  credential_ttl_days?: number;
  /** `station:{uuid}` used for bill/pre_bill/checkout receipts when the client omits a printer. */
  default_receipt_station_id?: string;
  /** When true, station tickets print centered top-level category group headers. Default false. */
  station_slip_show_category_group?: boolean;
  /** Chinese bitmap TrueType size (px) for agent Han raster. Default 24. */
  han_bitmap_font_px?: number;
  /** Minutes after prep (`started_at`) before cooking displays as ready. Default 10. */
  kitchen_ready_after_minutes?: number;
};

/** Schedule + poll only — owned by Print assistant schedule UI / settings PUT. */
export type PrintAgentSchedulePollSlice = {
  schedule: PrintAgentScheduleConfig;
  poll: PrintAgentPollConfig;
};

/**
 * Partial update applied onto a normalized existing config.
 * Omit a key to leave it unchanged. Use `null` / `false` to clear optional flags.
 */
export type PrintAgentCloudConfigPatch = {
  schedule?: PrintAgentScheduleConfig;
  poll?: PrintAgentPollConfig;
  credential_ttl_days?: number;
  /** `null` or `''` clears the default receipt printer. */
  default_receipt_station_id?: string | null;
  /** `false` clears (absent = off). */
  station_slip_show_category_group?: boolean;
  han_bitmap_font_px?: number;
  kitchen_ready_after_minutes?: number;
};

/** Flat form used on the dashboard settings page. */
export type PrintAgentSettingsForm = {
  lunchStart: string;
  lunchEnd: string;
  dinnerStart: string;
  dinnerEnd: string;
  afterPrintIntervalSec: number;
  warmIntervalSec: number;
  idleIntervalSec: number;
  warmAfterActivitySec: number;
  closedCheckSec: number;
};

type PollLimit = { min: number; max: number; default: number };

/** Single source for dashboard poll interval bounds (seconds). */
export const PRINT_AGENT_POLL_LIMITS = {
  afterPrintIntervalSec: { min: 5, max: 60, default: 8 },
  warmIntervalSec: { min: 5, max: 60, default: 9 },
  warmAfterActivitySec: { min: 600, max: 7200, default: 1800 },
  idleIntervalSec: { min: 5, max: 120, default: 10 },
  closedCheckSec: { min: 15, max: 300, default: 60 },
} as const satisfies Record<string, PollLimit>;

const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;

function clampPollSec(n: number | undefined, limits: PollLimit): number {
  if (!Number.isFinite(n)) return limits.default;
  return Math.min(limits.max, Math.max(limits.min, Math.round(n!)));
}

/** Enforce poll interval bounds for storage, display, and agent runtime-config. */
export function sanitizePollConfig(poll: PrintAgentPollConfig | undefined): PrintAgentPollConfig {
  const L = PRINT_AGENT_POLL_LIMITS;
  const p = poll ?? {};
  return {
    idle_interval_sec: clampPollSec(p.idle_interval_sec, L.idleIntervalSec),
    busy_interval_sec: 5,
    after_print_interval_sec: clampPollSec(p.after_print_interval_sec, L.afterPrintIntervalSec),
    warm_interval_sec: clampPollSec(p.warm_interval_sec, L.warmIntervalSec),
    warm_after_activity_sec: clampPollSec(p.warm_after_activity_sec, L.warmAfterActivitySec),
    closed_check_sec: clampPollSec(p.closed_check_sec, L.closedCheckSec),
    error_interval_sec: 5,
  };
}

export function defaultPrintAgentCloudConfig(): PrintAgentCloudConfig {
  return {
    credential_ttl_days: PRINT_AGENT_CREDENTIAL_TTL_DAYS_DEFAULT,
    han_bitmap_font_px: HAN_BITMAP_FONT_PX_DEFAULT,
    schedule: {
      weekday: {
        windows: [
          { start: '12:00', end: '15:00' },
          { start: '19:30', end: '23:00' },
        ],
      },
    },
    poll: sanitizePollConfig({}),
  };
}

function parseTime(s: string): string | null {
  const t = s.trim().slice(0, 5);
  if (!TIME_RE.test(t)) return null;
  const [h, m] = t.split(':');
  return `${h.padStart(2, '0')}:${m}`;
}

export function cloudConfigToForm(raw: unknown): PrintAgentSettingsForm {
  const d = defaultPrintAgentCloudConfig();
  const c = normalizePrintAgentCloudConfig(raw);
  const wins = c.schedule?.weekday?.windows ?? d.schedule!.weekday!.windows;
  const lunch = wins[0] ?? { start: '12:00', end: '15:00' };
  const dinner = wins[1] ?? { start: '19:30', end: '23:00' };
  const poll = c.poll!;
  return {
    lunchStart: lunch.start,
    lunchEnd: lunch.end,
    dinnerStart: dinner.start,
    dinnerEnd: dinner.end,
    afterPrintIntervalSec: poll.after_print_interval_sec!,
    warmIntervalSec: poll.warm_interval_sec!,
    idleIntervalSec: poll.idle_interval_sec!,
    warmAfterActivitySec: poll.warm_after_activity_sec!,
    closedCheckSec: poll.closed_check_sec!,
  };
}

/** Build the schedule/poll slice owned by the Print assistant form (not a full config). */
export function formToCloudConfig(form: PrintAgentSettingsForm): PrintAgentSchedulePollSlice {
  const lunchStart = parseTime(form.lunchStart);
  const lunchEnd = parseTime(form.lunchEnd);
  const dinnerStart = parseTime(form.dinnerStart);
  const dinnerEnd = parseTime(form.dinnerEnd);
  if (!lunchStart || !lunchEnd || !dinnerStart || !dinnerEnd) {
    throw new Error('invalid_time');
  }
  // end < start means overnight (agent half-open across midnight); only equal clocks are invalid.
  if (lunchEnd === lunchStart || dinnerEnd === dinnerStart) {
    throw new Error('end_before_start');
  }
  return {
    schedule: {
      weekday: {
        windows: [
          { start: lunchStart, end: lunchEnd },
          { start: dinnerStart, end: dinnerEnd },
        ],
      },
    },
    poll: sanitizePollConfig({
      idle_interval_sec: form.idleIntervalSec,
      after_print_interval_sec: form.afterPrintIntervalSec,
      warm_interval_sec: form.warmIntervalSec,
      warm_after_activity_sec: form.warmAfterActivitySec,
      closed_check_sec: form.closedCheckSec,
    }),
  };
}

export function parseDefaultReceiptStationId(raw: unknown): string | undefined {
  const id = typeof raw === 'string' ? raw.trim() : '';
  if (!id.startsWith('station:')) return undefined;
  const stationUuid = id.slice('station:'.length);
  if (!/^[0-9a-f-]{36}$/i.test(stationUuid)) return undefined;
  return id;
}

/** Stored schedule minus any legacy per-agent `timezone` (sole zone = restaurants.timezone). */
function parseStoredSchedule(raw: unknown): PrintAgentScheduleConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const { weekday, saturday, sunday } = raw as PrintAgentScheduleConfig;
  return {
    ...(weekday ? { weekday } : {}),
    ...(saturday ? { saturday } : {}),
    ...(sunday ? { sunday } : {}),
  };
}

/** Agent runtime-config: stored config + the restaurant's zone on the schedule. */
export function printAgentRuntimeConfig(
  config: PrintAgentCloudConfig,
  timeZone: string,
): PrintAgentCloudConfig & { schedule: PrintAgentScheduleConfig & { timezone: string } } {
  return { ...config, schedule: { ...config.schedule, timezone: timeZone } };
}

export function normalizePrintAgentCloudConfig(raw: unknown): PrintAgentCloudConfig {
  if (!raw || typeof raw !== 'object') return defaultPrintAgentCloudConfig();
  const o = raw as Record<string, unknown>;
  const base = defaultPrintAgentCloudConfig();
  const schedule = parseStoredSchedule(o.schedule) ?? base.schedule;
  const poll =
    o.poll && typeof o.poll === 'object'
      ? sanitizePollConfig(o.poll as PrintAgentPollConfig)
      : base.poll;
  const default_receipt_station_id = parseDefaultReceiptStationId(o.default_receipt_station_id);
  const station_slip_show_category_group =
    o.station_slip_show_category_group === true ? true : undefined;
  const han_bitmap_font_px = resolveHanBitmapFontPx(o.han_bitmap_font_px);
  const kitchen_ready_after_minutes = resolveKitchenReadyAfterMinutes(o.kitchen_ready_after_minutes);
  return {
    schedule,
    poll,
    credential_ttl_days: resolvePrintAgentCredentialTtlDays(o),
    ...(default_receipt_station_id ? { default_receipt_station_id } : {}),
    ...(station_slip_show_category_group ? { station_slip_show_category_group: true } : {}),
    han_bitmap_font_px,
    kitchen_ready_after_minutes,
  };
}

/**
 * Apply an owned-field patch onto existing cloud config.
 * Every writer of `restaurants.print_agent_config` must go through this.
 */
export function applyPrintAgentCloudConfigPatch(
  existing: unknown,
  patch: PrintAgentCloudConfigPatch,
): PrintAgentCloudConfig {
  const base = normalizePrintAgentCloudConfig(existing);
  const raw: Record<string, unknown> = {
    schedule: patch.schedule ?? base.schedule,
    poll: patch.poll ?? base.poll,
    credential_ttl_days:
      patch.credential_ttl_days !== undefined
        ? patch.credential_ttl_days
        : base.credential_ttl_days,
  };

  const receiptId =
    patch.default_receipt_station_id !== undefined
      ? patch.default_receipt_station_id
      : base.default_receipt_station_id;
  if (typeof receiptId === 'string' && receiptId.length > 0) {
    raw.default_receipt_station_id = receiptId;
  }

  const showGroup =
    patch.station_slip_show_category_group !== undefined
      ? patch.station_slip_show_category_group
      : base.station_slip_show_category_group === true;
  if (showGroup === true) {
    raw.station_slip_show_category_group = true;
  }

  raw.han_bitmap_font_px =
    patch.han_bitmap_font_px !== undefined
      ? resolveHanBitmapFontPx(patch.han_bitmap_font_px)
      : (base.han_bitmap_font_px ?? HAN_BITMAP_FONT_PX_DEFAULT);

  if (patch.kitchen_ready_after_minutes !== undefined) {
    raw.kitchen_ready_after_minutes = resolveKitchenReadyAfterMinutes(
      patch.kitchen_ready_after_minutes,
    );
  } else if (base.kitchen_ready_after_minutes !== undefined) {
    raw.kitchen_ready_after_minutes = base.kitchen_ready_after_minutes;
  }

  return normalizePrintAgentCloudConfig(raw);
}

/** Guest-order / station slip: print `(Drinks2)` / `(饮料2)` group headers (print_locale) between item blocks. */
export function isStationSlipShowCategoryGroupEnabled(raw: unknown): boolean {
  return normalizePrintAgentCloudConfig(raw).station_slip_show_category_group === true;
}

/**
 * Legacy cloud field (Agent 0.5.58+ reads agent config only).
 * Kept for normalize/merge of old print_agent_config JSON; no UI/API writer.
 */
export const HAN_BITMAP_FONT_PX_DEFAULT = 22;
export const HAN_BITMAP_FONT_PX_MIN = 16;
export const HAN_BITMAP_FONT_PX_MAX = 40;

export function resolveHanBitmapFontPx(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
  if (!Number.isFinite(n)) return HAN_BITMAP_FONT_PX_DEFAULT;
  return Math.min(
    HAN_BITMAP_FONT_PX_MAX,
    Math.max(HAN_BITMAP_FONT_PX_MIN, Math.round(n)),
  );
}

/** Legacy read of cloud han_bitmap_font_px (default 22). Agent ignores payload. */
export function hanBitmapFontPxFromConfig(raw: unknown): number {
  return normalizePrintAgentCloudConfig(raw).han_bitmap_font_px ?? HAN_BITMAP_FONT_PX_DEFAULT;
}

export function parseHanBitmapFontPxPatch(body: unknown): number | undefined | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return undefined;
  const raw = (body as Record<string, unknown>).hanBitmapFontPx;
  if (raw === undefined) return undefined;
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
  if (!Number.isFinite(n)) return null;
  const rounded = Math.round(n);
  if (rounded < HAN_BITMAP_FONT_PX_MIN || rounded > HAN_BITMAP_FONT_PX_MAX) return null;
  return rounded;
}

export const KITCHEN_READY_AFTER_MINUTES_DEFAULT = 10;
export const KITCHEN_READY_AFTER_MINUTES_MIN = 3;
export const KITCHEN_READY_AFTER_MINUTES_MAX = 30;

export function resolveKitchenReadyAfterMinutes(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
  if (!Number.isFinite(n)) return KITCHEN_READY_AFTER_MINUTES_DEFAULT;
  return Math.min(
    KITCHEN_READY_AFTER_MINUTES_MAX,
    Math.max(KITCHEN_READY_AFTER_MINUTES_MIN, Math.round(n)),
  );
}

export function kitchenReadyAfterMinutesFromConfig(raw: unknown): number {
  return (
    normalizePrintAgentCloudConfig(raw).kitchen_ready_after_minutes ??
    KITCHEN_READY_AFTER_MINUTES_DEFAULT
  );
}

export function parseKitchenReadyAfterMinutesPatch(body: unknown): number | undefined | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return undefined;
  const raw =
    (body as Record<string, unknown>).kitchenReadyAfterMinutes ??
    (body as Record<string, unknown>).kitchen_ready_after_minutes;
  if (raw === undefined) return undefined;
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
  if (!Number.isFinite(n)) return null;
  const rounded = Math.round(n);
  if (
    rounded < KITCHEN_READY_AFTER_MINUTES_MIN ||
    rounded > KITCHEN_READY_AFTER_MINUTES_MAX ||
    !Number.isInteger(rounded)
  ) {
    return null;
  }
  return rounded;
}

export function parseStationSlipShowCategoryGroupPatch(
  body: unknown,
): boolean | undefined | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return undefined;
  const raw = (body as Record<string, unknown>).stationSlipShowCategoryGroup;
  if (raw === undefined) return undefined;
  if (typeof raw !== 'boolean') return null;
  return raw;
}

/** Validate request body as a schedule/poll slice (round-trip through the dashboard form rules). */
export function parsePrintAgentSchedulePollSlice(
  raw: unknown,
): { ok: true; slice: PrintAgentSchedulePollSlice } | { ok: false; error: string } {
  try {
    const form = cloudConfigToForm(raw);
    return { ok: true, slice: formToCloudConfig(form) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'invalid_config' };
  }
}
