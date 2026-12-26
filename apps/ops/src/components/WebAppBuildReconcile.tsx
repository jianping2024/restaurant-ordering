'use client';

import { useEffect, useState } from 'react';
import { startWebAppBuildReconcile } from '@mesa/shared/web-app-build-reconcile';

/** Ops' side of the shared build gate. Mount once from root layout. */
export function WebAppBuildReconcile({ version }: { version: string }) {
  // Fixed at first render: `router.refresh()` hands this old document the new build's version.
  const [pageVersion] = useState(version);
  useEffect(() => startWebAppBuildReconcile({ version: pageVersion }).stop, [pageVersion]);
  return null;
}
