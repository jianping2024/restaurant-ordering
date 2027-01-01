'use client';

import { useEffect, useRef } from 'react';

/**
 * Reconcile authoritative read-models when a surface becomes active:
 * mount / entry navigation (optional), document visible after being hidden,
 * and window focus while already visible (e.g. phone mutated → operator looks
 * at a desktop board that never fired visibilitychange).
 *
 * Lives in its own module (no `@supabase/supabase-js`) so customer menu SSR can
 * call it without pulling the Realtime transport chunk — that async client-module
 * edge was surfacing as `Element type is invalid` during menu hydration.
 *
 * Sole lifecycle catch-up path for staff/customer surfaces that use this hook.
 * Realtime owns doorbell + reconnect catch-up only — do not add a second focus
 * listener on the transport.
 */

/** Coalesce rapid window focus (alt-tab / click chrome) into one pull. */
export const STAFF_ENTRY_FOCUS_RECONCILE_DEBOUNCE_MS = 400;

export type StaffEntryReconcileReason = 'mount' | 'visibility' | 'focus' | 'online';

/** Foreground gate shared by visibility + focus resume. */
export function shouldReconcileStaffSurfaceOnAttention(): boolean {
  return typeof document !== 'undefined' && document.visibilityState === 'visible';
}

export function useRestaurantStaffEntryReconcile(
  enabled: boolean,
  refresh: (reason: StaffEntryReconcileReason) => void | Promise<unknown>,
  entryKey?: string | number,
  /** When false, skip mount pull (SSR already authoritative) but still resume. Default true. */
  reconcileOnMount = true,
) {
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    if (!enabled || !reconcileOnMount) return;
    void refresh('mount');
  }, [enabled, refresh, entryKey, reconcileOnMount]);

  useEffect(() => {
    if (!enabled) return;

    let focusTimer: ReturnType<typeof setTimeout> | null = null;

    const runResume = (reason: StaffEntryReconcileReason) => {
      if (!shouldReconcileStaffSurfaceOnAttention()) return;
      void refreshRef.current(reason);
    };

    const onVisibility = () => {
      if (!shouldReconcileStaffSurfaceOnAttention()) return;
      if (focusTimer) {
        clearTimeout(focusTimer);
        focusTimer = null;
      }
      runResume('visibility');
    };

    const onFocus = () => {
      if (!shouldReconcileStaffSurfaceOnAttention()) return;
      if (focusTimer) clearTimeout(focusTimer);
      focusTimer = setTimeout(() => {
        focusTimer = null;
        runResume('focus');
      }, STAFF_ENTRY_FOCUS_RECONCILE_DEBOUNCE_MS);
    };

    const onOnline = () => {
      if (!shouldReconcileStaffSurfaceOnAttention()) return;
      if (focusTimer) {
        clearTimeout(focusTimer);
        focusTimer = null;
      }
      runResume('online');
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
      if (focusTimer) clearTimeout(focusTimer);
    };
  }, [enabled, entryKey]);
}
