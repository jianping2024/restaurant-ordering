'use client';

import { restaurantApiPath } from '@/lib/dashboard-store-routes';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type {
  AnalyticsRange,
  MenuItemConsumptionResponse,
  ValueOverviewResponse,
} from '@/lib/analytics/analytics.types';
import {
  ANALYTICS_DAILY_SCHEMA_VERSION,
  ANALYTICS_RANGES,
} from '@/lib/analytics/analytics.types';
import {
  defaultConsumptionPeriod,
  type MenuItemConsumptionGrain,
  type MenuItemConsumptionSort,
} from '@/lib/analytics/menu-item-consumption-period';
import { isValueOverviewEmpty } from '@/lib/analytics/period-aggregate';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { ListPaginationBar } from '@/components/ui/ListPaginationBar';
import {
  formatAnalyticsAxisMoney,
  formatAnalyticsInt,
  formatAnalyticsMoney,
  ValueAnalyticsConsumptionPanel,
  ValueAnalyticsSegmentedTabs,
} from '@/components/dashboard/ValueAnalyticsConsumptionPanel';
import { buildTrendChartPoints } from '@/components/dashboard/ValueAnalyticsTrendChart';
import { getMessages, UI_LOCALE_BY_LANG } from '@/lib/i18n/messages';
import { DASHBOARD_METRIC_TYPE } from '@/lib/dashboard-metric-type';
import { calendarDateInTimezone } from '@/lib/zoned-time';
import { type ListPageSize } from '@/lib/paginate-list';
import { useDashboardListQuery } from '@/lib/use-dashboard-list-query';

const ValueAnalyticsTrendChart = dynamic(
  () =>
    import('@/components/dashboard/ValueAnalyticsTrendChart').then(
      (mod) => mod.ValueAnalyticsTrendChart,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="h-[316px] animate-pulse rounded-2xl border border-brand-border bg-brand-card" />
    ),
  },
);

type ViewState = 'ready' | 'empty' | 'error' | 'forbidden';

type Props = {
  initialOverview: ValueOverviewResponse | null;
  initialLoadFailed?: boolean;
};

type ConsumptionFilters = {
  grain: MenuItemConsumptionGrain;
  period: string;
  sort: MenuItemConsumptionSort;
};

function resolveViewState(
  overview: ValueOverviewResponse | null,
  loadFailed: boolean,
): ViewState {
  if (loadFailed) return 'error';
  if (!overview) return 'empty';
  return isValueOverviewEmpty(overview) ? 'empty' : 'ready';
}

function isUsableCache(
  overview: ValueOverviewResponse | null,
  range: AnalyticsRange,
): boolean {
  return (
    overview != null &&
    overview.range === range &&
    overview.schemaVersion === ANALYTICS_DAILY_SCHEMA_VERSION
  );
}

function StateCard({ children }: { children: ReactNode }) {
  return (
    <div className="bg-brand-card border border-brand-border rounded-2xl px-6 py-14 sm:py-16 text-center shadow-sm">
      {children}
    </div>
  );
}

type KpiItem = {
  label: string;
  value: string;
  unit?: string;
  detail: string;
  color?: string;
  featured?: boolean;
  face: keyof typeof DASHBOARD_METRIC_TYPE;
};

function ValueAnalyticsKpiGrid({ items, dimmed }: { items: KpiItem[]; dimmed?: boolean }) {
  return (
    <div
      className={`grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 ${
        dimmed ? 'opacity-60' : ''
      }`}
    >
      {items.map((item) => (
        <div
          key={item.label}
          className={`bg-brand-card border border-brand-border rounded-2xl p-5 sm:p-6 shadow-sm ${
            item.featured ? 'ring-1 ring-brand-gold/25' : ''
          }`}
        >
          <p className="text-brand-text-muted text-[13px] mb-2">{item.label}</p>
          <p
            className={`${DASHBOARD_METRIC_TYPE[item.face]} text-3xl 2xl:text-4xl tracking-tight ${
              item.color ?? 'text-brand-text'
            }`}
          >
            {item.value}
            {item.unit ? (
              <span className="text-base font-normal ml-1 text-brand-text-muted">{item.unit}</span>
            ) : null}
          </p>
          <p className="mt-2 text-[12px] text-brand-text-muted tabular-nums">{item.detail}</p>
        </div>
      ))}
    </div>
  );
}

