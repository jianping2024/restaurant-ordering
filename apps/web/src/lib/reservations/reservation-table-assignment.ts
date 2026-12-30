/**
 * Sole pure rules for reservation table assignment:
 * - Effective occupied window `[start, end)` in `restaurants.timezone`
 *   (override → Buffet meal-period end → business window close → default duration 180m)
 * - Overlap conflict detection (half-open `[start, end)`)
 * - Smart single-table / same-group combo suggestions
 * - Upcoming read-only waiter floor hint (no guest PII)
 */

import {
  restaurantDayWindows,
  type RestaurantBusinessHours,
} from '@/lib/restaurant-business-hours';
import { reservationWeekdayKey } from '@/lib/reservations/reservation-rules';
import {
  addCalendarDays,
  getZonedCalendarParts,
  zonedWallTimeToUtcIso,
} from '@/lib/zoned-time';

/** Default stay duration (minutes) for non-Buffet / à la carte stores (3 hours). */
export const RESERVATION_DEFAULT_DURATION_MINUTES = 180;

/** Waiter floor hint window around a confirmed booking start. */
export const WAITER_RESERVATION_HINT_LEAD_MINUTES = 120;
export const WAITER_RESERVATION_HINT_GRACE_MINUTES = 15;

export type BuffetTimeSlotWindow = {
  startTime: string;
  endTime: string;
  weekdays: number[];
};

export type ReservationTimeWindowSource =
  | 'override'
  | 'buffet_slot'
  | 'business_hours'
  | 'default_duration';

export type ReservationTimeWindow = {
  startIso: string;
  endIso: string;
  startMs: number;
  endMs: number;
  /** Local `HH:mm` of the end instant in the restaurant timezone. */
  endTimeLabel: string;
  durationMinutes: number;
  source: ReservationTimeWindowSource;
};

export type AssignedTableRef = {
  id: string;
  displayName: string;
  seatMin: number;
  seatMax: number;
  /** True when the table was soft-deleted after being assigned. */
  deleted?: boolean;
};

export type AssignableTable = {
  id: string;
  displayName: string;
  seatMin: number;
  seatMax: number;
  sortOrder: number;
  groupId: string | null;
  groupName: string | null;
  isTakeaway: boolean;
};

export type ReservationOccupancyEntry = {
  reservationId: string;
  reservationDate: string;
  slotTime: string;
  partySize: number;
  guestName: string | null;
  status: 'new' | 'confirmed' | 'declined';
  tableIds: string[];
  startMs: number;
  endMs: number;
  endTimeLabel: string;
};

export type TableConflictSummary = {
  reservationId: string;
  reservationDate: string;
  slotTime: string;
  partySize: number;
  guestName: string | null;
  status: 'new' | 'confirmed';
};

export type TableSuggestion = {
  tableIds: string[];
  displayNames: string[];
  seatMaxSum: number;
  waste: number;
  groupName: string | null;
  kind: 'single' | 'combo_same_group' | 'combo_mixed';
};

export type WaiterTableReservationHint = {
  reservationId: string;
  slotTime: string;
  partySize: number;
};

function hmToMinutes(hm: string): number {
  const parts = hm.split(':');
  const hh = Number.parseInt(parts[0] ?? '0', 10) || 0;
  const mm = Number.parseInt(parts[1] ?? '0', 10) || 0;
  return hh * 60 + mm;
}

