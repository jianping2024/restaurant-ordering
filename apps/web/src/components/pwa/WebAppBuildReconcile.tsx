'use client';

import { useEffect } from 'react';
import { clearPwaShellCaches } from '@/lib/pwa/shell-sw';
import {
  applyWebAppBuildReloadDecision,
  fetchLiveHealthVersion,
  installWebAppBuildFetchPiggyback,
  type WebAppBuildStaleReloadHooks,
} from '@/lib/web-app-build-reconcile';

type Props = {
  /** From getWebAppBuildInfo().version — baked into this document. */
  version: string;
};

function storageOrNull(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function staleReloadHooks(): WebAppBuildStaleReloadHooks {
  return {
    clearCaches: clearPwaShellCaches,
  };
}

/**
 * Sole client gate: page build must match the live web version from uncached health.
 * `x-mesa-web-version` on any other same-origin fetch only triggers that health check.
 * Mismatch → clear PWA shell caches → one reload.
 * Mount once from root layout beside {@link PwaShellSwRegister}.
 */
export function WebAppBuildReconcile({ version }: Props) {
  useEffect(() => {
    if (typeof window === 'undefined') return;

    let cancelled = false;
    const storage = storageOrNull();
    const hooks = staleReloadHooks();

    const reconcile = async (opts?: { updateSw?: boolean }) => {
      if (opts?.updateSw && 'serviceWorker' in navigator) {
        try {
          const reg = await navigator.serviceWorker.getRegistration();
          await reg?.update();
        } catch {
          /* ignore */
        }
      }
      const live = await fetchLiveHealthVersion();
      if (cancelled) return;
      await applyWebAppBuildReloadDecision(version, live, storage, hooks);
    };

    const uninstallPiggyback = installWebAppBuildFetchPiggyback({
      pageVersion: version,
      storage,
      reloadHooks: hooks,
    });

    void reconcile({ updateSw: true });

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      void reconcile({ updateSw: true });
    };
    document.addEventListener('visibilitychange', onVisible);

    const onControllerChange = () => {
      // New SW claimed this tab — document JS may still be the previous build.
      void reconcile({ updateSw: false });
    };
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    }

    return () => {
      cancelled = true;
      uninstallPiggyback();
      document.removeEventListener('visibilitychange', onVisible);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      }
    };
  }, [version]);

  return null;
}
