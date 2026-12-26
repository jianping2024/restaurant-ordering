/**
 * Sole gate that moves an open page (tenant web and Ops) to the build now being served.
 *
 * Only the uncached `/api/health/live` decides. `x-mesa-web-version` on any other same-origin
 * response is a hint to ask health: immutable assets replay the header of the build that first
 * served them. No timed polling — page load, tab visible, and fetches the page makes anyway.
 *
 * A page with unfinished work waits: an open overlay or unsaved form (`holdWebAppReload`), a write
 * still in flight, or a field edited since the last successful write. It reloads once that is over.
 */

import { WEB_APP_BUILD_VERSION_HEADER } from './web-app-build';

export const WEB_APP_LIVE_HEALTH_PATH = '/api/health/live';

/** sessionStorage: last attempted `pageVersion->liveVersion` reload (loop guard). */
export const WEB_APP_BUILD_RELOAD_ATTEMPT_KEY = 'mesa:web-app-build-reload-attempt';

/** Lets a follow-up request or dialog start before the page is judged idle. */
const SETTLE_MS = 1000;

type AttemptStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const holds = new Set<symbol>();
const releaseListeners = new Set<() => void>();

/** Keeps the page from reloading itself until the returned release is called. */
export function holdWebAppReload(): () => void {
  const hold = Symbol('web-app-reload-hold');
  holds.add(hold);
  return () => {
    if (holds.delete(hold)) releaseListeners.forEach((listener) => listener());
  };
}

function trimmedOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** Either side unknown → false (local `next dev` has no version). */
export function webAppBuildMismatch(
  pageVersion: string | null | undefined,
  liveVersion: string | null | undefined,
): boolean {
  const page = trimmedOrNull(pageVersion);
  const live = trimmedOrNull(liveVersion);
  return page !== null && live !== null && page !== live;
}

/**
 * True once per page→live pair, so a document that is still stale after reloading cannot loop.
 * Matching versions clear the record.
 */
export function takeWebAppBuildReloadDecision(
  pageVersion: string,
  liveVersion: string | null,
  storage: AttemptStorage | null,
): boolean {
  try {
    if (!webAppBuildMismatch(pageVersion, liveVersion)) {
      if (liveVersion) storage?.removeItem(WEB_APP_BUILD_RELOAD_ATTEMPT_KEY);
      return false;
    }
    const attempt = `${pageVersion.trim()}->${liveVersion!.trim()}`;
    if (storage?.getItem(WEB_APP_BUILD_RELOAD_ATTEMPT_KEY) === attempt) return false;
    storage?.setItem(WEB_APP_BUILD_RELOAD_ATTEMPT_KEY, attempt);
    return true;
  } catch {
    // Without the record a stale document would loop, so do not reload by itself.
    return false;
  }
}

async function fetchLiveVersion(fetchImpl: typeof fetch): Promise<string | null> {
  try {
    const res = await fetchImpl(WEB_APP_LIVE_HEALTH_PATH, {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return trimmedOrNull(((await res.json()) as { version?: unknown } | null)?.version);
  } catch {
    return null;
  }
}

/** A search box holds a filter, not work that would be lost. */
function holdsTypedWork(el: EventTarget): boolean {
  const field = el as HTMLInputElement;
  return field.isConnected && field.type !== 'search' && field.value !== '';
}

export type WebAppBuildReconcileOptions = {
  /** Version rendered into this document. */
  version: string;
  /** App-specific cleanup awaited before the reload. */
  beforeReload?: () => Promise<void>;
  /** Browser surface; tests pass a fake. */
  page?: Pick<Window, 'fetch'> & {
    document: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;
    location: Pick<Location, 'origin' | 'reload'>;
  };
  storage?: AttemptStorage | null;
};

function sessionStorageOrNull(): AttemptStorage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** Start once per document. `check` asks health now; `stop` restores `fetch` and all listeners. */
export function startWebAppBuildReconcile(options: WebAppBuildReconcileOptions): {
  check: () => Promise<void>;
  stop: () => void;
} {
  const page = options.page ?? window;
  const storage = options.storage !== undefined ? options.storage : sessionStorageOrNull();
  const { version } = options;
  if (!version.trim()) return { check: async () => undefined, stop: () => undefined };

  const originalFetch = page.fetch;
  const callFetch: typeof fetch = (input, init) => originalFetch.call(page, input, init);
  /** Edited field → order of its last edit, compared with when a write started. */
  const edited = new Map<EventTarget, number>();
  let editSeq = 0;
  let writes = 0;
  /** A newer build is live but the page was busy. */
  let waiting = false;
  let checking = false;
  let stopped = false;
  let settleTimer: ReturnType<typeof setTimeout> | null = null;

  const busy = () => holds.size > 0 || writes > 0 || Array.from(edited.keys()).some(holdsTypedWork);

  const check = async () => {
    if (checking || stopped) return;
    checking = true;
    try {
      const live = await fetchLiveVersion(callFetch);
      if (stopped) return;
      waiting = webAppBuildMismatch(version, live) && busy();
      if (waiting || !takeWebAppBuildReloadDecision(version, live, storage)) return;
      await options.beforeReload?.();
      page.location.reload();
    } finally {
      checking = false;
    }
  };

  /** Something that kept the page busy may be over. */
  const settle = () => {
    if (!waiting || stopped) return;
    if (settleTimer) clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      if (waiting && !busy()) void check();
    }, SETTLE_MS);
  };

  const isSameOrigin = (input: RequestInfo | URL) => {
    try {
      const url = input instanceof Request ? input.url : String(input);
      return new URL(url, page.location.origin).origin === page.location.origin;
    } catch {
      return false;
    }
  };

  const observedFetch: typeof fetch = async (input, init) => {
    if (!isSameOrigin(input)) return callFetch(input, init);
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const isWrite = method !== 'GET' && method !== 'HEAD';
    const startedAt = editSeq;
    if (isWrite) writes += 1;
    try {
      const res = await callFetch(input, init);
      if (isWrite && res.ok) {
        edited.forEach((seq, el) => {
          if (seq <= startedAt) edited.delete(el);
        });
      }
      if (!waiting && webAppBuildMismatch(version, res.headers.get(WEB_APP_BUILD_VERSION_HEADER))) {
        // After the caller has handled the response, so its dialog or next request counts.
        setTimeout(() => void check(), 0);
      }
      return res;
    } finally {
      if (isWrite) writes -= 1;
      settle();
    }
  };

  const onInput = (event: Event) => {
    if (event.target) edited.set(event.target, ++editSeq);
  };
  const onVisible = () => {
    if (page.document.visibilityState === 'visible') void check();
  };

  page.fetch = observedFetch;
  page.document.addEventListener('input', onInput, true);
  page.document.addEventListener('focusout', settle, true);
  page.document.addEventListener('visibilitychange', onVisible);
  releaseListeners.add(settle);
  void check();

  return {
    check,
    stop: () => {
      stopped = true;
      if (settleTimer) clearTimeout(settleTimer);
      if (page.fetch === observedFetch) page.fetch = originalFetch;
      page.document.removeEventListener('input', onInput, true);
      page.document.removeEventListener('focusout', settle, true);
      page.document.removeEventListener('visibilitychange', onVisible);
      releaseListeners.delete(settle);
    },
  };
}
