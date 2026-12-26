'use client';

import { useEffect } from 'react';
import { holdWebAppReload } from '@mesa/shared/web-app-build-reconcile';
import { Button } from '@/components/ui/Button';

type SettingsStickySaveBarProps = {
  isDirty: boolean;
  saving: boolean;
  disabled?: boolean;
  error?: string;
  success?: boolean;
  saveLabel: string;
  savedLabel: string;
  unsavedLabel: string;
};

/**
 * Sole sticky save toolbar + unsaved-work guard (`beforeunload` + `holdWebAppReload`)
 * shared across multi-section restaurant settings forms. Render inside the `<form onSubmit>`.
 */
export function SettingsStickySaveBar({
  isDirty,
  saving,
  disabled = false,
  error = '',
  success = false,
  saveLabel,
  savedLabel,
  unsavedLabel,
}: SettingsStickySaveBarProps) {
  useEffect(() => {
    if (!isDirty || disabled) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    const releaseReload = holdWebAppReload();
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      releaseReload();
    };
  }, [isDirty, disabled]);

  return (
    <div
      className="sticky bottom-0 z-20 flex flex-wrap items-center justify-end gap-2 rounded-2xl border border-brand-border bg-brand-card/95 px-4 py-3 shadow-lg backdrop-blur sm:gap-3"
    >
      {error ? (
        <p
          className="mesa-alert-danger order-first mr-auto w-full px-3 py-1.5 text-sm sm:w-auto"
          role="alert"
        >
          {error}
        </p>
      ) : null}
      {!error && success ? (
        <p
          className="mesa-alert-success order-first mr-auto w-full px-3 py-1.5 text-sm sm:w-auto"
          role="status"
        >
          ✓ {savedLabel}
        </p>
      ) : null}
      {!error && !success && isDirty && !disabled ? (
        <p
          className="order-first mr-auto w-full text-sm font-medium text-brand-gold sm:w-auto"
          role="status"
        >
          {unsavedLabel}
        </p>
      ) : null}
      <Button
        type="submit"
        loading={saving}
        disabled={saving || !isDirty || disabled}
        className="w-full sm:w-auto"
      >
        {saveLabel}
      </Button>
    </div>
  );
}
