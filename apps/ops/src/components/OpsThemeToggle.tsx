'use client';

import { useOpsThemeMode } from '@/components/OpsThemeProvider';

function SunIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </svg>
  );
}

function MoonIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  );
}

export function OpsThemeToggle({ className = '' }: { className?: string }) {
  const { theme, toggleTheme } = useOpsThemeMode();
  const isDark = theme === 'dark';
  const label = isDark ? '切换到白天主题' : '切换到黑夜主题';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={!isDark}
      aria-label={label}
      title={label}
      onClick={toggleTheme}
      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-ops-border-strong bg-ops-surface text-ops-muted transition-colors hover:border-ops-border-hover hover:bg-ops-surface-muted hover:text-ops-text ${className}`}
    >
      {isDark ? <SunIcon className="h-3.5 w-3.5" /> : <MoonIcon className="h-3.5 w-3.5" />}
    </button>
  );
}
