'use client';

import { useEffect, useRef, useState } from 'react';
import { ClearGuestInfoButton } from '@/components/dashboard/customers/GuestInfoButtons';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { useReservations } from '@/components/dashboard/reservations/reservations-context';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button, buttonClasses } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { isReservationGuestInfoClearable } from '@/lib/customers/customer-rules';
import { formatCollectedPaymentTime } from '@/lib/format-dashboard-date';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getReservationMessages } from '@/lib/i18n/reservation-messages';
import { printReservation } from '@/lib/reservations/print-reservation';
import {
  buildReservationWhatsAppText,
  RESERVATION_STATUS_STYLE,
} from '@/lib/reservations/reservation-inbox';
import {
  RESERVATION_MERCHANT_NOTE_MAX,
  reservationWhatsAppUrl,
  type ReservationRow,
  type ReservationStatus,
} from '@/lib/reservations/reservation-rules';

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

export function ReservationPrinterIcon() {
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

type Props = {
  row: ReservationRow;
  dateLabel: string;
  whenLabel: string;
  restaurantName: string;
  onAssignTables: (acceptFirst: boolean) => void;
};

export function ReservationInboxCard({
  row,
  dateLabel,
  whenLabel,
  restaurantName,
  onAssignTables,
}: Props) {
  const { api, timeZone } = useDashboardStore();
  const { applyReservation, reload, today } = useReservations();
  const { lang } = useLanguage();
  const t = getReservationMessages(lang).staff;
  const [note, setNote] = useState(row.merchant_note ?? '');
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const inFlight = useRef(false);
  const busy = pendingAction !== null;
  const [failure, setFailure] = useState<string | null>(null);
  const [emailFeedback, setEmailFeedback] = useState(false);
  const [noteSaved, setNoteSaved] = useState(false);
  const scrubbed = row.guest_name === null;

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
      const json = (await res.json().catch(() => ({}))) as {
        reservation?: ReservationRow;
        error?: string;
      };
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
      setEmailFeedback(
        body.resend_email === true || body.status === 'confirmed' || body.status === 'declined',
      );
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
    const body: { status: ReservationStatus; merchant_note?: string | null } = {
      status: nextStatus,
    };
    if (noteDirty) {
      body.merchant_note = note.trim() || null;
    }
    void patch(body);
  };

  const handlePrint = () => {
    setFailure(null);
    const opened = printReservation({
      item: { row, whenLabel },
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
      className={`overflow-hidden rounded-xl border border-brand-border border-l-[3px] bg-brand-card transition-colors ${
        RESERVATION_STATUS_STYLE[row.status].accent
      }`}
      data-testid="reservation-card"
      data-status={row.status}
    >
      <div className="flex flex-col gap-4 p-4 sm:flex-row sm:gap-5">
        {/* Left time & party anchor rail */}
        <div className="flex shrink-0 items-center gap-3 sm:w-36 sm:flex-col sm:items-start sm:gap-1 sm:border-r sm:border-brand-border/60 sm:pr-4">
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
                    {t.assignedTablesLabel}{' '}
                    {row.assigned_tables.map((tb) => tb.displayName).join(' + ')}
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
                <span
                  className={`h-1.5 w-1.5 rounded-full ${RESERVATION_STATUS_STYLE[row.status].dot}`}
                  aria-hidden="true"
                />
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
                <span className="hidden text-[11px] text-brand-text-muted md:inline">
                  {t.senderHint}
                </span>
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
                    href={reservationWhatsAppUrl(
                      row.guest_phone,
                      buildReservationWhatsAppText(row, restaurantName),
                    )}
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
                <ReservationPrinterIcon />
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
              {today && isReservationGuestInfoClearable(row, today) ? (
                <ClearGuestInfoButton kind="reservation" id={row.id} onCleared={reload} />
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
