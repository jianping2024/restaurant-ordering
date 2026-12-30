'use client';

import { useMemo, useState } from 'react';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { useReservations } from '@/components/dashboard/reservations/reservations-context';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { formatCalendarDayWithWeekday } from '@/lib/format-dashboard-date';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getReservationMessages } from '@/lib/i18n/reservation-messages';
import type { ReservationRow } from '@/lib/reservations/reservation-rules';
import {
  findTableConflicts,
  resolveReservationTimeWindow,
  suggestReservationTables,
  type AssignableTable,
  type ReservationOccupancyEntry,
} from '@/lib/reservations/reservation-table-assignment';

type Props = {
  reservation: ReservationRow;
  /** When true (opened via「接受并排桌」on a `new` row), saving confirms first then assigns tables. */
  acceptFirst?: boolean;
  onClose: () => void;
};

/**
 * Shared table-assignment modal for both ReservationsInbox and ReservationsTimelineView.
 * Uses the same pure conflict & combo rules enforced by the atomic DB RPC.
 */
export function ReservationTablePicker({ reservation, acceptFirst = false, onClose }: Props) {
  const { api, timeZone } = useDashboardStore();
  const {
    reservations,
    tables,
    isBuffetStore,
    defaultDurationMinutes,
    buffetTimeSlots,
    hours,
    applyReservation,
    reload,
  } = useReservations();
  const { lang } = useLanguage();
  const t = getReservationMessages(lang).staff;

  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    reservation.assigned_tables.filter((tb) => !tb.deleted).map((tb) => tb.id),
  );
  const [durationDraft, setDurationDraft] = useState<string>(() =>
    reservation.duration_minutes != null ? String(reservation.duration_minutes) : '',
  );
  const [saving, setSaving] = useState(false);
  const [confirmedDuringFlow, setConfirmedDuringFlow] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsedOverride = useMemo(() => {
    const trimmed = durationDraft.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    if (!Number.isInteger(n) || n < 15 || n > 720) return undefined;
    return n;
  }, [durationDraft]);

  const targetWindow = useMemo(
    () =>
      resolveReservationTimeWindow({
        reservationDate: reservation.reservation_date,
        slotTime: reservation.slot_time,
        timeZone,
        durationMinutesOverride: parsedOverride ?? null,
        isBuffetStore,
        buffetTimeSlots,
        hours: hours ?? undefined,
        defaultDurationMinutes,
      }),
    [
      reservation.reservation_date,
      reservation.slot_time,
      timeZone,
      parsedOverride,
      isBuffetStore,
      buffetTimeSlots,
      hours,
      defaultDurationMinutes,
    ],
  );

  const occupancyEntries = useMemo<ReservationOccupancyEntry[]>(
    () =>
      reservations.map((row) => {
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
        return {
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
        };
      }),
    [reservations, timeZone, isBuffetStore, buffetTimeSlots, hours, defaultDurationMinutes],
  );

  const conflictsByTableId = useMemo(
    () =>
      findTableConflicts({
        targetReservationId: reservation.id,
        targetStartMs: targetWindow.startMs,
        targetEndMs: targetWindow.endMs,
        entries: occupancyEntries,
      }),
    [reservation.id, targetWindow.startMs, targetWindow.endMs, occupancyEntries],
  );

  const suggestions = useMemo(
    () =>
      suggestReservationTables({
        tables,
        partySize: reservation.party_size,
        conflictsByTableId,
        maxSuggestions: 3,
      }),
    [tables, reservation.party_size, conflictsByTableId],
  );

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

  const selectedSeats = useMemo(() => {
    const byId = new Map(tables.map((tb) => [tb.id, tb]));
    return selectedIds.reduce((sum, id) => sum + (byId.get(id)?.seatMax ?? 0), 0);
  }, [tables, selectedIds]);

  const hasSelectedConflict = selectedIds.some((id) => conflictsByTableId.has(id));

  const toggleTable = (id: string) => {
    setError(null);
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const save = async (tableIds: string[]) => {
    if (parsedOverride === undefined) {
      setError(t.actionFailed);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (acceptFirst && reservation.status !== 'confirmed' && !confirmedDuringFlow) {
        const confirmRes = await fetch(api(`/reservations/${reservation.id}`), {
          method: 'PATCH',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'confirmed' }),
        });
        const confirmJson = (await confirmRes.json().catch(() => ({}))) as {
          reservation?: ReservationRow;
        };
        if (!confirmRes.ok || !confirmJson.reservation) {
          setError(t.actionFailed);
          void reload();
          return;
        }
        applyReservation(confirmJson.reservation);
        setConfirmedDuringFlow(true);
      }

      const body: { table_ids: string[]; duration_minutes?: number | null } = {
        table_ids: tableIds,
      };
      const originalOverride = reservation.duration_minutes ?? null;
      if (parsedOverride !== originalOverride) {
        body.duration_minutes = parsedOverride;
      }
      const res = await fetch(api(`/reservations/${reservation.id}/tables`), {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => ({}))) as {
        reservation?: ReservationRow;
        error?: string;
      };
      if (!res.ok || !json.reservation) {
        if (json.error === 'reservation_table_conflict') setError(t.pickerConflictError);
        else if (json.error === 'reservation_not_confirmed') setError(t.pickerNotConfirmedError);
        else if (json.error === 'reservation_declined') setError(t.pickerDeclinedError);
        else setError(t.actionFailed);
        void reload();
        return;
      }
      applyReservation(json.reservation);
      onClose();
    } catch {
      setError(t.actionFailed);
    } finally {
      setSaving(false);
    }
  };

  const whenLabel = `${formatCalendarDayWithWeekday(lang, reservation.reservation_date)} ${reservation.slot_time}`;

  const footer = (
    <div className="flex w-full flex-wrap items-center justify-between gap-2">
      <div>
        {reservation.assigned_tables.length > 0 ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            loading={saving}
            onClick={() => void save([])}
          >
            {t.pickerClear}
          </Button>
        ) : null}
      </div>
      <div className="flex gap-2">
        {/* ui-guard-ignore: no-button-disabled-without-loading 保存期间防止误关闭弹窗 */}
        <Button type="button" variant="outline" size="sm" disabled={saving} onClick={onClose}>
          {t.pickerCancel}
        </Button>
        <Button
          type="button"
          variant="gold"
          size="sm"
          loading={saving}
          disabled={hasSelectedConflict || parsedOverride === undefined}
          onClick={() => void save(selectedIds)}
        >
          {acceptFirst && reservation.status !== 'confirmed' && !confirmedDuringFlow
            ? t.acceptAndAssign
            : t.pickerSave}
        </Button>
      </div>
    </div>
  );

  return (
    <Modal open onClose={onClose} title={t.pickerTitle} size="lg" footer={footer}>
      <div className="space-y-5">
        <p className="-mt-2 text-sm text-brand-text-muted">
          {fillTemplate(t.pickerSubtitle, {
            when: whenLabel,
            party: reservation.party_size,
            end: targetWindow.endTimeLabel,
          })}
        </p>

        <div>
            <label className="block">
              <span className="text-xs font-medium text-brand-text-muted">
                {t.pickerDurationOverride}
              </span>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <Input
                  type="number"
                  min={15}
                  max={720}
                  step={15}
                  className="w-28"
                  placeholder={isBuffetStore ? '—' : String(defaultDurationMinutes)}
                  value={durationDraft}
                  onChange={(e) => setDurationDraft(e.target.value)}
                />
                <span className="text-xs text-brand-text-muted">
                  {t.pickerDurationMinutesSuffix} ·{' '}
                  {isBuffetStore
                    ? t.pickerDurationAutoBuffet
                    : fillTemplate(t.pickerDurationAutoDefault, {
                        minutes: defaultDurationMinutes,
                      })}
                </span>
              </div>
            </label>
          </div>

          {suggestions.length > 0 ? (
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-brand-text-muted">
                {t.pickerSuggested}
              </h3>
              <div className="flex flex-wrap gap-2">
                {suggestions.map((s) => {
                  const key = s.tableIds.join('+');
                  const active =
                    selectedIds.length === s.tableIds.length &&
                    s.tableIds.every((id) => selectedIds.includes(id));
                  const kindLabel =
                    s.kind === 'single'
                      ? t.suggestionSingle
                      : s.kind === 'combo_same_group'
                        ? t.suggestionComboSameGroup
                        : t.suggestionComboMixed;
                  const fitLabel =
                    s.waste === 0
                      ? t.suggestionExact
                      : fillTemplate(t.suggestionWaste, { waste: s.waste });
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setError(null);
                        setSelectedIds(s.tableIds);
                      }}
                      className={`rounded-xl border px-3 py-2 text-left text-xs transition ${
                        active
                          ? 'border-brand-gold bg-brand-gold/15 text-brand-text ring-1 ring-brand-gold/50'
                          : 'border-brand-border bg-brand-bg/50 text-brand-text hover:border-brand-gold/60'
                      }`}
                    >
                      <div className="font-semibold">{s.displayNames.join(' + ')}</div>
                      <div className="mt-0.5 text-[11px] text-brand-text-muted">
                        {kindLabel} · {fitLabel}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          ) : null}

          <section>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-brand-text-muted">
                {t.pickerAllTables}
              </h3>
              {selectedIds.length > 0 ? (
                <span
                  className={`text-xs ${
                    selectedSeats >= reservation.party_size
                      ? 'text-emerald-600'
                      : 'text-amber-600'
                  }`}
                >
                  {fillTemplate(t.pickerCapacitySummary, {
                    count: selectedIds.length,
                    seats: selectedSeats,
                    party: reservation.party_size,
                  })}
                </span>
              ) : null}
            </div>

            {tables.length === 0 ? (
              <p className="rounded-lg border border-dashed border-brand-border p-4 text-center text-sm text-brand-text-muted">
                {t.pickerNoTables}
              </p>
            ) : (
              <div className="space-y-4">
                {groupedTables.map(([groupKey, group]) => (
                  <div key={groupKey}>
                    <p className="mb-1.5 text-xs font-medium text-brand-text-muted">{group.title}</p>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {group.tables.map((tb) => {
                        const conflicts = conflictsByTableId.get(tb.id) ?? [];
                        const isBusy = conflicts.length > 0;
                        const isSelected = selectedIds.includes(tb.id);
                        return (
                          <button
                            key={tb.id}
                            type="button"
                            disabled={isBusy && !isSelected}
                            onClick={() => toggleTable(tb.id)}
                            className={`rounded-xl border px-3 py-2 text-left transition ${
                              isSelected
                                ? 'border-brand-gold bg-brand-gold/15 ring-1 ring-brand-gold/50'
                                : isBusy
                                  ? 'cursor-not-allowed border-brand-border/60 bg-brand-bg/30 opacity-60'
                                  : 'border-brand-border bg-brand-bg/60 hover:border-brand-gold/60'
                            }`}
                          >
                            <div className="flex items-baseline justify-between gap-1">
                              <span className="font-semibold text-brand-text">
                                {tb.displayName}
                              </span>
                              <span className="text-[11px] text-brand-text-muted">
                                {fillTemplate(t.timelineSeats, {
                                  min: tb.seatMin,
                                  max: tb.seatMax,
                                })}
                              </span>
                            </div>
                            {isBusy ? (
                              <p className="mt-0.5 truncate text-[11px] text-red-600">
                                {fillTemplate(t.pickerConflictLabel, {
                                  time: conflicts[0]!.slotTime,
                                  party: conflicts[0]!.partySize,
                                })}
                              </p>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {error ? (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700" role="alert">
              {error}
            </p>
          ) : null}
      </div>
    </Modal>
  );
}
