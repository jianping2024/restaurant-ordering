'use client';

import { dashboardStoreHref, restaurantApiPath } from '@/lib/dashboard-store-routes';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DatePicker, DATE_PICKER_COMPACT_TRIGGER_CLASS } from '@mesa/ui';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { getCouponMessages } from '@/lib/i18n/coupon-messages';
import { getMessages } from '@/lib/i18n/messages';
import { FeedbackInsightsPanel } from '@/components/dashboard/FeedbackInsightsPanel';
import { DashboardTopSellingPanel } from '@/components/dashboard/DashboardTopSellingPanel';
import { totalGuestsFromCounts, type BuffetGuestHeadcount } from '@/lib/buffet-order';
import { formatOverviewDate } from '@/lib/format-dashboard-date';
import { DASHBOARD_REVENUE_INTERVAL_MAX_MONTHS } from '@/lib/analytics/revenue-interval';
import { revenueForChannelSegment } from '@/lib/analytics/revenue-ordering-channel';
import {
  localizeTopSellingItems,
  pendingActionsTotal,
  type DashboardOverviewPrimaryView,
  type DashboardOverviewSecondaryView,
} from '@/lib/dashboard-overview';
import { DASHBOARD_METRIC_TYPE } from '@/lib/dashboard-metric-type';
import { pickTrilingualName } from '@/lib/i18n/pick-trilingual-name';
import type { OrderingChannel } from '@/lib/instore-takeaway';
import { Button } from '@/components/ui/Button';

type RevenueChannelSegment = 'all' | OrderingChannel;

