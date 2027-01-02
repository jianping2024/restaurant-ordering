'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { CreateReservationModal } from '@/components/dashboard/reservations/CreateReservationModal';
import {
  ReservationInboxCard,
  ReservationPrinterIcon,
} from '@/components/dashboard/reservations/ReservationInboxCard';
import { ReservationsHistoryView } from '@/components/dashboard/reservations/ReservationsHistoryView';
import { ReservationsOnlineBar } from '@/components/dashboard/reservations/ReservationsOnlineBar';
import { ReservationTablePicker } from '@/components/dashboard/reservations/ReservationTablePicker';
import { ReservationsTimelineView } from '@/components/dashboard/reservations/ReservationsTimelineView';
import { useReservations } from '@/components/dashboard/reservations/reservations-context';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getReservationMessages } from '@/lib/i18n/reservation-messages';
import {
  getPrintableDayReservations,
  printReservationDayList,
} from '@/lib/reservations/print-reservation';
import {
  computeReservationFilterCounts,
  formatReservationDayLabel,
  RESERVATION_STATUS_STYLE,
  selectInboxReservations,
  type ReservationFilterTab,
} from '@/lib/reservations/reservation-inbox';
import { STAFF_INBOX_COLUMN_CLASS } from '@/lib/staff-shell-layout';
import { dashboardStickyToolbarShellClass } from '@/lib/waiter-staff-sticky-chrome';

type Props = {
  restaurantName: string;
  restaurantSlug: string;
  hasLogo: boolean;
};

type ViewMode = 'inbox' | 'timeline' | 'history';

/**
 * 「预订」 page host: view-mode switcher, status/date toolbar, and reservation modals.
 */
