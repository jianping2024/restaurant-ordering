import { calendarDateInTimezone, zonedWeekdayMinutes } from '@/lib/zoned-time';
import { parseTableIdParam } from '@/lib/restaurant-tables';
import type { BuffetTimeSlot, MenuItem } from '@/types';

/** Slot fields the menu rule reads (same table as buffet pricing). */
export type MenuTimeSlot = Pick<
  BuffetTimeSlot,
  'id' | 'name' | 'start_time' | 'end_time' | 'weekdays' | 'sort_order'
>;

/** Calendar columns configurable on dish availability (`special` is ignored → always served). */
export const MENU_AVAILABILITY_CALENDAR_KINDS = ['weekday', 'weekend', 'holiday'] as const;

export type MenuAvailabilityCalendarKind = (typeof MENU_AVAILABILITY_CALENDAR_KINDS)[number];

export type MenuResolvedCalendarKind = MenuAvailabilityCalendarKind | 'special';

/** One blocked (calendar_kind, time_slot_id) cell. Stored as blacklist: empty = all served. */
export type MenuBlockedAvailabilityEntry = {
  calendar_kind: MenuAvailabilityCalendarKind;
  time_slot_id: string;
};

/** Restaurant calendar inputs matching SQL `buffet_calendar_kind(restaurant_id, at)`. */
export type MenuCalendarConfig = {
  fridayWeekendFrom: string | null;
  overrides: ReadonlyArray<{ on_date: string; kind: 'holiday' | 'special' }>;
};

export const EMPTY_MENU_CALENDAR_CONFIG: MenuCalendarConfig = {
  fridayWeekendFrom: null,
  overrides: [],
};

/** Resolved slot + calendar kind for a table session (locked at `opened_at`) or browse/takeaway (`now`). */
export type MenuAvailabilityContext = {
  slotId: string | null;
  calendarKind: MenuResolvedCalendarKind;
};

/**
 * Per-buffet availability override map keyed by `[menuItemId][buffetId]`:
 * - `null` / missing entry → inherit dish default (`menu_items.blocked_availability`)
 * - `[]` → explicitly all served for that buffet
 * - non-empty array → explicitly blocked pairs for that buffet
 */
export type MenuItemBuffetAvailabilityMap = Readonly<
  Record<string, Readonly<Record<string, readonly MenuBlockedAvailabilityEntry[] | null>>>
>;

const CALENDAR_KIND_ORDER: Record<MenuAvailabilityCalendarKind, number> = {
  weekday: 0,
  weekend: 1,
  holiday: 2,
};

function isMenuAvailabilityCalendarKind(v: unknown): v is MenuAvailabilityCalendarKind {
  return v === 'weekday' || v === 'weekend' || v === 'holiday';
}

export function menuAvailabilityCellKey(
  calendarKind: MenuAvailabilityCalendarKind,
  slotId: string,
): string {
  return `${calendarKind}:${slotId}`;
}

