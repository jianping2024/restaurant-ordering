'use client';

import { useMemo, useState } from 'react';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { useReservations } from '@/components/dashboard/reservations/reservations-context';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { formatCalendarDayWithWeekday } from '@/lib/format-dashboard-date';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getReservationMessages } from '@/lib/i18n/reservation-messages';
import { restaurantDayWindows } from '@/lib/restaurant-business-hours';
import { reservationWeekdayKey, type ReservationRow } from '@/lib/reservations/reservation-rules';
import {
  findTableConflicts,
  resolveReservationTimeWindow,
  type AssignableTable,
  type ReservationOccupancyEntry,
} from '@/lib/reservations/reservation-table-assignment';
import { addCalendarDays, zonedWeekdayMinutes } from '@/lib/zoned-time';

type Props = {
  activeDate?: string;
  onChangeDate?: (nextDate: string) => void;
  onPrintDay?: () => void;
  printDayCount?: number;
  onSelectReservation: (row: ReservationRow) => void;
};

type TimeRangePreset = 'all' | 'lunch' | 'dinner';

function hmToMinutes(hm: string): number {
  const [h, m] = hm.split(':').map((x) => Number.parseInt(x, 10) || 0);
  return h * 60 + m;
}

function formatTick(totalMin: number): string {
  const h = Math.floor(totalMin / 60) % 24;
  return `${String(h).padStart(2, '0')}:00`;
}

/**
 * Modern day scheduling timeline (confirmed bookings only — unconfirmed requests stay in the inbox).
 * Features: command-bar toolbar (date + shift zoom + live stats), unassigned queue strip,
 * subtle swimlanes with store-timezone current-time line, and two-line booking cards with
 * linked multi-table hover highlight.
 */
