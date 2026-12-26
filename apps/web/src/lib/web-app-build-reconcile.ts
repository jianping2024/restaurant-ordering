/**
 * Sole gate: page build (`getWebAppBuildInfo`) must match the live web version
 * read from uncached `/api/health/live`. Mismatch → clear PWA shell caches once, then reload.
 * `x-mesa-web-version` on any other response is only a hint to ask health: immutable assets
 * replay the header of the build that first served them.
 * No timed polling — lifecycle + piggyback on existing fetch only.
 */

import { WEB_APP_BUILD_VERSION_HEADER } from './web-app-build';

export const WEB_APP_LIVE_HEALTH_PATH = '/api/health/live';

/** sessionStorage: last attempted `pageVersion->liveVersion` reload (loop guard). */
export const WEB_APP_BUILD_RELOAD_ATTEMPT_KEY = 'mesa:web-app-build-reload-attempt';

export function parseLiveHealthVersion(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const version = (body as { version?: unknown }).version;
  if (typeof version !== 'string') return null;
  const trimmed = version.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** Read sole build header from a same-origin response (empty → null). */
export function readWebAppBuildVersionHeader(
  headers: Pick<Headers, 'get'>,
): string | null {
  const raw = headers.get(WEB_APP_BUILD_VERSION_HEADER);
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Whether the page build and live health disagree enough to force a reload.
 * Either side empty → false (local `next dev` often has empty MESA_WEB_VERSION).
 */
export function webAppBuildMismatch(
  pageVersion: string | null | undefined,
  liveVersion: string | null | undefined,
): boolean {
  const page = pageVersion?.trim() ?? '';
  const live = liveVersion?.trim() ?? '';
  if (!page || !live) return false;
  return page !== live;
}

function attemptToken(pageVersion: string, liveVersion: string): string {
  return `${pageVersion.trim()}->${liveVersion.trim()}`;
}

/**
 * Decide whether to reload now. When true, records the attempt so the same
 * page→live pair cannot loop if the document is still stale after reload.
 * Clears the attempt marker when versions already match.
 */
export function takeWebAppBuildReloadDecision(
  pageVersion: string | null | undefined,
  liveVersion: string | null | undefined,
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null,
): { reload: true; pageVersion: string; liveVersion: string } | { reload: false } {
  if (!webAppBuildMismatch(pageVersion, liveVersion)) {
    try {
      storage?.removeItem(WEB_APP_BUILD_RELOAD_ATTEMPT_KEY);
    } catch {
      /* private mode */
    }
    return { reload: false };
  }
  const page = pageVersion!.trim();
  const live = liveVersion!.trim();
  const token = attemptToken(page, live);
  try {
    if (storage?.getItem(WEB_APP_BUILD_RELOAD_ATTEMPT_KEY) === token) {
      return { reload: false };
    }
    storage?.setItem(WEB_APP_BUILD_RELOAD_ATTEMPT_KEY, token);
  } catch {
    /* still reload once this session turn */
  }
  return { reload: true, pageVersion: page, liveVersion: live };
}

export type WebAppBuildStaleReloadHooks = {
  /** Defaults to `window.location.reload`. */
  reloadImpl?: () => void;
  /** Defaults to no-op; UI passes `clearPwaShellCaches` (keeps this module free of SW imports). */
  clearCaches?: () => Promise<void>;
  updateServiceWorker?: () => Promise<void>;
};

/**
 * Clear install-only shell caches (caller-provided), nudge SW update, then reload
 * so navigation hits the network (empty shell cache → no stale HTML).
 */
export async function runWebAppBuildStaleReload(
  hooks: WebAppBuildStaleReloadHooks = {},
): Promise<void> {
  if (hooks.clearCaches) {
    await hooks.clearCaches();
  }
  if (hooks.updateServiceWorker) {
    try {
      await hooks.updateServiceWorker();
    } catch {
      /* ignore */
    }
  } else if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      await reg?.update();
    } catch {
      /* ignore */
    }
  }
  (hooks.reloadImpl ?? (() => window.location.reload()))();
}

let staleReloadInFlight = false;

/**
 * Apply the sole reload decision. Returns true when a reload was started.
 * Concurrent callers share one in-flight reload.
 */
export async function applyWebAppBuildReloadDecision(
  pageVersion: string | null | undefined,
  liveVersion: string | null | undefined,
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null,
  hooks?: WebAppBuildStaleReloadHooks,
): Promise<boolean> {
  const decision = takeWebAppBuildReloadDecision(pageVersion, liveVersion, storage);
  if (!decision.reload) return false;
  if (staleReloadInFlight) return true;
  staleReloadInFlight = true;
  try {
    await runWebAppBuildStaleReload(hooks);
  } finally {
    // Reload unloads the page; if reloadImpl is a test stub, allow another attempt.
    staleReloadInFlight = false;
  }
  return true;
}

export async function fetchLiveHealthVersion(
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  try {
    const res = await fetchImpl(WEB_APP_LIVE_HEALTH_PATH, {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const fromHeader = readWebAppBuildVersionHeader(res.headers);
    if (fromHeader) return fromHeader;
    const body: unknown = await res.json().catch(() => null);
    return parseLiveHealthVersion(body);
  } catch {
    return null;
  }
}

function sameOriginUrl(input: RequestInfo | URL, baseOrigin: string): boolean {
  try {
    const raw =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    return new URL(raw, baseOrigin).origin === baseOrigin;
  } catch {
    return false;
  }
}

/**
 * Sole piggyback: wrap `window.fetch`; a same-origin response whose `x-mesa-web-version`
 * differs from the page build triggers one shared live-health check, and only that answer
 * reaches the reload gate. Matching responses cost nothing and never touch the attempt marker.
 * Returns an uninstall function.
 */
export function installWebAppBuildFetchPiggyback(options: {
  pageVersion: string;
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  /** Defaults to `window.location.origin` (tests inject). */
  pageOrigin?: string;
  fetchImpl?: typeof fetch;
  assignFetch?: (next: typeof fetch) => void;
  getFetch?: () => typeof fetch;
  reloadHooks?: WebAppBuildStaleReloadHooks;
  onReloadStarted?: () => void;
}): () => void {
  const pageVersion = options.pageVersion.trim();
  if (!pageVersion) {
    return () => undefined;
  }

  const getFetch = options.getFetch ?? (() => window.fetch.bind(window));
  const assignFetch =
    options.assignFetch ??
    ((next: typeof fetch) => {
      window.fetch = next;
    });

  const original = options.fetchImpl ?? getFetch();
  let active = true;
  let confirming = false;

  const confirmWithLiveHealth = async () => {
    if (confirming) return;
    confirming = true;
    try {
      const live = await fetchLiveHealthVersion(original);
      if (!active) return;
      const started = await applyWebAppBuildReloadDecision(
        pageVersion,
        live,
        options.storage,
        options.reloadHooks,
      );
      if (started) options.onReloadStarted?.();
    } finally {
      confirming = false;
    }
  };

  const wrapped: typeof fetch = async (input, init) => {
    const res = await original(input, init);
    if (!active) return res;
    try {
      const origin =
        options.pageOrigin ??
        (typeof window !== 'undefined' ? window.location.origin : '');
      if (!origin || !sameOriginUrl(input, origin)) return res;
      if (webAppBuildMismatch(pageVersion, readWebAppBuildVersionHeader(res.headers))) {
        void confirmWithLiveHealth();
      }
    } catch {
      /* ignore probe errors — never break the business fetch */
    }
    return res;
  };

  assignFetch(wrapped);
  return () => {
    active = false;
    assignFetch(original);
  };
}