function RevenueChannelTabs({
  value,
  onChange,
  labels,
}: {
  value: RevenueChannelSegment;
  onChange: (next: RevenueChannelSegment) => void;
  labels: { all: string; dineIn: string; takeaway: string };
}) {
  const tabs: Array<{ id: RevenueChannelSegment; label: string }> = [
    { id: 'all', label: labels.all },
    { id: 'dine_in', label: labels.dineIn },
    { id: 'takeaway', label: labels.takeaway },
  ];
  return (
    <div className="mb-2 inline-flex rounded-lg border border-brand-border bg-brand-bg p-0.5 text-[12px]">
      {tabs.map((tab) => {
        const active = value === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChange(tab.id)}
            className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
              active
                ? 'bg-brand-gold/15 text-brand-gold'
                : 'text-brand-text-muted hover:text-brand-text'
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

/** Sole overview entry into the abnormal-ops list (same path as nav / route permission). */

function startMinFromEndDate(endDate: string, maxMonths: number): string {
  const [yearStr, monthStr] = endDate.split('-');
  const endYear = Number(yearStr);
  const endMonthZero = Number(monthStr) - 1;

  const endMonthIdx = endYear * 12 + endMonthZero;
  const startMonthIdx = endMonthIdx - (maxMonths - 1);

  const startYear = Math.floor(startMonthIdx / 12);
  const startMonthZero = ((startMonthIdx % 12) + 12) % 12;
  const startMonth = startMonthZero + 1;

  return `${startYear}-${String(startMonth).padStart(2, '0')}-01`;
}

function formatBuffetGuestDetail(
  template: string,
  guests: BuffetGuestHeadcount,
): string {
  return template
    .replace('{adults}', String(guests.adults))
    .replace('{children}', String(guests.children));
}

function pendingChipClassName(alert: boolean): string {
  return `inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] ${
    alert
      ? 'mesa-badge-danger border-red-500/30'
      : 'border-brand-border text-brand-text'
  }`;
}

/** Sole dashboard dual-metric KPI card (today tables|guests and dining tables|guests). */
function DashboardDualMetricCard({
  figureClass,
  left,
  right,
  available = true,
  unavailableLabel,
}: {
  figureClass: string;
  left: { label: string; value: number; unit: string; detail?: string | null };
  right: { label: string; value: number; unit: string; detail?: string | null };
  available?: boolean;
  unavailableLabel?: string;
}) {
  const valueTone = available ? 'text-brand-text' : 'text-brand-text-muted';

  function column(metric: {
    label: string;
    value: number;
    unit: string;
    detail?: string | null;
  }) {
    return (
      <div className="min-w-0 flex-1">
        <p className="text-brand-text-muted text-[13px] mb-2">{metric.label}</p>
        <p className={`${figureClass} text-2xl sm:text-3xl ${valueTone}`}>
          {available ? metric.value : unavailableLabel}
          {available ? (
            <span className="text-base ml-1 text-brand-text-muted">{metric.unit}</span>
          ) : null}
        </p>
        {available && metric.detail ? (
          <p className="mt-1.5 text-[13px] text-brand-text-muted tabular-nums">{metric.detail}</p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="bg-brand-card border border-brand-border rounded-2xl p-6">
      <div className="flex flex-row gap-5">
        {column(left)}
        {column(right)}
      </div>
    </div>
  );
}

export function DashboardOverviewPrimaryClient({
  primary,
}: {
  primary: DashboardOverviewPrimaryView;
}) {
  const { slug: storeSlug, timeZone } = useDashboardStore();
  const { lang } = useLanguage();
  const messages = getMessages(lang);
  const i18n = messages.dashboard;
  const { todayKpis, pendingActions, todayDateKey } = primary;
  const pickDate = messages.buffetAdmin.pickDate;

  const overviewDateLabel = useMemo(() => formatOverviewDate(lang, timeZone), [lang, timeZone]);
  const pendingTotal = pendingActionsTotal(pendingActions);

  const pendingRows: Array<{
    key: string;
    label: string;
    count: number;
    alert?: boolean;
    href?: string;
  }> = [
    { key: 'checkout', label: i18n.pendingCheckout, count: pendingActions.pendingCheckout },
    ...(pendingActions.pendingAbnormal != null
      ? [
          {
            key: 'abnormal',
            label: i18n.pendingAbnormal,
            count: pendingActions.pendingAbnormal,
            alert: true,
            href: dashboardStoreHref(storeSlug, '/abnormal-operations'),
          },
        ]
      : []),
    { key: 'print', label: i18n.pendingPrint, count: pendingActions.pendingPrint },
  ];

  const {
    todayTableCount,
    todayRevenue,
    todayCouponTotal,
    revenueAvailable,
    todayGuests,
    diningTableCount,
    diningGuests,
    diningUncollectedAmount,
    revenueByChannel,
  } = todayKpis;
  const diningGuestCount = totalGuestsFromCounts(diningGuests);
  const diningGuestDetail = formatBuffetGuestDetail(messages.bill.buffetGuestCounts, diningGuests);
  const todayGuestCount = totalGuestsFromCounts(todayGuests);
  const todayGuestDetail = formatBuffetGuestDetail(messages.bill.buffetGuestCounts, todayGuests);
  const figureClass = DASHBOARD_METRIC_TYPE.figure;
  const moneyClass = DASHBOARD_METRIC_TYPE.money;

  const [revenueChannel, setRevenueChannel] = useState<RevenueChannelSegment>('all');
  const [draftStartDate, setDraftStartDate] = useState(todayDateKey);
  const [draftEndDate, setDraftEndDate] = useState(todayDateKey);
  const [appliedStartDate, setAppliedStartDate] = useState(todayDateKey);
  const [appliedEndDate, setAppliedEndDate] = useState(todayDateKey);

  const [intervalRevenue, setIntervalRevenue] = useState(revenueAvailable ? todayRevenue : 0);
  const [intervalChannelSplit, setIntervalChannelSplit] = useState<{
    dine_in: number;
    takeaway: number;
  } | null>(revenueByChannel);
  const [intervalAvailable, setIntervalAvailable] = useState(revenueAvailable);
  const [intervalLoading, setIntervalLoading] = useState(false);
  const [intervalError, setIntervalError] = useState<string | null>(null);

  const displayTodayCollected =
    revenueByChannel != null
      ? revenueForChannelSegment(
          { ...revenueByChannel, total: todayRevenue },
          revenueChannel,
        )
      : todayRevenue;
  const displayIntervalRevenue =
    intervalChannelSplit != null
      ? revenueForChannelSegment(
          { ...intervalChannelSplit, total: intervalRevenue },
          revenueChannel,
        )
      : intervalRevenue;
  const channelTabLabels = {
    all: i18n.revenueChannelAll,
    dineIn: i18n.revenueChannelDineIn,
    takeaway: i18n.revenueChannelTakeaway,
  };

  const abortRef = useRef<AbortController | null>(null);

  const startMin = startMinFromEndDate(draftEndDate, DASHBOARD_REVENUE_INTERVAL_MAX_MONTHS);
  const startMax = draftEndDate;
  const endMin = draftStartDate;
  const endMax = todayDateKey;

  useEffect(() => {
    if (draftStartDate > draftEndDate) {
      setDraftStartDate(draftEndDate);
    }
  }, [draftStartDate, draftEndDate]);

  useEffect(() => {
    if (draftStartDate < startMin) {
      setDraftStartDate(startMin);
    }
  }, [draftStartDate, startMin]);

  const applyRevenueInterval = useCallback(async () => {
    // No-op when nothing changed.
    if (draftStartDate === appliedStartDate && draftEndDate === appliedEndDate) return;

    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    setIntervalLoading(true);
    setIntervalError(null);

    try {
      const qs = new URLSearchParams({ startDate: draftStartDate, endDate: draftEndDate });
      const res = await fetch(restaurantApiPath(storeSlug, `/revenue-interval?${qs}`), { signal: ac.signal });
      if (!res.ok) {
        if (res.status === 400) {
          throw new Error(i18n.revenueIntervalRangeHint);
        }
        throw new Error(i18n.revenueIntervalError);
      }
      const json = (await res.json()) as {
        startDate: string;
        endDate: string;
        revenueTotal: number;
        takeawayOrderingEnabled?: boolean;
        dineInRevenue?: number | null;
        takeawayRevenue?: number | null;
      };
      setIntervalRevenue(json.revenueTotal);
      setIntervalChannelSplit(
        json.takeawayOrderingEnabled &&
          typeof json.dineInRevenue === 'number' &&
          typeof json.takeawayRevenue === 'number'
          ? { dine_in: json.dineInRevenue, takeaway: json.takeawayRevenue }
          : null,
      );
      setIntervalAvailable(true);
      setAppliedStartDate(json.startDate);
      setAppliedEndDate(json.endDate);
    } catch (err) {
      if (ac.signal.aborted) return;
      const message = err instanceof Error ? err.message : i18n.revenueIntervalError;
      setIntervalError(message);
    } finally {
      if (!ac.signal.aborted) setIntervalLoading(false);
    }
  }, [appliedEndDate, appliedStartDate, draftEndDate, draftStartDate, i18n, storeSlug]);

  return (
    <>
      <div className="mb-6">
        <p className="text-brand-text-muted text-sm">{overviewDateLabel}</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
        <div className="bg-brand-card border border-brand-border rounded-2xl p-6 ring-1 ring-brand-gold/25">
          <p className="text-brand-text-muted text-[13px] mb-2">{i18n.todayRevenue}</p>
          {revenueByChannel ? (
            <RevenueChannelTabs
              value={revenueChannel}
              onChange={setRevenueChannel}
              labels={channelTabLabels}
            />
          ) : null}
          {revenueAvailable ? (
            <>
            <div className="flex flex-row flex-wrap items-baseline gap-x-2.5 gap-y-2">
              <div className="min-w-0">
                <p className={`${moneyClass} text-3xl sm:text-4xl text-brand-gold`}>
                  €{displayTodayCollected.toFixed(2)}
                </p>
                <p className="mt-1.5 text-[12px] text-brand-text-muted">
                  {i18n.todayRevenueCollected}
                </p>
              </div>
              {diningUncollectedAmount > 0 ? (
                <>
                  <span
                    className={`${moneyClass} text-3xl sm:text-4xl text-brand-gold/35`}
                    aria-hidden
                  >
                    +
                  </span>
                  <div className="min-w-0">
                    <p className={`${moneyClass} text-3xl sm:text-4xl text-brand-gold/40`}>
                      €{diningUncollectedAmount.toFixed(2)}
                    </p>
                    <p className="mt-1.5 text-[12px] text-brand-text-muted">
                      {i18n.todayRevenueUncollected}
                    </p>
                  </div>
                </>
              ) : null}
            </div>
            {revenueByChannel && revenueChannel === 'all' ? (
              <p className="mt-2 text-[11px] text-brand-text-muted tabular-nums">
                {i18n.revenueChannelCompare
                  .replace('{dineIn}', revenueByChannel.dine_in.toFixed(2))
                  .replace('{takeaway}', revenueByChannel.takeaway.toFixed(2))}
              </p>
            ) : null}
            {todayCouponTotal > 0 && revenueChannel === 'all' ? (
              <p
                className="mt-2 text-[12px] text-brand-text-muted tabular-nums"
                data-testid="today-coupon-total"
              >
                {getCouponMessages(lang).redeemedTotal} €{todayCouponTotal.toFixed(2)}
              </p>
            ) : null}
            </>
          ) : (
            <p className={`${moneyClass} text-3xl sm:text-4xl text-brand-text-muted`}>
              {i18n.todayRevenueUnavailable}
            </p>
          )}
        </div>

        <DashboardDualMetricCard
          figureClass={figureClass}
          available={revenueAvailable}
          unavailableLabel={i18n.todayRevenueUnavailable}
          left={{
            label: i18n.todayTables,
            value: todayTableCount,
            unit: i18n.unitTable,
          }}
          right={{
            label: i18n.todayGuests,
            value: todayGuestCount,
            unit: i18n.unitGuest,
            detail: todayGuestDetail,
          }}
        />

        <DashboardDualMetricCard
          figureClass={figureClass}
          left={{
            label: i18n.diningTables,
            value: diningTableCount,
            unit: i18n.unitTable,
          }}
          right={{
            label: i18n.diningGuests,
            value: diningGuestCount,
            unit: i18n.unitGuest,
            detail: diningGuestDetail,
          }}
        />
      </div>

      <div className="bg-brand-card border border-brand-border rounded-2xl p-6 mb-6">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div>
            <p className="text-brand-text-muted text-[13px] mb-1">{i18n.revenueIntervalRevenue}</p>
            <p className="text-[12px] text-brand-text-muted">
              {appliedStartDate === appliedEndDate ? appliedStartDate : `${appliedStartDate} — ${appliedEndDate}`}
            </p>
          </div>
          {intervalLoading ? (
            <span className="text-[12px] text-brand-text-muted whitespace-nowrap">{i18n.revenueIntervalLoading}</span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <DatePicker
            className="w-[10.5rem]"
            triggerClassName={DATE_PICKER_COMPACT_TRIGGER_CLASS}
            value={draftStartDate}
            onChange={(iso) => setDraftStartDate(iso || todayDateKey)}
            lang={lang}
            min={startMin}
            max={startMax}
            placeholder={pickDate}
          />
          <span className="text-brand-text-muted">—</span>
          <DatePicker
            className="w-[10.5rem]"
            triggerClassName={DATE_PICKER_COMPACT_TRIGGER_CLASS}
            value={draftEndDate}
            onChange={(iso) => setDraftEndDate(iso || todayDateKey)}
            lang={lang}
            min={endMin}
            max={endMax}
            placeholder={pickDate}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void applyRevenueInterval()}
            loading={intervalLoading}
            disabled={draftStartDate === appliedStartDate && draftEndDate === appliedEndDate}
          >
            {intervalLoading ? i18n.revenueIntervalLoading : i18n.revenueIntervalApply}
          </Button>
        </div>

        {intervalChannelSplit ? (
          <div className="mt-3">
            <RevenueChannelTabs
              value={revenueChannel}
              onChange={setRevenueChannel}
              labels={channelTabLabels}
            />
          </div>
        ) : null}

        <p
          className={`${moneyClass} text-3xl sm:text-4xl mt-4 ${
            intervalAvailable ? 'text-brand-gold' : 'text-brand-text-muted'
          }`}
        >
          {intervalAvailable
            ? `€${displayIntervalRevenue.toFixed(2)}`
            : i18n.todayRevenueUnavailable}
        </p>
        {intervalAvailable && intervalChannelSplit && revenueChannel === 'all' ? (
          <p className="mt-1 text-[11px] text-brand-text-muted tabular-nums">
            {i18n.revenueChannelCompare
              .replace('{dineIn}', intervalChannelSplit.dine_in.toFixed(2))
              .replace('{takeaway}', intervalChannelSplit.takeaway.toFixed(2))}
          </p>
        ) : null}

        {intervalError ? (
          <p className="mt-2 text-[12px] text-brand-text-muted">{intervalError}</p>
        ) : (
          <p className="mt-2 text-[12px] text-brand-text-muted">{i18n.revenueIntervalRangeHint}</p>
        )}
      </div>

      <div className="bg-brand-card border border-brand-border rounded-2xl p-4 mb-6">
        <h2 className="font-heading text-lg text-brand-text mb-3">{i18n.pendingActions}</h2>
        {pendingTotal === 0 ? (
          <p className="text-[13px] text-brand-text-muted">{i18n.pendingActionsEmpty}</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {pendingRows
              .filter((row) => row.count > 0)
              .map((row) => {
                const className = pendingChipClassName(Boolean(row.alert));
                const body = (
                  <>
                    <span className="text-brand-text-muted">{row.label}</span>
                    <span className="font-semibold tabular-nums">{row.count}</span>
                  </>
                );
                if (row.href) {
                  return (
                    <Link
                      key={row.key}
                      href={row.href}
                      className={`${className} hover:opacity-90`}
                    >
                      {body}
                    </Link>
                  );
                }
                return (
                  <span key={row.key} className={className}>
                    {body}
                  </span>
                );
              })}
          </div>
        )}
      </div>
    </>
  );
}

export function DashboardOverviewSecondaryClient({
  secondary,
}: {
  secondary: DashboardOverviewSecondaryView;
}) {
  const { lang } = useLanguage();
  const i18n = getMessages(lang).dashboard;
  const orderI18n = getMessages(lang).orderHistory;
  const { topSelling, feedback } = secondary;

  const topItems = useMemo(() => localizeTopSellingItems(topSelling, lang), [topSelling, lang]);

  const localizedIssues = useMemo(
    () =>
      feedback.topIssues.map((row) => ({
        menu_item_id: row.menu_item_id,
        dish_name: pickTrilingualName(row, lang) || row.namePt,
        down_count: row.down_count,
      })),
    [feedback.topIssues, lang],
  );

  const localizedPraise = useMemo(
    () =>
      feedback.topPraise.map((row) => ({
        menu_item_id: row.menu_item_id,
        dish_name: pickTrilingualName(row, lang) || row.namePt,
        up_count: row.up_count,
      })),
    [feedback.topPraise, lang],
  );

  return (
    <>
      <FeedbackInsightsPanel
        title={orderI18n.feedbackTitle}
        emptyTitle={i18n.feedbackEmptyTitle}
        emptyHint={i18n.feedbackEmptyHint}
        hasSufficientData={feedback.hasSufficientData}
        touchedLabel={orderI18n.feedbackTouched}
        completedLabel={orderI18n.feedbackCompleted}
        actionableLabel={orderI18n.feedbackActionable}
        coverageLabel={orderI18n.feedbackCoverage}
        topIssuesLabel={orderI18n.feedbackTopIssues}
        topPraiseLabel={orderI18n.feedbackTopPraise}
        noIssuesLabel={orderI18n.feedbackNoIssues}
        noPraiseLabel={orderI18n.feedbackNoPraise}
        touchedRate={feedback.touchedRate}
        completedRate={feedback.completedRate}
        actionableRate={feedback.actionableRate}
        sessionsWithFeedback={feedback.sessionsWithFeedback}
        billedSessions={feedback.billedSessions}
        topIssues={localizedIssues}
        topPraise={localizedPraise}
      />

      <DashboardTopSellingPanel
        items={topItems}
        i18n={{
          topSellingTitle: i18n.topSellingTitle,
          topSellingEmpty: i18n.topSellingEmpty,
          topSellingListedSummary: i18n.topSellingListedSummary,
          colRank: i18n.topSellingColRank,
          colDish: i18n.topSellingColDish,
          colQty: i18n.topSellingColQty,
          colShare: i18n.topSellingColShare,
        }}
      />
    </>
  );
}
