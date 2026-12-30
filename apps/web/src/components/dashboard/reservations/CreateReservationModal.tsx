'use client';

import { useMemo, useRef, useState } from 'react';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { useReservations } from '@/components/dashboard/reservations/reservations-context';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { isValidEmail } from '@/lib/form-validation';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { IntegerInput } from '@/components/ui/IntegerInput';
import { Modal } from '@/components/ui/Modal';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getReservationMessages } from '@/lib/i18n/reservation-messages';
import {
  normalizeStaffGuestPhone,
  RESERVATION_GUEST_NOTE_MAX,
  RESERVATION_PARTY_MAX,
  reservationGuestLocale,
  type ReservationRow,
  type StaffReservationSource,
} from '@/lib/reservations/reservation-rules';
import {
  findTableConflicts,
  resolveReservationTimeWindow,
  suggestReservationTables,
  type ReservationOccupancyEntry,
} from '@/lib/reservations/reservation-table-assignment';

type Props = {
  /** Defaults to the active timeline date (or store today). */
  defaultDate: string;
  onClose: () => void;
  onCreated: (row: ReservationRow, tableError?: string) => void;
};

/**
 * Staff manual booking modal (phone / walk-in):
 * - Created directly as `confirmed` (no online anti-spam cap; idempotent `client_request_id`).
 * - Phone strips spaces/dashes and auto-prefixes `+351` for bare 9-digit PT numbers.
 * - "Send confirmation email" checkbox appears (default checked) only when an email is entered.
 * - Live table suggestions & conflict detection reuse the shared pure scheduling rules.
 */
