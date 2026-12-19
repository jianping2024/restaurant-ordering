'use client';

import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import {
  RESERVATION_SECTION_CLASS,
  ReservationPausedView,
} from '@/components/reservations/ReservationPausedView';
import {
  ReservationDateSheet,
  ReservationLargePartyHint,
  ReservationPartySheet,
  ReservationSlotStrip,
  ReservationTimeSheet,
} from '@/components/reservations/ReservationPickers';
import { mintBrowserUuid } from '@/lib/browser-uuid';
import { formatCalendarDayWithWeekday } from '@/lib/format-dashboard-date';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getReservationMessages, type ReservationMessages } from '@/lib/i18n/reservation-messages';
import type { RestaurantBusinessHours } from '@/lib/restaurant-business-hours';
import {
  closestReservationSlot,
  composeReservationGuestPhone,
  firstBookableReservationDate,
  parseReservationSubmitBody,
  RESERVATION_DEFAULT_DIAL,
  RESERVATION_GUEST_NOTE_MAX,
  reservationDateRange,
  reservationGuestLocale,
  reservationSlotGroups,
  reservationSlots,
  type ReservationSettings,
  type ReservationSubmitField,
} from '@/lib/reservations/reservation-rules';
import { addCalendarDays } from '@/lib/zoned-time';

const DEFAULT_PARTY = 2;
const LABEL_CLASS = 'mb-1 mt-3 block text-sm text-brand-text-muted';

type Sheet = 'party' | 'date' | 'time' | null;
type Picks = { party: number; date: string; time: string | null };
type Contact = { name: string; dial: string; phone: string; email: string; note: string };
type Sent = { party: number; date: string; time: string; phone: string };

type Props = {
  slug: string;
  timeZone: string;
  hours: RestaurantBusinessHours;
  settings: ReservationSettings;
  source: string | null;
};

const ERROR_BY_API: Record<string, keyof ReservationMessages['guest']['errors']> = {
  reservation_slot_unavailable: 'slot',
  reservation_phone_limit: 'phoneLimit',
  reservation_unavailable: 'unavailable',
  rate_limited: 'rateLimited',
};

function fieldError(field: ReservationSubmitField): keyof ReservationMessages['guest']['errors'] {
  if (field === 'name') return 'name';
  if (field === 'email') return 'email';
  if (field === 'phone') return 'phone';
  if (field === 'slot' || field === 'date') return 'slot';
  return 'generic';
}

/** Nearest day with a bookable time, its slot closest to 19:30, 2 guests. */
function firstPicks(p: Props, now: Date): Picks | null {
  const date = firstBookableReservationDate(p.hours, p.timeZone, p.settings, now);
  if (!date) return null;
  const time = closestReservationSlot(reservationSlots(p.hours, p.timeZone, p.settings, date, now));
  return { party: DEFAULT_PARTY, date, time };
}

