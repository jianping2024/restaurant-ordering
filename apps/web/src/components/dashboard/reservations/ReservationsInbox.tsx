'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { useReservations } from '@/components/dashboard/reservations/reservations-context';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button, buttonClasses } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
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

type StaffMessages = ReservationMessages['staff'];

type Props = {
  restaurantName: string;
  restaurantSlug: string;
  hasLogo: boolean;
};

type FilterTab = 'all' | ReservationStatus;

const STATUS_BADGE_CLASS: Record<ReservationStatus, string> = {
  new: 'mesa-badge-warning',
  confirmed: 'mesa-badge-success',
  declined: 'border-brand-border/60 bg-brand-bg/40 text-brand-text-muted',
};

function PhoneIcon() {
  return (
    <svg
      className="h-4 w-4 shrink-0"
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
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M20.52 3.48A11.86 11.86 0 0 0 12.06 0C5.46 0 .1 5.36.1 11.96c0 2.11.55 4.17 1.6 5.98L0 24l6.22-1.63a11.93 11.93 0 0 0 5.84 1.49h.01c6.6 0 11.96-5.36 11.96-11.96 0-3.2-1.25-6.2-3.51-8.42zM12.07 21.8h-.01a9.9 9.9 0 0 1-5.04-1.38l-.36-.21-3.69.97.99-3.6-.23-.37a9.86 9.86 0 0 1-1.51-5.25c0-5.46 4.44-9.9 9.9-9.9 2.64 0 5.13 1.03 7 2.9a9.83 9.83 0 0 1 2.9 7c0 5.46-4.45 9.84-9.95 9.84zm5.43-7.42c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.95 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.48 0 1.46 1.07 2.88 1.22 3.08.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.7.25-1.3.17-1.42-.07-.12-.27-.2-.57-.35z" />
    </svg>
  );
}