export function ReservationsInbox({ restaurantName, restaurantSlug, hasLogo }: Props) {
  const { timeZone } = useDashboardStore();
  const { status, today, reservations, reload } = useReservations();
  const { lang } = useLanguage();
  const t = getReservationMessages(lang).staff;
  const [filter, setFilter] = useState<ReservationFilterTab>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('inbox');
  const [dateOverride, setDateOverride] = useState<string | null>(null);
  const activeDate = dateOverride ?? today ?? new Date().toISOString().slice(0, 10);
  const [createOpen, setCreateOpen] = useState(false);
  const [createToast, setCreateToast] = useState<string | null>(null);
  const [pickerState, setPickerState] = useState<{
    reservationId: string;
    acceptFirst: boolean;
  } | null>(null);
  const [printError, setPrintError] = useState<string | null>(null);

  const pickerReservation = useMemo(
    () =>
      pickerState
        ? reservations.find((row) => row.id === pickerState.reservationId) ?? null
        : null,
    [pickerState, reservations],
  );

  const counts = useMemo(() => computeReservationFilterCounts(reservations), [reservations]);
  const visibleRows = useMemo(
    () => selectInboxReservations(reservations, filter),
    [reservations, filter],
  );
  const dayPrintableCount = useMemo(
    () => getPrintableDayReservations(reservations, activeDate).length,
    [reservations, activeDate],
  );

  const dayLabel = (ymd: string) =>
    formatReservationDayLabel({
      ymd,
      today,
      lang,
      todayLabel: t.today,
      tomorrowLabel: t.tomorrow,
    });

  const handlePrintDay = (targetDate: string) => {
    setPrintError(null);
    const opened = printReservationDayList({
      date: targetDate,
      dateLabel: dayLabel(targetDate),
      reservations,
      restaurantName,
      lang,
      timeZone,
    });
    if (!opened) {
      setPrintError(t.printPopupBlocked);
    }
  };

  const viewTabLabels: Record<ViewMode, string> = {
    inbox: t.tabInbox,
    timeline: t.tabTimeline,
    history: t.tabHistory,
  };

  const filterTabs: { id: ReservationFilterTab; label: string; count: number; dotClass?: string }[] = [
    { id: 'all', label: t.filterAll, count: counts.all },
    {
      id: 'unassigned',
      label: t.filterUnassigned,
      count: counts.unassigned,
      dotClass: counts.unassigned > 0 ? RESERVATION_STATUS_STYLE.new.dot : undefined,
    },
    { id: 'new', label: t.filterNew, count: counts.new, dotClass: RESERVATION_STATUS_STYLE.new.dot },
    {
      id: 'confirmed',
      label: t.filterConfirmed,
      count: counts.confirmed,
      dotClass: RESERVATION_STATUS_STYLE.confirmed.dot,
    },
    {
      id: 'declined',
      label: t.filterDeclined,
      count: counts.declined,
      dotClass: RESERVATION_STATUS_STYLE.declined.dot,
    },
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

      <ReservationsOnlineBar
        onCreateNew={() => {
          setCreateToast(null);
          setCreateOpen(true);
        }}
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
        {(['inbox', 'timeline', 'history'] as const).map((mode) => (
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
            <span>{viewTabLabels[mode]}</span>
            {mode === 'timeline' && counts.unassigned > 0 ? (
              <span className="inline-flex min-w-[18px] items-center justify-center rounded-full bg-amber-500 px-1.5 py-px text-[11px] font-bold leading-tight tabular-nums text-white">
                {counts.unassigned}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      {viewMode === 'history' ? (
        <ReservationsHistoryView />
      ) : viewMode === 'timeline' ? (
        <div className="mt-4">
          <ReservationsTimelineView
            activeDate={activeDate}
            onChangeDate={(nextDate) => {
              setPrintError(null);
              setDateOverride(nextDate);
            }}
            onPrintDay={() => handlePrintDay(activeDate)}
            printDayCount={dayPrintableCount}
            onSelectReservation={(row) =>
              setPickerState({ reservationId: row.id, acceptFirst: false })
            }
          />
          {printError ? (
            <p className="mt-2 text-xs mesa-text-danger" role="alert">
              {printError}
            </p>
          ) : null}
        </div>
      ) : (
        <>
          {reservations.length > 0 ? (
            <div
              className={`${dashboardStickyToolbarShellClass} mt-4 flex flex-wrap items-center justify-between gap-3 border-b-brand-border`}
            >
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
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${tab.dotClass}`}
                        aria-hidden
                      />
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

              <div className="flex shrink-0 items-center gap-2">
                <input
                  type="date"
                  aria-label={t.printDayDateAria}
                  value={activeDate}
                  onChange={(event) => {
                    setPrintError(null);
                    if (event.target.value) setDateOverride(event.target.value);
                  }}
                  className="h-8 rounded-lg border border-brand-border bg-brand-card px-2.5 text-xs font-medium tabular-nums text-brand-text focus:border-brand-gold focus:outline-none focus:ring-1 focus:ring-brand-gold/40"
                />
                {/* ui-guard-ignore: no-button-disabled-without-loading 纯前置条件：所选日期无有效预订 */}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1.5 tabular-nums"
                  disabled={dayPrintableCount === 0}
                  onClick={() => handlePrintDay(activeDate)}
                >
                  <ReservationPrinterIcon />
                  {fillTemplate(t.printDay, { count: dayPrintableCount })}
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
            <div className="mt-4 space-y-3">
              {visibleRows.map((row) => {
                const dateLabel = dayLabel(row.reservation_date);
                return (
                  <ReservationInboxCard
                    key={row.id}
                    row={row}
                    dateLabel={dateLabel}
                    whenLabel={`${dateLabel} ${row.slot_time}`}
                    restaurantName={restaurantName}
                    onAssignTables={(acceptFirst) =>
                      setPickerState({ reservationId: row.id, acceptFirst })
                    }
                  />
                );
              })}
            </div>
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
          defaultDate={viewMode === 'timeline' ? activeDate : (today ?? activeDate)}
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
