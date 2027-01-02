'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { PhoneInput } from '@/components/ui/PhoneInput';
import { GUEST_PAGE_SECTION_CLASS } from '@/components/customer/GuestStorePage';
import { MemberJoinAfterOrder } from '@/components/member/MemberJoinCard';
import { ReservationPausedView } from '@/components/reservations/ReservationPausedView';
import {
  ReservationDateSheet,
  ReservationDateStrip,
  ReservationLargePartyHint,
  ReservationPartySelector,
  ReservationPartySheet,
  ReservationTimeGrid,
} from '@/components/reservations/ReservationPickers';
import { mintBrowserUuid } from '@/lib/browser-uuid';
import { formatCalendarDayWithWeekday } from '@/lib/format-dashboard-date';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getReservationMessages, type ReservationMessages } from '@/lib/i18n/reservation-messages';
import {
  mesaSelectionChipShellClass,
  mesaSelectionChipSoftClass,
} from '@/lib/mesa-selection-chip';
import type { RestaurantBusinessHours } from '@/lib/restaurant-business-hours';
import { isValidEmail } from '@/lib/form-validation';
import { composeE164Phone, DEFAULT_PHONE_DIAL, isValidE164Phone } from '@/lib/phone-input';
import {
  closestReservationSlot,
  firstBookableReservationDate,
  parseReservationSubmitBody,
  RESERVATION_GUEST_NOTE_MAX,
  reservationDateRange,
  reservationGuestLocale,
  reservationSlotGroups,
  reservationSlots,
  type ReservationSettings,
  type ReservationSubmitField,
} from '@/lib/reservations/reservation-rules';

const DEFAULT_PARTY = 2;
const LABEL_CLASS = 'block text-[13px] font-semibold text-brand-text-muted';
const GROUP_DIVIDER_CLASS = 'mt-4 border-t border-brand-border/60 pt-4';

type Sheet = 'party' | 'date' | null;
type Picks = { party: number; date: string; time: string | null };
type Contact = { name: string; dial: string; phone: string; email: string; note: string };
type Sent = { party: number; date: string; time: string; phone: string };
type InvalidField = 'name' | 'phone' | 'email' | null;

type Props = {
  slug: string;
  memberEntry: boolean;
  timeZone: string;
  hours: RestaurantBusinessHours;
  settings: ReservationSettings;
  source: string | null;
};

type BookingRules = Pick<Props, 'timeZone' | 'hours' | 'settings'>;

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

function invalidFieldFrom(field: ReservationSubmitField): InvalidField {
  return field === 'name' || field === 'phone' || field === 'email' ? field : null;
}

/** Nearest day with a bookable time, its slot closest to 19:30, 2 guests (or the store minimum). */
function firstPicks(p: BookingRules, now: Date): Picks | null {
  const date = firstBookableReservationDate(p.hours, p.timeZone, p.settings, now);
  if (!date) return null;
  const time = closestReservationSlot(reservationSlots(p.hours, p.timeZone, p.settings, date, now));
  return { party: Math.max(DEFAULT_PARTY, p.settings.minPartySize), date, time };
}

/** Same picks while still bookable; else the closest time that day, else the first bookable day. */
function rebookablePicks(picks: Picks, p: BookingRules, now: Date): Picks | null {
  const slots = reservationSlots(p.hours, p.timeZone, p.settings, picks.date, now);
  if (picks.time && slots.includes(picks.time)) return picks;
  if (slots.length) return { ...picks, time: closestReservationSlot(slots) };
  const first = firstPicks(p, now);
  return first && { ...first, party: picks.party };
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-brand-text-muted">{label}</span>
      <span className="font-semibold tabular-nums text-brand-text">{children}</span>
    </div>
  );
}

function noteHasTag(note: string, tag: string): boolean {
  return note
    .split(/,\s*/)
    .map((part) => part.trim())
    .includes(tag);
}