function timeToMinutes(dbTime: string): number {
  const [h, m] = dbTime.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

/** Minutes from `t` to the slot window (0 inside). Mirrors SQL `resolve_buffet_prices`. */
function slotDistanceMinutes(slot: MenuTimeSlot, t: number): number {
  const start = timeToMinutes(slot.start_time);
  const end = timeToMinutes(slot.end_time);
  if (start <= end) {
    if (t >= start && t < end) return 0;
    return t < start ? start - t : t - end;
  }
  if (t >= start || t < end) return 0;
  return 24 * 60;
}

/**
 * Sole menu time-slot rule: the slot nearest to `at` (restaurant-zone wall clock, weekday-filtered),
 * tie → sort_order → name — same ladder as buffet pricing. Early opening before a slot and
 * overtime after it both land on the nearer slot; null when no slot runs that weekday.
 */
export function resolveMenuTimeSlotId(
  slots: readonly MenuTimeSlot[],
  at: Date,
  timeZone: string,
): string | null {
  const { weekday, minutes } = zonedWeekdayMinutes(at, timeZone);
  const dow = weekday % 7;
  let best: { slot: MenuTimeSlot; dist: number } | null = null;
  for (const slot of slots) {
    if (!slot.weekdays.includes(dow)) continue;
    const dist = slotDistanceMinutes(slot, minutes);
    if (
      !best ||
      dist < best.dist ||
      (dist === best.dist &&
        (slot.sort_order < best.slot.sort_order ||
          (slot.sort_order === best.slot.sort_order && slot.name < best.slot.name)))
    ) {
      best = { slot, dist };
    }
  }
  return best?.slot.id ?? null;
}

/**
 * Sole TS calendar kind matching SQL `buffet_calendar_kind(restaurant_id, at)`:
 * override (`holiday` | `special`) → Sat/Sun or Friday ≥ `fridayWeekendFrom` → `weekday`.
 */
export function resolveMenuCalendarKind(
  at: Date,
  timeZone: string,
  calendar: MenuCalendarConfig,
): MenuResolvedCalendarKind {
  const dateKey = calendarDateInTimezone(at, timeZone);
  const override = calendar.overrides.find((o) => o.on_date === dateKey);
  if (override?.kind === 'holiday') return 'holiday';
  if (override?.kind === 'special') return 'special';

  const { weekday, minutes } = zonedWeekdayMinutes(at, timeZone);
  if (weekday === 6 || weekday === 7) return 'weekend';
  if (weekday === 5 && calendar.fridayWeekendFrom) {
    const fridayFromMin = timeToMinutes(calendar.fridayWeekendFrom);
    if (minutes >= fridayFromMin) return 'weekend';
  }
  return 'weekday';
}

/**
 * Availability context a table session orders in: fixed by `opened_at` until close;
 * no session yet (browse / takeaway) → `now`.
 */
export function resolveSessionMenuAvailabilityContext(
  slots: readonly MenuTimeSlot[],
  sessionOpenedAt: string | null | undefined,
  now: Date,
  timeZone: string,
  calendar: MenuCalendarConfig,
): MenuAvailabilityContext {
  const openedAt = sessionOpenedAt ? new Date(sessionOpenedAt) : null;
  const at = openedAt && Number.isFinite(openedAt.getTime()) ? openedAt : now;
  return {
    slotId: resolveMenuTimeSlotId(slots, at, timeZone),
    calendarKind: resolveMenuCalendarKind(at, timeZone, calendar),
  };
}

/** Strict validator for API payloads: returns deduplicated sorted array, or `null` when invalid. */
export function parseMenuBlockedAvailabilityBody(
  raw: unknown,
  validSlotIds?: ReadonlySet<string>,
): MenuBlockedAvailabilityEntry[] | null {
  if (!Array.isArray(raw)) return null;
  const out: MenuBlockedAvailabilityEntry[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') return null;
    const row = entry as { calendar_kind?: unknown; time_slot_id?: unknown };
    if (!isMenuAvailabilityCalendarKind(row.calendar_kind)) return null;
    const slotId = typeof row.time_slot_id === 'string' ? parseTableIdParam(row.time_slot_id) : null;
    if (!slotId) return null;
    if (validSlotIds && !validSlotIds.has(slotId)) return null;
    const key = menuAvailabilityCellKey(row.calendar_kind, slotId);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ calendar_kind: row.calendar_kind, time_slot_id: slotId });
  }
  out.sort(
    (a, b) =>
      CALENDAR_KIND_ORDER[a.calendar_kind] - CALENDAR_KIND_ORDER[b.calendar_kind] ||
      a.time_slot_id.localeCompare(b.time_slot_id),
  );
  return out;
}

/** Safe read-side coercion for DB rows (drops malformed entries, keeps valid ones). */
export function coerceMenuBlockedAvailability(raw: unknown): MenuBlockedAvailabilityEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: MenuBlockedAvailabilityEntry[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as { calendar_kind?: unknown; time_slot_id?: unknown };
    if (!isMenuAvailabilityCalendarKind(row.calendar_kind)) continue;
    if (typeof row.time_slot_id !== 'string' || !row.time_slot_id) continue;
    const key = menuAvailabilityCellKey(row.calendar_kind, row.time_slot_id);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ calendar_kind: row.calendar_kind, time_slot_id: row.time_slot_id });
  }
  return out;
}

