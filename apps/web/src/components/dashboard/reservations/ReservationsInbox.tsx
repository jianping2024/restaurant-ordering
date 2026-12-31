'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { CreateReservationModal } from '@/components/dashboard/reservations/CreateReservationModal';
import { ReservationTablePicker } from '@/components/dashboard/reservations/ReservationTablePicker';
import { ReservationsTimelineView } from '@/components/dashboard/reservations/ReservationsTimelineView';
import { useReservations } from '@/components/dashboard/reservations/reservations-context';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button, buttonClasses } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { SoundAlertToggle } from '@/components/ui/SoundAlertToggle';
import { formatCalendarDayWithWeekday, formatCollectedPaymentTime } from '@/lib/format-dashboard-date';
import type { UILanguage } from '@/lib/i18n';
import { fillTemplate } from '@/lib/i18n/fill-template';
import {
  getReservationMessages,
  RESERVATION_WHATSAPP_TEXT,
  type ReservationMessages,
} from '@/lib/i18n/reservation-messages';
import {
  playReservationAlertSound,
  unlockReservationAlertSound,
} from '@/lib/reservations/reservation-alert-sound';
import { printReservations } from '@/lib/reservations/print-reservation';
import {
  RESERVATION_MERCHANT_NOTE_MAX,
  reservationWhatsAppUrl,
  type ReservationRow,
  type ReservationStatus,
} from '@/lib/reservations/reservation-rules';
import { addCalendarDays } from '@/lib/zoned-time';
import { STAFF_INBOX_COLUMN_CLASS } from '@/lib/staff-shell-layout';
import { dashboardStickyToolbarShellClass } from '@/lib/waiter-staff-sticky-chrome';

type StaffMessages = ReservationMessages['staff'];

type Props = {
  restaurantName: string;
  restaurantSlug: string;
  hasLogo: boolean;
};

type FilterTab = 'all' | 'unassigned' | ReservationStatus;
type ViewMode = 'inbox' | 'timeline';

const RESERVATION_STATUS_STYLE: Record<
  ReservationStatus,
  { badge: string; accent: string; dot: string; text: string }
> = {
  new: {
    badge: 'mesa-badge-warning',
    accent: 'border-l-[rgb(var(--color-status-warning-border))]',
    dot: 'bg-[rgb(var(--color-status-warning-border))]',
    text: 'mesa-text-warning',
  },
  confirmed: {
    badge: 'mesa-badge-success',
    accent: 'border-l-[rgb(var(--color-status-success-border))]',
    dot: 'bg-[rgb(var(--color-status-success-border))]',
    text: 'mesa-text-success',
  },
  declined: {
    badge: 'mesa-badge-danger',
    accent: 'border-l-[rgb(var(--color-status-danger-border))]',
    dot: 'bg-[rgb(var(--color-status-danger-border))]',
    text: 'mesa-text-danger',
  },
};

function PhoneIcon() {
  return (
    <svg
      className="h-3.5 w-3.5 shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
    </svg>
  );
}

function WhatsAppIcon() {
  return (
    <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M20.52 3.48A11.86 11.86 0 0 0 12.06 0C5.46 0 .1 5.36.1 11.96c0 2.11.55 4.17 1.6 5.98L0 24l6.22-1.63a11.93 11.93 0 0 0 5.84 1.49h.01c6.6 0 11.96-5.36 11.96-11.96 0-3.2-1.25-6.2-3.51-8.42zM12.07 21.8h-.01a9.9 9.9 0 0 1-5.04-1.38l-.36-.21-3.69.97.99-3.6-.23-.37a9.86 9.86 0 0 1-1.51-5.25c0-5.46 4.44-9.9 9.9-9.9 2.64 0 5.13 1.03 7 2.9a9.83 9.83 0 0 1 2.9 7c0 5.46-4.45 9.84-9.95 9.84zm5.43-7.42c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.95 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.48 0 1.46 1.07 2.88 1.22 3.08.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.7.25-1.3.17-1.42-.07-.12-.27-.2-.57-.35z" />
    </svg>
  );
}

function PrinterIcon() {
  return (
    <svg
      className="h-3.5 w-3.5 shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 9V2h12v7" />
      <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
      <rect x="6" y="14" width="12" height="8" />
    </svg>
  );
}

