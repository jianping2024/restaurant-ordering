import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { hashChainLinkCode, mintChainLinkCode } from '@/lib/chain/chain-link-code';
import { parseChainDateRange, resolveChainDateRange } from '@/lib/chain/chain-date-range';
import {
  buildChainSummary,
  isChainStoreStale,
  type ChainDailyStat,
  type ChainStore,
} from '@/lib/chain/chain-summary';

const NOW = new Date('2026-12-26T14:00:00Z');
const LISBON = 'Europe/Lisbon';
const AZORES = 'Atlantic/Azores';

function store(id: string, patch: Partial<ChainStore> = {}): ChainStore {
  return {
    id,
    name: id,
    slug: id,
    deploymentMode: 'on_prem',
    timezone: LISBON,
    lastSyncedAt: '2026-12-26T13:50:00Z',
    ...patch,
  };
}

function stat(storeId: string, businessDate: string, revenue: number): ChainDailyStat {
  return {
    storeId,
    businessDate,
    revenue,
    dineInRevenue: revenue,
    takeawayRevenue: 0,
    adultCount: 2,
    childCount: 1,
    sessionCount: 1,
  };
}

const summary = (over: Partial<Parameters<typeof buildChainSummary>[0]>) =>
  buildChainSummary({
    ownerName: 'boss',
    stores: [],
    rows: [],
    ledger: [],
    range: { range: 'today' },
    storeId: null,
    now: NOW,
    ...over,
  });

describe('resolveChainDateRange', () => {
  it('resolves presets', () => {
    assert.deepEqual(resolveChainDateRange({ range: '7d' }, LISBON, NOW), { from: '2026-12-20', to: '2026-12-26' });
    assert.deepEqual(resolveChainDateRange({ range: 'yesterday' }, LISBON, NOW), { from: '2026-12-25', to: '2026-12-25' });
    assert.deepEqual(resolveChainDateRange({ range: 'month' }, LISBON, NOW), { from: '2026-12-01', to: '2026-12-26' });
  });

  it('keeps Azores on the previous day between 00:00 and 01:00 Lisbon', () => {
    const now = new Date('2027-01-01T00:30:00Z');
    assert.equal(resolveChainDateRange({ range: 'today' }, LISBON, now).to, '2027-01-01');
    assert.equal(resolveChainDateRange({ range: 'today' }, AZORES, now).to, '2026-12-31');
    assert.equal(resolveChainDateRange({ range: 'month' }, AZORES, now).from, '2026-12-01');
  });
});

describe('parseChainDateRange', () => {
  const parse = (q: string, maxDays?: number) =>
    parseChainDateRange(new URLSearchParams(q), NOW, { maxDays });

  it('defaults to 7d and accepts custom', () => {
    assert.deepEqual(parse(''), { range: '7d' });
    assert.deepEqual(parse('range=custom&from=2026-12-01&to=2026-12-02'), {
      range: 'custom',
      from: '2026-12-01',
      to: '2026-12-02',
    });
  });

  it('rejects unknown, malformed, reversed, future and over-long ranges', () => {
    for (const q of [
      'range=week',
      'range=custom',
      'range=custom&from=2026-02-30&to=2026-03-01',
      'range=custom&from=2026-12-02&to=2026-12-01',
      'range=custom&from=2026-12-26&to=2026-12-27',
    ]) {
      assert.equal(parse(q), null, q);
    }
    assert.notEqual(parse('range=custom&from=2026-09-26&to=2026-12-26', 92), null);
    assert.equal(parse('range=custom&from=2026-09-25&to=2026-12-26', 92), null);
  });
});

describe('isChainStoreStale', () => {
  it('turns stale after 30 minutes, never for cloud', () => {
    assert.equal(isChainStoreStale(store('a', { lastSyncedAt: '2026-12-26T13:30:00Z' }), NOW), false);
    assert.equal(isChainStoreStale(store('a', { lastSyncedAt: '2026-12-26T13:29:59Z' }), NOW), true);
    assert.equal(isChainStoreStale(store('a', { lastSyncedAt: null }), NOW), true);
    assert.equal(isChainStoreStale(store('a', { deploymentMode: 'cloud', lastSyncedAt: null }), NOW), false);
  });
});

describe('buildChainSummary', () => {
  it('sums every store, ranks by revenue, and has no trend', () => {
    const out = summary({
      stores: [store('a'), store('b')],
      rows: [stat('a', '2026-12-26', 0.1), stat('b', '2026-12-26', 0.2)],
    });
    assert.equal(out.totals.revenue, 0.3);
    assert.equal(out.totals.adults + out.totals.children, 6);
    assert.deepEqual(out.stores.map((s) => s.id), ['b', 'a']);
    assert.equal(out.trend, null);
  });

  it('scopes totals and trend to the selected store but lists all stores', () => {
    const out = summary({
      stores: [store('a'), store('b')],
      rows: [stat('a', '2026-12-26', 5), stat('a', '2026-12-25', 7), stat('b', '2026-12-26', 100)],
      range: { range: '7d' },
      storeId: 'a',
    });
    assert.equal(out.totals.revenue, 12);
    assert.equal(out.stores.length, 2);
    assert.deepEqual(out.trend?.map((t) => t.date), ['2026-12-25', '2026-12-26']);
  });

  it('falls back to all stores when the requested store is not visible', () => {
    const out = summary({ stores: [store('a')], storeId: 'someone-else' });
    assert.equal(out.storeId, null);
    assert.equal(out.trend, null);
  });

  it('distinguishes a real zero from missing data', () => {
    const out = summary({
      stores: [store('fresh'), store('dead', { lastSyncedAt: '2026-12-25T20:00:00Z' }), store('never', { lastSyncedAt: null })],
    });
    const revenue = Object.fromEntries(out.stores.map((s) => [s.id, s.revenue]));
    assert.deepEqual(revenue, { fresh: 0, dead: null, never: null });
    assert.equal(out.missingStoreCount, 2);
  });

  it('returns an empty overview for an owner without stores', () => {
    const out = summary({});
    assert.deepEqual(out.stores, []);
    assert.equal(out.totals.revenue, 0);
  });
});

describe('chain link code', () => {
  it('mints readable codes and ignores case, spaces and dashes', () => {
    const code = mintChainLinkCode();
    assert.match(code, /^[2-9A-HJKMNP-Z]{8}$/);
    assert.equal(hashChainLinkCode(` ${code.slice(0, 4).toLowerCase()}-${code.slice(4)} `), hashChainLinkCode(code));
    for (const bad of [null, 12345678, '', 'ABC', 'ABCDEFG0']) assert.equal(hashChainLinkCode(bad), null);
  });
});
