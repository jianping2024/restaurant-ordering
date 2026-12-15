'use client';

import { useMemo, useState } from 'react';
import { DatePicker, DATE_PICKER_COMPACT_TRIGGER_CLASS } from '@mesa/ui';
import { AppearanceChromeGroup } from '@/components/ui/AppearanceChromeGroup';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { ListPaginationBar, type ListPaginationBarLabels } from '@/components/ui/ListPaginationBar';
import { ProductTopBarBrand, ProductTopBarTrailing } from '@/components/ui/ProductTopBarChrome';
import { RightPushPanel } from '@/components/ui/RightPushPanel';
import { type ListPageSize } from '@/lib/paginate-list';
import {
  CHAIN_STORES,
  DAILY_STORE_STATS,
  DEMO_MONTH_START,
  DEMO_SEVEN_DAYS_AGO,
  DEMO_TODAY,
  DISH_RANKING_ENTRIES,
  SYNCED_TABLE_SESSIONS,
  type OrderingChannel,
  type PaymentMethod,
  type RankingPeriod,
  type StoreId,
  type SyncedTableSession,
} from './mock-data';

function formatEur(value: number): string {
  return `€${value.toLocaleString('pt-PT', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatEurCompact(value: number): string {
  return `€${Math.round(value).toLocaleString('pt-PT')}`;
}

function formatShortDate(iso: string): string {
  return iso.slice(5); // MM-DD
}

const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  MULTIBANCO: '刷卡 MB',
  CASH: '现金',
  MIXED: '混合收款',
};

const PERIOD_MULTIPLIER: Record<RankingPeriod, number> = {
  month: 1,
  quarter: 2.85,
  year: 11.4,
};

const PERIOD_LABELS: Record<RankingPeriod, string> = {
  month: '本月',
  quarter: '本季',
  year: '本年',
};

const PAGINATION_LABELS = (page: number, totalPages: number, total: number): ListPaginationBarLabels => ({
  pageInfo: `第 ${page} / ${totalPages} 页 · 共 ${total} 条`,
  pageSizeLabel: '每页',
  pageFirst: '第一页',
  pagePrev: '上一页',
  pageNext: '下一页',
  pageLast: '最后一页',
});

export function ChainBossDemoClient() {
  const [selectedStore, setSelectedStore] = useState<StoreId>('all');
  const [startDate, setStartDate] = useState<string>(DEMO_SEVEN_DAYS_AGO);
  const [endDate, setEndDate] = useState<string>(DEMO_TODAY);

  // Table sessions filter + pagination
  const [channelFilter, setChannelFilter] = useState<'all' | OrderingChannel>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sessionPage, setSessionPage] = useState(1);
  const [sessionPageSize, setSessionPageSize] = useState<ListPageSize>(10);
  const [activeSession, setActiveSession] = useState<SyncedTableSession | null>(null);

  // Dish ranking period + sort + pagination (absolute ranks kept)
  const [rankingPeriod, setRankingPeriod] = useState<RankingPeriod>('month');
  const [rankingSort, setRankingSort] = useState<'desc' | 'asc'>('desc');
  const [rankingPage, setRankingPage] = useState(1);
  const [rankingPageSize, setRankingPageSize] = useState<ListPageSize>(10);

  // Active trend day hover/selection
  const [focusedDate, setFocusedDate] = useState<string | null>(null);

  const isTodayOnly = startDate === DEMO_TODAY && endDate === DEMO_TODAY;

  const activePreset: 'today' | '7d' | 'month' | 'custom' =
    isTodayOnly
      ? 'today'
      : startDate === DEMO_SEVEN_DAYS_AGO && endDate === DEMO_TODAY
        ? '7d'
        : startDate === DEMO_MONTH_START && endDate === DEMO_TODAY
          ? 'month'
          : 'custom';

  const applyPreset = (preset: 'today' | '7d' | 'month') => {
    if (preset === 'today') {
      setStartDate(DEMO_TODAY);
      setEndDate(DEMO_TODAY);
    } else if (preset === '7d') {
      setStartDate(DEMO_SEVEN_DAYS_AGO);
      setEndDate(DEMO_TODAY);
    } else {
      setStartDate(DEMO_MONTH_START);
      setEndDate(DEMO_TODAY);
    }
    setSessionPage(1);
    setFocusedDate(null);
  };

  // Filter daily stats by date range (and store)
  const rangeStatsAllStores = useMemo(
    () =>
      DAILY_STORE_STATS.filter(
        (row) => row.businessDate >= startDate && row.businessDate <= endDate,
      ),
    [startDate, endDate],
  );

  const rangeStatsScoped = useMemo(
    () =>
      selectedStore === 'all'
        ? rangeStatsAllStores
        : rangeStatsAllStores.filter((row) => row.storeId === selectedStore),
    [rangeStatsAllStores, selectedStore],
  );

  // Per-store rollup in current date range
  const storeRollups = useMemo(() => {
    return CHAIN_STORES.map((store) => {
      const rows = rangeStatsAllStores.filter((r) => r.storeId === store.id);
      const revenue = rows.reduce((sum, r) => sum + r.revenue, 0);
      const dineInRevenue = rows.reduce((sum, r) => sum + r.dineInRevenue, 0);
      const takeawayRevenue = rows.reduce((sum, r) => sum + r.takeawayRevenue, 0);
      const adultCount = rows.reduce((sum, r) => sum + r.adultCount, 0);
      const childCount = rows.reduce((sum, r) => sum + r.childCount, 0);
      const sessionCount = rows.reduce((sum, r) => sum + r.sessionCount, 0);
      return {
        ...store,
        revenue,
        dineInRevenue,
        takeawayRevenue,
        adultCount,
        childCount,
        totalGuests: adultCount + childCount,
        sessionCount,
      };
    });
  }, [rangeStatsAllStores]);

  // Scoped totals
  const totals = useMemo(() => {
    const revenue = rangeStatsScoped.reduce((s, r) => s + r.revenue, 0);
    const dineInRevenue = rangeStatsScoped.reduce((s, r) => s + r.dineInRevenue, 0);
    const takeawayRevenue = rangeStatsScoped.reduce((s, r) => s + r.takeawayRevenue, 0);
    const adultCount = rangeStatsScoped.reduce((s, r) => s + r.adultCount, 0);
    const childCount = rangeStatsScoped.reduce((s, r) => s + r.childCount, 0);
    const sessionCount = rangeStatsScoped.reduce((s, r) => s + r.sessionCount, 0);
    const totalGuests = adultCount + childCount;
    const avgPerGuest = totalGuests > 0 ? revenue / totalGuests : 0;
    const avgPerSession = sessionCount > 0 ? revenue / sessionCount : 0;

    const uncollected = isTodayOnly
      ? selectedStore === 'all'
        ? CHAIN_STORES.reduce((s, st) => s + st.todayUncollected, 0)
        : (CHAIN_STORES.find((st) => st.id === selectedStore)?.todayUncollected ?? 0)
      : 0;

    return {
      revenue,
      uncollected,
      dineInRevenue,
      takeawayRevenue,
      adultCount,
      childCount,
      totalGuests,
      sessionCount,
      avgPerGuest,
      avgPerSession,
      dineInPct: revenue > 0 ? Math.round((dineInRevenue / revenue) * 100) : 0,
      takeawayPct: revenue > 0 ? 100 - Math.round((dineInRevenue / revenue) * 100) : 0,
    };
  }, [rangeStatsScoped, isTodayOnly, selectedStore]);

  // Daily trend series for single-store mode (or aggregate)
  const dailyTrend = useMemo(() => {
    const byDate = new Map<
      string,
      { businessDate: string; revenue: number; guests: number; sessions: number }
    >();
    for (const row of rangeStatsScoped) {
      const prev = byDate.get(row.businessDate) ?? {
        businessDate: row.businessDate,
        revenue: 0,
        guests: 0,
        sessions: 0,
      };
      prev.revenue += row.revenue;
      prev.guests += row.adultCount + row.childCount;
      prev.sessions += row.sessionCount;
      byDate.set(row.businessDate, prev);
    }
    return Array.from(byDate.values()).sort((a, b) =>
      a.businessDate.localeCompare(b.businessDate),
    );
  }, [rangeStatsScoped]);

  const maxTrendRevenue = useMemo(
    () => Math.max(1, ...dailyTrend.map((d) => d.revenue)),
    [dailyTrend],
  );

  const focusedTrendPoint = useMemo(() => {
    if (dailyTrend.length === 0) return null;
    if (focusedDate) {
      return dailyTrend.find((d) => d.businessDate === focusedDate) ?? dailyTrend[dailyTrend.length - 1];
    }
    return dailyTrend[dailyTrend.length - 1];
  }, [dailyTrend, focusedDate]);

  // Filtered table sessions
  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return SYNCED_TABLE_SESSIONS.filter((s) => {
      if (selectedStore !== 'all' && s.storeId !== selectedStore) return false;
      if (s.businessDate < startDate || s.businessDate > endDate) return false;
      if (channelFilter !== 'all' && s.channel !== channelFilter) return false;
      if (q) {
        const hitTable = s.displayName.toLowerCase().includes(q);
        const hitStore = s.storeName.toLowerCase().includes(q);
        const hitDish = s.items.some(
          (i) => i.nameZh.toLowerCase().includes(q) || i.namePt.toLowerCase().includes(q),
        );
        if (!hitTable && !hitStore && !hitDish) return false;
      }
      return true;
    });
  }, [selectedStore, startDate, endDate, channelFilter, searchQuery]);

  const sessionTotalPages = Math.max(1, Math.ceil(filteredSessions.length / sessionPageSize));
  const safeSessionPage = Math.min(sessionPage, sessionTotalPages);
  const pagedSessions = useMemo(() => {
    const start = (safeSessionPage - 1) * sessionPageSize;
    return filteredSessions.slice(start, start + sessionPageSize);
  }, [filteredSessions, safeSessionPage, sessionPageSize]);

  // Dish consumption ranking (with absolute rank preserved when toggling asc/desc)
  const rankedDishes = useMemo(() => {
    const mult = PERIOD_MULTIPLIER[rankingPeriod];
    const map = new Map<
      string,
      { key: string; itemCode: string; nameZh: string; namePt: string; qty: number; amount: number }
    >();
    const source =
      selectedStore === 'all'
        ? DISH_RANKING_ENTRIES
        : DISH_RANKING_ENTRIES.filter((d) => d.storeId === selectedStore);

    for (const d of source) {
      const key = `${d.itemCode}:${d.nameZh}`;
      const prev = map.get(key) ?? {
        key,
        itemCode: d.itemCode,
        nameZh: d.nameZh,
        namePt: d.namePt,
        qty: 0,
        amount: 0,
      };
      prev.qty += Math.round(d.monthQty * mult);
      prev.amount += Math.round(d.monthAmount * mult);
      map.set(key, prev);
    }

    const sortedDesc = Array.from(map.values())
      .sort((a, b) => b.qty - a.qty)
      .map((item, idx) => ({ ...item, absoluteRank: idx + 1 }));

    const maxQty = Math.max(1, sortedDesc[0]?.qty ?? 1);
    const ordered = rankingSort === 'desc' ? sortedDesc : [...sortedDesc].reverse();
    return { items: ordered, maxQty };
  }, [selectedStore, rankingPeriod, rankingSort]);

  const rankingTotalPages = Math.max(1, Math.ceil(rankedDishes.items.length / rankingPageSize));
  const safeRankingPage = Math.min(rankingPage, rankingTotalPages);
  const pagedDishes = useMemo(() => {
    const start = (safeRankingPage - 1) * rankingPageSize;
    return rankedDishes.items.slice(start, start + rankingPageSize);
  }, [rankedDishes.items, safeRankingPage, rankingPageSize]);

  const activeStoreMeta =
    selectedStore === 'all'
      ? null
      : CHAIN_STORES.find((s) => s.id === selectedStore) ?? null;

  const allStoresTotalRevenue = storeRollups.reduce((s, r) => s + r.revenue, 0);

  const handleSelectStore = (store: StoreId) => {
    setSelectedStore(store);
    setSessionPage(1);
    setRankingPage(1);
    setFocusedDate(null);
  };

  return (
    <div className="min-h-screen bg-brand-bg text-brand-text">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-brand-border bg-brand-bg/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <ProductTopBarBrand
            href="/preview/chain-boss"
            restaurantName="连锁总览 · 3 家门店"
          />

          <ProductTopBarTrailing>
            <div className="hidden items-center gap-2 rounded-full border border-brand-border bg-brand-card px-3 py-1.5 text-xs text-brand-text-muted sm:flex">
              <span className="h-2 w-2 rounded-full bg-status-success-border" />
              <span>中央汇总只读</span>
              <span className="text-brand-border">|</span>
              <span className="text-brand-text">2 家已同步 · 1 家待补传</span>
            </div>
            <AppearanceChromeGroup />
          </ProductTopBarTrailing>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-5 sm:px-6 sm:py-7">
        {/* Store Scope Switcher + Agreed Dual DatePicker Ribbon */}
        <section className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          {/* Store Switcher */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleSelectStore('all')}
                className={`group flex items-center gap-2.5 rounded-xl border px-3.5 py-2 text-left transition-colors ${
                  selectedStore === 'all'
                    ? 'border-brand-gold bg-brand-card text-brand-text shadow-sm'
                    : 'border-brand-border bg-brand-bg text-brand-text-muted hover:border-brand-gold/40 hover:text-brand-text'
                }`}
              >
                <span className="text-sm font-semibold">全部门店</span>
                <span className="tabular-nums text-xs font-medium text-brand-gold">
                  {formatEurCompact(allStoresTotalRevenue)}
                </span>
              </button>

              {storeRollups.map((store) => {
                const isActive = selectedStore === store.id;
                return (
                  <button
                    key={store.id}
                    type="button"
                    onClick={() => handleSelectStore(store.id)}
                    className={`flex items-center gap-2 rounded-xl border px-3.5 py-2 text-left transition-colors ${
                      isActive
                        ? 'border-brand-gold bg-brand-card text-brand-text shadow-sm'
                        : 'border-brand-border bg-brand-bg text-brand-text-muted hover:border-brand-gold/40 hover:text-brand-text'
                    }`}
                  >
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        store.syncStatus === 'synced'
                          ? 'bg-status-success-border'
                          : 'bg-status-warning-border'
                      }`}
                      title={store.lastSyncedLabel}
                    />
                    <span className="text-sm font-semibold">{store.name}</span>
                    <span className="tabular-nums text-xs text-brand-text-muted">
                      {formatEurCompact(store.revenue)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Date Controls: Quick Presets + Sole Two @mesa/ui DatePickers */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-brand-border bg-brand-card p-0.5">
              {(
                [
                  { id: 'today', label: '今日' },
                  { id: '7d', label: '近 7 天' },
                  { id: 'month', label: '本月' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyPreset(p.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    activePreset === p.id
                      ? 'bg-brand-gold text-brand-on-gold'
                      : 'text-brand-text-muted hover:text-brand-text'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <div className="w-[132px]">
                <DatePicker
                  value={startDate}
                  onChange={(val) => {
                    if (!val) return;
                    setStartDate(val);
                    if (val > endDate) setEndDate(val);
                    setSessionPage(1);
                  }}
                  lang="zh"
                  max={DEMO_TODAY}
                  triggerClassName={DATE_PICKER_COMPACT_TRIGGER_CLASS}
                />
              </div>
              <span className="text-xs text-brand-text-muted">至</span>
              <div className="w-[132px]">
                <DatePicker
                  value={endDate}
                  onChange={(val) => {
                    if (!val) return;
                    setEndDate(val);
                    if (val < startDate) setStartDate(val);
                    setSessionPage(1);
                  }}
                  lang="zh"
                  min={startDate}
                  max={DEMO_TODAY}
                  triggerClassName={DATE_PICKER_COMPACT_TRIGGER_CLASS}
                />
              </div>
            </div>
          </div>
        </section>

        {/* Hero Financial Ledger Band — Asymmetric Two-Zone Composition */}
        <section className="overflow-hidden rounded-2xl border border-brand-border bg-brand-card">
          <div className="grid grid-cols-1 divide-y divide-brand-border lg:grid-cols-12 lg:divide-x lg:divide-y-0">
            {/* Left Dominant Zone: Revenue Ledger + Channel Split + Inline Metrics */}
            <div className="flex flex-col justify-between p-5 sm:p-6 lg:col-span-6">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h1 className="font-heading text-lg font-semibold text-brand-text sm:text-xl">
                    {selectedStore === 'all'
                      ? '名下 3 家门店汇总'
                      : `${activeStoreMeta?.name} · ${activeStoreMeta?.city}`}
                  </h1>
                  {activeStoreMeta ? (
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                        activeStoreMeta.syncStatus === 'synced'
                          ? 'border-status-success-border/40 bg-status-success-bg text-status-success-fg'
                          : 'border-status-warning-border/40 bg-status-warning-bg text-status-warning-fg'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          activeStoreMeta.syncStatus === 'synced'
                            ? 'bg-status-success-border'
                            : 'bg-status-warning-border'
                        }`}
                      />
                      {activeStoreMeta.lastSyncedLabel}
                    </span>
                  ) : (
                    <span className="text-xs text-brand-text-muted">
                      {startDate === endDate ? startDate : `${startDate} — ${endDate}`}
                    </span>
                  )}
                </div>

                {/* Revenue Hero — follows agreed settled (brand-gold) + uncollected (brand-gold/40) rule */}
                <div className="mt-5">
                  {isTodayOnly && totals.uncollected > 0 ? (
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-2">
                      <div>
                        <div className="tabular-nums text-4xl font-semibold tracking-tight text-brand-gold sm:text-[42px]">
                          {formatEur(totals.revenue)}
                        </div>
                        <div className="mt-1 text-xs text-brand-text-muted">已收款</div>
                      </div>
                      <span className="text-2xl font-light text-brand-gold/40">+</span>
                      <div>
                        <div className="tabular-nums text-2xl font-semibold tracking-tight text-brand-gold/40 sm:text-3xl">
                          {formatEur(totals.uncollected)}
                        </div>
                        <div className="mt-1 text-xs text-brand-text-muted">待收款（在座）</div>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div className="tabular-nums text-4xl font-semibold tracking-tight text-brand-gold sm:text-[42px]">
                        {formatEur(totals.revenue)}
                      </div>
                      <div className="mt-1 text-xs text-brand-text-muted">
                        区间实收营业额
                      </div>
                    </div>
                  )}
                </div>

                {/* Dine-in vs Takeaway Proportional Bar */}
                <div className="mt-5 space-y-2">
                  <div className="flex h-2 w-full overflow-hidden rounded-full bg-brand-bg">
                    <div
                      className="h-full bg-brand-gold transition-all duration-300"
                      style={{ width: `${totals.dineInPct}%` }}
                    />
                    <div
                      className="h-full bg-brand-ink transition-all duration-300"
                      style={{ width: `${totals.takeawayPct}%` }}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-brand-gold" />
                      <span className="text-brand-text-muted">堂食</span>
                      <span className="tabular-nums font-medium text-brand-text">
                        {formatEur(totals.dineInRevenue)}
                      </span>
                      <span className="tabular-nums text-brand-text-muted">
                        ({totals.dineInPct}%)
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-brand-ink" />
                      <span className="text-brand-text-muted">外卖</span>
                      <span className="tabular-nums font-medium text-brand-text">
                        {formatEur(totals.takeawayRevenue)}
                      </span>
                      <span className="tabular-nums text-brand-text-muted">
                        ({totals.takeawayPct}%)
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Compact Operational Figures */}
              <div className="mt-6 grid grid-cols-3 gap-4 border-t border-brand-border pt-4">
                <div>
                  <div className="text-xs text-brand-text-muted">总客流</div>
                  <div className="mt-1 tabular-nums text-xl font-semibold text-brand-text">
                    {totals.totalGuests.toLocaleString('pt-PT')}
                    <span className="ml-1 text-xs font-normal text-brand-text-muted">人</span>
                  </div>
                  <div className="mt-0.5 tabular-nums text-[11px] text-brand-text-muted">
                    成人 {totals.adultCount} / 儿童 {totals.childCount}
                  </div>
                </div>

                <div>
                  <div className="text-xs text-brand-text-muted">开台桌数</div>
                  <div className="mt-1 tabular-nums text-xl font-semibold text-brand-text">
                    {totals.sessionCount.toLocaleString('pt-PT')}
                    <span className="ml-1 text-xs font-normal text-brand-text-muted">桌</span>
                  </div>
                  <div className="mt-0.5 tabular-nums text-[11px] text-brand-text-muted">
                    桌均 {formatEur(totals.avgPerSession)}
                  </div>
                </div>

                <div>
                  <div className="text-xs text-brand-text-muted">人均消费</div>
                  <div className="mt-1 tabular-nums text-xl font-semibold text-brand-text">
                    {formatEur(totals.avgPerGuest)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-brand-text-muted">
                    按实收折算
                  </div>
                </div>
              </div>
            </div>

            {/* Right Zone: Store Contribution Comparison (All) OR Daily Trend Chart (Single Store) */}
            <div className="flex flex-col justify-between p-5 sm:p-6 lg:col-span-6">
              {selectedStore === 'all' ? (
                <>
                  <div className="flex items-baseline justify-between gap-2">
                    <h2 className="text-sm font-semibold text-brand-text">各门店营业对比</h2>
                    <span className="text-xs text-brand-text-muted">点击任意门店进入单店视角</span>
                  </div>

                  <div className="mt-4 space-y-3">
                    {storeRollups.map((store) => {
                      const sharePct =
                        allStoresTotalRevenue > 0
                          ? Math.round((store.revenue / allStoresTotalRevenue) * 100)
                          : 0;
                      return (
                        <button
                          key={store.id}
                          type="button"
                          onClick={() => handleSelectStore(store.id)}
                          className="group block w-full rounded-xl border border-brand-border/80 bg-brand-bg/60 p-3.5 text-left transition-colors hover:border-brand-gold/50 hover:bg-brand-bg"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex min-w-0 items-center gap-2">
                              <span
                                className={`h-2 w-2 shrink-0 rounded-full ${
                                  store.syncStatus === 'synced'
                                    ? 'bg-status-success-border'
                                    : 'bg-status-warning-border'
                                }`}
                              />
                              <span className="truncate font-semibold text-brand-text group-hover:text-brand-gold">
                                {store.name}
                              </span>
                              <span className="text-xs text-brand-text-muted">{store.city}</span>
                            </div>
                            <div className="flex items-baseline gap-2 shrink-0">
                              <span className="tabular-nums text-base font-semibold text-brand-gold">
                                {formatEur(store.revenue)}
                              </span>
                              <span className="tabular-nums text-xs text-brand-text-muted">
                                {sharePct}%
                              </span>
                            </div>
                          </div>

                          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-brand-card">
                            <div
                              className="h-full rounded-full bg-brand-gold/85 transition-all duration-300"
                              style={{ width: `${sharePct}%` }}
                            />
                          </div>

                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-brand-text-muted">
                            <span className="tabular-nums">
                              {store.totalGuests} 人 · {store.sessionCount} 桌
                            </span>
                            <span>{store.lastSyncedLabel}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-brand-text">每日营业额趋势</h2>
                      {focusedTrendPoint && (
                        <p className="mt-0.5 tabular-nums text-xs text-brand-text-muted">
                          {focusedTrendPoint.businessDate}：{formatEur(focusedTrendPoint.revenue)} ·{' '}
                          {focusedTrendPoint.guests} 人 · {focusedTrendPoint.sessions} 桌
                        </p>
                      )}
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleSelectStore('all')}
                    >
                      返回全部汇总
                    </Button>
                  </div>

                  {/* Interactive Daily Column Bars */}
                  <div className="mt-6 flex h-44 items-end gap-1.5 sm:gap-2">
                    {dailyTrend.map((day) => {
                      const heightPct = Math.max(8, Math.round((day.revenue / maxTrendRevenue) * 100));
                      const isSelected = focusedTrendPoint?.businessDate === day.businessDate;
                      return (
                        <button
                          key={day.businessDate}
                          type="button"
                          onMouseEnter={() => setFocusedDate(day.businessDate)}
                          onClick={() => setFocusedDate(day.businessDate)}
                          className="group flex h-full flex-1 flex-col items-center justify-end gap-1.5 focus:outline-none"
                          title={`${day.businessDate}: ${formatEur(day.revenue)}`}
                        >
                          <div className="flex w-full flex-1 items-end">
                            <div
                              className={`w-full rounded-t-md transition-all duration-200 ${
                                isSelected
                                  ? 'bg-brand-gold'
                                  : 'bg-brand-gold/35 group-hover:bg-brand-gold/70'
                              }`}
                              style={{ height: `${heightPct}%` }}
                            />
                          </div>
                          <span
                            className={`tabular-nums text-[10px] ${
                              isSelected ? 'font-semibold text-brand-gold' : 'text-brand-text-muted'
                            }`}
                          >
                            {formatShortDate(day.businessDate)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </div>
        </section>

        {/* Lower Two-Column Operational Split */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left 7 Cols: Daily Table Sessions & Receipt Snapshots */}
          <div className="flex flex-col rounded-2xl border border-brand-border bg-brand-card lg:col-span-7">
            <div className="flex flex-col gap-3 border-b border-brand-border p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <div>
                <h2 className="text-base font-semibold text-brand-text">每日桌次与详情</h2>
                <p className="mt-0.5 text-xs text-brand-text-muted">
                  点击任意一桌查看完整结账小票快照 · 共 {filteredSessions.length} 桌
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-brand-border bg-brand-bg p-0.5">
                  {(
                    [
                      { id: 'all', label: '全部' },
                      { id: 'dine_in', label: '堂食' },
                      { id: 'takeaway', label: '外卖' },
                    ] as const
                  ).map((ch) => (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => {
                        setChannelFilter(ch.id);
                        setSessionPage(1);
                      }}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                        channelFilter === ch.id
                          ? 'bg-brand-card text-brand-text shadow-sm'
                          : 'text-brand-text-muted hover:text-brand-text'
                      }`}
                    >
                      {ch.label}
                    </button>
                  ))}
                </div>

                <div className="w-40 sm:w-44">
                  <Input
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setSessionPage(1);
                    }}
                    placeholder="搜桌号 / 菜名"
                    clearable
                    clearLabel="清除搜索"
                    className="!py-1.5 !text-xs"
                  />
                </div>
              </div>
            </div>

            {/* Sessions List */}
            <div className="divide-y divide-brand-border/70">
              {pagedSessions.length === 0 ? (
                <div className="px-5 py-12 text-center text-sm text-brand-text-muted">
                  当前筛选条件下暂无已同步的桌次记录
                </div>
              ) : (
                pagedSessions.map((session) => (
                  <button
                    key={session.id}
                    type="button"
                    onClick={() => setActiveSession(session)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-brand-bg/65 sm:px-5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {selectedStore === 'all' && (
                          <span className="rounded bg-brand-bg px-1.5 py-0.5 text-[11px] font-medium text-brand-ink">
                            {session.storeName}
                          </span>
                        )}
                        <span className="font-semibold text-brand-text">
                          {session.displayName}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[11px] ${
                            session.channel === 'takeaway'
                              ? 'bg-brand-ink/15 text-brand-ink'
                              : 'bg-brand-border/50 text-brand-text-muted'
                          }`}
                        >
                          {session.channel === 'takeaway' ? '外卖' : '堂食'}
                        </span>
                        {session.discountAmount > 0 && (
                          <span className="rounded bg-status-warning-bg px-1.5 py-0.5 text-[11px] text-status-warning-fg">
                            优惠 -{formatEur(session.discountAmount)}
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 tabular-nums text-xs text-brand-text-muted">
                        <span>
                          {formatShortDate(session.businessDate)} {session.openedAt}–{session.closedAt}
                        </span>
                        <span>
                          {session.adultCount + session.childCount} 人
                          {session.childCount > 0 ? `（含童 ${session.childCount}）` : ''}
                        </span>
                        <span>{PAYMENT_LABEL[session.paymentMethod]}</span>
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <div className="tabular-nums text-base font-semibold text-brand-gold">
                        {formatEur(session.payableAmount)}
                      </div>
                      <div className="mt-0.5 text-[11px] text-brand-text-muted">
                        {session.items.length} 项菜品
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>

            {/* Sole ListPaginationBar */}
            <div className="mt-auto border-t border-brand-border px-4 py-3 sm:px-5">
              <ListPaginationBar
                page={safeSessionPage}
                totalPages={sessionTotalPages}
                total={filteredSessions.length}
                pageSize={sessionPageSize}
                labels={PAGINATION_LABELS(safeSessionPage, sessionTotalPages, filteredSessions.length)}
                onPageChange={setSessionPage}
                onPageSizeChange={(size) => {
                  setSessionPageSize(size);
                  setSessionPage(1);
                }}
              />
            </div>
          </div>

          {/* Right 5 Cols: Dish Consumption Ranking (Agreed month|quarter|year + absolute rank sort) */}
          <div className="flex flex-col rounded-2xl border border-brand-border bg-brand-card lg:col-span-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-brand-border p-4 sm:px-5">
              <div>
                <h2 className="text-base font-semibold text-brand-text">菜品销量排行</h2>
                <p className="mt-0.5 text-xs text-brand-text-muted">
                  点击排名可切换正序 / 倒序（保留绝对名次）
                </p>
              </div>

              <div className="inline-flex rounded-lg border border-brand-border bg-brand-bg p-0.5">
                {(['month', 'quarter', 'year'] as const).map((period) => (
                  <button
                    key={period}
                    type="button"
                    onClick={() => {
                      setRankingPeriod(period);
                      setRankingPage(1);
                    }}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      rankingPeriod === period
                        ? 'bg-brand-gold text-brand-on-gold'
                        : 'text-brand-text-muted hover:text-brand-text'
                    }`}
                  >
                    {PERIOD_LABELS[period]}
                  </button>
                ))}
              </div>
            </div>

            {/* Table Header with Clickable Rank Sort Toggle */}
            <div className="flex items-center justify-between border-b border-brand-border/60 px-4 py-2 text-xs text-brand-text-muted sm:px-5">
              <button
                type="button"
                onClick={() => {
                  setRankingSort((prev) => (prev === 'desc' ? 'asc' : 'desc'));
                  setRankingPage(1);
                }}
                className="inline-flex items-center gap-1 font-medium text-brand-text hover:text-brand-gold"
              >
                <span>排名</span>
                <span className="text-[11px] text-brand-gold">
                  {rankingSort === 'desc' ? '高→低' : '低→高'}
                </span>
              </button>
              <span>销量 / 销售额</span>
            </div>

            {/* Ranked Dish Rows */}
            <div className="divide-y divide-brand-border/60">
              {pagedDishes.map((dish) => {
                const barPct = Math.max(6, Math.round((dish.qty / rankedDishes.maxQty) * 100));
                const isTop3 = dish.absoluteRank <= 3;
                return (
                  <div
                    key={dish.key}
                    className="relative overflow-hidden px-4 py-3 sm:px-5"
                  >
                    <div
                      className="pointer-events-none absolute inset-y-0 left-0 bg-brand-gold/[0.06]"
                      style={{ width: `${barPct}%` }}
                    />
                    <div className="relative flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md tabular-nums text-xs font-semibold ${
                            isTop3
                              ? 'bg-brand-gold/20 text-brand-gold'
                              : 'bg-brand-bg text-brand-text-muted'
                          }`}
                        >
                          {dish.absoluteRank}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-brand-text">
                            {dish.nameZh}
                          </div>
                          <div className="truncate text-[11px] text-brand-text-muted">
                            {dish.itemCode} · {dish.namePt}
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0 text-right tabular-nums">
                        <div className="text-sm font-semibold text-brand-text">
                          {dish.qty.toLocaleString('pt-PT')} 份
                        </div>
                        <div className="text-[11px] text-brand-text-muted">
                          {formatEurCompact(dish.amount)}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Sole ListPaginationBar */}
            <div className="mt-auto border-t border-brand-border px-4 py-3 sm:px-5">
              <ListPaginationBar
                page={safeRankingPage}
                totalPages={rankingTotalPages}
                total={rankedDishes.items.length}
                pageSize={rankingPageSize}
                labels={PAGINATION_LABELS(
                  safeRankingPage,
                  rankingTotalPages,
                  rankedDishes.items.length,
                )}
                onPageChange={setRankingPage}
                onPageSizeChange={(size) => {
                  setRankingPageSize(size);
                  setRankingPage(1);
                }}
              />
            </div>
          </div>
        </section>
      </main>

      {/* Sole RightPushPanel: Complete Table Receipt Snapshot */}
      <RightPushPanel
        open={activeSession !== null}
        onClose={() => setActiveSession(null)}
        width="form"
        title={
          activeSession
            ? `${activeSession.storeName} · ${activeSession.displayName}`
            : '桌次详情'
        }
      >
        {activeSession && (
          <div className="space-y-5 p-4 sm:p-5">
            {/* Summary Strip */}
            <div className="rounded-xl border border-brand-border bg-brand-bg p-4">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs text-brand-text-muted">实收金额</span>
                <span className="tabular-nums text-2xl font-semibold text-brand-gold">
                  {formatEur(activeSession.payableAmount)}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-y-2 border-t border-brand-border pt-3 text-xs">
                <div className="text-brand-text-muted">营业日期</div>
                <div className="text-right tabular-nums text-brand-text">
                  {activeSession.businessDate}
                </div>
                <div className="text-brand-text-muted">开台 – 结账</div>
                <div className="text-right tabular-nums text-brand-text">
                  {activeSession.openedAt} – {activeSession.closedAt}
                </div>
                <div className="text-brand-text-muted">用餐人数</div>
                <div className="text-right tabular-nums text-brand-text">
                  成人 {activeSession.adultCount}
                  {activeSession.childCount > 0 ? ` · 儿童 ${activeSession.childCount}` : ''}
                </div>
                <div className="text-brand-text-muted">渠道 / 收银员</div>
                <div className="text-right text-brand-text">
                  {activeSession.channel === 'takeaway' ? '外卖' : '堂食'} ·{' '}
                  {activeSession.operatorName}
                </div>
              </div>
            </div>

            {/* Itemized Dishes */}
            <div>
              <h3 className="text-xs font-semibold text-brand-text-muted">点单明细</h3>
              <div className="mt-2 divide-y divide-brand-border/70 rounded-xl border border-brand-border bg-brand-bg/50">
                {activeSession.items.map((line, idx) => (
                  <div
                    key={`${line.nameZh}-${idx}`}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-brand-text">
                        {line.nameZh}
                      </div>
                      <div className="truncate text-[11px] text-brand-text-muted">
                        {line.namePt} · {formatEur(line.unitPrice)} × {line.qty}
                      </div>
                    </div>
                    <div className="shrink-0 tabular-nums text-sm font-medium text-brand-text">
                      {formatEur(line.amount)}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Payment Breakdown */}
            <div>
              <h3 className="text-xs font-semibold text-brand-text-muted">收款记录</h3>
              <div className="mt-2 space-y-2 rounded-xl border border-brand-border bg-brand-bg/50 p-3.5 text-sm">
                {activeSession.discountAmount > 0 && (
                  <div className="flex items-center justify-between text-xs text-status-warning-fg">
                    <span>整单优惠</span>
                    <span className="tabular-nums">
                      -{formatEur(activeSession.discountAmount)}
                    </span>
                  </div>
                )}
                {activeSession.paymentBreakdown.map((p, idx) => (
                  <div key={`${p.method}-${idx}`} className="flex items-center justify-between">
                    <span className="text-brand-text-muted">
                      {p.method === 'MULTIBANCO' ? '刷卡 Multibanco' : '现金 Cash'}
                    </span>
                    <span className="tabular-nums font-medium text-brand-text">
                      {formatEur(p.amount)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Sync Verification Footnote */}
            <div className="flex items-center justify-between rounded-lg border border-status-success-border/30 bg-status-success-bg/50 px-3 py-2 text-xs text-status-success-fg">
              <span>来自本地店小票快照</span>
              <span className="tabular-nums">同步于 {activeSession.syncedAt}</span>
            </div>
          </div>
        )}
      </RightPushPanel>
    </div>
  );
}
