import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import {
  WEB_APP_BUILD_RELOAD_ATTEMPT_KEY,
  WEB_APP_LIVE_HEALTH_PATH,
  holdWebAppReload,
  startWebAppBuildReconcile,
  takeWebAppBuildReloadDecision,
  webAppBuildMismatch,
} from './web-app-build-reconcile.ts';

const HEADER = 'x-mesa-web-version';
const API = '/api/restaurants/demo/tables';
const FONT = '/_next/static/media/Jost-Bold.woff';

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
}

/** Lets pending promises and zero-delay timers run. */
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 5));

type Field = { isConnected: boolean; type: string; value: string };

/** One open document served by `server`. */
function openPage(input: {
  version: string;
  server: { live: string; headers?: Record<string, string>; hold?: Promise<void>; ok?: boolean };
  storage?: ReturnType<typeof memoryStorage>;
  beforeReload?: () => Promise<void>;
}) {
  const seen = { reloads: 0, health: 0 };
  const listeners = new Map<string, Set<(e: Event) => void>>();
  const page = {
    location: { origin: 'https://store.test', reload: () => void (seen.reloads += 1) },
    document: {
      visibilityState: 'visible' as DocumentVisibilityState,
      addEventListener: (type: string, fn: (e: Event) => void) => {
        listeners.set(type, (listeners.get(type) ?? new Set()).add(fn));
      },
      removeEventListener: (type: string, fn: (e: Event) => void) => void listeners.get(type)?.delete(fn),
    },
    fetch: (async (url: string, init?: RequestInit) => {
      if (url === WEB_APP_LIVE_HEALTH_PATH) {
        seen.health += 1;
        return Response.json({ version: input.server.live });
      }
      if (init?.method === 'POST') await input.server.hold;
      return new Response('{}', {
        status: input.server.ok === false ? 500 : 200,
        headers: { [HEADER]: input.server.headers?.[url] ?? input.server.live },
      });
    }) as typeof fetch,
  };
  const reconcile = startWebAppBuildReconcile({
    version: input.version,
    storage: input.storage ?? memoryStorage(),
    beforeReload: input.beforeReload,
    page: page as never,
  });
  stops.push(reconcile.stop);
  const emit = (type: string, target?: Field) =>
    listeners.get(type)?.forEach((fn) => fn({ target } as unknown as Event));
  return { page, seen, emit, reconcile, listeners };
}

let stops: Array<() => void> = [];
afterEach(() => {
  stops.forEach((stop) => stop());
  stops = [];
});

/** Past the settle delay. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 1050));

describe('decision', () => {
  it('needs two known, different versions', () => {
    assert.equal(webAppBuildMismatch('', 'a'), false);
    assert.equal(webAppBuildMismatch('a', null), false);
    assert.equal(webAppBuildMismatch(' a ', 'a'), false);
    assert.equal(webAppBuildMismatch('old', 'new'), true);
  });

  it('allows one reload per version pair, and forgets it once they match', () => {
    const storage = memoryStorage();
    assert.equal(takeWebAppBuildReloadDecision('old', 'new', storage), true);
    assert.equal(takeWebAppBuildReloadDecision('old', 'new', storage), false);
    assert.equal(takeWebAppBuildReloadDecision('old', null, storage), false);
    assert.equal(storage.getItem(WEB_APP_BUILD_RELOAD_ATTEMPT_KEY), 'old->new');
    assert.equal(takeWebAppBuildReloadDecision('new', 'new', storage), false);
    assert.equal(storage.getItem(WEB_APP_BUILD_RELOAD_ATTEMPT_KEY), null);
  });
});

describe('an idle page', () => {
  it('reloads once after an upgrade, on any fetch, after the app cleanup', async () => {
    const server = { live: 'old' };
    let cleaned = 0;
    const { page, seen } = openPage({
      version: 'old',
      server,
      beforeReload: async () => {
        assert.equal(seen.reloads, 0);
        cleaned += 1;
      },
    });
    await flush();
    await page.fetch(API);
    await flush();
    assert.deepEqual(seen, { reloads: 0, health: 1 });
    server.live = 'new';
    await page.fetch(API);
    await flush();
    await page.fetch(API);
    await flush();
    assert.equal(seen.reloads, 1);
    assert.equal(cleaned, 1);
  });

  it('checks when the tab becomes visible', async () => {
    const server = { live: 'old' };
    const { seen, emit } = openPage({ version: 'old', server });
    await flush();
    server.live = 'new';
    emit('visibilitychange');
    await flush();
    assert.equal(seen.reloads, 1);
  });

  it('never reloads because a cached asset replays an older header', async () => {
    const storage = memoryStorage();
    for (let load = 0; load < 5; load += 1) {
      const { page, seen } = openPage({
        version: 'new',
        server: { live: 'new', headers: { [FONT]: 'old' } },
        storage,
      });
      await page.fetch(FONT);
      await flush();
      assert.equal(seen.reloads, 0);
    }
  });

  it('does nothing without a version, and stop restores fetch', async () => {
    const none = openPage({ version: '', server: { live: 'new' } });
    await flush();
    assert.deepEqual(none.seen, { reloads: 0, health: 0 });
    const page = openPage({ version: 'old', server: { live: 'old' } });
    await flush();
    const observed = page.page.fetch;
    page.reconcile.stop();
    assert.notEqual(page.page.fetch, observed);
    assert.equal([...page.listeners.values()].every((set) => set.size === 0), true);
  });
});

describe('a page with unfinished work', () => {
  it('waits for an open dialog or unsaved form, then reloads by itself', async () => {
    const release = holdWebAppReload();
    const { seen } = openPage({ version: 'old', server: { live: 'new' } });
    await flush();
    assert.equal(seen.reloads, 0);
    release();
    await flush();
    assert.equal(seen.reloads, 0, 'the dialog that closed may be starting a request');
    await settle();
    assert.equal(seen.reloads, 1);
  });

  it('waits until a typed field is saved; a failed save keeps waiting', async () => {
    const server = { live: 'old', ok: true };
    const { page, seen, emit } = openPage({ version: 'old', server });
    await flush();
    emit('input', { isConnected: true, type: 'text', value: 'half' });
    server.live = 'new';
    await page.fetch(API);
    await settle();
    server.ok = false;
    await page.fetch(API, { method: 'POST' });
    await settle();
    assert.equal(seen.reloads, 0);
    server.ok = true;
    await page.fetch(API, { method: 'POST' });
    await settle();
    assert.equal(seen.reloads, 1);
  });

  it('is not held by a search box, a cleared field, or a field that is gone', async () => {
    const server = { live: 'old' };
    const { page, seen, emit } = openPage({ version: 'old', server });
    await flush();
    emit('input', { isConnected: true, type: 'search', value: 'soup' });
    emit('input', { isConnected: true, type: 'text', value: '' });
    emit('input', { isConnected: false, type: 'text', value: 'x' });
    server.live = 'new';
    await page.fetch(API);
    await flush();
    assert.equal(seen.reloads, 1);
  });

  it('never cuts off a write in flight', async () => {
    let finish = () => {};
    const server = { live: 'old', hold: new Promise<void>((resolve) => (finish = resolve)) };
    const { page, seen } = openPage({ version: 'old', server });
    await flush();
    server.live = 'new';
    const write = page.fetch(API, { method: 'POST' });
    await page.fetch(API);
    await settle();
    assert.equal(seen.reloads, 0);
    finish();
    await write;
    await settle();
    assert.equal(seen.reloads, 1);
  });
});
