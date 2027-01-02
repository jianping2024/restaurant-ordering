'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DayPicker } from 'react-day-picker';
import { FORM_CONTROL_SURFACE_CLASS } from '@/lib/form-control-text';

type DatePickerProps = {
  label?: string;
  /** ISO date string `YYYY-MM-DD`. */
  value: string;
  onChange: (value: string) => void;
  /** Earliest selectable ISO date `YYYY-MM-DD`. */
  min?: string;
  /** BCP-47 locale for display label (e.g. `zh-CN`, `en`, `pt`). */
  locale?: string;
  /** Optional quick shortcut labels (`今天` / `明天`). */
  quickLabels?: { today: string; tomorrow: string };
  /** Reference today ISO date `YYYY-MM-DD` (defaults to local browser date). */
  todayIso?: string;
  error?: string;
  disabled?: boolean;
  className?: string;
};

function parseIsoDate(iso: string): Date | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return undefined;
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function formatIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysIso(iso: string, days: number): string {
  const base = parseIsoDate(iso);
  if (!base) return iso;
  base.setDate(base.getDate() + days);
  return formatIsoDate(base);
}

function formatDisplayDate(iso: string, locale: string): string {
  const date = parseIsoDate(iso);
  if (!date) return iso || '—';
  try {
    return new Intl.DateTimeFormat(locale, {
      month: 'short',
      day: 'numeric',
      weekday: 'short',
    }).format(date);
  } catch {
    return iso;
  }
}

function CalendarIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className="h-4 w-4 shrink-0 text-brand-text-muted"
    >
      <rect x="3" y="4.5" width="14" height="12.5" rx="2.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M6.5 2.5v3M13.5 2.5v3M3 8.5h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Shared themed date picker backed by `react-day-picker`.
 * Replaces native `<input type="date">` so dates stay readable and consistent across browsers/themes.
 */
export function DatePicker({
  label,
  value,
  onChange,
  min,
  locale = 'zh-CN',
  quickLabels,
  todayIso,
  error,
  disabled = false,
  className = '',
}: DatePickerProps) {
  const [open, setOpen] = useState(false);
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const labelId = useId();

  const resolvedToday = useMemo(() => todayIso ?? formatIsoDate(new Date()), [todayIso]);
  const resolvedTomorrow = useMemo(() => addDaysIso(resolvedToday, 1), [resolvedToday]);
  const selected = useMemo(() => parseIsoDate(value), [value]);
  const minDate = useMemo(() => (min ? parseIsoDate(min) : undefined), [min]);

  useEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const btn = triggerRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const width = 292;
      const estimatedHeight = 368;
      const spaceBelow = window.innerHeight - rect.bottom - 12;
      const top =
        spaceBelow >= estimatedHeight || rect.top < estimatedHeight
          ? rect.bottom + 6
          : Math.max(8, rect.top - estimatedHeight - 6);
      const left = Math.min(
        Math.max(8, rect.left),
        Math.max(8, window.innerWidth - width - 8),
      );
      setPopoverPos({ top, left });
    };
    updatePosition();

    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        rootRef.current &&
        !rootRef.current.contains(target) &&
        popoverRef.current &&
        !popoverRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open]);

  const pickIso = (iso: string) => {
    if (min && iso < min) return;
    onChange(iso);
    setOpen(false);
  };

  const displayText = formatDisplayDate(value, locale);
  const showQuick =
    quickLabels &&
    ((!min || resolvedToday >= min) || (!min || resolvedTomorrow >= min));

  return (
    <div ref={rootRef} className={`relative flex flex-col gap-1.5 ${className}`}>
      {label ? (
        <span id={labelId} className="text-sm font-medium text-brand-text-muted">
          {label}
        </span>
      ) : null}
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-labelledby={label ? labelId : undefined}
        onClick={() => setOpen((prev) => !prev)}
        className={`${FORM_CONTROL_SURFACE_CLASS} flex h-[46px] items-center justify-between gap-2 px-3 text-left tabular-nums disabled:opacity-50 ${
          error ? 'border-red-500' : 'border-brand-border'
        }`}
      >
        <span className="truncate">{displayText}</span>
        <CalendarIcon />
      </button>

      {open && popoverPos && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={popoverRef}
              role="dialog"
              style={{ top: popoverPos.top, left: popoverPos.left }}
              className="fixed z-[80] w-[292px] rounded-xl border border-brand-border bg-brand-card p-3 shadow-2xl"
            >
              {showQuick ? (
                <div className="mb-2.5 flex gap-1.5">
                  {!min || resolvedToday >= min ? (
                    <button
                      type="button"
                      onClick={() => pickIso(resolvedToday)}
                      className={`flex-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                        value === resolvedToday
                          ? 'bg-brand-gold text-brand-bg'
                          : 'bg-brand-bg/70 text-brand-text hover:bg-brand-bg'
                      }`}
                    >
                      {quickLabels.today}
                    </button>
                  ) : null}
                  {!min || resolvedTomorrow >= min ? (
                    <button
                      type="button"
                      onClick={() => pickIso(resolvedTomorrow)}
                      className={`flex-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                        value === resolvedTomorrow
                          ? 'bg-brand-gold text-brand-bg'
                          : 'bg-brand-bg/70 text-brand-text hover:bg-brand-bg'
                      }`}
                    >
                      {quickLabels.tomorrow}
                    </button>
                  ) : null}
                </div>
              ) : null}

              <DayPicker
                mode="single"
                selected={selected}
                defaultMonth={selected ?? minDate ?? new Date()}
                disabled={minDate ? { before: minDate } : undefined}
                onSelect={(day) => {
                  if (!day) return;
                  pickIso(formatIsoDate(day));
                }}
                classNames={{
                  root: 'relative w-full text-sm text-brand-text',
                  months: 'relative w-full',
                  month: 'w-full space-y-2',
                  month_caption: 'flex items-center justify-center h-8 font-semibold text-brand-text',
                  nav: 'absolute inset-x-0 top-0 z-10 flex h-8 items-center justify-between px-0.5',
                  button_previous: 'flex h-7 w-7 items-center justify-center rounded-lg text-brand-text-muted hover:bg-brand-bg hover:text-brand-text',
                  button_next: 'flex h-7 w-7 items-center justify-center rounded-lg text-brand-text-muted hover:bg-brand-bg hover:text-brand-text',
                  chevron: 'h-4 w-4 fill-current',
                  month_grid: 'w-full border-collapse',
                  weekdays: 'grid grid-cols-7 mb-1',
                  weekday: 'text-center text-[11px] font-medium text-brand-text-muted py-1',
                  weeks: 'space-y-0.5',
                  week: 'grid grid-cols-7',
                  day: 'flex items-center justify-center p-0.5',
                  day_button: 'h-8 w-8 rounded-lg text-xs tabular-nums transition hover:bg-brand-bg text-brand-text',
                  selected: '[&>button]:bg-brand-gold [&>button]:text-brand-bg [&>button]:font-semibold [&>button]:hover:bg-brand-gold',
                  today: '[&>button]:ring-1 [&>button]:ring-brand-gold/60',
                  outside: 'opacity-35',
                  disabled: 'opacity-30 [&>button]:cursor-not-allowed [&>button]:hover:bg-transparent',
                }}
              />
            </div>,
            document.body,
          )
        : null}

      {error ? <p className="mesa-text-danger text-[13px]">{error}</p> : null}
    </div>
  );
}
