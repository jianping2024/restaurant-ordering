'use client';

import {
  forwardRef,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type PointerEvent,
  type Ref,
} from 'react';
import { FORM_CONTROL_PLACEHOLDER_CLASS, FORM_CONTROL_TEXT_CLASS } from '@/lib/form-control-text';
import {
  DEFAULT_PHONE_DIAL,
  filterPhoneCountries,
  findPhoneCountryByDial,
  PHONE_COUNTRY_OPTIONS,
} from '@/lib/phone-input';

export type PhoneInputValue = {
  dial: string;
  national: string;
};

type Props = {
  id?: string;
  dial: string;
  national: string;
  onChange: (next: PhoneInputValue) => void;
  placeholder?: string;
  dialCodeAriaLabel?: string;
  searchPlaceholder?: string;
  clearLabel?: string;
  clearable?: boolean;
  required?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  size?: 'md' | 'lg';
  className?: string;
  onBlur?: () => void;
};

function assignRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (!ref) return;
  if (typeof ref === 'function') {
    ref(value);
    return;
  }
  (ref as MutableRefObject<T | null>).current = value;
}

/**
 * Sole international phone input: flag + searchable dial-code picker + `type="tel"` field.
 * Works offline (emoji flags + ISO code, no CDN). Callers compose E.164 via `composeE164Phone`.
 */
