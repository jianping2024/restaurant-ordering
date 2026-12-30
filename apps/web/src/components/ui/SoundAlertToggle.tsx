'use client';

import { useLanguage } from '@/components/providers/LanguageProvider';
import type { UILanguage } from '@/lib/i18n';

const SOUND_TEST_LABELS: Record<UILanguage, string> = {
  zh: '试听',
  en: 'Test',
  pt: 'Testar',
  es: 'Probar',
  fr: 'Tester',
  de: 'Testen',
};

type SoundAlertToggleProps = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Visible and accessible label for the alert sound switch. */
  label: string;
  /** Audio preview action — required so every staff alert switch stays uniform. */
  onTest: () => void;
  /** `sm` for dashboard toolbars; `lg` for distant-viewing kitchen boards. */
  size?: 'sm' | 'lg';
  className?: string;
};

function BellIcon({ active, className }: { active: boolean; className?: string }) {
  return active ? (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  ) : (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M8.7 3A6 6 0 0 1 18 8a21.3 21.3 0 0 0 .6 5" />
      <path d="M17 17H3s3-2 3-9a4.67 4.67 0 0 1 .3-1.7" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      <path d="m2 2 20 20" />
    </svg>
  );
}

/**
 * Sole staff alert-sound switch across dashboard & kitchen screens.
 * Uses a tactile capsule with role="switch", crisp vector bell icon,
 * animated sliding track, and optional inline test trigger.
 */
export function SoundAlertToggle({
  checked,
  onChange,
  label,
  onTest,
  size = 'sm',
  className = '',
}: SoundAlertToggleProps) {
  const { lang } = useLanguage();
  const isLg = size === 'lg';
  const testLabel = SOUND_TEST_LABELS[lang] ?? SOUND_TEST_LABELS.en;

  return (
    <div
      className={`inline-flex shrink-0 items-center rounded-full border transition-colors duration-200 ${
        checked
          ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-800'
          : 'border-brand-border bg-brand-card text-brand-text-muted'
      } ${className}`}
    >
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`inline-flex cursor-pointer select-none items-center rounded-full font-medium whitespace-nowrap transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold/40 ${
          isLg ? 'gap-2.5 px-3.5 py-2 text-base' : 'gap-2 px-3 py-1.5 text-xs'
        }`}
      >
        <BellIcon active={checked} className={isLg ? 'h-5 w-5 shrink-0' : 'h-3.5 w-3.5 shrink-0'} />
        <span>{label}</span>
        <span
          aria-hidden="true"
          className={`relative inline-flex shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 ${
            checked ? 'bg-emerald-500' : 'bg-brand-border'
          } ${isLg ? 'h-6 w-11' : 'h-4 w-7'}`}
        >
          <span
            className={`block rounded-full bg-white shadow-sm transition-transform duration-200 motion-reduce:transition-none ${
              isLg ? 'h-5 w-5' : 'h-3 w-3'
            } ${checked ? (isLg ? 'translate-x-5' : 'translate-x-3') : 'translate-x-0'}`}
          />
        </span>
      </button>
      <span
        aria-hidden="true"
        className={`w-px shrink-0 ${checked ? 'bg-emerald-500/25' : 'bg-brand-border'} ${
          isLg ? 'h-5' : 'h-3.5'
        }`}
      />
      <button
        type="button"
        onClick={onTest}
        className={`cursor-pointer rounded-r-full font-medium whitespace-nowrap transition-colors hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold/40 ${
          isLg ? 'px-3.5 py-2 text-sm' : 'px-2.5 py-1.5 text-xs'
        } ${checked ? 'text-emerald-800/80 hover:text-emerald-900' : 'text-brand-text-muted hover:text-brand-ink'}`}
      >
        {testLabel}
      </button>
    </div>
  );
}