function PickButton({
  label,
  value,
  empty = false,
  onClick,
}: {
  label: string;
  value: string;
  empty?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex min-h-14 min-w-0 flex-col gap-0.5 rounded-xl border px-3 py-2 text-left ${
        empty ? 'border-brand-gold bg-brand-gold/10' : 'border-brand-border bg-brand-bg'
      }`}
    >
      <span className="text-xs text-brand-text-muted">{label}</span>
      <span className="flex items-center justify-between gap-1 text-base font-semibold text-brand-text">
        <span className="truncate">{value}</span>
        <span aria-hidden className="text-xs text-brand-text-muted">
          ▾
        </span>
      </span>
    </button>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-brand-text-muted">{label}</span>
      <span className="font-semibold tabular-nums text-brand-text">{children}</span>
    </div>
  );
}

/**
 * Guest booking form, client-only (dates/times come from the guest's clock in the store zone):
 * party / date / time on one row, slot strip, contact form, sticky submit. A request, never a
 * confirmed booking. `client_request_id` is kept across retries of the same payload.
 */
export function ReservationForm(props: Props) {
  const { slug, timeZone, hours, settings, source } = props;
  const { lang } = useLanguage();
  const t = getReservationMessages(lang).guest;
  const [now, setNow] = useState(() => new Date());
  const [picks, setPicks] = useState<Picks | null>(() => firstPicks(props, now));
  const [sheet, setSheet] = useState<Sheet>(null);
  const [view, setView] = useState('');
  const [contact, setContact] = useState<Contact>({
    name: '',
    dial: RESERVATION_DEFAULT_DIAL,
    phone: '',
    email: '',
    note: '',
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<Sent | null>(null);
  const attemptRef = useRef<{ key: string; id: string } | null>(null);
  const editContact = (patch: Partial<Contact>) => {
    setContact((c) => ({ ...c, ...patch }));
    setError(null);
  };

  const range = useMemo(() => reservationDateRange(timeZone, settings, now), [timeZone, settings, now]);
  const groups = useMemo(
    () => (picks ? reservationSlotGroups(hours, timeZone, settings, picks.date, now) : []),
    [hours, timeZone, settings, picks, now],
  );

  if (!picks) return <ReservationPausedView t={t} />;

  const dayText = (ymd: string) => formatCalendarDayWithWeekday(lang, ymd);
  const pickLabel = (ymd: string) =>
    ymd === range.first ? t.today : ymd === addCalendarDays(range.first, 1) ? t.tomorrow : dayText(ymd);
  const partyText = fillTemplate(t.partyValue, { count: picks.party });
  const isOpenDay = (ymd: string) => reservationSlots(hours, timeZone, settings, ymd, now).length > 0;

  const pickDate = (date: string) => {
    const daySlots = reservationSlots(hours, timeZone, settings, date, now);
    setPicks(
      (p) =>
        p && {
          ...p,
          date,
          time: p.time && daySlots.includes(p.time) ? p.time : closestReservationSlot(daySlots),
        },
    );
    setSheet(null);
  };

  if (sent) {
    return (
      <section className={`${RESERVATION_SECTION_CLASS} py-7 text-center`} data-testid="reservation-done">
        <div
          aria-hidden
          className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-600 text-2xl text-white"
        >
          ✓
        </div>
        <h2 className="mt-3 text-lg font-semibold text-brand-text">{t.doneTitle}</h2>
        <p className="mt-1 text-sm leading-relaxed text-brand-text-muted">{t.doneBody}</p>
        <div className="mt-4 space-y-1.5 border-t border-brand-border pt-3 text-left text-sm">
          <Fact label={t.doneParty}>{fillTemplate(t.partyValue, { count: sent.party })}</Fact>
          <Fact label={t.doneTime}>{`${dayText(sent.date)} ${sent.time}`}</Fact>
          <Fact label={t.donePhone}>{sent.phone}</Fact>
        </div>
        <Button
          type="button"
          variant="outline"
          className="mt-4 w-full"
          onClick={() => {
            setSent(null);
            setContact((c) => ({ ...c, note: '' }));
          }}
        >
          {t.again}
        </Button>
      </section>
    );
  }

  const submit = async () => {
    if (!picks.time) return;
    const payload = {
      date: picks.date,
      slot_time: picks.time,
      party_size: picks.party,
      guest_name: contact.name,
      guest_phone: composeReservationGuestPhone(contact.dial, contact.phone),
      guest_email: contact.email,
      guest_note: contact.note,
      locale: reservationGuestLocale(lang),
      source,
    };
    const key = JSON.stringify(payload);
    if (attemptRef.current?.key !== key) attemptRef.current = { key, id: mintBrowserUuid() };
    const body = { ...payload, client_request_id: attemptRef.current.id };
    const parsed = parseReservationSubmitBody(body);
    if (!parsed.ok) {
      setError(t.errors[fieldError(parsed.field)]);
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/restaurants/${encodeURIComponent(slug)}/customer/reservations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; field?: string };
      if (res.ok && json.ok) {
        attemptRef.current = null;
        setSent({
          party: picks.party,
          date: picks.date,
          time: picks.time,
          phone: parsed.input.guestPhone,
        });
        return;
      }
      const code = json.error ?? '';
      if (code === 'invalid_reservation' && typeof json.field === 'string') {
        setError(t.errors[fieldError(json.field as ReservationSubmitField)]);
      } else {
        setError(t.errors[ERROR_BY_API[code] ?? 'generic']);
      }
      if (code === 'reservation_slot_unavailable') {
        const at = new Date();
        setNow(at);
        setPicks(
          (p) =>
            p && {
              ...p,
              time: closestReservationSlot(reservationSlots(hours, timeZone, settings, p.date, at)),
            },
        );
      }
    } catch {
      setError(t.errors.generic);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <section className={RESERVATION_SECTION_CLASS}>
        <h2 className="mb-2.5 text-base font-semibold text-brand-text">{t.title}</h2>
        <div className="grid grid-cols-[1fr_1.4fr_1fr] gap-2">
          <PickButton label={t.party} value={partyText} onClick={() => setSheet('party')} />
          <PickButton
            label={t.date}
            value={pickLabel(picks.date)}
            onClick={() => {
              setView(`${picks.date.slice(0, 7)}-01`);
              setSheet('date');
            }}
          />
          <PickButton
            label={t.time}
            value={picks.time ?? t.pickTime}
            empty={!picks.time}
            onClick={() => setSheet('time')}
          />
        </div>
        {picks.party >= settings.largePartyHintSize ? <ReservationLargePartyHint t={t} /> : null}
        <ReservationSlotStrip
          groups={groups}
          selected={picks.time}
          onPick={(time) => setPicks({ ...picks, time })}
        />
        <p className="mt-1.5 text-xs text-brand-text-muted">{t.timeNote}</p>
      </section>

      <section className={RESERVATION_SECTION_CLASS}>
        <h2 className="text-base font-semibold text-brand-text">{t.contactTitle}</h2>
        <label className={LABEL_CLASS} htmlFor="reservation-name">
          {t.name} <span className="mesa-text-danger">*</span>
        </label>
        <Input
          id="reservation-name"
          autoComplete="name"
          placeholder={t.namePlaceholder}
          value={contact.name}
          onChange={(event) => editContact({ name: event.target.value })}
        />
        <label className={LABEL_CLASS} htmlFor="reservation-phone">
          {t.phone} <span className="mesa-text-danger">*</span>
        </label>
        <div className="flex gap-2">
          <div className="relative w-24 shrink-0">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-brand-text-muted">
              +
            </span>
            <Input
              aria-label={t.dialCode}
              inputMode="numeric"
              autoComplete="tel-country-code"
              className="pl-6"
              value={contact.dial}
              onChange={(event) =>
                editContact({ dial: event.target.value.replace(/\D/g, '').slice(0, 4) })
              }
            />
          </div>
          <Input
            id="reservation-phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            className="min-w-0 flex-1"
            placeholder={t.phonePlaceholder}
            value={contact.phone}
            onChange={(event) => editContact({ phone: event.target.value })}
          />
        </div>
        <p className="mt-1.5 text-xs text-brand-text-muted">{t.phoneHint}</p>
        <label className={LABEL_CLASS} htmlFor="reservation-email">
          {t.email} <span className="mesa-text-danger">*</span>
        </label>
        <Input
          id="reservation-email"
          type="email"
          required
          autoComplete="email"
          placeholder="you@example.com"
          value={contact.email}
          onChange={(event) => editContact({ email: event.target.value })}
        />
        <label className={LABEL_CLASS} htmlFor="reservation-note">
          {t.note}
        </label>
        <textarea
          id="reservation-note"
          rows={3}
          maxLength={RESERVATION_GUEST_NOTE_MAX}
          className="w-full rounded-lg border border-brand-border bg-brand-bg px-3 py-2.5 text-base text-brand-text placeholder:text-brand-text-muted/70 focus:border-brand-gold focus:outline-none"
          placeholder={t.notePlaceholder}
          value={contact.note}
          onChange={(event) => editContact({ note: event.target.value })}
        />
        <p className="mt-3 text-xs leading-relaxed text-brand-text-muted">{t.privacy}</p>
      </section>

      <div className="sticky bottom-0 z-10 mt-3.5 border-t border-brand-border bg-brand-bg px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2.5">
        <p className="mb-2 text-center text-sm text-brand-text-muted" data-testid="reservation-summary">
          {picks.time
            ? fillTemplate(t.summary, { party: partyText, date: dayText(picks.date), time: picks.time })
            : t.summaryEmpty}
        </p>
        {error ? (
          <p role="alert" className="mb-2 text-center text-sm mesa-text-danger">
            {error}
          </p>
        ) : null}
        <Button
          type="button"
          size="lg"
          className="w-full"
          disabled={!picks.time || busy}
          loading={busy}
          onClick={() => void submit()}
        >
          {busy ? t.submitting : t.submit}
        </Button>
      </div>

      <ReservationPartySheet
        open={sheet === 'party'}
        onClose={() => setSheet(null)}
        party={picks.party}
        onParty={(party) => setPicks({ ...picks, party })}
        largePartyHintSize={settings.largePartyHintSize}
        t={t}
      />
      <ReservationDateSheet
        open={sheet === 'date'}
        onClose={() => setSheet(null)}
        today={range.first}
        last={range.last}
        selected={picks.date}
        isOpen={isOpenDay}
        onPick={pickDate}
        view={view || `${picks.date.slice(0, 7)}-01`}
        onView={setView}
        lang={lang}
        t={t}
      />
      <ReservationTimeSheet
        open={sheet === 'time'}
        onClose={() => setSheet(null)}
        title={`${t.pickTimeTitle} · ${dayText(picks.date)}`}
        groups={groups}
        selected={picks.time}
        onPick={(time) => {
          setPicks({ ...picks, time });
          setSheet(null);
        }}
        t={t}
      />
    </>
  );
}
