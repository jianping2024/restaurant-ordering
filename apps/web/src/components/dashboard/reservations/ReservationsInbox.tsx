'use client';

import { useEffect, useMemo, useState } from 'react';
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
  /** `dashboard.reservations.manage` — status + merchant note. */
  canManage: boolean;
  /** `dashboard.reservations.online.manage` — pause / resume the guest link. */
  canToggleOnline: boolean;
};

const STATUS_BADGE_CLASS: Record<ReservationStatus, string> = {
  new: 'mesa-badge-warning',
  confirmed: 'mesa-badge-success',
  declined: 'border-brand-border/60 bg-brand-bg/40 text-brand-text-muted',
};

/**
 * 「预订」 page: online switch on top, then `new` requests pinned (newest first), then the rest
 * grouped by date. Reads the layout's sole reservation read model; writes go through the staff
 * APIs and are applied locally right away (Realtime brings everyone else up to date).
 */
export function ReservationsInbox({ restaurantName, canManage, canToggleOnline }: Props) {
  const { status, today, reservations, onlinePaused, soundEnabled, setSoundEnabled, reload } =
    useReservations();
  const { lang } = useLanguage();
  const t = getReservationMessages(lang).staff;

  const { pinned, groups } = useMemo(() => {
    const pinnedRows = reservations
      .filter((row) => row.status === 'new')
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const byDate = new Map<string, ReservationRow[]>();
    for (const row of reservations) {
      if (row.status === 'new') continue;
      byDate.set(row.reservation_date, [...(byDate.get(row.reservation_date) ?? []), row]);
    }
    return { pinned: pinnedRows, groups: Array.from(byDate.entries()) };
  }, [reservations]);

  const dayLabel = (ymd: string) => {
    const day = formatCalendarDayWithWeekday(lang, ymd);
    if (today && ymd === today) return `${t.today} · ${day}`;
    if (today && ymd === addCalendarDays(today, 1)) return `${t.tomorrow} · ${day}`;
    return day;
  };

  const card = (row: ReservationRow) => (
    <ReservationCard
      key={row.id}
      row={row}
      whenLabel={`${dayLabel(row.reservation_date)} ${row.slot_time}`}
      restaurantName={restaurantName}
      canManage={canManage}
      lang={lang}
      t={t}
    />
  );

  return (
    <div className="w-full max-w-3xl overflow-x-hidden">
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

      <OnlineSwitch paused={onlinePaused} canToggle={canToggleOnline} t={t} />

      {status === 'loading' ? (
        <div className="mt-5 h-24 animate-pulse rounded-xl border border-brand-border bg-brand-card" />
      ) : status === 'failed' ? (
        <div className="mt-5 flex items-center gap-3 text-sm">
          <span className="mesa-text-danger">{t.loadFailed}</span>
          <Button type="button" variant="outline" size="sm" onClick={() => void reload()}>
            {t.retry}
          </Button>
        </div>
      ) : reservations.length === 0 ? (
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

function OnlineSwitch({
  paused,
  canToggle,
  t,
}: {
  paused: boolean;
  canToggle: boolean;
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
    <div className="rounded-xl border border-brand-border bg-brand-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-brand-text">
          {t.online}：
          <span className={paused ? 'font-semibold mesa-text-danger' : 'font-semibold text-emerald-600'}>
            {paused ? t.onlinePaused : t.onlineOpen}
          </span>
        </p>
        {canToggle ? (
          <Button
            type="button"
            variant={paused ? 'gold' : 'outline'}
            size="sm"
            loading={busy}
            onClick={() => void toggle()}
          >
            {paused ? t.resumeOnline : t.pauseOnline}
          </Button>
        ) : null}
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
  canManage,
  lang,
  t,
}: {
  row: ReservationRow;
  whenLabel: string;
  restaurantName: string;
  canManage: boolean;
  lang: UILanguage;
  t: StaffMessages;
}) {
  const { api, timeZone } = useDashboardStore();
  const { applyReservation } = useReservations();
  const [note, setNote] = useState(row.merchant_note ?? '');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [noteSaved, setNoteSaved] = useState(false);
  const scrubbed = row.guest_phone === null;

  useEffect(() => {
    setNote(row.merchant_note ?? '');
  }, [row.merchant_note]);

  const patch = async (body: { status?: ReservationStatus; merchant_note?: string | null }) => {
    setBusy(true);
    setFailed(false);
    setNoteSaved(false);
    try {
      const res = await fetch(api(`/reservations/${row.id}`), {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => ({}))) as { reservation?: ReservationRow };
      if (!res.ok || !json.reservation) {
        setFailed(true);
        return;
      }
      applyReservation(json.reservation);
      setNote(json.reservation.merchant_note ?? '');
      if (body.merchant_note !== undefined) setNoteSaved(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const savedNote = row.merchant_note ?? '';
  const meta = [
    row.guest_email,
    fillTemplate(t.createdAt, { time: formatCollectedPaymentTime(lang, row.created_at, timeZone) }),
    row.source ? fillTemplate(t.source, { source: row.source }) : null,
  ].filter(Boolean);

  return (
    <article
      className="rounded-xl border border-brand-border bg-brand-card p-4"
      data-testid="reservation-card"
      data-status={row.status}
    >
      <div className="flex items-start justify-between gap-3">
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
        <span
          className={`inline-flex shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium ${STATUS_BADGE_CLASS[row.status]}`}
        >
          {t.status[row.status]}
        </span>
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
            className={buttonClasses({ variant: 'outline', size: 'sm' })}
          >
            {t.call}
          </a>
          <a
            href={reservationWhatsAppUrl(row.guest_phone, whatsAppText(row, restaurantName))}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClasses({ variant: 'outline', size: 'sm' })}
          >
            {t.whatsapp}
          </a>
        </div>
      ) : null}

      {canManage ? (
        <>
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
          <div className="mt-3 flex flex-wrap gap-2">
            {row.status === 'new' ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={() => void patch({ status: 'confirmed' })}
                >
                  {t.confirm}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => void patch({ status: 'declined' })}
                >
                  {t.decline}
                </Button>
              </>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => void patch({ status: 'new' })}
              >
                {t.reopen}
              </Button>
            )}
          </div>
        </>
      ) : row.merchant_note ? (
        <p className="mt-2 text-sm text-brand-text">
          <span className="text-brand-text-muted">{t.merchantNote}：</span>
          {row.merchant_note}
        </p>
      ) : null}

      {row.handled_at && row.handled_by_name ? (
        <p className="mt-2 text-xs text-brand-text-muted">
          {t.status[row.status]} ·{' '}
          {fillTemplate(t.handledBy, {
            name: row.handled_by_name,
            time: formatCollectedPaymentTime(lang, row.handled_at, timeZone),
          })}
        </p>
      ) : null}
      {failed ? (
        <p className="mt-2 text-xs mesa-text-danger" role="alert">
          {t.actionFailed}
        </p>
      ) : null}
    </article>
  );
}