/**
 * Effective blocked schedule for one dish in one ordering context:
 * - Dine-in with an active buffet that has an explicit override (`!= null`) → use the buffet override
 *   (even if `[]`, which overrides a restricted dish default back to all served).
 * - Otherwise (takeaway, a-la-carte dine-in, or buffet set to inherit) → use dish default.
 */
export function effectiveBlockedAvailabilityForItem(params: {
  item: Pick<MenuItem, 'id' | 'blocked_availability'>;
  orderingChannel?: 'dine_in' | 'takeaway';
  buffetId?: string | null;
  buffetAvailability?: MenuItemBuffetAvailabilityMap;
}): readonly MenuBlockedAvailabilityEntry[] {
  if (params.orderingChannel !== 'takeaway' && params.buffetId) {
    const override = params.buffetAvailability?.[params.item.id]?.[params.buffetId];
    if (Array.isArray(override)) return override;
  }
  return params.item.blocked_availability ?? [];
}

/**
 * Sole dish availability gate:
 * - No active slot or `special` calendar day → served (`special` is ignored).
 * - Otherwise served unless `(calendarKind, slotId)` is in the effective blocked list.
 */
export function isMenuItemServedInAvailability(params: {
  item: Pick<MenuItem, 'id' | 'blocked_availability'>;
  availability: MenuAvailabilityContext | null | undefined;
  orderingChannel?: 'dine_in' | 'takeaway';
  buffetId?: string | null;
  buffetAvailability?: MenuItemBuffetAvailabilityMap;
}): boolean {
  const ctx = params.availability;
  if (!ctx || !ctx.slotId || ctx.calendarKind === 'special') return true;
  const blocked = effectiveBlockedAvailabilityForItem(params);
  if (blocked.length === 0) return true;
  return !blocked.some(
    (entry) => entry.time_slot_id === ctx.slotId && entry.calendar_kind === ctx.calendarKind,
  );
}

/** Matrix editor helpers (toggle single cell, whole calendar column, or whole slot row). */
export function toggleBlockedAvailabilityCell(
  entries: readonly MenuBlockedAvailabilityEntry[],
  calendarKind: MenuAvailabilityCalendarKind,
  slotId: string,
): MenuBlockedAvailabilityEntry[] {
  const key = menuAvailabilityCellKey(calendarKind, slotId);
  const exists = entries.some((e) => menuAvailabilityCellKey(e.calendar_kind, e.time_slot_id) === key);
  if (exists) {
    return entries.filter((e) => menuAvailabilityCellKey(e.calendar_kind, e.time_slot_id) !== key);
  }
  return [...entries, { calendar_kind: calendarKind, time_slot_id: slotId }];
}

export function toggleBlockedAvailabilityColumn(
  entries: readonly MenuBlockedAvailabilityEntry[],
  calendarKind: MenuAvailabilityCalendarKind,
  slotIds: readonly string[],
): MenuBlockedAvailabilityEntry[] {
  const blockedKeys = new Set(entries.map((e) => menuAvailabilityCellKey(e.calendar_kind, e.time_slot_id)));
  const allServed = slotIds.every((id) => !blockedKeys.has(menuAvailabilityCellKey(calendarKind, id)));
  const withoutCol = entries.filter((e) => e.calendar_kind !== calendarKind);
  if (!allServed) return withoutCol;
  return [
    ...withoutCol,
    ...slotIds.map((id) => ({ calendar_kind: calendarKind, time_slot_id: id })),
  ];
}

export function toggleBlockedAvailabilityRow(
  entries: readonly MenuBlockedAvailabilityEntry[],
  slotId: string,
): MenuBlockedAvailabilityEntry[] {
  const blockedKeys = new Set(entries.map((e) => menuAvailabilityCellKey(e.calendar_kind, e.time_slot_id)));
  const allServed = MENU_AVAILABILITY_CALENDAR_KINDS.every(
    (kind) => !blockedKeys.has(menuAvailabilityCellKey(kind, slotId)),
  );
  const withoutRow = entries.filter((e) => e.time_slot_id !== slotId);
  if (!allServed) return withoutRow;
  return [
    ...withoutRow,
    ...MENU_AVAILABILITY_CALENDAR_KINDS.map((kind) => ({ calendar_kind: kind, time_slot_id: slotId })),
  ];
}