function PrinterIcon() {
  return (
    <svg
      className="h-4 w-4 shrink-0"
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
 * 「预订」 page: centered inbox with online switch, status filter tabs, `new` requests pinned
 * (newest first), then the rest grouped by date.
 */
export function ReservationsInbox({ restaurantName, restaurantSlug, hasLogo }: Props) {
  const { timeZone } = useDashboardStore();
  const { status, today, reservations, onlinePaused, soundEnabled, setSoundEnabled, reload } =
    useReservations();
  const { lang } = useLanguage();
  const t = getReservationMessages(lang).staff;
  const [filter, setFilter] = useState<FilterTab>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [printError, setPrintError] = useState<string | null>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);

  const counts = useMemo(() => {
    let newCount = 0;
    let confirmedCount = 0;
    let declinedCount = 0;
    for (const row of reservations) {
      if (row.status === 'new') newCount += 1;
      else if (row.status === 'confirmed') confirmedCount += 1;
      else if (row.status === 'declined') declinedCount += 1;
    }
    return { all: reservations.length, new: newCount, confirmed: confirmedCount, declined: declinedCount };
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
      if (filter !== 'all' && row.status !== filter) continue;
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
      whenLabel={whenLabelFor(row)}
      restaurantName={restaurantName}
      lang={lang}
      t={t}
      selected={selectedIds.has(row.id)}
      onToggleSelect={() => toggleSelect(row.id)}
    />
  );

  const filterTabs: { id: FilterTab; label: string; count: number }[] = [
    { id: 'all', label: t.filterAll, count: counts.all },
    { id: 'new', label: t.filterNew, count: counts.new },
    { id: 'confirmed', label: t.filterConfirmed, count: counts.confirmed },
    { id: 'declined', label: t.filterDeclined, count: counts.declined },
  ];

  return (
    <div className="mx-auto w-full max-w-3xl overflow-x-hidden">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl text-brand-gold">{t.title}</h1>
          <p className="mt-1 text-sm text-brand-text-muted">{t.subtitle}</p>
        </div>
        <div className="flex items-center gap-3 pt-1">
          <label className="flex cursor-pointer select-none items-center gap-2 text-sm text-brand-text-muted">
            <input
              type="checkbox"
              checked={soundEnabled}
              onChange={(e) => setSoundEnabled(e.target.checked)}
              className="rounded border-brand-border text-brand-gold focus:ring-brand-gold/40"
            />
            {t.soundLabel}
          </label>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              unlockReservationAlertSound();
              playReservationAlertSound();
            }}
          >
            {t.soundTest}
          </Button>
        </div>
      </div>

      <OnlineSwitch paused={onlinePaused} t={t} />

      {!hasLogo ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-border/80 bg-brand-card px-4 py-2.5 text-xs text-brand-text-muted">
          <span>{t.missingLogoHint}</span>
          <Link
            href={`/dashboard/r/${restaurantSlug}/settings`}
            className="font-semibold text-brand-gold hover:underline"
          >
            {t.uploadLogoLink}
          </Link>
        </div>
      ) : null}

      {reservations.length > 0 ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {filterTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                filter === tab.id
                  ? 'border-brand-text bg-brand-text text-brand-bg'
                  : 'border-brand-border bg-brand-card text-brand-text-muted hover:text-brand-text'
              }`}
            >
              {tab.label} ({tab.count})
            </button>
          ))}
        </div>
      ) : null}

      {visibleRows.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-border bg-brand-card px-3.5 py-2.5">
          <div className="flex items-center gap-3">
            <label className="flex cursor-pointer select-none items-center gap-2 text-sm text-brand-text">
              <input
                ref={selectAllRef}
                type="checkbox"
                checked={allVisibleSelected}
                onChange={toggleSelectAllVisible}
                className="h-4 w-4 rounded border-brand-border text-brand-gold focus:ring-brand-gold/40"
              />
              {t.selectAll}
            </label>
            {selectedRows.length > 0 ? (
              <span className="text-xs text-brand-text-muted">
                {fillTemplate(t.selectedCount, { count: selectedRows.length })}
              </span>
            ) : null}
          </div>
          {/* ui-guard-ignore: no-button-disabled-without-loading 纯前置条件：未勾选任何预订 */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            disabled={selectedRows.length === 0}
            onClick={handleBatchPrint}
          >
            <PrinterIcon />
            {fillTemplate(t.printSelected, { count: selectedRows.length })}
          </Button>
        </div>
      ) : null}
      {printError ? (
        <p className="mt-2 text-xs mesa-text-danger" role="alert">
          {printError}
        </p>
      ) : null}

      {status === 'loading' ? (
        <div className="mt-5 h-24 animate-pulse rounded-xl border border-brand-border bg-brand-card" />
      ) : status === 'failed' ? (
        <div className="mt-5 flex items-center gap-3 text-sm">
          <span className="mesa-text-danger">{t.loadFailed}</span>
          <Button type="button" variant="outline" size="sm" onClick={() => void reload()}>
            {t.retry}
          </Button>
        </div>
      ) : pinned.length === 0 && groups.length === 0 ? (
        <p className="py-12 text-center text-sm text-brand-text-muted">{t.empty}</p>
      ) : (
        <div className="mt-5 space-y-6">
          {pinned.length > 0 ? (
            <section>
              <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-brand-text">
                <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden />
                {t.newSection} · {pinned.length}
              </h2>
              <div className="space-y-3">{pinned.map(card)}</div>
            </section>
          ) : null}
          {groups.map(([date, rows]) => (
            <section key={date}>
              <h2 className="mb-2 text-sm font-semibold text-brand-text-muted">{dayLabel(date)}</h2>
              <div className="space-y-3">{rows.map(card)}</div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function OnlineSwitch({ paused, t }: { paused: boolean; t: StaffMessages }) {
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
    <div className="rounded-xl border border-brand-border bg-brand-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-brand-text">
          {t.online}：
          <span className={paused ? 'font-semibold mesa-text-danger' : 'font-semibold text-emerald-600'}>
            {paused ? t.onlinePaused : t.onlineOpen}
          </span>
        </p>
        <Button
          type="button"
          variant={paused ? 'gold' : 'outline'}
          size="sm"
          loading={busy}
          onClick={() => void toggle()}
        >
          {paused ? t.resumeOnline : t.pauseOnline}
        </Button>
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
  whenLabel,
  restaurantName,
  lang,
  t,
  selected,
  onToggleSelect,
}: {
  row: ReservationRow;
  whenLabel: string;
  restaurantName: string;
  lang: UILanguage;
  t: StaffMessages;
  selected: boolean;
  onToggleSelect: () => void;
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
        setFailure(json.error === 'reservation_email_status_save_failed'
          ? t.emailStatusSaveFailed
          : json.error === 'reservation_email_not_sendable' ? t.emailNotSendable : t.actionFailed);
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
  const decide = (nextStatus: 'confirmed' | 'declined') => {
    const trimmed = note.trim();
    const body: { status: ReservationStatus; merchant_note?: string | null } = { status: nextStatus };
    if (trimmed !== savedNote) {
      body.merchant_note = trimmed || null;
    }
    void patch(body);
  };
  const meta = [
    row.guest_email,
    fillTemplate(t.createdAt, { time: formatCollectedPaymentTime(lang, row.created_at, timeZone) }),
    row.source ? fillTemplate(t.source, { source: row.source }) : null,
  ].filter(Boolean);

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

  return (
    <article
      className={`rounded-xl border bg-brand-card p-4 transition-colors ${
        selected ? 'border-brand-gold ring-1 ring-brand-gold/40' : 'border-brand-border'
      }`}
      data-testid="reservation-card"
      data-status={row.status}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <input
            type="checkbox"
            checked={selected}
            onChange={onToggleSelect}
            aria-label={fillTemplate(t.selectReservation, { when: whenLabel })}
            className="mt-1 h-4 w-4 shrink-0 cursor-pointer rounded border-brand-border text-brand-gold focus:ring-brand-gold/40"
          />
          <div className="min-w-0">
            <p className="font-semibold text-brand-text">
              {whenLabel} · {fillTemplate(t.partySize, { count: row.party_size })}
            </p>
            <p className="mt-0.5 break-words text-sm text-brand-text">
              {scrubbed ? (
                <span className="text-brand-text-muted">{t.scrubbed}</span>
              ) : (
                <>
                  {row.guest_name}
                  <span className="text-brand-text-muted"> · {row.guest_phone}</span>
                </>
              )}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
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
            className={`inline-flex shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium ${STATUS_BADGE_CLASS[row.status]}`}
          >
            {t.status[row.status]}
          </span>
        </div>
      </div>

      {row.guest_note ? (
        <p className="mt-2 whitespace-pre-wrap rounded-lg bg-brand-bg/60 px-3 py-2 text-sm text-brand-text">
          <span className="text-brand-text-muted">{t.guestNote}：</span>
          {row.guest_note}
        </p>
      ) : null}
      <p className="mt-1.5 break-words text-xs text-brand-text-muted">{meta.join(' · ')}</p>

      {row.guest_phone ? (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <a
            href={`tel:${row.guest_phone}`}
            className={`${buttonClasses({ variant: 'outline', size: 'sm' })} gap-1.5 bg-brand-bg/60`}
          >
            <PhoneIcon />
            {t.call}
          </a>
          <a
            href={reservationWhatsAppUrl(row.guest_phone, whatsAppText(row, restaurantName))}
            target="_blank"
            rel="noopener noreferrer"
            className={`${buttonClasses({ variant: 'outline', size: 'sm' })} gap-1.5 border-[#25d366] bg-[#eefbf3] text-[#128c7e] hover:bg-[#dff7e8]`}
          >
            <WhatsAppIcon />
            {t.whatsapp}
          </a>
        </div>
      ) : null}

      <div className="mt-3 flex gap-2">
        <Input
          aria-label={t.merchantNote}
          className="flex-1"
          maxLength={RESERVATION_MERCHANT_NOTE_MAX}
          placeholder={t.notePlaceholder}
          value={note}
          onChange={(event) => {
            setNote(event.target.value);
            setNoteSaved(false);
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy || note.trim() === savedNote}
          loading={pendingAction === 'note'}
          onClick={() => void patch({ merchant_note: note.trim() || null })}
        >
          {t.saveNote}
        </Button>
      </div>
      {noteSaved ? (
        <p className="mt-1 text-xs text-emerald-600" role="status">
          {t.noteSaved}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-brand-border pt-3">
        {row.status === 'new' ? (
          <>
            <div className="flex flex-wrap gap-2">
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
                className="border-red-200 text-red-700 hover:bg-red-50"
                disabled={busy}
                loading={pendingAction === 'declined'}
                  onClick={() => decide('declined')}
              >
                ✕ {t.decline}
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={handlePrint}
              >
                <PrinterIcon />
                {t.print}
              </Button>
              <span className="text-xs text-brand-text-muted">{t.senderHint}</span>
            </div>
          </>
        ) : (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            {row.handled_at && row.handled_by_name ? (
              <span className="text-xs text-brand-text-muted">
                {t.status[row.status]} ·{' '}
                {fillTemplate(t.handledBy, {
                  name: row.handled_by_name,
                  time: formatCollectedPaymentTime(lang, row.handled_at, timeZone),
                })}
              </span>
            ) : (
              <span />
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={handlePrint}
              >
                <PrinterIcon />
                {t.print}
              </Button>
              {row.email_status === 'failed' && row.guest_email ? (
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
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                loading={pendingAction === 'new'}
                  onClick={() => void patch({ status: 'new' })}
              >
                {t.reopen}
              </Button>
            </div>
          </div>
        )}
      </div>
      {emailFeedback && row.email_status ? (
        <p className={`mt-2 text-xs ${row.email_status === 'failed' ? 'mesa-text-danger' : 'text-emerald-600'}`} role={row.email_status === 'failed' ? 'alert' : 'status'}>
          {row.email_status === 'sent' ? t.emailSent :
            t.emailErrors[row.email_error as keyof typeof t.emailErrors] ?? t.emailErrors.email_unavailable}
        </p>
      ) : null}
      {failure ? (
        <p className="mt-2 text-xs mesa-text-danger" role="alert">
          {failure}
        </p>
      ) : null}
    </article>
  );
}