export const PhoneInput = forwardRef<HTMLInputElement, Props>(
  (
    {
      id,
      dial,
      national,
      onChange,
      placeholder = '912 345 678',
      dialCodeAriaLabel = 'Country code',
      searchPlaceholder = '+351 / PT / Portugal',
      clearLabel = 'Clear',
      clearable = false,
      required = false,
      disabled = false,
      invalid = false,
      size = 'md',
      className = '',
      onBlur,
    },
    ref,
  ) => {
    const generatedId = useId();
    const listboxId = `${id ?? generatedId}-dial-list`;
    const containerRef = useRef<HTMLDivElement | null>(null);
    const inputRef = useRef<HTMLInputElement | null>(null);
    const searchRef = useRef<HTMLInputElement | null>(null);

    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');

    const cleanDial = dial.replace(/\D/g, '') || DEFAULT_PHONE_DIAL;
    const selectedCountry = useMemo(() => findPhoneCountryByDial(cleanDial), [cleanDial]);
    const filtered = useMemo(() => filterPhoneCountries(query), [query]);
    const customDialCandidate = useMemo(() => {
      const digits = query.trim().replace(/^\+/, '').replace(/\D/g, '');
      if (!digits || digits.length > 4) return null;
      if (PHONE_COUNTRY_OPTIONS.some((o) => o.dial === digits)) return null;
      return digits;
    }, [query]);

    useEffect(() => {
      if (!open) return;
      const frame = window.requestAnimationFrame(() => searchRef.current?.focus());
      const onPointerDown = (event: MouseEvent | TouchEvent) => {
        if (!containerRef.current?.contains(event.target as Node)) {
          setOpen(false);
          setQuery('');
        }
      };
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') {
          setOpen(false);
          setQuery('');
        }
      };
      document.addEventListener('mousedown', onPointerDown);
      document.addEventListener('touchstart', onPointerDown, { passive: true });
      document.addEventListener('keydown', onKeyDown);
      return () => {
        window.cancelAnimationFrame(frame);
        document.removeEventListener('mousedown', onPointerDown);
        document.removeEventListener('touchstart', onPointerDown);
        document.removeEventListener('keydown', onKeyDown);
      };
    }, [open]);

    const heightClass = size === 'lg' ? 'min-h-12' : 'min-h-[42px]';
    const showClear = clearable && national.length > 0 && !disabled;

    const pickDial = (nextDial: string) => {
      onChange({ dial: nextDial, national });
      setOpen(false);
      setQuery('');
      window.requestAnimationFrame(() => inputRef.current?.focus());
    };

    const handleClearPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      onChange({ dial: cleanDial, national: '' });
      inputRef.current?.focus();
    };

    return (
      <div ref={containerRef} className={`relative ${className}`.trim()}>
        <div
          className={`flex w-full items-stretch rounded-xl border bg-brand-card transition-colors focus-within:ring-2 focus-within:ring-brand-gold/50 ${heightClass} ${
            invalid ? 'border-rose-500 ring-1 ring-rose-500/30' : 'border-brand-border'
          } ${disabled ? 'opacity-60' : ''}`}
        >
          <button
            type="button"
            disabled={disabled}
            aria-label={`${dialCodeAriaLabel}: +${cleanDial}`}
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-controls={open ? listboxId : undefined}
            onClick={() => {
              if (open) {
                setOpen(false);
                setQuery('');
              } else {
                setOpen(true);
              }
            }}
            className="flex shrink-0 items-center gap-1.5 rounded-l-xl border-r border-brand-border/80 bg-brand-bg/50 px-3 text-sm font-medium text-brand-text transition-colors hover:bg-brand-bg focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-gold/50 disabled:cursor-not-allowed"
          >
            <span aria-hidden className="text-base leading-none">
              {selectedCountry?.flag ?? '🌐'}
            </span>
            <span className="tabular-nums">+{cleanDial}</span>
            <svg
              aria-hidden
              viewBox="0 0 12 12"
              fill="none"
              className={`h-3 w-3 shrink-0 text-brand-text-muted transition-transform ${
                open ? 'rotate-180' : ''
              }`}
            >
              <path
                d="M2.5 4.5L6 8l3.5-3.5"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>

          <input
            ref={(node) => {
              inputRef.current = node;
              assignRef(ref, node);
            }}
            id={id}
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            required={required}
            disabled={disabled}
            aria-invalid={invalid || undefined}
            placeholder={placeholder}
            value={national}
            onChange={(e) => onChange({ dial: cleanDial, national: e.target.value })}
            onBlur={onBlur}
            className={`min-w-0 flex-1 bg-transparent px-3.5 py-2 tabular-nums text-brand-text focus:outline-none ${FORM_CONTROL_TEXT_CLASS} ${FORM_CONTROL_PLACEHOLDER_CLASS} ${
              showClear ? 'pr-10' : 'rounded-r-xl'
            }`}
          />

          {showClear ? (
            <button
              type="button"
              tabIndex={-1}
              aria-label={clearLabel}
              onPointerDown={handleClearPointerDown}
              onClick={() => {
                onChange({ dial: cleanDial, national: '' });
                inputRef.current?.focus();
              }}
              className="flex w-10 shrink-0 items-center justify-center rounded-r-xl text-lg leading-none text-brand-text-muted hover:text-brand-text"
            >
              ×
            </button>
          ) : null}
        </div>

        {open ? (
          <div className="absolute left-0 top-[calc(100%+0.375rem)] z-50 w-64 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-brand-border bg-brand-card shadow-xl">
            <div className="border-b border-brand-border/70 p-2">
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                className={`w-full rounded-lg border border-brand-border bg-brand-bg px-3 py-1.5 text-sm text-brand-text focus:outline-none focus:ring-2 focus:ring-brand-gold/50 ${FORM_CONTROL_PLACEHOLDER_CLASS}`}
              />
            </div>
            <ul
              id={listboxId}
              role="listbox"
              aria-label={dialCodeAriaLabel}
              className="max-h-60 overflow-y-auto p-1"
            >
              {filtered.map((country) => {
                const selected = country.dial === cleanDial && selectedCountry?.code === country.code;
                return (
                  <li key={country.code} role="option" aria-selected={selected}>
                    <button
                      type="button"
                      onClick={() => pickDial(country.dial)}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${
                        selected
                          ? 'bg-brand-gold/15 font-semibold text-brand-ink'
                          : 'text-brand-text hover:bg-brand-bg'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span aria-hidden className="shrink-0 text-base leading-none">
                          {country.flag}
                        </span>
                        <span className="truncate">{country.label}</span>
                      </span>
                      <span className="shrink-0 text-xs tabular-nums text-brand-text-muted">
                        +{country.dial}
                      </span>
                    </button>
                  </li>
                );
              })}

              {customDialCandidate ? (
                <li role="option" aria-selected={false}>
                  <button
                    type="button"
                    onClick={() => pickDial(customDialCandidate)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-brand-gold hover:bg-brand-bg"
                  >
                    <span className="flex items-center gap-2">
                      <span aria-hidden className="text-base leading-none">
                        🌐
                      </span>
                      <span className="font-medium tabular-nums">+{customDialCandidate}</span>
                    </span>
                  </button>
                </li>
              ) : null}

              {filtered.length === 0 && !customDialCandidate ? (
                <li className="px-3 py-4 text-center text-xs text-brand-text-muted">—</li>
              ) : null}
            </ul>
          </div>
        ) : null}
      </div>
    );
  },
);
PhoneInput.displayName = 'PhoneInput';