export function CreateReservationModal({ defaultDate, onClose, onCreated }: Props) {
  const { api, timeZone } = useDashboardStore();
  const {
    today,
    reservations,
    tables,
    isBuffetStore,
    defaultDurationMinutes,
    buffetTimeSlots,
    hours,
    reload,
  } = useReservations();
  const { lang } = useLanguage();
  const t = getReservationMessages(lang).staff;

  const clientRequestIdRef = useRef<string>(
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`,
  );

  const [source, setSource] = useState<StaffReservationSource>('phone');
  const [date, setDate] = useState(defaultDate);
  const [slotTime, setSlotTime] = useState('19:30');
  const [partySize, setPartySize] = useState(2);
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [sendEmail, setSendEmail] = useState(true);
  const [guestNote, setGuestNote] = useState('');
  const [selectedTableIds, setSelectedTableIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState<Partial<Record<'name' | 'phone' | 'email', boolean>>>({});
  const nameRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);

  const minDate = today ?? defaultDate;
  const trimmedEmail = guestEmail.trim();
  const validTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(slotTime);
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(date);

  const targetWindow = useMemo(() => {
    if (!validDate || !validTime) return null;
    return resolveReservationTimeWindow({
      reservationDate: date,
      slotTime,
      timeZone,
      isBuffetStore,
      buffetTimeSlots,
      hours: hours ?? undefined,
      defaultDurationMinutes,
    });
  }, [validDate, validTime, date, slotTime, timeZone, isBuffetStore, buffetTimeSlots, hours, defaultDurationMinutes]);

  const conflictsByTableId = useMemo(() => {
    if (!targetWindow) return new Map();
    const entries: ReservationOccupancyEntry[] = reservations
      .filter((row) => row.status === 'confirmed' && row.assigned_tables.length > 0)
      .map((row) => {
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
      });
    return findTableConflicts({
      targetReservationId: null,
      targetStartMs: targetWindow.startMs,
      targetEndMs: targetWindow.endMs,
      entries,
    });
  }, [targetWindow, reservations, timeZone, isBuffetStore, buffetTimeSlots, hours, defaultDurationMinutes]);

  const suggestions = useMemo(
    () =>
      suggestReservationTables({
        tables,
        partySize,
        conflictsByTableId,
        maxSuggestions: 3,
      }),
    [tables, partySize, conflictsByTableId],
  );

  const toggleTable = (id: string) => {
    setError(null);
    setSelectedTableIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const getContactError = (field: 'name' | 'phone' | 'email'): string | null => {
    if (field === 'name') return guestName.trim() ? null : t.createErrors.name;
    if (field === 'phone') return normalizeStaffGuestPhone(guestPhone) !== false ? null : t.createErrors.phone;
    return !trimmedEmail || isValidEmail(trimmedEmail) ? null : t.createErrors.email;
  };

  const markTouched = (field: 'name' | 'phone' | 'email') => {
    setTouched((prev) => (prev[field] ? prev : { ...prev, [field]: true }));
  };

  const handleSubmit = async () => {
    setError(null);
    if (!validDate || date < minDate) {
      setError(t.createErrors.date);
      return;
    }
    if (!validTime) {
      setError(t.createErrors.slot);
      return;
    }
    if (!Number.isInteger(partySize) || partySize < 1 || partySize > RESERVATION_PARTY_MAX) {
      setError(t.createErrors.party);
      return;
    }
    setTouched({ name: true, phone: true, email: true });
    const contactOrder: Array<{ field: 'name' | 'phone' | 'email'; ref: typeof nameRef }> = [
      { field: 'name', ref: nameRef },
      { field: 'phone', ref: phoneRef },
      { field: 'email', ref: emailRef },
    ];
    for (const { field, ref } of contactOrder) {
      const msg = getContactError(field);
      if (msg) {
        setError(msg);
        ref.current?.focus();
        return;
      }
    }
    const name = guestName.trim();
    const normalizedPhone = normalizeStaffGuestPhone(guestPhone);
    if (normalizedPhone === false) return;

    setSaving(true);
    try {
      const res = await fetch(api('/reservations'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date,
          slot_time: slotTime,
          party_size: partySize,
          guest_name: name,
          guest_phone: normalizedPhone,
          guest_email: trimmedEmail || null,
          guest_note: guestNote.trim() || null,
          locale: reservationGuestLocale(lang),
          source,
          send_email: Boolean(trimmedEmail) && sendEmail,
          table_ids: selectedTableIds.filter((id) => !conflictsByTableId.has(id)),
          client_request_id: clientRequestIdRef.current,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        reservation?: ReservationRow;
        table_error?: string;
        field?: keyof typeof t.createErrors;
      };
      if (!res.ok || !json.reservation) {
        if (json.field && json.field in t.createErrors) {
          setError(t.createErrors[json.field]);
        } else {
          setError(t.createErrors.generic);
        }
        return;
      }
      void reload();
      onCreated(json.reservation, json.table_error);
    } catch {
      setError(t.createErrors.generic);
    } finally {
      setSaving(false);
    }
  };

  const footer = (
    <div className="flex w-full justify-end gap-2">
      {/* ui-guard-ignore: no-button-disabled-without-loading 保存期间防止误关闭弹窗 */}
      <Button type="button" variant="outline" size="sm" disabled={saving} onClick={onClose}>
        {t.pickerCancel}
      </Button>
      <Button type="button" variant="gold" size="sm" loading={saving} onClick={() => void handleSubmit()}>
        {t.createSubmit}
      </Button>
    </div>
  );

  return (
    <Modal open onClose={onClose} title={t.createTitle} size="lg" footer={footer}>
      <div className="space-y-4">
        {/* Source segmented toggle */}
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-brand-text-muted">{t.createSourceLabel}</span>
          <div className="inline-flex rounded-xl border border-brand-border/80 bg-brand-bg/60 p-0.5">
            {(['phone', 'walk_in'] as const).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setSource(item)}
                className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                  source === item
                    ? 'bg-brand-card text-brand-text shadow-sm'
                    : 'text-brand-text-muted hover:text-brand-text'
                }`}
              >
                {item === 'phone' ? t.createSourcePhone : t.createSourceWalkIn}
              </button>
            ))}
          </div>
        </div>

        {/* Date, time, party */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-brand-text-muted">
              {t.createDate}
            </span>
            <Input
              type="date"
              min={minDate}
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                setSelectedTableIds([]);
              }}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-brand-text-muted">
              {t.createTime}
            </span>
            <Input
              type="time"
              value={slotTime}
              onChange={(e) => {
                setSlotTime(e.target.value);
                setSelectedTableIds([]);
              }}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-brand-text-muted">
              {t.createParty}
            </span>
            <IntegerInput
              min={1}
              max={RESERVATION_PARTY_MAX}
              value={partySize}
              onChange={setPartySize}
            />
          </label>
        </div>

        {/* Guest details */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-brand-text-muted">
              {t.createName} *
            </span>
            <Input
              ref={nameRef}
              maxLength={80}
              placeholder={t.createNamePlaceholder}
              value={guestName}
              error={touched.name ? getContactError('name') ?? undefined : undefined}
              onChange={(e) => setGuestName(e.target.value)}
              onBlur={() => markTouched('name')}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-brand-text-muted">
              {t.createPhone}
            </span>
            <Input
              ref={phoneRef}
              type="tel"
              placeholder={t.createPhonePlaceholder}
              value={guestPhone}
              error={touched.phone ? getContactError('phone') ?? undefined : undefined}
              onChange={(e) => setGuestPhone(e.target.value)}
              onBlur={() => markTouched('phone')}
            />
          </label>
        </div>

        <div className="space-y-2">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-brand-text-muted">
              {t.createEmail}
            </span>
            <Input
              ref={emailRef}
              type="email"
              maxLength={254}
              placeholder="guest@example.com"
              value={guestEmail}
              error={touched.email ? getContactError('email') ?? undefined : undefined}
              onChange={(e) => setGuestEmail(e.target.value)}
              onBlur={() => markTouched('email')}
            />
          </label>
          {trimmedEmail ? (
            <label className="flex cursor-pointer select-none items-center gap-2 text-xs text-brand-text">
              <input
                type="checkbox"
                checked={sendEmail}
                onChange={(e) => setSendEmail(e.target.checked)}
                className="h-4 w-4 rounded border-brand-border text-brand-gold focus:ring-brand-gold/40"
              />
              {t.createSendEmail}
            </label>
          ) : null}
        </div>

        <label className="block">
          <span className="mb-1 block text-xs font-medium text-brand-text-muted">
            {t.createNote}
          </span>
          <Input
            maxLength={RESERVATION_GUEST_NOTE_MAX}
            placeholder={t.createNotePlaceholder}
            value={guestNote}
            onChange={(e) => setGuestNote(e.target.value)}
          />
        </label>

        {/* Optional immediate table assignment */}
        {tables.length > 0 && targetWindow ? (
          <section className="space-y-2 rounded-xl border border-brand-border/80 bg-brand-bg/40 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-brand-text">
                {t.createTablesOptional}
              </span>
              <span className="text-[11px] tabular-nums text-brand-text-muted">
                {slotTime}–{targetWindow.endTimeLabel}
              </span>
            </div>

            {suggestions.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {suggestions.map((s) => {
                  const key = s.tableIds.join('+');
                  const active =
                    selectedTableIds.length === s.tableIds.length &&
                    s.tableIds.every((id) => selectedTableIds.includes(id));
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setSelectedTableIds(active ? [] : s.tableIds)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                        active
                          ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                          : 'border-brand-border bg-brand-card text-brand-text hover:border-brand-gold/60'
                      }`}
                    >
                      {s.displayNames.join(' + ')} ·{' '}
                      {s.waste === 0
                        ? t.suggestionExact
                        : fillTemplate(t.suggestionWaste, { waste: s.waste })}
                    </button>
                  );
                })}
              </div>
            ) : null}

            <div className="flex flex-wrap gap-1.5 pt-1">
              {tables.map((tb) => {
                const isBusy = conflictsByTableId.has(tb.id);
                const isSelected = selectedTableIds.includes(tb.id);
                return (
                  <button
                    key={tb.id}
                    type="button"
                    disabled={isBusy && !isSelected}
                    onClick={() => toggleTable(tb.id)}
                    className={`rounded-lg border px-2.5 py-1 text-xs transition ${
                      isSelected
                        ? 'border-emerald-500 bg-emerald-50 font-semibold text-emerald-800'
                        : isBusy
                          ? 'cursor-not-allowed border-brand-border/50 bg-brand-bg/30 text-brand-text-muted/60 line-through'
                          : 'border-brand-border bg-brand-card text-brand-text hover:border-brand-gold/60'
                    }`}
                  >
                    {tb.displayName}
                    <span className="ml-1 text-[10px] text-brand-text-muted">
                      {tb.seatMin}–{tb.seatMax}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        ) : null}

        {error ? (
          <p
            className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
            role="alert"
          >
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