/**
 * 「预订」 page: modern hospitality inbox with unified status/selection toolbar,
 * `new` requests pinned newest-first, and scannable two-zone reservation rows.
 */
export function ReservationsInbox({ restaurantName, restaurantSlug, hasLogo }: Props) {
  const { timeZone } = useDashboardStore();
  const { status, today, reservations, onlinePaused, soundEnabled, setSoundEnabled, reload } =
    useReservations();
  const { lang } = useLanguage();
  const t = getReservationMessages(lang).staff;
  const [filter, setFilter] = useState<FilterTab>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('inbox');
  const [timelineDate, setTimelineDate] = useState<string>(
    () => today ?? new Date().toISOString().slice(0, 10),
  );
  const [createOpen, setCreateOpen] = useState(false);
  const [createToast, setCreateToast] = useState<string | null>(null);
  const [pickerState, setPickerState] = useState<{
    reservationId: string;
    acceptFirst: boolean;
  } | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [printError, setPrintError] = useState<string | null>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);

  const pickerReservation = useMemo(
    () =>
      pickerState
        ? reservations.find((row) => row.id === pickerState.reservationId) ?? null
        : null,
    [pickerState, reservations],
  );

  const counts = useMemo(() => {
    let newCount = 0;
    let confirmedCount = 0;
    let declinedCount = 0;
    let unassignedCount = 0;
    for (const row of reservations) {
      if (row.status === 'new') newCount += 1;
      else if (row.status === 'confirmed') {
        confirmedCount += 1;
        if (row.assigned_tables.length === 0) unassignedCount += 1;
      } else if (row.status === 'declined') {
        declinedCount += 1;
      }
    }
    return {
      all: reservations.length,
      unassigned: unassignedCount,
      new: newCount,
      confirmed: confirmedCount,
      declined: declinedCount,
    };
  }, [reservations]);

  const { pinned, groups } = useMemo(() => {
    const pinnedRows =
      filter === 'all' || filter === 'new'
        ? reservations
            .filter((row) => row.status === 'new')
            .sort((a, b) => b.created_at.localeCompare(a.created_at))
        : [];
    const byDate = new Map<string, ReservationRow[]>();
    for (const row of reservations) {
      if (row.status === 'new') continue;
      if (filter === 'unassigned') {
        if (row.status !== 'confirmed' || row.assigned_tables.length > 0) continue;
      } else if (filter !== 'all' && row.status !== filter) {
        continue;
      }
      byDate.set(row.reservation_date, [...(byDate.get(row.reservation_date) ?? []), row]);
    }
    return { pinned: pinnedRows, groups: Array.from(byDate.entries()) };
  }, [reservations, filter]);

  const visibleRows = useMemo(
    () => [...pinned, ...groups.flatMap(([, rows]) => rows)],
    [pinned, groups],
  );
  const selectedRows = useMemo(
    () => visibleRows.filter((row) => selectedIds.has(row.id)),
    [visibleRows, selectedIds],
  );
  const allVisibleSelected = visibleRows.length > 0 && selectedRows.length === visibleRows.length;
  const someVisibleSelected = selectedRows.length > 0 && !allVisibleSelected;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someVisibleSelected;
    }
  }, [someVisibleSelected]);

  const toggleSelect = (id: string) => {
    setPrintError(null);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    setPrintError(null);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const row of visibleRows) next.delete(row.id);
      } else {
        for (const row of visibleRows) next.add(row.id);
      }
      return next;
    });
  };

  const dayLabel = (ymd: string) => {
    const day = formatCalendarDayWithWeekday(lang, ymd);
    if (today && ymd === today) return `${t.today} · ${day}`;
    if (today && ymd === addCalendarDays(today, 1)) return `${t.tomorrow} · ${day}`;
    return day;
  };

  const whenLabelFor = (row: ReservationRow) => `${dayLabel(row.reservation_date)} ${row.slot_time}`;

  const handleBatchPrint = () => {
    setPrintError(null);
    const opened = printReservations({
      items: selectedRows.map((row) => ({ row, whenLabel: whenLabelFor(row) })),
      restaurantName,
      lang,
      timeZone,
    });
    if (!opened) {
      setPrintError(t.printPopupBlocked);
    }
  };

  const card = (row: ReservationRow) => (
    <ReservationCard
      key={row.id}
      row={row}
      dateLabel={dayLabel(row.reservation_date)}
      whenLabel={whenLabelFor(row)}
      restaurantName={restaurantName}
      lang={lang}
      t={t}
      selected={selectedIds.has(row.id)}
      onToggleSelect={() => toggleSelect(row.id)}
      onAssignTables={(acceptFirst) => setPickerState({ reservationId: row.id, acceptFirst })}
    />
  );

  const filterTabs: { id: FilterTab; label: string; count: number; dotClass?: string }[] = [
    { id: 'all', label: t.filterAll, count: counts.all },
    {
      id: 'unassigned',
      label: t.filterUnassigned,
      count: counts.unassigned,
      dotClass: counts.unassigned > 0 ? RESERVATION_STATUS_STYLE.new.dot : undefined,
    },
    { id: 'new', label: t.filterNew, count: counts.new, dotClass: RESERVATION_STATUS_STYLE.new.dot },
    { id: 'confirmed', label: t.filterConfirmed, count: counts.confirmed, dotClass: RESERVATION_STATUS_STYLE.confirmed.dot },
    { id: 'declined', label: t.filterDeclined, count: counts.declined, dotClass: RESERVATION_STATUS_STYLE.declined.dot },
  ];

  return (
    <div className={`${STAFF_INBOX_COLUMN_CLASS} overflow-x-clip`}>
      {/* Clean title row */}
      <div className="mb-4">
        <h1 className="font-heading text-2xl text-brand-gold">{t.title}</h1>
        <p className="mt-1 text-sm text-brand-text-muted">{t.subtitle}</p>
      </div>

      {createToast ? (
        <p
          role="alert"
          className="mb-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900"
        >
          {createToast}
        </p>
      ) : null}

      <OnlineSwitch
        paused={onlinePaused}
        soundEnabled={soundEnabled}
        setSoundEnabled={setSoundEnabled}
        onCreateNew={() => {
          setCreateToast(null);
          setCreateOpen(true);
        }}
        t={t}
      />

      {!hasLogo ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-border/70 bg-brand-card/70 px-4 py-2 text-xs text-brand-text-muted">
          <span>{t.missingLogoHint}</span>
          <Link
            href={`/dashboard/r/${restaurantSlug}/settings`}
            className="font-semibold text-brand-gold hover:underline"
          >
            {t.uploadLogoLink}
          </Link>
        </div>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center gap-2 border-b border-brand-border pb-2">
        {(['inbox', 'timeline'] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            onClick={() => setViewMode(mode)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-semibold transition ${
              viewMode === mode
                ? 'bg-brand-text text-brand-bg'
                : 'text-brand-text-muted hover:bg-brand-card hover:text-brand-text'
            }`}
          >
            <span>{mode === 'inbox' ? t.tabInbox : t.tabTimeline}</span>
            {mode === 'timeline' && counts.unassigned > 0 ? (
              <span className="inline-flex min-w-[18px] items-center justify-center rounded-full bg-amber-500 px-1.5 py-px text-[11px] font-bold leading-tight tabular-nums text-white">
                {counts.unassigned}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      {viewMode === 'timeline' ? (
        <div className="mt-4">
          <ReservationsTimelineView
            activeDate={timelineDate}
            onChangeDate={setTimelineDate}
            onSelectReservation={(row) => setPickerState({ reservationId: row.id, acceptFirst: false })}
          />
        </div>
      ) : (
        <>
          {reservations.length > 0 ? (
            <div className={`${dashboardStickyToolbarShellClass} mt-4 flex flex-wrap items-center justify-between gap-3 border-b-brand-border`}>
          <div className="flex flex-wrap gap-1.5">
            {filterTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                  filter === tab.id
                    ? 'bg-brand-text text-brand-bg shadow-sm'
                    : 'text-brand-text-muted hover:bg-brand-card hover:text-brand-text'
                }`}
              >
                {tab.dotClass ? (
                  <span className={`h-2 w-2 shrink-0 rounded-full ${tab.dotClass}`} aria-hidden />
                ) : null}
                <span>{tab.label}</span>
                <span
                  className={`tabular-nums ${
                    filter === tab.id ? 'text-brand-bg/75' : 'text-brand-text-muted/70'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <label
              className={`flex select-none items-center gap-2 text-xs font-medium text-brand-text-muted ${
                visibleRows.length === 0 ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:text-brand-text'
              }`}
            >
              <input
                ref={selectAllRef}
                type="checkbox"
                checked={allVisibleSelected}
                disabled={visibleRows.length === 0}
                onChange={toggleSelectAllVisible}
                className="h-4 w-4 rounded border-brand-border text-brand-gold focus:ring-brand-gold/40 disabled:cursor-not-allowed"
              />
              {t.selectAll}
            </label>
            {/* ui-guard-ignore: no-button-disabled-without-loading 纯前置条件：未勾选任何预订 */}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5 tabular-nums"
              disabled={selectedRows.length === 0}
              onClick={handleBatchPrint}
            >
              <PrinterIcon />
              {fillTemplate(t.printSelected, { count: selectedRows.length })}
            </Button>
          </div>
        </div>
      ) : null}
      {printError ? (
        <p className="mt-2 text-xs mesa-text-danger" role="alert">
          {printError}
        </p>
      ) : null}

      {status === 'loading' ? (
        <div className="mt-5 h-28 animate-pulse rounded-xl border border-brand-border bg-brand-card" />
      ) : status === 'failed' ? (
        <div className="mt-5 flex items-center gap-3 text-sm">
          <span className="mesa-text-danger">{t.loadFailed}</span>
          <Button type="button" variant="outline" size="sm" onClick={() => void reload()}>
            {t.retry}
          </Button>
        </div>
      ) : visibleRows.length === 0 ? (
        <p className="py-12 text-center text-sm text-brand-text-muted">{t.empty}</p>
      ) : (
        <div className="mt-4 space-y-3">{visibleRows.map(card)}</div>
      )}
        </>
      )}

      {pickerReservation ? (
        <ReservationTablePicker
          reservation={pickerReservation}
          acceptFirst={pickerState?.acceptFirst === true}
          onClose={() => setPickerState(null)}
        />
      ) : null}

      {createOpen ? (
        <CreateReservationModal
          defaultDate={viewMode === 'timeline' ? timelineDate : (today ?? timelineDate)}
          onClose={() => setCreateOpen(false)}
          onCreated={(_row, tableError) => {
            setCreateOpen(false);
            if (tableError === 'reservation_table_conflict') {
              setCreateToast(t.createConflictSavedToast);
            }
          }}
        />
      ) : null}
    </div>
  );
}

function OnlineSwitch({
  paused,
  soundEnabled,
  setSoundEnabled,
  onCreateNew,
  t,
}: {
  paused: boolean;
  soundEnabled: boolean;
  setSoundEnabled: (enabled: boolean) => void;
  onCreateNew: () => void;
  t: StaffMessages;
}) {
  const { api } = useDashboardStore();
  const { setOnlinePaused } = useReservations();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const toggle = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch(api('/reservations/online'), {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paused: !paused }),
      });
      const json = (await res.json().catch(() => ({}))) as { online_paused?: boolean };
      if (!res.ok || typeof json.online_paused !== 'boolean') {
        setFailed(true);
        return;
      }
      setOnlinePaused(json.online_paused);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-brand-border bg-brand-card px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm text-brand-text">
          <span
            className={`h-2 w-2 rounded-full ${paused ? 'bg-red-500' : 'bg-emerald-500'}`}
            aria-hidden
          />
          {t.online}：
          <span className={paused ? 'font-semibold mesa-text-danger' : 'font-semibold text-emerald-700'}>
            {paused ? t.onlinePaused : t.onlineOpen}
          </span>
        </p>
        <div className="flex flex-wrap items-center gap-2.5">
          <SoundAlertToggle
            checked={soundEnabled}
            onChange={setSoundEnabled}
            label={t.soundLabel}
            onTest={() => {
              unlockReservationAlertSound();
              playReservationAlertSound();
            }}
          />
          <span className="hidden h-4 w-px bg-brand-border sm:inline-block" aria-hidden />
          <Button
            type="button"
            variant={paused ? 'gold' : 'outline'}
            size="sm"
            loading={busy}
            onClick={() => void toggle()}
          >
            {paused ? t.resumeOnline : t.pauseOnline}
          </Button>
          <Button type="button" variant="gold" size="sm" onClick={onCreateNew}>
            + {t.newReservation}
          </Button>
        </div>
      </div>
      {paused ? <p className="mt-2 text-[13px] text-brand-text-muted">{t.pausedHint}</p> : null}
      {failed ? (
        <p className="mt-2 text-[13px] mesa-text-danger" role="alert">
          {t.actionFailed}
        </p>
      ) : null}
    </div>
  );
}

function whatsAppText(row: ReservationRow, restaurantName: string): string {
  return fillTemplate(RESERVATION_WHATSAPP_TEXT[row.guest_locale], {
    name: row.guest_name ?? '',
    store: restaurantName,
    party: row.party_size,
    date: formatCalendarDayWithWeekday(row.guest_locale, row.reservation_date),
    time: row.slot_time,
  });
}

function ReservationCard({
  row,
  dateLabel,
  whenLabel,
  restaurantName,
  lang,
  t,
  selected,
  onToggleSelect,
  onAssignTables,
}: {
  row: ReservationRow;
  dateLabel: string;
  whenLabel: string;
  restaurantName: string;
  lang: UILanguage;
  t: StaffMessages;
  selected: boolean;
  onToggleSelect: () => void;
  onAssignTables: (acceptFirst: boolean) => void;
}) {
  const { api, timeZone } = useDashboardStore();
  const { applyReservation, reload } = useReservations();
  const [note, setNote] = useState(row.merchant_note ?? '');
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const inFlight = useRef(false);
  const busy = pendingAction !== null;
  const [failure, setFailure] = useState<string | null>(null);
  const [emailFeedback, setEmailFeedback] = useState(false);
  const [noteSaved, setNoteSaved] = useState(false);
  const scrubbed = row.guest_phone === null;

  useEffect(() => {
    setNote(row.merchant_note ?? '');
  }, [row.merchant_note]);

  const patch = async (body: {
    status?: ReservationStatus;
    merchant_note?: string | null;
    resend_email?: boolean;
  }) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPendingAction(body.resend_email ? 'resend' : body.status ?? 'note');
    setFailure(null);
    setEmailFeedback(false);
    setNoteSaved(false);
    try {
      const res = await fetch(api(`/reservations/${row.id}`), {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => ({}))) as { reservation?: ReservationRow; error?: string };
      if (!res.ok || !json.reservation) {
        setFailure(
          json.error === 'reservation_email_status_save_failed'
            ? t.emailStatusSaveFailed
            : json.error === 'reservation_email_not_sendable'
              ? t.emailNotSendable
              : t.actionFailed,
        );
        void reload();
        return;
      }
      applyReservation(json.reservation);
      setNote(json.reservation.merchant_note ?? '');
      setEmailFeedback(body.resend_email === true || body.status === 'confirmed' || body.status === 'declined');
      if (body.merchant_note !== undefined && body.status === undefined) setNoteSaved(true);
    } catch {
      setFailure(t.actionFailed);
    } finally {
      inFlight.current = false;
      setPendingAction(null);
    }
  };

  const savedNote = row.merchant_note ?? '';
  const noteDirty = note.trim() !== savedNote;
  const decide = (nextStatus: 'confirmed' | 'declined') => {
    const body: { status: ReservationStatus; merchant_note?: string | null } = { status: nextStatus };
    if (noteDirty) {
      body.merchant_note = note.trim() || null;
    }
    void patch(body);
  };

  const handlePrint = () => {
    setFailure(null);
    const opened = printReservations({
      items: [{ row, whenLabel }],
      restaurantName,
      lang,
      timeZone,
    });
    if (!opened) {
      setFailure(t.printPopupBlocked);
    }
  };

  const createdMeta = fillTemplate(t.createdAt, {
    time: formatCollectedPaymentTime(lang, row.created_at, timeZone),
  });

  return (
    <article
      className={`overflow-hidden rounded-xl border border-l-[3px] bg-brand-card transition-colors ${
        RESERVATION_STATUS_STYLE[row.status].accent
      } ${selected ? 'border-brand-gold ring-1 ring-brand-gold/35' : 'border-brand-border'}`}
      data-testid="reservation-card"
      data-status={row.status}
    >
      <div className="flex flex-col gap-4 p-4 sm:flex-row sm:gap-5">
        {/* Left time & party anchor rail */}
        <div className="flex shrink-0 items-center gap-3 sm:w-36 sm:flex-col sm:items-start sm:gap-1 sm:border-r sm:border-brand-border/60 sm:pr-4">
          <input
            type="checkbox"
            checked={selected}
            onChange={onToggleSelect}
            aria-label={fillTemplate(t.selectReservation, { when: whenLabel })}
            className="h-4 w-4 shrink-0 cursor-pointer rounded border-brand-border text-brand-gold focus:ring-brand-gold/40 sm:mb-1.5"
          />
          <div className="flex items-baseline gap-2.5 sm:flex-col sm:items-start sm:gap-0.5">
            <span className="text-2xl font-semibold leading-none tracking-tight text-brand-text tabular-nums">
              {row.slot_time}
            </span>
            <span className="text-sm font-medium text-brand-text">
              {fillTemplate(t.partySize, { count: row.party_size })}
            </span>
            <span className="whitespace-nowrap text-xs text-brand-text-muted">{dateLabel}</span>
          </div>
        </div>

        {/* Right guest details & actions */}
        <div className="min-w-0 flex-1 space-y-3">
          {/* Row 1: Guest identity + badges */}
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="break-words text-base font-semibold leading-snug text-brand-text">
                  {scrubbed ? (
                    <span className="text-sm font-normal text-brand-text-muted">{t.scrubbed}</span>
                  ) : (
                    row.guest_name
                  )}
                </p>
                {row.source ? (
                  <span className="rounded bg-brand-bg px-1.5 py-0.5 text-[11px] font-medium text-brand-text-muted">
                    {row.source}
                  </span>
                ) : null}
              </div>

              {/* Row 2: Quiet contact & submitted metadata */}
              <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-brand-text-muted">
                {row.guest_phone ? (
                  <a
                    href={`tel:${row.guest_phone}`}
                    className="tabular-nums text-brand-text/80 hover:text-brand-text hover:underline"
                  >
                    {row.guest_phone}
                  </a>
                ) : null}
                {row.guest_email ? <span className="break-all">{row.guest_email}</span> : null}
                <span className="tabular-nums">{createdMeta}</span>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
              {row.status === 'confirmed' ? (
                row.assigned_tables.length > 0 ? (
                  <span className="inline-flex items-center rounded-full border border-emerald-300/80 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                    {t.assignedTablesLabel} {row.assigned_tables.map((tb) => tb.displayName).join(' + ')}
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                    {t.unassignedBadge}
                  </span>
                )
              ) : null}
              {row.email_status === 'sent' ? (
                <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                  ✉ {t.emailSent}
                </span>
              ) : row.email_status === 'failed' ? (
                <span className="inline-flex items-center rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700">
                  ⚠ {t.emailFailed}
                </span>
              ) : null}
              <span
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${RESERVATION_STATUS_STYLE[row.status].badge}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${RESERVATION_STATUS_STYLE[row.status].dot}`} aria-hidden="true" />
                {t.status[row.status]}
              </span>
            </div>
          </div>

          {/* Row 3: Guest note (clean accent quote strip) */}
          {row.guest_note ? (
            <p className="whitespace-pre-wrap rounded-r-lg border-l-2 border-brand-gold/60 bg-brand-bg/55 px-3 py-2 text-sm leading-relaxed text-brand-text">
              <span className="text-brand-text-muted">{t.guestNote}：</span>
              {row.guest_note}
            </p>
          ) : null}

          {/* Row 4: Full-width merchant note inline bar */}
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <Input
                aria-label={t.merchantNote}
                className="!py-1.5 !text-sm"
                maxLength={RESERVATION_MERCHANT_NOTE_MAX}
                placeholder={t.notePlaceholder}
                value={note}
                onChange={(event) => {
                  setNote(event.target.value);
                  setNoteSaved(false);
                }}
              />
            </div>
            <Button
              type="button"
              variant={noteDirty ? 'gold' : 'ghost'}
              size="sm"
              className="shrink-0"
              disabled={busy || !noteDirty}
              loading={pendingAction === 'note'}
              onClick={() => void patch({ merchant_note: note.trim() || null })}
            >
              {t.saveNote}
            </Button>
          </div>
          {noteSaved ? (
            <p className="-mt-1.5 text-xs text-emerald-600" role="status">
              {t.noteSaved}
            </p>
          ) : null}

          {/* Row 5: Unified bottom action bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-brand-border/60 pt-3">
            {row.status === 'new' ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="gold"
                  size="sm"
                  disabled={busy}
                  loading={pendingAction === 'confirmed'}
                  onClick={() => decide('confirmed')}
                >
                  ✓ {t.confirm}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="border-red-200/80 text-red-700 hover:bg-red-50"
                  disabled={busy}
                  loading={pendingAction === 'declined'}
                  onClick={() => decide('declined')}
                >
                  ✕ {t.decline}
                </Button>
                <span className="hidden text-[11px] text-brand-text-muted md:inline">{t.senderHint}</span>
              </div>
            ) : (
              <div className="text-xs text-brand-text-muted">
                {row.handled_at && row.handled_by_name ? (
                  <>
                    <span className={`font-medium ${RESERVATION_STATUS_STYLE[row.status].text}`}>
                      {t.status[row.status]}
                    </span>{' '}
                    ·{' '}
                    {fillTemplate(t.handledBy, {
                      name: row.handled_by_name,
                      time: formatCollectedPaymentTime(lang, row.handled_at, timeZone),
                    })}
                  </>
                ) : null}
              </div>
            )}

            {/* Compact right-aligned contact & utility cluster */}
            <div className="flex flex-wrap items-center gap-1.5">
              {row.guest_phone ? (
                <>
                  <a
                    href={`tel:${row.guest_phone}`}
                    className={`${buttonClasses({ variant: 'ghost', size: 'sm' })} gap-1 px-2.5 text-brand-text-muted hover:text-brand-text`}
                  >
                    <PhoneIcon />
                    {t.call}
                  </a>
                  <a
                    href={reservationWhatsAppUrl(row.guest_phone, whatsAppText(row, restaurantName))}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`${buttonClasses({ variant: 'ghost', size: 'sm' })} gap-1 px-2.5 text-[#128c7e] hover:bg-[#eefbf3]`}
                  >
                    <WhatsAppIcon />
                    {t.whatsapp}
                  </a>
                </>
              ) : null}
              {row.status === 'new' ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="px-2.5"
                  onClick={() => onAssignTables(true)}
                >
                  {t.acceptAndAssign}
                </Button>
              ) : row.status === 'confirmed' ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="px-2.5"
                  onClick={() => onAssignTables(false)}
                >
                  {row.assigned_tables.length > 0 ? t.changeTables : t.assignTables}
                </Button>
              ) : null}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="gap-1 px-2.5 text-brand-text-muted hover:text-brand-text"
                onClick={handlePrint}
              >
                <PrinterIcon />
                {t.print}
              </Button>
              {row.status !== 'new' && row.email_status === 'failed' && row.guest_email ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  loading={pendingAction === 'resend'}
                  onClick={() => void patch({ resend_email: true })}
                >
                  {t.resendEmail}
                </Button>
              ) : null}
              {row.status !== 'new' ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="px-2.5 text-brand-text-muted hover:text-brand-text"
                  disabled={busy}
                  loading={pendingAction === 'new'}
                  onClick={() => void patch({ status: 'new' })}
                >
                  {t.reopen}
                </Button>
              ) : null}
            </div>
          </div>

          {emailFeedback && row.email_status ? (
            <p
              className={`text-xs ${row.email_status === 'failed' ? 'mesa-text-danger' : 'text-emerald-600'}`}
              role={row.email_status === 'failed' ? 'alert' : 'status'}
            >
              {row.email_status === 'sent'
                ? t.emailSent
                : t.emailErrors[row.email_error as keyof typeof t.emailErrors] ??
                  t.emailErrors.email_unavailable}
            </p>
          ) : null}
          {failure ? (
            <p className="text-xs mesa-text-danger" role="alert">
              {failure}
            </p>
          ) : null}
        </div>
      </div>
    </article>
  );
}
