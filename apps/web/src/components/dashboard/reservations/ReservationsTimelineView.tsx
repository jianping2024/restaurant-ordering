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
import { addCalendarDays } from '@/lib/zoned-time';

type Props = {
  onSelectReservation: (row: ReservationRow) => void;
};

function hmToMinutes(hm: string): number {
  const [h, m] = hm.split(':').map((x) => Number.parseInt(x, 10) || 0);
  return h * 60 + m;
}

/**
 * Day timeline (Gantt) view for table scheduling:
 * - Unassigned bookings strip at the top (click to open the shared picker)
 * - Grouped dining table rows × business-hours axis
 */
export function ReservationsTimelineView({ onSelectReservation }: Props) {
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

  const [date, setDate] = useState<string>(() => today ?? new Date().toISOString().slice(0, 10));
  const [highlightedId, setHighlightedId] = useState<string | null>(null);

  const dayReservations = useMemo(
    () =>
      reservations.filter(
        (row) => row.reservation_date === date && row.status !== 'declined',
      ),
    [reservations, date],
  );

  const unassigned = useMemo(
    () => dayReservations.filter((row) => row.assigned_tables.length === 0),
    [dayReservations],
  );

  const occupancyById = useMemo(() => {
    const map = new Map<string, ReservationOccupancyEntry & { row: ReservationRow }>();
    for (const row of reservations) {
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
  }, [reservations, timeZone, isBuffetStore, buffetTimeSlots, hours, defaultDurationMinutes]);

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
    let minStart = dayWindows.length > 0 ? Infinity : 11 * 60;
    let maxEnd = dayWindows.length > 0 ? -Infinity : 23 * 60;

    for (const w of dayWindows) {
      const open = hmToMinutes(w.open);
      let close = hmToMinutes(w.close);
      if (close <= open) close += 24 * 60;
      minStart = Math.min(minStart, Math.floor(open / 60) * 60);
      maxEnd = Math.max(maxEnd, Math.ceil(close / 60) * 60);
    }

    for (const row of dayReservations) {
      const entry = occupancyById.get(row.id);
      if (!entry) continue;
      const startMin = hmToMinutes(row.slot_time);
      const durationMin = Math.max(30, Math.round((entry.endMs - entry.startMs) / 60_000));
      minStart = Math.min(minStart, Math.floor(startMin / 60) * 60);
      maxEnd = Math.max(maxEnd, Math.ceil((startMin + durationMin) / 60) * 60);
    }

    if (!Number.isFinite(minStart) || !Number.isFinite(maxEnd) || maxEnd <= minStart) {
      return { startMin: 11 * 60, endMin: 23 * 60, spanMin: 12 * 60, ticks: [] as number[] };
    }

    const ticks: number[] = [];
    for (let m = minStart; m <= maxEnd; m += 60) ticks.push(m);
    return { startMin: minStart, endMin: maxEnd, spanMin: maxEnd - minStart, ticks };
  }, [hours, date, dayReservations, occupancyById]);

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

  const formatTick = (totalMin: number) => {
    const h = Math.floor(totalMin / 60) % 24;
    return `${String(h).padStart(2, '0')}:00`;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-border bg-brand-card px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          {/* ui-guard-ignore: no-button-disabled-without-loading 纯前置条件：不能早于门店今天 */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setDate((prev) => addCalendarDays(prev, -1))}
            disabled={today != null && date <= today}
          >
            ← {t.timelinePrevDay}
          </Button>
          <span className="min-w-[140px] text-center text-sm font-semibold text-brand-text">
            {dayLabel()}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setDate((prev) => addCalendarDays(prev, 1))}
          >
            {t.timelineNextDay} →
          </Button>
        </div>
        {unassigned.length > 0 ? (
          <p className="text-xs text-brand-text-muted">{t.timelineTapToAssign}</p>
        ) : null}
      </div>

      {unassigned.length > 0 ? (
        <section className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
          <h3 className="mb-2 text-xs font-semibold text-amber-800">
            {t.timelineUnassigned} · {unassigned.length}
          </h3>
          <div className="flex flex-wrap gap-2">
            {unassigned.map((row) => {
              const active = highlightedId === row.id;
              return (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => {
                    setHighlightedId(active ? null : row.id);
                    onSelectReservation(row);
                  }}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs transition ${
                    active
                      ? 'border-brand-gold bg-brand-gold/20 text-brand-text'
                      : 'border-amber-300 bg-white text-brand-text hover:border-brand-gold'
                  }`}
                >
                  <span className="font-semibold">{row.slot_time}</span>
                  <span className="mx-1 text-brand-text-muted">·</span>
                  <span>{fillTemplate(t.partySize, { count: row.party_size })}</span>
                  {row.guest_name ? (
                    <span className="ml-1 text-brand-text-muted">{row.guest_name}</span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {tables.length === 0 ? (
        <p className="rounded-xl border border-dashed border-brand-border p-8 text-center text-sm text-brand-text-muted">
          {t.pickerNoTables}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-brand-border bg-brand-card">
          <div className="min-w-[680px]">
            {/* Hour axis header */}
            <div className="flex border-b border-brand-border bg-brand-bg/50">
              <div className="w-28 shrink-0 border-r border-brand-border px-3 py-2 text-xs font-medium text-brand-text-muted">
                {t.assignedTablesLabel}
              </div>
              <div className="relative flex-1 py-2">
                {axisRange.ticks.map((tick, idx) => {
                  const leftPct = ((tick - axisRange.startMin) / axisRange.spanMin) * 100;
                  const alignClass =
                    idx === 0
                      ? 'translate-x-1'
                      : idx === axisRange.ticks.length - 1
                        ? '-translate-x-full pr-1.5'
                        : '-translate-x-1/2';
                  return (
                    <span
                      key={tick}
                      className={`absolute top-2 ${alignClass} text-[11px] tabular-nums text-brand-text-muted`}
                      style={{ left: `${leftPct}%` }}
                    >
                      {formatTick(tick)}
                    </span>
                  );
                })}
                <span className="invisible text-[11px]">00:00</span>
              </div>
            </div>

            {groupedTables.map(([groupKey, group]) => (
              <div key={groupKey}>
                <div className="border-b border-brand-border/70 bg-brand-bg/30 px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-brand-text-muted">
                  {group.title}
                </div>
                {group.tables.map((tb) => {
                  const blocks = blocksByTableId.get(tb.id) ?? [];
                  const isFitHighlight =
                    highlightedEntry != null &&
                    highlightedConflicts != null &&
                    !highlightedConflicts.has(tb.id) &&
                    tb.seatMax >= highlightedEntry.partySize;
                  return (
                    <div
                      key={tb.id}
                      className={`flex border-b border-brand-border/60 last:border-b-0 ${
                        isFitHighlight ? 'bg-emerald-50/40' : ''
                      }`}
                    >
                      <div className="flex w-28 shrink-0 flex-col justify-center border-r border-brand-border px-3 py-2.5">
                        <span className="text-sm font-semibold text-brand-text">
                          {tb.displayName}
                        </span>
                        <span className="text-[11px] text-brand-text-muted">
                          {fillTemplate(t.timelineSeats, {
                            min: tb.seatMin,
                            max: tb.seatMax,
                          })}
                        </span>
                      </div>
                      <div className="relative flex-1 py-1.5">
                        {axisRange.ticks.map((tick) => {
                          const leftPct = ((tick - axisRange.startMin) / axisRange.spanMin) * 100;
                          return (
                            <span
                              key={tick}
                              aria-hidden
                              className="pointer-events-none absolute inset-y-0 border-l border-brand-border/40"
                              style={{ left: `${leftPct}%` }}
                            />
                          );
                        })}
                        <div className="relative h-9">
                          {blocks.map((entry) => {
                            const startMin = hmToMinutes(entry.slotTime);
                            const durationMin = Math.max(
                              30,
                              Math.round((entry.endMs - entry.startMs) / 60_000),
                            );
                            const leftPct = Math.max(
                              0,
                              ((startMin - axisRange.startMin) / axisRange.spanMin) * 100,
                            );
                            const widthPct = Math.min(
                              100 - leftPct,
                              (durationMin / axisRange.spanMin) * 100,
                            );
                            const colorClass =
                              entry.status === 'confirmed'
                                ? 'border-emerald-300 bg-emerald-100 text-emerald-900 hover:bg-emerald-200/80'
                                : 'border-amber-300 bg-amber-100 text-amber-900 hover:bg-amber-200/80';
                            return (
                              <button
                                key={`${entry.reservationId}-${tb.id}`}
                                type="button"
                                onClick={() => onSelectReservation(entry.row)}
                                title={`${entry.slotTime}–${entry.endTimeLabel} · ${fillTemplate(
                                  t.partySize,
                                  { count: entry.partySize },
                                )}${entry.guestName ? ` · ${entry.guestName}` : ''}`}
                                className={`absolute inset-y-0.5 flex items-center gap-1 overflow-hidden rounded-md border px-1.5 text-left text-[11px] font-medium transition ${colorClass}`}
                                style={{
                                  left: `${leftPct}%`,
                                  width: `${Math.max(widthPct, 5)}%`,
                                }}
                              >
                                <span className="shrink-0 font-semibold">{entry.slotTime}</span>
                                <span className="truncate">
                                  {entry.partySize}p{entry.guestName ? ` ${entry.guestName}` : ''}
                                </span>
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
        <p className="text-center text-sm text-brand-text-muted">{t.timelineEmptyDay}</p>
      ) : null}
    </div>
  );
}