export function ValueAnalyticsPageClient({
  initialOverview,
  initialLoadFailed = false,
}: Props) {
  const { slug: storeSlug, timeZone } = useDashboardStore();
  const { lang } = useLanguage();
  const messages = getMessages(lang);
  const t = messages.valueAnalytics;
  const locale = UI_LOCALE_BY_LANG[lang];
  const today = useMemo(() => calendarDateInTimezone(new Date(), timeZone), [timeZone]);

  const formatMoney = useCallback(
    (value: number) => formatAnalyticsMoney(value, locale),
    [locale],
  );
  const formatInt = useCallback(
    (value: number) => formatAnalyticsInt(value, locale),
    [locale],
  );

  const [range, setRange] = useState<AnalyticsRange>('day');
  /** One representation: successful DTO per overview grain for this session. */
  const [byRange, setByRange] = useState<Partial<Record<AnalyticsRange, ValueOverviewResponse>>>(
    () =>
      isUsableCache(initialOverview, 'day') && !initialLoadFailed && initialOverview
        ? { day: initialOverview }
        : {},
  );
  const [viewState, setViewState] = useState<ViewState>(() =>
    resolveViewState(
      isUsableCache(initialOverview, 'day') ? initialOverview : null,
      initialLoadFailed,
    ),
  );
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState(false);
  const [consumptionError, setConsumptionError] = useState(false);
  const [earliestBusinessDate, setEarliestBusinessDate] = useState<string | null>(null);
  const skipInitialFetch = useRef(isUsableCache(initialOverview, 'day') && !initialLoadFailed);
  const byRangeRef = useRef(byRange);
  byRangeRef.current = byRange;

  const data = byRange[range] ?? null;

  const initialConsumptionFilters = useMemo(
    (): ConsumptionFilters => ({
      grain: 'month',
      period: defaultConsumptionPeriod('month', today),
      sort: 'desc',
    }),
    [today],
  );

  const fetchConsumption = useCallback(
    async ({
      filters,
      page,
      pageSize,
      signal,
    }: {
      filters: ConsumptionFilters;
      page: number;
      pageSize: ListPageSize;
      signal: AbortSignal;
    }) => {
      const url = new URL(
        restaurantApiPath(storeSlug, '/analytics/menu-item-consumption'),
        window.location.origin,
      );
      url.searchParams.set('grain', filters.grain);
      url.searchParams.set('period', filters.period);
      url.searchParams.set('sort', filters.sort);
      url.searchParams.set('page', String(page));
      url.searchParams.set('page_size', String(pageSize));
      try {
        const res = await fetch(url.toString(), { credentials: 'include', signal });
        const json = (await res.json().catch(() => ({}))) as MenuItemConsumptionResponse & {
          error?: string;
        };
        if (res.status === 403) {
          return { ok: false as const, error: 'forbidden' };
        }
        if (!res.ok) {
          return { ok: false as const, error: json.error || 'load_failed' };
        }
        if (json.schemaVersion !== ANALYTICS_DAILY_SCHEMA_VERSION) {
          return { ok: false as const, error: 'schema_mismatch' };
        }
        return { ok: true as const, data: json };
      } catch (err) {
        if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
          return { ok: false as const, error: 'aborted' };
        }
        return { ok: false as const, error: 'network_error' };
      }
    },
    [storeSlug],
  );

  const {
    replaceDraftFilters,
    query: consumptionQuery,
    data: consumption,
    loading: consumptionLoading,
    setPage: setConsumptionPage,
    setPageSize: setConsumptionPageSize,
    refresh: refreshConsumption,
  } = useDashboardListQuery<ConsumptionFilters, MenuItemConsumptionResponse>({
    initialFilters: initialConsumptionFilters,
    debounceMs: 0,
    fetchList: fetchConsumption,
    onFetchError: (error) => {
      if (error === 'forbidden') {
        setViewState('forbidden');
        return;
      }
      setConsumptionError(true);
    },
    onSuccess: (payload) => {
      setConsumptionError(false);
      setEarliestBusinessDate(payload.earliestBusinessDate);
    },
  });

  const rangeOptions = useMemo(
    () =>
      ANALYTICS_RANGES.map((grain) => ({
        id: grain,
        label:
          grain === 'day'
            ? t.rangeDay
            : grain === 'week'
              ? t.rangeWeek
              : grain === 'month'
                ? t.rangeMonth
                : grain === 'year'
                  ? t.rangeYear
                  : t.rangeQuarter,
      })),
    [t],
  );

  const fetchRange = useCallback(
    async (targetRange: AnalyticsRange, options?: { bypassCache?: boolean }) => {
      if (skipInitialFetch.current && targetRange === 'day' && !options?.bypassCache) {
        skipInitialFetch.current = false;
        return;
      }
      if (
        !options?.bypassCache &&
        isUsableCache(byRangeRef.current[targetRange] ?? null, targetRange)
      ) {
        const cached = byRangeRef.current[targetRange]!;
        setViewState(resolveViewState(cached, false));
        return;
      }

      setIsRefreshing(true);
      setRefreshError(false);
      try {
        const refreshQs = options?.bypassCache ? '&refresh=1' : '';
        const res = await fetch(
          restaurantApiPath(storeSlug, `/analytics/value-overview?range=${targetRange}${refreshQs}`),
        );
        if (res.status === 403) {
          setViewState('forbidden');
          return;
        }
        if (!res.ok) {
          if (byRangeRef.current[targetRange] || Object.keys(byRangeRef.current).length > 0) {
            setRefreshError(true);
            return;
          }
          setViewState('error');
          return;
        }
        const json = (await res.json()) as ValueOverviewResponse;
        if (json.schemaVersion !== ANALYTICS_DAILY_SCHEMA_VERSION) {
          setViewState('error');
          return;
        }
        setByRange((prev) => ({ ...prev, [targetRange]: json }));
        setViewState(resolveViewState(json, false));
      } catch {
        if (byRangeRef.current[targetRange] || Object.keys(byRangeRef.current).length > 0) {
          setRefreshError(true);
          return;
        }
        setViewState('error');
      } finally {
        setIsRefreshing(false);
      }
    },
    [storeSlug],
  );

  useEffect(() => {
    void fetchRange(range);
  }, [range, fetchRange]);

  const retry = useCallback(() => {
    setRefreshError(false);
    setConsumptionError(false);
    setByRange((prev) => {
      const next = { ...prev };
      delete next[range];
      return next;
    });
    void fetchRange(range, { bypassCache: true });
    refreshConsumption();
  }, [fetchRange, range, refreshConsumption]);

  const setConsumptionGrain = useCallback(
    (grain: MenuItemConsumptionGrain) => {
      replaceDraftFilters({
        grain,
        period: defaultConsumptionPeriod(grain, today),
        sort: consumptionQuery.filters.sort,
      });
    },
    [consumptionQuery.filters.sort, replaceDraftFilters, today],
  );

  const setConsumptionPeriod = useCallback(
    (period: string) => {
      replaceDraftFilters({
        ...consumptionQuery.filters,
        period,
      });
    },
    [consumptionQuery.filters, replaceDraftFilters],
  );

  const toggleConsumptionSort = useCallback(() => {
    const next: MenuItemConsumptionSort =
      consumptionQuery.filters.sort === 'desc' ? 'asc' : 'desc';
    replaceDraftFilters({
      ...consumptionQuery.filters,
      sort: next,
    });
  }, [consumptionQuery.filters, replaceDraftFilters]);

  const revenuePoints = useMemo(
    () =>
      data ? buildTrendChartPoints(data.revenueTrend, range, (row) => row.revenue) : [],
    [data, range],
  );

  const customerPoints = useMemo(
    () =>
      data
        ? buildTrendChartPoints(
            data.customerTrend,
            range,
            (row) => row.customerCount,
            (row) => ({ adultCount: row.adultCount, childCount: row.childCount }),
          )
        : [],
    [data, range],
  );

  const kpiItems = useMemo((): KpiItem[] => {
    if (!data) return [];

    const totalRevenue = data.revenueTrend.reduce((sum, point) => sum + point.revenue, 0);
    const totalGuests = data.customerTrend.reduce((sum, point) => sum + point.customerCount, 0);
    const totalAdults = data.customerTrend.reduce((sum, point) => sum + point.adultCount, 0);
    const totalChildren = data.customerTrend.reduce((sum, point) => sum + point.childCount, 0);
    const effectiveDays = Math.max(data.dayCount, 1);
    const avgDaily = totalRevenue / effectiveDays;
    const avgPerGuest = totalGuests > 0 ? formatMoney(totalRevenue / totalGuests) : '—';

    const windowLabel =
      data.startDate === data.endDate
        ? data.startDate
        : `${data.startDate} — ${data.endDate}`;

    const guestBreakdown = messages.bill.buffetGuestCounts
      .replace('{adults}', formatInt(totalAdults))
      .replace('{children}', formatInt(totalChildren));

    return [
      {
        label: t.kpiTotalRevenue,
        value: formatMoney(totalRevenue),
        detail: windowLabel,
        color: 'text-brand-gold',
        featured: true,
        face: 'money',
      },
      {
        label: t.kpiAvgDailyRevenue,
        value: formatMoney(avgDaily),
        detail: t.kpiDaySpan.replace('{days}', formatInt(effectiveDays)),
        color: 'text-brand-text',
        face: 'money',
      },
      {
        label: t.kpiTotalGuests,
        value: formatInt(totalGuests),
        unit: messages.dashboard.unitGuest || undefined,
        detail: guestBreakdown,
        color: 'text-brand-text',
        face: 'figure',
      },
      {
        label: t.kpiAvgSpendPerGuest,
        value: avgPerGuest,
        detail: t.kpiPerGuestHint,
        color: totalGuests > 0 ? 'text-brand-text' : 'text-brand-text-muted',
        face: 'money',
      },
    ];
  }, [data, formatInt, formatMoney, messages.bill.buffetGuestCounts, messages.dashboard.unitGuest, t]);

  const tooltipLabels = useMemo(
    () => ({
      total: t.tooltipTotal,
      adults: t.tooltipAdults,
      children: t.tooltipChildren,
    }),
    [t],
  );

  const consumptionI18n = useMemo(
    () => ({
      rankingTitle: t.consumptionRankingTitle,
      rankingEmpty: t.consumptionRankingEmpty,
      colRank: t.colRank,
      colCode: t.colCode,
      colDish: t.colDish,
      colQty: t.colQty,
      colAmount: t.colAmount,
      grainMonth: t.consumptionGrainMonth,
      grainQuarter: t.consumptionGrainQuarter,
      grainYear: t.consumptionGrainYear,
      quarterOption: t.consumptionQuarterOption,
    }),
    [t],
  );

  const consumptionTotalPages = Math.max(
    1,
    Math.ceil((consumption?.total ?? 0) / consumptionQuery.pageSize),
  );

  if (viewState === 'forbidden') {
    return (
      <StateCard>
        <p className="text-brand-text-muted">{t.forbidden}</p>
      </StateCard>
    );
  }

  const showContent = viewState === 'ready' && data;
  const showRanking = viewState === 'ready' || viewState === 'empty';

  return (
    <div>
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <p className="text-sm text-brand-text-muted">{t.subtitle}</p>
          {isRefreshing || consumptionLoading ? (
            <span className="text-[12px] text-brand-text-muted whitespace-nowrap">
              {t.refreshing}
            </span>
          ) : null}
        </div>
        <ValueAnalyticsSegmentedTabs
          options={rangeOptions}
          value={range}
          onChange={setRange}
          ariaLabel={t.filterTitle}
          disabled={isRefreshing}
          surface="card"
        />
      </header>

      {refreshError || consumptionError ? (
        <div className="bg-brand-card border border-brand-border rounded-xl px-4 py-3 mb-5 flex flex-wrap items-center justify-between gap-3 shadow-sm">
          <p className="text-[13px] text-brand-text-muted">{t.error}</p>
          <Button type="button" size="sm" onClick={() => retry()}>
            {t.retry}
          </Button>
        </div>
      ) : null}

      {viewState === 'error' ? (
        <StateCard>
          <p className="text-brand-text-muted mb-4">{t.error}</p>
          <Button type="button" onClick={() => retry()}>
            {t.retry}
          </Button>
        </StateCard>
      ) : null}

      {viewState === 'empty' ? (
        <StateCard>
          <p className="text-brand-text-muted">{t.empty}</p>
        </StateCard>
      ) : null}

      <div className={`space-y-5 ${isRefreshing ? 'opacity-80' : ''}`}>
        {showContent ? (
          <>
            <ValueAnalyticsKpiGrid items={kpiItems} dimmed={isRefreshing} />

            <div className="grid lg:grid-cols-2 gap-4">
              <ValueAnalyticsTrendChart
                title={t.revenueTrend}
                data={revenuePoints}
                valueFormatter={formatMoney}
                axisFormatter={formatAnalyticsAxisMoney}
                intFormatter={formatInt}
                variant="revenue"
                tooltipLabels={tooltipLabels}
              />

              <ValueAnalyticsTrendChart
                title={t.customerTrend}
                data={customerPoints}
                valueFormatter={formatInt}
                axisFormatter={formatInt}
                intFormatter={formatInt}
                variant="customer"
                tooltipLabels={tooltipLabels}
              />
            </div>
          </>
        ) : null}

        {showRanking && consumption ? (
          <div className={consumptionLoading ? 'opacity-80' : ''}>
            <ValueAnalyticsConsumptionPanel
              items={consumption.items}
              lang={lang}
              i18n={consumptionI18n}
              grain={consumptionQuery.filters.grain}
              period={consumptionQuery.filters.period}
              sort={consumptionQuery.filters.sort}
              earliestBusinessDate={earliestBusinessDate ?? consumption.earliestBusinessDate}
              today={today}
              onGrainChange={setConsumptionGrain}
              onPeriodChange={setConsumptionPeriod}
              onToggleSort={toggleConsumptionSort}
              pagination={
                <ListPaginationBar
                  page={consumptionQuery.page}
                  totalPages={consumptionTotalPages}
                  total={consumption.total}
                  pageSize={consumptionQuery.pageSize}
                  onPageChange={setConsumptionPage}
                  onPageSizeChange={setConsumptionPageSize}
                  labels={{
                    pageInfo: t.pageInfo,
                    pageSizeLabel: t.pageSizeLabel,
                    pageFirst: t.pageFirst,
                    pagePrev: t.pagePrev,
                    pageNext: t.pageNext,
                    pageLast: t.pageLast,
                  }}
                />
              }
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