export function ReservationsTimelineView({
  activeDate,
  onChangeDate,
  onPrintDay,
  printDayCount = 0,
  onSelectReservation,
}: Props) {
  const { timeZone } = useDashboardStore();
  const {
    today,
    reservations,
    tables,
    isBuffetStore,
    defaultDurationMinutes,
    buffetTimeSlots,
    hours,
  } = useReservations();
  const { lang } = useLanguage();
  const t = getReservationMessages(lang).staff;

  const [internalDate, setInternalDate] = useState<string>(
    () => today ?? new Date().toISOString().slice(0, 10),
  );
  const date = activeDate ?? internalDate;
  const setDate = (next: string | ((prev: string) => string)) => {
    const resolved = typeof next === 'function' ? next(date) : next;
    if (onChangeDate) onChangeDate(resolved);
    else setInternalDate(resolved);
  };
  const [rangePreset, setRangePreset] = useState<TimeRangePreset>('all');
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  // All confirmed bookings across all upcoming days (for cross-day overview & jump pills).
  const allConfirmed = useMemo(
    () => reservations.filter((row) => row.status === 'confirmed'),
    [reservations],
  );

  // Confirmed bookings ONLY enter the scheduling timeline for the selected day.
  const dayReservations = useMemo(
    () => allConfirmed.filter((row) => row.reservation_date === date),
    [allConfirmed, date],
  );

  // Cross-day unassigned queue so staff never have to click day-by-day to find work.
  const allUnassigned = useMemo(
    () => allConfirmed.filter((row) => row.assigned_tables.length === 0),
    [allConfirmed],
  );

  // Upcoming dates that have confirmed bookings (always includes current selected date).
  const bookedDays = useMemo(() => {
    const byDate = new Map<string, { date: string; total: number; unassigned: number }>();
    for (const row of allConfirmed) {
      const existing = byDate.get(row.reservation_date);
      const isUnassigned = row.assigned_tables.length === 0 ? 1 : 0;
      if (existing) {
        existing.total += 1;
        existing.unassigned += isUnassigned;
      } else {
        byDate.set(row.reservation_date, {
          date: row.reservation_date,
          total: 1,
          unassigned: isUnassigned,
        });
      }
    }
    if (!byDate.has(date)) {
      byDate.set(date, { date, total: 0, unassigned: 0 });
    }
    return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
  }, [allConfirmed, date]);

  const unassigned = useMemo(
    () => dayReservations.filter((row) => row.assigned_tables.length === 0),
    [dayReservations],
  );

  const totalGuests = useMemo(
    () => dayReservations.reduce((sum, row) => sum + row.party_size, 0),
    [dayReservations],
  );

  const occupancyById = useMemo(() => {
    const map = new Map<string, ReservationOccupancyEntry & { row: ReservationRow }>();
    for (const row of dayReservations) {
      const w = resolveReservationTimeWindow({
        reservationDate: row.reservation_date,
        slotTime: row.slot_time,
        timeZone,
        durationMinutesOverride: row.duration_minutes,
        isBuffetStore,
        buffetTimeSlots,
        hours: hours ?? undefined,
        defaultDurationMinutes,
      });
      map.set(row.id, {
        row,
        reservationId: row.id,
        reservationDate: row.reservation_date,
        slotTime: row.slot_time,
        partySize: row.party_size,
        guestName: row.guest_name,
        status: row.status,
        tableIds: row.assigned_tables.map((tb) => tb.id),
        startMs: w.startMs,
        endMs: w.endMs,
        endTimeLabel: w.endTimeLabel,
      });
    }
    return map;
  }, [dayReservations, timeZone, isBuffetStore, buffetTimeSlots, hours, defaultDurationMinutes]);

  const highlightedEntry = highlightedId ? occupancyById.get(highlightedId) ?? null : null;

  const highlightedConflicts = useMemo(() => {
    if (!highlightedEntry) return null;
    return findTableConflicts({
      targetReservationId: highlightedEntry.reservationId,
      targetStartMs: highlightedEntry.startMs,
      targetEndMs: highlightedEntry.endMs,
      entries: Array.from(occupancyById.values()),
    });
  }, [highlightedEntry, occupancyById]);

  const axisRange = useMemo(() => {
    const dayWindows = hours ? restaurantDayWindows(hours, reservationWeekdayKey(date)) : [];
    let fullStart = dayWindows.length > 0 ? Infinity : 11 * 60;
    let fullEnd = dayWindows.length > 0 ? -Infinity : 23 * 60;

    for (const w of dayWindows) {
      const open = hmToMinutes(w.open);
      let close = hmToMinutes(w.close);
      if (close <= open) close += 24 * 60;
      fullStart = Math.min(fullStart, Math.floor(open / 60) * 60);
      fullEnd = Math.max(fullEnd, Math.ceil(close / 60) * 60);
    }

    for (const row of dayReservations) {
      const entry = occupancyById.get(row.id);
      if (!entry) continue;
      const startMin = hmToMinutes(row.slot_time);
      const durationMin = Math.max(30, Math.round((entry.endMs - entry.startMs) / 60_000));
      fullStart = Math.min(fullStart, Math.floor(startMin / 60) * 60);
      fullEnd = Math.max(fullEnd, Math.ceil((startMin + durationMin) / 60) * 60);
    }

    if (!Number.isFinite(fullStart) || !Number.isFinite(fullEnd) || fullEnd <= fullStart) {
      fullStart = 11 * 60;
      fullEnd = 23 * 60;
    }

    let startMin = fullStart;
    let endMin = fullEnd;
    if (rangePreset === 'lunch') {
      startMin = Math.max(fullStart, 11 * 60);
      endMin = Math.min(fullEnd, 16 * 60);
      if (endMin <= startMin) {
        startMin = 11 * 60;
        endMin = 16 * 60;
      }
    } else if (rangePreset === 'dinner') {
      startMin = Math.max(fullStart, 17 * 60);
      endMin = Math.max(fullEnd, 23 * 60);
      if (endMin <= startMin) {
        startMin = 17 * 60;
        endMin = 24 * 60;
      }
    }

    const ticks: number[] = [];
    for (let m = startMin; m <= endMin; m += 60) ticks.push(m);
    return { startMin, endMin, spanMin: endMin - startMin, ticks };
  }, [hours, date, dayReservations, occupancyById, rangePreset]);

  const nowIndicator = useMemo(() => {
    if (!today || date !== today) return null;
    const { minutes } = zonedWeekdayMinutes(new Date(), timeZone);
    if (minutes < axisRange.startMin || minutes > axisRange.endMin) return null;
    const pct = ((minutes - axisRange.startMin) / axisRange.spanMin) * 100;
    const h = String(Math.floor(minutes / 60)).padStart(2, '0');
    const m = String(minutes % 60).padStart(2, '0');
    return { pct, label: `${h}:${m}` };
  }, [today, date, timeZone, axisRange]);

  const groupedTables = useMemo(() => {
    const map = new Map<string, { title: string; tables: AssignableTable[] }>();
    for (const tb of tables) {
      const key = tb.groupId ?? '__ungrouped__';
      const title = tb.groupName ?? t.pickerUngrouped;
      const existing = map.get(key);
      if (existing) existing.tables.push(tb);
      else map.set(key, { title, tables: [tb] });
    }
    return Array.from(map.entries());
  }, [tables, t.pickerUngrouped]);

  const blocksByTableId = useMemo(() => {
    const map = new Map<string, (ReservationOccupancyEntry & { row: ReservationRow })[]>();
    for (const row of dayReservations) {
      const entry = occupancyById.get(row.id);
      if (!entry) continue;
      for (const tableId of entry.tableIds) {
        const list = map.get(tableId);
        if (list) list.push(entry);
        else map.set(tableId, [entry]);
      }
    }
    return map;
  }, [dayReservations, occupancyById]);

  const dayLabel = () => {
    const base = formatCalendarDayWithWeekday(lang, date);
    if (today && date === today) return `${t.today} · ${base}`;
    if (today && date === addCalendarDays(today, 1)) return `${t.tomorrow} · ${base}`;
    return base;
  };

  const canGoPrev = today == null || date > today;
  const presets: { id: TimeRangePreset; label: string }[] = [
    { id: 'all', label: t.timelineRangeAll },
    { id: 'lunch', label: t.timelineRangeLunch },
    { id: 'dinner', label: t.timelineRangeDinner },
  ];

  return (
    <div className="space-y-3.5">
      {/* Unified command-bar toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-border/80 bg-brand-card px-3.5 py-2.5 shadow-sm">
        {/* Date stepper */}
        <div className="flex items-center gap-1.5">
          <div className="inline-flex items-center rounded-xl border border-brand-border/80 bg-brand-bg/70 p-0.5">
            <button
              type="button"
              disabled={!canGoPrev}
              onClick={() => setDate((prev) => addCalendarDays(prev, -1))}
              aria-label={t.timelinePrevDay}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-sm text-brand-text transition hover:bg-brand-card disabled:cursor-not-allowed disabled:opacity-35"
            >
              ‹
            </button>
            <span className="min-w-[144px] px-2 text-center text-sm font-semibold tabular-nums text-brand-text">
              {dayLabel()}
            </span>
            <button
              type="button"
              onClick={() => setDate((prev) => addCalendarDays(prev, 1))}
              aria-label={t.timelineNextDay}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-sm text-brand-text transition hover:bg-brand-card"
            >
              ›
            </button>
          </div>
          {today && date !== today ? (
            <button
              type="button"
              onClick={() => setDate(today)}
              className="rounded-lg px-2.5 py-1 text-xs font-medium text-brand-gold transition hover:bg-brand-gold/10"
            >
              {t.timelineBackToToday}
            </button>
          ) : null}
        </div>

        {/* Shift zoom switcher */}
        <div className="inline-flex rounded-xl border border-brand-border/70 bg-brand-bg/70 p-0.5">
          {presets.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => setRangePreset(preset.id)}
              className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                rangePreset === preset.id
                  ? 'bg-brand-card text-brand-text shadow-sm'
                  : 'text-brand-text-muted hover:text-brand-text'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        {/* Live KPI summary */}
        <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
          <span className="rounded-full bg-brand-bg px-2.5 py-1 tabular-nums text-brand-text">
            {fillTemplate(t.timelineStatBookings, { count: dayReservations.length })}
          </span>
          <span className="rounded-full bg-brand-bg px-2.5 py-1 tabular-nums text-brand-text-muted">
            {fillTemplate(t.timelineStatGuests, { count: totalGuests })}
          </span>
          {unassigned.length > 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-1 tabular-nums text-amber-800">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden />
              {fillTemplate(t.timelineStatUnassigned, { count: unassigned.length })}
            </span>
          ) : dayReservations.length > 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden />
              {t.timelineAllAssigned}
            </span>
          ) : null}
          {onPrintDay ? (
            <>
              {/* ui-guard-ignore: no-button-disabled-without-loading 纯前置条件：所选日期无有效预订 */}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="tabular-nums"
                disabled={printDayCount === 0}
                onClick={onPrintDay}
              >
                {fillTemplate(t.printDay, { count: printDayCount })}
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {/* Quick jump strip for every date that has confirmed bookings (no blind clicking) */}
      {bookedDays.length > 1 || bookedDays.some((d) => d.total > 0) ? (
        <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
          <span className="shrink-0 text-[11px] font-medium text-brand-text-muted">
            {t.timelineUpcomingDays}
          </span>
          {bookedDays.map((d) => {
            const isActive = d.date === date;
            const shortDay =
              today && d.date === today
                ? t.today
                : today && d.date === addCalendarDays(today, 1)
                  ? t.tomorrow
                  : formatCalendarDayWithWeekday(lang, d.date);
            return (
              <button
                key={d.date}
                type="button"
                onClick={() => setDate(d.date)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${
                  isActive
                    ? 'border-brand-text bg-brand-text text-brand-bg shadow-sm'
                    : d.unassigned > 0
                      ? 'border-amber-300 bg-amber-50 text-amber-900 hover:border-amber-400'
                      : 'border-brand-border bg-brand-card text-brand-text hover:border-brand-gold/60'
                }`}
              >
                <span className="tabular-nums">{shortDay}</span>
                {d.unassigned > 0 ? (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-1.5 py-px text-[10px] font-semibold tabular-nums ${
                      isActive ? 'bg-amber-400 text-brand-text' : 'bg-amber-200/80 text-amber-900'
                    }`}
                  >
                    {fillTemplate(t.timelineStatUnassigned, { count: d.unassigned })}
                  </span>
                ) : d.total > 0 ? (
                  <span
                    className={`rounded-full px-1.5 py-px text-[10px] font-semibold tabular-nums ${
                      isActive ? 'bg-white/20 text-brand-bg' : 'bg-emerald-50 text-emerald-700'
                    }`}
                  >
                    {fillTemplate(t.timelineStatBookings, { count: d.total })}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Cross-day confirmed unassigned queue — spot & assign from ANY date in 1 click */}
      {allUnassigned.length > 0 ? (
        <section className="rounded-2xl border border-amber-200/90 bg-amber-50/75 px-3.5 py-2.5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-amber-900">
              {t.timelineUnassignedAll} · {allUnassigned.length}
            </span>
            <span className="text-[11px] text-amber-700/90">{t.timelineTapToAssign}</span>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-0.5">
            {allUnassigned.map((row) => {
              const active = highlightedId === row.id;
              const isOtherDay = row.reservation_date !== date;
              const rowDayLabel =
                today && row.reservation_date === today
                  ? t.today
                  : today && row.reservation_date === addCalendarDays(today, 1)
                    ? t.tomorrow
                    : row.reservation_date.slice(5).replace('-', '/');
              return (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => {
                    if (isOtherDay) setDate(row.reservation_date);
                    setHighlightedId(active ? null : row.id);
                    onSelectReservation(row);
                  }}
                  className={`flex shrink-0 items-center gap-2 rounded-xl border px-3 py-1.5 text-xs shadow-sm transition ${
                    active
                      ? 'border-amber-500 bg-white ring-1 ring-amber-400/50'
                      : 'border-amber-200 bg-white/95 hover:border-amber-400 hover:bg-white'
                  }`}
                >
                  <span className="rounded bg-amber-100/80 px-1.5 py-px text-[10px] font-semibold tabular-nums text-amber-900">
                    {rowDayLabel}
                  </span>
                  <span className="font-semibold tabular-nums text-brand-text">{row.slot_time}</span>
                  <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-amber-800">
                    {fillTemplate(t.partySize, { count: row.party_size })}
                  </span>
                  {row.guest_name ? (
                    <span className="max-w-[140px] truncate text-brand-text-muted">
                      {row.guest_name}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Modern swimlane timeline */}
      {tables.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-brand-border p-10 text-center text-sm text-brand-text-muted">
          {t.pickerNoTables}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-brand-border/80 bg-brand-card shadow-sm">
          <div className="min-w-[740px]">
            {/* Sticky translucent hour axis */}
            <div className="flex border-b border-brand-border/70 bg-brand-bg/60">
              <div className="w-32 shrink-0 border-r border-brand-border/50 px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-brand-text-muted">
                {t.assignedTablesLabel}
              </div>
              <div className="relative flex-1 py-2.5">
                {axisRange.ticks.map((tick, idx) => {
                  const leftPct = ((tick - axisRange.startMin) / axisRange.spanMin) * 100;
                  const alignClass =
                    idx === 0
                      ? 'translate-x-1.5'
                      : idx === axisRange.ticks.length - 1
                        ? '-translate-x-full pr-1.5'
                        : '-translate-x-1/2';
                  return (
                    <span
                      key={tick}
                      className={`absolute top-2.5 ${alignClass} text-[11px] font-medium tabular-nums text-brand-text-muted`}
                      style={{ left: `${leftPct}%` }}
                    >
                      {formatTick(tick)}
                    </span>
                  );
                })}
                {nowIndicator ? (
                  <span
                    aria-hidden
                    className="absolute bottom-0 z-20 -translate-x-1/2 rounded-full bg-brand-gold px-1.5 py-0.5 text-[9px] font-semibold leading-none tabular-nums text-white shadow-sm"
                    style={{ left: `${nowIndicator.pct}%` }}
                  >
                    {nowIndicator.label}
                  </span>
                ) : null}
                <span className="invisible text-[11px]">00:00</span>
              </div>
            </div>

            {groupedTables.map(([groupKey, group]) => (
              <div key={groupKey}>
                <div className="flex items-center gap-2 border-b border-brand-border/40 bg-brand-bg/35 px-3.5 py-1.5">
                  <span className="rounded-md bg-brand-card px-2 py-0.5 text-[11px] font-semibold tracking-wide text-brand-text shadow-sm ring-1 ring-brand-border/60">
                    {group.title}
                  </span>
                  <span className="text-[11px] tabular-nums text-brand-text-muted">
                    {fillTemplate(t.timelineZoneTables, { count: group.tables.length })}
                  </span>
                </div>

                {group.tables.map((tb, rowIdx) => {
                  const blocks = blocksByTableId.get(tb.id) ?? [];
                  const isFitHighlight =
                    highlightedEntry != null &&
                    highlightedConflicts != null &&
                    !highlightedConflicts.has(tb.id) &&
                    tb.seatMax >= highlightedEntry.partySize;
                  const isEven = rowIdx % 2 === 1;
                  return (
                    <div
                      key={tb.id}
                      className={`group flex border-b border-brand-border/35 last:border-b-0 transition-colors ${
                        isFitHighlight
                          ? 'bg-emerald-50/50'
                          : isEven
                            ? 'bg-brand-bg/20 hover:bg-brand-bg/45'
                            : 'bg-brand-card hover:bg-brand-bg/35'
                      }`}
                    >
                      <div className="flex w-32 shrink-0 items-center justify-between gap-1.5 border-r border-brand-border/45 px-3.5 py-3">
                        <span className="truncate text-sm font-semibold text-brand-text">
                          {tb.displayName}
                        </span>
                        <span className="shrink-0 rounded-full bg-brand-bg px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-brand-text-muted">
                          {tb.seatMin}–{tb.seatMax}
                        </span>
                      </div>

                      <div className="relative flex-1 py-1.5">
                        {/* Subtle dashed vertical hour guides */}
                        {axisRange.ticks.map((tick, idx) => {
                          if (idx === 0 || idx === axisRange.ticks.length - 1) return null;
                          const leftPct = ((tick - axisRange.startMin) / axisRange.spanMin) * 100;
                          return (
                            <span
                              key={tick}
                              aria-hidden
                              className="pointer-events-none absolute inset-y-0 border-l border-dashed border-brand-border/45"
                              style={{ left: `${leftPct}%` }}
                            />
                          );
                        })}

                        {/* Store-timezone current-time line */}
                        {nowIndicator ? (
                          <span
                            aria-hidden
                            className="pointer-events-none absolute inset-y-0 z-10 w-[1.5px] bg-brand-gold/80"
                            style={{ left: `${nowIndicator.pct}%` }}
                          />
                        ) : null}

                        <div className="relative h-11">
                          {blocks.map((entry) => {
                            const startMin = hmToMinutes(entry.slotTime);
                            const durationMin = Math.max(
                              30,
                              Math.round((entry.endMs - entry.startMs) / 60_000),
                            );
                            const rawStartPct =
                              ((startMin - axisRange.startMin) / axisRange.spanMin) * 100;
                            const rawEndPct =
                              ((startMin + durationMin - axisRange.startMin) / axisRange.spanMin) *
                              100;
                            if (rawEndPct <= 0 || rawStartPct >= 100) return null;
                            const leftPct = Math.max(0, rawStartPct);
                            const widthPct = Math.min(100, rawEndPct) - leftPct;
                            const isCombo = entry.tableIds.length > 1;
                            const isHovered = hoveredId === entry.reservationId;

                            return (
                              <button
                                key={`${entry.reservationId}-${tb.id}`}
                                type="button"
                                onMouseEnter={() => setHoveredId(entry.reservationId)}
                                onMouseLeave={() => setHoveredId(null)}
                                onFocus={() => setHoveredId(entry.reservationId)}
                                onBlur={() => setHoveredId(null)}
                                onClick={() => onSelectReservation(entry.row)}
                                title={`${entry.slotTime}–${entry.endTimeLabel} · ${fillTemplate(
                                  t.partySize,
                                  { count: entry.partySize },
                                )}${entry.guestName ? ` · ${entry.guestName}` : ''}`}
                                className={`absolute inset-y-0.5 z-10 flex flex-col justify-center overflow-hidden rounded-lg border border-l-[3px] px-2.5 text-left transition-all ${
                                  isHovered
                                    ? 'border-emerald-400 border-l-emerald-600 bg-emerald-50 shadow-md ring-2 ring-emerald-400/30 -translate-y-px'
                                    : 'border-emerald-200/90 border-l-emerald-500 bg-white shadow-sm hover:border-emerald-300'
                                }`}
                                style={{
                                  left: `${leftPct}%`,
                                  width: `${Math.max(widthPct, 6)}%`,
                                }}
                              >
                                <div className="flex items-center justify-between gap-1.5">
                                  <span className="truncate text-[11px] font-semibold leading-tight text-brand-text">
                                    {entry.guestName || t.status.confirmed}
                                  </span>
                                  <span className="shrink-0 rounded-full bg-emerald-100 px-1.5 py-px text-[10px] font-semibold leading-tight tabular-nums text-emerald-800">
                                    {entry.partySize}
                                  </span>
                                </div>
                                <div className="mt-0.5 flex items-center gap-1.5 text-[10px] leading-tight text-brand-text-muted">
                                  <span className="tabular-nums">
                                    {entry.slotTime}–{entry.endTimeLabel}
                                  </span>
                                  {isCombo ? (
                                    <span className="rounded bg-brand-bg px-1 py-px text-[9px] font-medium text-brand-text-muted">
                                      {t.timelineComboTag}
                                    </span>
                                  ) : null}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}

      {dayReservations.length === 0 ? (
        <p className="py-4 text-center text-sm text-brand-text-muted">{t.timelineEmptyDay}</p>
      ) : null}
    </div>
  );
}
