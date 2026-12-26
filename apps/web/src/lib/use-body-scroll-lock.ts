'use client';

import { useEffect } from 'react';
import { holdWebAppReload } from '@mesa/shared/web-app-build-reconcile';
import { lockBodyScroll } from '@/lib/body-scroll-lock';

/** Sole hook for an open modal/sheet: locks page scroll and keeps the page from updating itself. */
export function useBodyScrollLock(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const unlockScroll = lockBodyScroll();
    const releaseReload = holdWebAppReload();
    return () => {
      unlockScroll();
      releaseReload();
    };
  }, [active]);
}