function toggleNoteTag(note: string, tag: string): string {
  const parts = note
    .split(/,\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  const next = parts.includes(tag) ? parts.filter((part) => part !== tag) : [...parts, tag];
  return next.join(', ').slice(0, RESERVATION_GUEST_NOTE_MAX);
}

/**
 * Guest booking form, client-only (dates/times come from the guest's clock in the store zone):
 * inline party pills, horizontal date strip + calendar sheet, single time-slot grid, contact
 * details with quick-note tags, sticky frosted submit dock. A request, never a confirmed booking.
 * `client_request_id` is kept across retries of the same payload.
 */
export function ReservationForm(props: Props) {
  const { slug, memberEntry, timeZone, hours, settings, source } = props;
  const router = useRouter();
  const { lang } = useLanguage();
  const t = getReservationMessages(lang).guest;
  const [now, setNow] = useState(() => new Date());
  const [picks, setPicks] = useState<Picks | null>(() => firstPicks(props, now));
  /** Store minimum; a below-minimum rejection (page older than the setting) brings the current one. */
  const [minParty, setMinParty] = useState(settings.minPartySize);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [view, setView] = useState('');
  const [contact, setContact] = useState<Contact>({
    name: '',
    dial: DEFAULT_PHONE_DIAL,
    phone: '',
    email: '',
    note: '',
  });
  const [error, setError] = useState<string | null>(null);
  const [invalidField, setInvalidField] = useState<InvalidField>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<Sent | null>(null);
  const attemptRef = useRef<{ key: string; id: string } | null>(null);
  const scheduleRef = useRef<HTMLElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setPicks((p) => p && rebookablePicks(p, { timeZone, hours, settings }, now));
  }, [timeZone, hours, settings, now]);

  const editContact = (patch: Partial<Contact>, field?: InvalidField) => {
    setContact((c) => ({ ...c, ...patch }));
    setError(null);
    if (!field || invalidField === field) setInvalidField(null);
  };

  const focusField = (field: InvalidField) => {
    const target =
      field === 'name'
        ? nameRef.current
        : field === 'phone'
          ? phoneRef.current
          : field === 'email'
            ? emailRef.current
            : null;
    if (!target) return;
    target.focus();
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const range = useMemo(() => reservationDateRange(timeZone, settings, now), [timeZone, settings, now]);
  const groups = useMemo(
    () => (picks ? reservationSlotGroups(hours, timeZone, settings, picks.date, now) : []),
    [hours, timeZone, settings, picks, now],
  );

  if (!picks) return <ReservationPausedView t={t} />;

  const dayText = (ymd: string) => formatCalendarDayWithWeekday(lang, ymd);
  const minPartyNote = (count: number) => fillTemplate(t.minPartyNote, { count });
  const partyText = fillTemplate(t.partyValue, { count: picks.party });
  const isOpenDay = (ymd: string) => reservationSlots(hours, timeZone, settings, ymd, now).length > 0;

  /** Immediate inline validation when leaving a contact field. */
  const blurContactField = (field: 'name' | 'phone' | 'email') => {
    if (field === 'name' && !contact.name.trim()) {
      setInvalidField('name');
      setError(t.errors.name);
    } else if (field === 'phone' && !isValidE164Phone(composeE164Phone(contact.dial, contact.phone))) {
      setInvalidField('phone');
      setError(t.errors.phone);
    } else if (field === 'email' && !isValidEmail(contact.email)) {
      setInvalidField('email');
      setError(t.errors.email);
    }
  };

  /** Guest changes party / day / time: a refusal of the old picks no longer applies; field errors stay. */
  const editPicks = (patch: Partial<Picks>) => {
    setPicks({ ...picks, ...patch });
    if (!invalidField) setError(null);
  };

  const pickDate = (date: string) => {
    const daySlots = reservationSlots(hours, timeZone, settings, date, now);
    editPicks({
      date,
      time: picks.time && daySlots.includes(picks.time) ? picks.time : closestReservationSlot(daySlots),
    });
    setSheet(null);
  };

  if (sent) {
    return (
      <section className={`${GUEST_PAGE_SECTION_CLASS} py-7 text-center`} data-testid="reservation-done">
        <div
          aria-hidden
          className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-600/15 text-2xl font-bold text-emerald-700 dark:text-emerald-400"
        >
          ✓
        </div>
        <div className="mt-3 inline-flex items-center rounded-full border border-brand-gold/30 bg-brand-gold/10 px-3 py-1 text-xs font-semibold text-brand-gold">
          {t.doneStatus}
        </div>
        <h2 className="mt-2.5 text-lg font-semibold text-brand-text">{t.doneTitle}</h2>
        <p className="mx-auto mt-1 max-w-xs text-sm leading-relaxed text-brand-text-muted">{t.doneBody}</p>
        <div className="mt-5 space-y-2 border-y border-brand-border/70 py-3.5 text-left text-sm">
          <Fact label={t.doneParty}>{fillTemplate(t.partyValue, { count: sent.party })}</Fact>
          <Fact label={t.doneTime}>{`${dayText(sent.date)} ${sent.time}`}</Fact>
          <Fact label={t.donePhone}>{sent.phone}</Fact>
        </div>
        {memberEntry ? (
          <div className="mt-5">
            <MemberJoinAfterOrder
              slug={slug}
              source="reserve"
              dismissKey={`${sent.date}-${sent.time}`}
              contact={{ name: contact.name, phone: sent.phone, email: contact.email }}
            />
          </div>
        ) : null}
        <Button
          type="button"
          variant="outline"
          size="action"
          className="mt-5 w-full"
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
      guest_phone: composeE164Phone(contact.dial, contact.phone),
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
      const bad = invalidFieldFrom(parsed.field);
      setInvalidField(bad);
      setError(t.errors[fieldError(parsed.field)]);
      focusField(bad);
      return;
    }

    setBusy(true);
    setError(null);
    setInvalidField(null);
    try {
      const res = await fetch(`/api/restaurants/${encodeURIComponent(slug)}/customer/reservations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; field?: string; min_party_size?: number };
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
        const f = json.field as ReservationSubmitField;
        const bad = invalidFieldFrom(f);
        setInvalidField(bad);
        setError(t.errors[fieldError(f)]);
        focusField(bad);
      } else if (code === 'reservation_party_below_min' && typeof json.min_party_size === 'number') {
        const min = json.min_party_size;
        setMinParty(min);
        setPicks((p) => p && { ...p, party: Math.max(p.party, min) });
        setError(minPartyNote(min));
      } else {
        setError(t.errors[ERROR_BY_API[code] ?? 'generic']);
      }
      if (code === 'reservation_slot_unavailable') {
        // The page is older than the clock or the store rules: re-read both, picks follow.
        setNow(new Date());
        router.refresh();
      }
    } catch {
      setError(t.errors.generic);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <section ref={scheduleRef} id="reservation-schedule" className={GUEST_PAGE_SECTION_CLASS}>
        <div className="mb-3.5 flex items-baseline justify-between gap-2">
          <h2 className="text-[17px] font-bold tracking-tight text-brand-text">{t.title}</h2>
          <span className="text-xs font-medium tabular-nums text-brand-text-muted">{partyText}</span>
        </div>

        <ReservationPartySelector
          party={picks.party}
          minParty={minParty}
          onParty={(party) => editPicks({ party })}
          onOpenMore={() => setSheet('party')}
          label={t.party}
        />
        {minParty > 1 ? <p className="mt-2 text-xs text-brand-text-muted">{minPartyNote(minParty)}</p> : null}
        {picks.party >= settings.largePartyHintSize ? <ReservationLargePartyHint t={t} /> : null}

        <div className={GROUP_DIVIDER_CLASS}>
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <span className="text-[13px] font-semibold text-brand-text-muted">{t.date}</span>
            <button
              type="button"
              onClick={() => {
                setView(`${picks.date.slice(0, 7)}-01`);
                setSheet('date');
              }}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[13px] font-semibold text-brand-gold transition-colors hover:bg-brand-gold/10"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden
              >
                <rect x="3" y="4" width="18" height="18" rx="3" />
                <path d="M16 2v4M8 2v4M3 10h18" />
              </svg>
              <span>{t.calendar}</span>
            </button>
          </div>
          <ReservationDateStrip
            today={range.first}
            last={range.last}
            selected={picks.date}
            isOpen={isOpenDay}
            onPick={pickDate}
            lang={lang}
            t={t}
          />
        </div>

        <div className={GROUP_DIVIDER_CLASS}>
          <ReservationTimeGrid
            groups={groups}
            selected={picks.time}
            onPick={(time) => editPicks({ time })}
            label={t.time}
          />
          <p className="mt-2.5 text-xs leading-relaxed text-brand-text-muted">{t.timeNote}</p>
        </div>
      </section>

      <section className={GUEST_PAGE_SECTION_CLASS}>
        <h2 className="mb-3.5 text-[17px] font-bold tracking-tight text-brand-text">{t.contactTitle}</h2>
        <div className="space-y-3.5">
          <div>
            <label className={LABEL_CLASS} htmlFor="reservation-name">
              {t.name} <span className="mesa-text-danger">*</span>
            </label>
            <Input
              ref={nameRef}
              id="reservation-name"
              autoComplete="name"
              placeholder={t.namePlaceholder}
              value={contact.name}
              aria-invalid={invalidField === 'name' || undefined}
              className={`mt-1.5 min-h-12 ${invalidField === 'name' ? 'border-rose-500 ring-1 ring-rose-500/30' : ''}`}
              onChange={(event) => editContact({ name: event.target.value }, 'name')}
              onBlur={() => blurContactField('name')}
            />
            {invalidField === 'name' && error ? (
              <p role="alert" className="mt-1 text-xs font-medium mesa-text-danger">
                {error}
              </p>
            ) : null}
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="reservation-phone">
              {t.phone} <span className="mesa-text-danger">*</span>
            </label>
            <PhoneInput
              ref={phoneRef}
              id="reservation-phone"
              size="lg"
              className="mt-1.5"
              dial={contact.dial}
              national={contact.phone}
              dialCodeAriaLabel={t.dialCode}
              placeholder={t.phonePlaceholder}
              invalid={invalidField === 'phone'}
              onChange={({ dial, national }) => editContact({ dial, phone: national }, 'phone')}
              onBlur={() => blurContactField('phone')}
            />
            <p className="mt-1.5 text-xs text-brand-text-muted">{t.phoneHint}</p>
            {invalidField === 'phone' && error ? (
              <p role="alert" className="mt-1 text-xs font-medium mesa-text-danger">
                {error}
              </p>
            ) : null}
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="reservation-email">
              {t.email} <span className="mesa-text-danger">*</span>
            </label>
            <Input
              ref={emailRef}
              id="reservation-email"
              type="email"
              required
              autoComplete="email"
              placeholder="you@example.com"
              value={contact.email}
              aria-invalid={invalidField === 'email' || undefined}
              className={`mt-1.5 min-h-12 ${invalidField === 'email' ? 'border-rose-500 ring-1 ring-rose-500/30' : ''}`}
              onChange={(event) => editContact({ email: event.target.value }, 'email')}
              onBlur={() => blurContactField('email')}
            />
            {invalidField === 'email' && error ? (
              <p role="alert" className="mt-1 text-xs font-medium mesa-text-danger">
                {error}
              </p>
            ) : null}
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="reservation-note">
              {t.note}
            </label>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {t.noteTags.map((tag) => {
                const active = noteHasTag(contact.note, tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    aria-pressed={active}
                    onClick={() => editContact({ note: toggleNoteTag(contact.note, tag) })}
                    className={`${mesaSelectionChipShellClass} ${mesaSelectionChipSoftClass(active)} px-3 py-1 text-xs font-medium`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
            <textarea
              id="reservation-note"
              rows={3}
              maxLength={RESERVATION_GUEST_NOTE_MAX}
              className="mt-2 w-full rounded-xl border border-brand-border bg-brand-bg px-3 py-2.5 text-base text-brand-text placeholder:text-brand-text-muted/70 focus:border-brand-gold focus:outline-none focus:ring-2 focus:ring-brand-gold/25"
              placeholder={t.notePlaceholder}
              value={contact.note}
              onChange={(event) => editContact({ note: event.target.value })}
            />
          </div>

          <p className="text-xs leading-relaxed text-brand-text-muted">{t.privacy}</p>
        </div>
      </section>

      <div className="sticky bottom-0 z-10 mt-4 border-t border-brand-border/80 bg-brand-bg/90 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2.5 backdrop-blur-md">
        <button
          type="button"
          onClick={() => scheduleRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          className="mx-auto mb-2 block rounded-full px-3 py-0.5 text-center text-sm font-semibold tabular-nums text-brand-text-muted transition-colors hover:text-brand-text"
          data-testid="reservation-summary"
        >
          {picks.time
            ? fillTemplate(t.summary, { party: partyText, date: dayText(picks.date), time: picks.time })
            : t.summaryEmpty}
        </button>
        {error && !invalidField ? (
          <p role="alert" className="mb-2 text-center text-sm mesa-text-danger">
            {error}
          </p>
        ) : null}
        <Button
          type="button"
          size="action"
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
        minParty={minParty}
        onParty={(party) => editPicks({ party })}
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
    </>
  );
}
