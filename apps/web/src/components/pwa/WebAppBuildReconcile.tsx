'use client';

import { useEffect, useState } from 'react';
import { startWebAppBuildReconcile } from '@mesa/shared/web-app-build-reconcile';
import { clearPwaShellCaches } from '@/lib/pwa/shell-sw';

type Props = {
  /** From getWebAppBuildInfo().version — rendered into this document. */
  version: string;
};

async function updateShellServiceWorker(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    await registration?.update();
  } catch {
    // Offline or blocked: navigation still goes to the network once the caches are cleared.
  }
}

/**
 * Tenant web's side of the shared build gate: the PWA shell caches documents, so they are cleared
 * before the reload, and a newly claimed service worker asks for a check.
 * Mount once from root layout beside {@link PwaShellSwRegister}.
 */
export function WebAppBuildReconcile({ version }: Props) {
  // Fixed at first render: `router.refresh()` hands this old document the new build's version.
  const [pageVersion] = useState(version);
  useEffect(() => {
    const reconcile = startWebAppBuildReconcile({
      version: pageVersion,
      beforeReload: async () => {
        await clearPwaShellCaches();
        await updateShellServiceWorker();
      },
    });
    const onVisible = () => {
      if (document.visibilityState === 'visible') void updateShellServiceWorker();
    };
    const onControllerChange = () => void reconcile.check();
    void updateShellServiceWorker();
    document.addEventListener('visibilitychange', onVisible);
    navigator.serviceWorker?.addEventListener('controllerchange', onControllerChange);
    return () => {
      reconcile.stop();
      document.removeEventListener('visibilitychange', onVisible);
      navigator.serviceWorker?.removeEventListener('controllerchange', onControllerChange);
    };
  }, [pageVersion]);

  return null;
}