function formatHm(hour: number, minute: number): string {
  return `${String(hour % 24).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function buildWindowFromEnd(
  startIso: string,
  endIso: string,
  timeZone: string,
  source: ReservationTimeWindowSource,
): ReservationTimeWindow {
  const startMs = Date.parse(startIso);
  const endMs = Date.parse(endIso);
  const endParts = getZonedCalendarParts(new Date(endMs), timeZone);
  return {
    startIso,
    endIso,
    startMs,
    endMs,
    endTimeLabel: formatHm(endParts.hour, endParts.minute),
    durationMinutes: Math.max(15, Math.round((endMs - startMs) / 60_000)),
    source,
  };
}

function buildWindowFromDuration(
  startIso: string,
  durationMinutes: number,
  timeZone: string,
  source: ReservationTimeWindowSource,
): ReservationTimeWindow {
  const startMs = Date.parse(startIso);
  const endMs = startMs + durationMinutes * 60_000;
  const endParts = getZonedCalendarParts(new Date(endMs), timeZone);
  return {
    startIso,
    endIso: new Date(endMs).toISOString(),
    startMs,
    endMs,
    endTimeLabel: formatHm(endParts.hour, endParts.minute),
    durationMinutes,
    source,
  };
}

function resolveEndMinuteForWindow(
  slotMin: number,
  openMin: number,
  closeMin: number,
): number | null {
  const spansMidnight = closeMin <= openMin;
  const normalizedClose = spansMidnight ? closeMin + 24 * 60 : closeMin;
  if (slotMin >= openMin && slotMin < normalizedClose) return normalizedClose;
  return null;
}

function minuteOffsetToUtcIso(
  baseDate: string,
  totalMinutes: number,
  timeZone: string,
): string {
  const dayDelta = Math.floor(totalMinutes / (24 * 60));
  const rem = totalMinutes - dayDelta * 24 * 60;
  const hm = formatHm(Math.floor(rem / 60), rem % 60);
  const date = dayDelta === 0 ? baseDate : addCalendarDays(baseDate, dayDelta);
  return zonedWallTimeToUtcIso(date, hm, timeZone);
}

/**
 * Sole effective-window resolver shared by server RPC writes, conflict checks, and timeline rendering.
 * Precedence:
 * 1. Explicit per-reservation `durationMinutes` override
 * 2. Buffet store (`isBuffetStore = true`): end of matching `buffetTimeSlots` window → fallback to enclosing `business_hours` window
 * 3. Non-Buffet store: `defaultDurationMinutes` (default 180 min / 3 hours)
 */
export function resolveReservationTimeWindow(params: {
  reservationDate: string;
  slotTime: string;
  timeZone: string;
  durationMinutesOverride?: number | null;
  isBuffetStore: boolean;
  buffetTimeSlots?: readonly BuffetTimeSlotWindow[];
  hours?: RestaurantBusinessHours;
  defaultDurationMinutes?: number;
}): ReservationTimeWindow {
  const startIso = zonedWallTimeToUtcIso(
    params.reservationDate,
    params.slotTime,
    params.timeZone,
  );
  const fallbackDuration =
    params.defaultDurationMinutes && params.defaultDurationMinutes >= 15
      ? Math.round(params.defaultDurationMinutes)
      : RESERVATION_DEFAULT_DURATION_MINUTES;

  if (params.durationMinutesOverride != null && params.durationMinutesOverride >= 15) {
    return buildWindowFromDuration(
      startIso,
      Math.round(params.durationMinutesOverride),
      params.timeZone,
      'override',
    );
  }

  if (params.isBuffetStore) {
    const weekday = Number(reservationWeekdayKey(params.reservationDate));
    const slotMin = hmToMinutes(params.slotTime);

    const matchingBuffetEnd = (params.buffetTimeSlots ?? [])
      .filter(
        (slot) =>
          slot.weekdays.length === 0 ||
          slot.weekdays.includes(weekday) ||
          (weekday === 7 && slot.weekdays.includes(0)),
      )
      .map((slot) =>
        resolveEndMinuteForWindow(slotMin, hmToMinutes(slot.startTime), hmToMinutes(slot.endTime)),
      )
      .filter((end): end is number => end !== null)
      .sort((a, b) => a - b)[0];

    if (matchingBuffetEnd !== undefined) {
      const endIso = minuteOffsetToUtcIso(params.reservationDate, matchingBuffetEnd, params.timeZone);
      if (Date.parse(endIso) > Date.parse(startIso)) {
        return buildWindowFromEnd(startIso, endIso, params.timeZone, 'buffet_slot');
      }
    }

    if (params.hours) {
      const dayKey = reservationWeekdayKey(params.reservationDate);
      const matchingBusinessEnd = restaurantDayWindows(params.hours, dayKey)
        .map((w) => resolveEndMinuteForWindow(slotMin, hmToMinutes(w.open), hmToMinutes(w.close)))
        .filter((end): end is number => end !== null)
        .sort((a, b) => a - b)[0];

      if (matchingBusinessEnd !== undefined) {
        const endIso = minuteOffsetToUtcIso(params.reservationDate, matchingBusinessEnd, params.timeZone);
        if (Date.parse(endIso) > Date.parse(startIso)) {
          return buildWindowFromEnd(startIso, endIso, params.timeZone, 'business_hours');
        }
      }
    }
  }

  return buildWindowFromDuration(startIso, fallbackDuration, params.timeZone, 'default_duration');
}

/** Half-open interval overlap: `[aStart, aEnd)` ∩ `[bStart, bEnd)` ≠ ∅. */
export function reservationRangesOverlap(
  aStartMs: number,
  aEndMs: number,
  bStartMs: number,
  bEndMs: number,
): boolean {
  return aStartMs < bEndMs && bStartMs < aEndMs;
}

/** Returns conflicting active (`new` / `confirmed`) reservations per `tableId`. */
export function findTableConflicts(params: {
  targetReservationId: string | null;
  targetStartMs: number;
  targetEndMs: number;
  entries: readonly ReservationOccupancyEntry[];
}): Map<string, TableConflictSummary[]> {
  const out = new Map<string, TableConflictSummary[]>();
  for (const entry of params.entries) {
    if (entry.status !== 'confirmed') continue;
    if (params.targetReservationId && entry.reservationId === params.targetReservationId) continue;
    if (entry.tableIds.length === 0) continue;
    if (!reservationRangesOverlap(params.targetStartMs, params.targetEndMs, entry.startMs, entry.endMs)) {
      continue;
    }
    const summary: TableConflictSummary = {
      reservationId: entry.reservationId,
      reservationDate: entry.reservationDate,
      slotTime: entry.slotTime,
      partySize: entry.partySize,
      guestName: entry.guestName,
      status: entry.status,
    };
    for (const tableId of entry.tableIds) {
      const list = out.get(tableId);
      if (list) list.push(summary);
      else out.set(tableId, [summary]);
    }
  }
  return out;
}

function compareTables(a: AssignableTable, b: AssignableTable): number {
  if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
  return a.displayName.localeCompare(b.displayName, undefined, { numeric: true, sensitivity: 'base' });
}

function findBestCombo(
  pool: readonly AssignableTable[],
  partySize: number,
  kind: 'combo_same_group' | 'combo_mixed',
  groupName: string | null,
): TableSuggestion | null {
  if (pool.length < 2) return null;
  const maxTotal = pool.reduce((sum, t) => sum + t.seatMax, 0);
  if (maxTotal < partySize) return null;

  // Greedy best-fit starting from largest tables first, then keep picking the smallest table
  // that finishes the party or the largest remaining table until capacity is met.
  const ordered = [...pool].sort((a, b) => b.seatMax - a.seatMax || compareTables(a, b));
  const chosen: AssignableTable[] = [];
  let sum = 0;
  const remaining = [...ordered];

  while (sum < partySize && remaining.length > 0) {
    const need = partySize - sum;
    const finishers = remaining.filter((t) => t.seatMax >= need);
    let pick: AssignableTable;
    if (finishers.length > 0) {
      pick = finishers.sort((a, b) => a.seatMax - b.seatMax || compareTables(a, b))[0]!;
    } else {
      pick = remaining[0]!;
    }
    chosen.push(pick);
    sum += pick.seatMax;
    const idx = remaining.findIndex((t) => t.id === pick.id);
    if (idx >= 0) remaining.splice(idx, 1);
  }

  if (sum < partySize || chosen.length < 2) return null;
  chosen.sort(compareTables);
  return {
    tableIds: chosen.map((t) => t.id),
    displayNames: chosen.map((t) => t.displayName),
    seatMaxSum: sum,
    waste: sum - partySize,
    groupName,
    kind,
  };
}

/**
 * Recommends up to `maxSuggestions` seating options for a reservation:
 * 1. Free single tables fitting `partySize` (prefers `seatMin <= partySize <= seatMax`, smallest waste).
 * 2. When no single table fits, same-group table combinations first, then cross-group fallback.
 */
export function suggestReservationTables(params: {
  tables: readonly AssignableTable[];
  partySize: number;
  conflictsByTableId: ReadonlyMap<string, TableConflictSummary[]>;
  maxSuggestions?: number;
}): TableSuggestion[] {
  const maxSuggestions = params.maxSuggestions ?? 3;
  const freeTables = params.tables
    .filter((t) => !t.isTakeaway && !params.conflictsByTableId.has(t.id))
    .sort(compareTables);

  if (freeTables.length === 0 || params.partySize <= 0) return [];

  const singles = freeTables
    .filter((t) => t.seatMax >= params.partySize)
    .sort((a, b) => {
      const aIdeal = params.partySize >= a.seatMin ? 0 : 1;
      const bIdeal = params.partySize >= b.seatMin ? 0 : 1;
      if (aIdeal !== bIdeal) return aIdeal - bIdeal;
      const aWaste = a.seatMax - params.partySize;
      const bWaste = b.seatMax - params.partySize;
      if (aWaste !== bWaste) return aWaste - bWaste;
      return compareTables(a, b);
    })
    .slice(0, maxSuggestions)
    .map<TableSuggestion>((t) => ({
      tableIds: [t.id],
      displayNames: [t.displayName],
      seatMaxSum: t.seatMax,
      waste: t.seatMax - params.partySize,
      groupName: t.groupName,
      kind: 'single',
    }));

  if (singles.length > 0) return singles;

  // No single table fits — search same-group combinations first.
  const byGroup = new Map<string, { name: string | null; tables: AssignableTable[] }>();
  for (const t of freeTables) {
    const key = t.groupId ?? '__ungrouped__';
    const existing = byGroup.get(key);
    if (existing) existing.tables.push(t);
    else byGroup.set(key, { name: t.groupName, tables: [t] });
  }

  const combos: TableSuggestion[] = [];
  for (const group of Array.from(byGroup.values())) {
    const combo = findBestCombo(group.tables, params.partySize, 'combo_same_group', group.name);
    if (combo) combos.push(combo);
  }

  combos.sort((a, b) => {
    if (a.tableIds.length !== b.tableIds.length) return a.tableIds.length - b.tableIds.length;
    return a.waste - b.waste;
  });

  if (combos.length > 0) return combos.slice(0, maxSuggestions);

  const mixed = findBestCombo(freeTables, params.partySize, 'combo_mixed', null);
  return mixed ? [mixed] : [];
}

/**
 * Picks the nearest confirmed booking within `[now - grace, now + lead]` for a floor card.
 * Zero guest PII is exposed.
 */
export function pickUpcomingWaiterReservationHint(
  candidates: readonly (WaiterTableReservationHint & { startMs: number })[],
  nowMs: number,
  options?: { leadMinutes?: number; graceMinutes?: number },
): WaiterTableReservationHint | null {
  const leadMs = (options?.leadMinutes ?? WAITER_RESERVATION_HINT_LEAD_MINUTES) * 60_000;
  const graceMs = (options?.graceMinutes ?? WAITER_RESERVATION_HINT_GRACE_MINUTES) * 60_000;
  const windowStart = nowMs - graceMs;
  const windowEnd = nowMs + leadMs;

  let best: (WaiterTableReservationHint & { startMs: number }) | null = null;
  for (const c of candidates) {
    if (c.startMs < windowStart || c.startMs > windowEnd) continue;
    if (!best || c.startMs < best.startMs) best = c;
  }
  return best
    ? {
        reservationId: best.reservationId,
        slotTime: best.slotTime,
        partySize: best.partySize,
      }
    : null;
}
