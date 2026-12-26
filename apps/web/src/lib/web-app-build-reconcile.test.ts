import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  WEB_APP_BUILD_RELOAD_ATTEMPT_KEY,
  WEB_APP_LIVE_HEALTH_PATH,
  applyWebAppBuildReloadDecision,
  installWebAppBuildFetchPiggyback,
  parseLiveHealthVersion,
  readWebAppBuildVersionHeader,
  takeWebAppBuildReloadDecision,
  webAppBuildMismatch,
} from './web-app-build-reconcile.ts';

const BUILD_HEADER = 'x-mesa-web-version';

function memoryStorage(seed: Record<string, string> = {}): Storage {
  const map = new Map(Object.entries(seed));
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
    removeItem(key: string) {
      map.delete(key);
    },
    key() {
      return null;
    },
  } as Storage;
}

describe('webAppBuildMismatch', () => {
  it('false when either side empty', () => {
    assert.equal(webAppBuildMismatch('', 'abc'), false);
    assert.equal(webAppBuildMismatch('abc', ''), false);
    assert.equal(webAppBuildMismatch(undefined, 'abc'), false);
  });

  it('true only when both non-empty and unequal', () => {
    assert.equal(webAppBuildMismatch('a', 'a'), false);
    assert.equal(webAppBuildMismatch(' a ', 'a'), false);
    assert.equal(webAppBuildMismatch('old', 'new'), true);
  });
});

describe('parseLiveHealthVersion', () => {
  it('reads trimmed version string', () => {
    assert.equal(parseLiveHealthVersion({ ok: true, status: 'live', version: '  v1  ' }), 'v1');
    assert.equal(parseLiveHealthVersion({ version: '' }), null);
    assert.equal(parseLiveHealthVersion(null), null);
  });
});

describe('readWebAppBuildVersionHeader', () => {
  it('reads sole header', () => {
    const headers = new Headers({ [BUILD_HEADER]: '  build-1  ' });
    assert.equal(readWebAppBuildVersionHeader(headers), 'build-1');
    assert.equal(readWebAppBuildVersionHeader(new Headers()), null);
  });
});

describe('takeWebAppBuildReloadDecision', () => {
  it('reloads once then blocks the same page->live pair', () => {
    const storage = memoryStorage();
    const first = takeWebAppBuildReloadDecision('old', 'new', storage);
    assert.deepEqual(first, { reload: true, pageVersion: 'old', liveVersion: 'new' });
    assert.equal(storage.getItem(WEB_APP_BUILD_RELOAD_ATTEMPT_KEY), 'old->new');
    const second = takeWebAppBuildReloadDecision('old', 'new', storage);
    assert.deepEqual(second, { reload: false });
  });

  it('clears attempt when versions match', () => {
    const storage = memoryStorage({ [WEB_APP_BUILD_RELOAD_ATTEMPT_KEY]: 'old->new' });
    assert.deepEqual(takeWebAppBuildReloadDecision('new', 'new', storage), { reload: false });
    assert.equal(storage.getItem(WEB_APP_BUILD_RELOAD_ATTEMPT_KEY), null);
  });
});

describe('applyWebAppBuildReloadDecision', () => {
  it('clears caches then invokes reloadImpl once for a mismatch', async () => {
    const storage = memoryStorage();
    let reloads = 0;
    let clears = 0;
    const started = await applyWebAppBuildReloadDecision('old', 'new', storage, {
      clearCaches: async () => {
        clears += 1;
      },
      reloadImpl: () => {
        reloads += 1;
      },
    });
    assert.equal(started, true);
    assert.equal(clears, 1);
    assert.equal(reloads, 1);
    const again = await applyWebAppBuildReloadDecision('old', 'new', storage, {
      clearCaches: async () => {
        clears += 1;
      },
      reloadImpl: () => {
        reloads += 1;
      },
    });
    assert.equal(again, false);
    assert.equal(clears, 1);
    assert.equal(reloads, 1);
  });
});

describe('installWebAppBuildFetchPiggyback', () => {
  const FONT = '/_next/static/media/Jost-Bold.woff';
  const API = '/api/restaurants/demo/tables';

  /** One document load: installs the wrapper, fetches each URL, reports reloads + health hits. */
  async function loadPage(input: {
    pageVersion: string;
    liveVersion: string;
    headerByUrl: Record<string, string>;
    storage: Storage;
  }) {
    let reloads = 0;
    let healthChecks = 0;
    let current = (async (url: string) => {
      if (url === WEB_APP_LIVE_HEALTH_PATH) healthChecks += 1;
      const version =
        url === WEB_APP_LIVE_HEALTH_PATH ? input.liveVersion : input.headerByUrl[url]!;
      return new Response('{}', { headers: { [BUILD_HEADER]: version } });
    }) as typeof fetch;
    const uninstall = installWebAppBuildFetchPiggyback({
      pageVersion: input.pageVersion,
      storage: input.storage,
      pageOrigin: 'https://store.test',
      getFetch: () => current,
      assignFetch: (next) => {
        current = next;
      },
      reloadHooks: {
        reloadImpl: () => {
          reloads += 1;
        },
      },
    });
    for (const url of Object.keys(input.headerByUrl)) {
      await current(url);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    uninstall();
    return { reloads, healthChecks };
  }

  it('never reloads when an immutable asset replays an older build header', async () => {
    const storage = memoryStorage();
    for (let load = 0; load < 5; load += 1) {
      const result = await loadPage({
        pageVersion: 'new',
        liveVersion: 'new',
        headerByUrl: { [API]: 'new', [FONT]: 'old' },
        storage,
      });
      assert.deepEqual(result, { reloads: 0, healthChecks: 1 });
    }
  });

  it('reloads once for a real upgrade, even if a cached asset still matches the page', async () => {
    const storage = memoryStorage();
    const input = {
      pageVersion: 'old',
      liveVersion: 'new',
      headerByUrl: { [API]: 'new', [FONT]: 'old' },
      storage,
    };
    assert.equal((await loadPage(input)).reloads, 1);
    // Document still stale after the reload: the attempt marker must hold.
    assert.equal((await loadPage(input)).reloads, 0);
  });

  it('adds no health request while versions match', async () => {
    const result = await loadPage({
      pageVersion: 'new',
      liveVersion: 'new',
      headerByUrl: { [API]: 'new' },
      storage: memoryStorage(),
    });
    assert.deepEqual(result, { reloads: 0, healthChecks: 0 });
  });
});
