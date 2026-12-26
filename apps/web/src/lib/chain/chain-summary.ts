import { calendarDateInTimezone, RESTAURANT_TIMEZONE_DEFAULT } from '@/lib/zoned-time';
import { sumChainLedgerTotals, type ChainLedgerTotals } from '@/lib/chain/chain-ledger';
import { resolveChainDateRange, type ChainDateRange } from '@/lib/chain/chain-date-range';

export type ChainStore = {
  id: string;
  name: string;
  slug: string;
  deploymentMode: 'cloud' | 'on_prem';
  timezone: string;
  /** Last successful data sync; always null for cloud stores (read live). */
  lastSyncedAt: string | null;
};

export type ChainDailyStat = {
  storeId: string;
  businessDate: string;
  revenue: number;
  dineInRevenue: number;
  takeawayRevenue: number;
  adultCount: number;
  childCount: number;
  sessionCount: number;
};

const CHAIN_SYNC_STALE_MINUTES = 30;

export function isChainStoreStale(
  store: Pick<ChainStore, 'deploymentMode' | 'lastSyncedAt'>,
  now: Date,
): boolean {
  if (store.deploymentMode === 'cloud') return false;
  if (!store.lastSyncedAt) return true;
  return now.getTime() - Date.parse(store.lastSyncedAt) > CHAIN_SYNC_STALE_MINUTES * 60_000;
}

function sumStats(rows: ChainDailyStat[]) {
  const cents = (pick: (r: ChainDailyStat) => number) =>
    rows.reduce((s, r) => s + Math.round(pick(r) * 100), 0) / 100;
  const count = (pick: (r: ChainDailyStat) => number) => rows.reduce((s, r) => s + pick(r), 0);
  return {
    revenue: cents((r) => r.revenue),
    dineInRevenue: cents((r) => r.dineInRevenue),
    takeawayRevenue: cents((r) => r.takeawayRevenue),
    adults: count((r) => r.adultCount),
    children: count((r) => r.childCount),
    tables: count((r) => r.sessionCount),
  };
}

/** Compact overview for the mini program. `rows` must already be limited to each store's window. */
export function buildChainSummary(input: {
  ownerName: string;
  stores: ChainStore[];
  rows: ChainDailyStat[];
  ledger: ChainLedgerTotals[];
  range: ChainDateRange;
  storeId: string | null;
  now: Date;
}) {
  const { stores, rows, range, now } = input;
  const active = stores.find((s) => s.id === input.storeId) ?? null;
  const window = resolveChainDateRange(range, active?.timezone ?? RESTAURANT_TIMEZONE_DEFAULT, now);

  const storeRows = stores
    .map((store) => {
      const own = rows.filter((r) => r.storeId === store.id);
      const { from } = resolveChainDateRange(range, store.timezone, now);
      // No row is a real zero only if the store synced since the window opened.
      const syncedInWindow =
        store.deploymentMode === 'cloud' ||
        (store.lastSyncedAt !== null &&
          calendarDateInTimezone(new Date(store.lastSyncedAt), store.timezone) >= from);
      const known = own.length > 0 || syncedInWindow;
      const total = sumStats(own);
      return {
        id: store.id,
        name: store.name,
        syncedAt: store.deploymentMode === 'cloud' ? now.toISOString() : store.lastSyncedAt,
        stale: isChainStoreStale(store, now),
        revenue: known ? total.revenue : null,
        guests: known ? total.adults + total.children : null,
        tables: known ? total.tables : null,
      };
    })
    .sort((a, b) => (b.revenue ?? -1) - (a.revenue ?? -1) || a.name.localeCompare(b.name));

  const scopedStores = active ? storeRows.filter((s) => s.id === active.id) : storeRows;
  const ledger = sumChainLedgerTotals(
    active ? input.ledger.filter((l) => l.storeId === active.id) : input.ledger,
  );
  const scopedRows = active ? rows.filter((r) => r.storeId === active.id) : rows;

  return {
    generatedAt: now.toISOString(),
    ownerName: input.ownerName,
    range: range.range,
    from: window.from,
    to: window.to,
    storeId: active?.id ?? null,
    totals: sumStats(scopedRows),
    abnormal: {
      total: ledger.abnormal,
      high: ledger.high,
      pending: ledger.pending,
      amountImpact: ledger.amountImpact,
    },
    missingStoreCount: scopedStores.filter((s) => s.revenue === null).length,
    stores: storeRows,
    trend: active
      ? scopedRows
          .map((r) => ({
            date: r.businessDate,
            revenue: r.revenue,
            guests: r.adultCount + r.childCount,
            tables: r.sessionCount,
          }))
          .sort((a, b) => a.date.localeCompare(b.date))
      : null,
  };
}
