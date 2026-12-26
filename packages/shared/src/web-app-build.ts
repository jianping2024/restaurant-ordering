/**
 * Sole runtime identity of a web process, tenant web or Ops (on-prem / central pack id, or Vercel
 * git SHA). Both images take it as `MESA_WEB_VERSION`.
 * Do not read package.json, current.json, or manifest.json here.
 *
 * Safe for client + Edge — no `next/server` import.
 */
export type WebAppBuildInfo = {
  version: string;
};

/**
 * Sole response header for piggyback build freshness (middleware stamps; client
 * `WebAppBuildReconcile` reads on same-origin fetch). Lowercase form matches
 * `Headers.get`. Do not mint a second header name.
 */
export const WEB_APP_BUILD_VERSION_HEADER = 'x-mesa-web-version';

/**
 * Only getter for web build version — health, settings footer, PWA shell SW
 * (`buildPwaShellServiceWorkerScript` / register `?v=`), and middleware stamp
 * all call this. Do not mint a parallel MESA_PWA_* / shell-only version env.
 */
export function getWebAppBuildInfo(): WebAppBuildInfo {
  const fromEnv = process.env.MESA_WEB_VERSION?.trim();
  if (fromEnv) return { version: fromEnv };

  const vercel = process.env.VERCEL_GIT_COMMIT_SHA?.trim();
  if (vercel) return { version: vercel.slice(0, 7) };

  return { version: '' };
}

/** Body of `/api/health/live` in both apps: the process answers HTTP, and which build it is. */
export function liveHealthBody(): { ok: true; status: 'live'; version: string } {
  return { ok: true, status: 'live', version: getWebAppBuildInfo().version };
}

/** Stamp the sole build header when version is non-empty; no-op otherwise. */
export function applyWebAppBuildVersionHeader(headers: {
  set: (name: string, value: string) => void;
}): void {
  const { version } = getWebAppBuildInfo();
  if (version) {
    headers.set(WEB_APP_BUILD_VERSION_HEADER, version);
  }
}
