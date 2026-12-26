'use client';

import type { ReactNode } from 'react';
import { ValueAnalyticsTopTable } from '@/components/dashboard/ValueAnalyticsTopTable';
import { NativeSelect } from '@/components/ui/NativeSelect';
import type { MenuItemConsumptionRankRow } from '@/lib/analytics/analytics.types';
import {
  listConsumptionPeriods,
  type MenuItemConsumptionGrain,
  type MenuItemConsumptionSort,
} from '@/lib/analytics/menu-item-consumption-period';
import { DASHBOARD_METRIC_TYPE } from '@/lib/dashboard-metric-type';
import { UI_LOCALE_BY_LANG } from '@/lib/i18n/messages';
import { resolveMenuItemLocalizedName } from '@/lib/menu-item-display';
import type { Language } from '@/types';

/** Sole locale-grouped money formatter (`€295,612.85`) for value-analytics surfaces. */
export function formatAnalyticsMoney(value: number, locale: string): string {
  const formatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
  return `€${formatted}`;
}

/** Sole locale-grouped integer formatter (`13,354`) for value-analytics surfaces. */
export function formatAnalyticsInt(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    maximumFractionDigits: 0,
  }).format(Math.round(value));
}

/** Sole compact Y-axis money formatter (`€18k` / `€500`) for value-analytics charts. */
export function formatAnalyticsAxisMoney(value: number): string {
  if (Math.abs(value) >= 1000) {
    const thousands = Number((value / 1000).toFixed(1));
    return `€${thousands}k`;
  }
  return `€${Math.round(value)}`;
}

/** Sole segmented switch for value-analytics grain toggles (overview + ranking). */
export function ValueAnalyticsSegmentedTabs<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  disabled = false,
  surface = 'card',
}: {
  options: ReadonlyArray<{ id: T; label: string }>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel?: string;
  disabled?: boolean;
  /** `card` sits directly on `bg-brand-bg`; `inset` sits inside a `bg-brand-card` header. */
  surface?: 'card' | 'inset';
}) {
  const trackBg = surface === 'card' ? 'bg-brand-card shadow-sm' : 'bg-brand-bg';
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={`inline-flex flex-wrap items-center rounded-xl border border-brand-border ${trackBg} p-1 gap-0.5 ${
        disabled ? 'opacity-60 pointer-events-none' : ''
      }`}
    >
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            disabled={disabled}
            aria-pressed={active}
            onClick={() => onChange(opt.id)}
            className={`rounded-lg px-2.5 sm:px-3 py-1 text-[13px] font-medium transition-colors whitespace-nowrap ${
              active
                ? 'bg-brand-ink text-brand-on-ink shadow-sm'
                : 'text-brand-text-muted hover:text-brand-text'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

type I18n = {
  rankingTitle: string;
  rankingEmpty: string;
  colRank: string;
  colCode: string;
  colDish: string;
  colQty: string;
  colAmount: string;
  grainMonth: string;
  grainQuarter: string;
  grainYear: string;
  quarterOption: string;
};

type Props = {
  items: MenuItemConsumptionRankRow[];
  lang: Language;
  i18n: I18n;
  grain: MenuItemConsumptionGrain;
  period: string;
  sort: MenuItemConsumptionSort;
  earliestBusinessDate: string | null;
  today: string;
  onGrainChange: (grain: MenuItemConsumptionGrain) => void;
  onPeriodChange: (period: string) => void;
  onToggleSort: () => void;
  pagination?: ReactNode;
};

function dishLabel(row: MenuItemConsumptionRankRow, lang: Language): string {
  return resolveMenuItemLocalizedName(
    {
      name_pt: row.namePt,
      name_en: row.nameEn,
      name_zh: row.nameZh,
    },
    lang,
  );
}

function formatMonthPeriodOption(period: string, locale: string): string {
  const year = Number(period.slice(0, 4));
  const month = Number(period.slice(5, 7));
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return period;
  }
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, 1)));
}

function formatPeriodOptionLabel(
  grain: MenuItemConsumptionGrain,
  period: string,
  locale: string,
  quarterTemplate: string,
): string {
  if (grain === 'month') {
    return formatMonthPeriodOption(period, locale);
  }
  if (grain === 'quarter') {
    return quarterTemplate
      .replace('{year}', period.slice(0, 4))
      .replace('{n}', period.slice(6, 7));
  }
  return period;
}

function quantityBarCell(qty: number, maxQty: number, locale: string) {
  const barWidth = maxQty > 0 ? Math.max((qty / maxQty) * 100, 6) : 0;
  return (
    <div className="flex items-center gap-2.5 min-w-[132px]">
      <div className="h-2 flex-1 rounded-full bg-brand-border/60 overflow-hidden" role="presentation">
        <div className="h-full rounded-full bg-brand-gold/65" style={{ width: `${barWidth}%` }} />
      </div>
      <span className="tabular-nums text-brand-text shrink-0 min-w-[3rem] text-right">
        {formatAnalyticsInt(qty, locale)}
      </span>
    </div>
  );
}

type RankTableRow = {
  rank: number;
  code: string;
  name: string;
  qty: number;
  amount: number;
};

function toTableRows(
  rows: MenuItemConsumptionRankRow[],
  lang: Language,
): RankTableRow[] {
  return rows.map((row) => ({
    rank: row.rank,
    code: row.itemCode?.trim() || '—',
    name: dishLabel(row, lang),
    qty: row.consumedQuantity,
    amount: row.amount,
  }));
}

/** Sole value-analytics dish ranking: month/quarter/year period + paginated list (no Top-N twin). */
export function ValueAnalyticsConsumptionPanel({
  items,
  lang,
  i18n,
  grain,
  period,
  sort,
  earliestBusinessDate,
  today,
  onGrainChange,
  onPeriodChange,
  onToggleSort,
  pagination,
}: Props) {
  const locale = UI_LOCALE_BY_LANG[lang];
  const listRows = toTableRows(items, lang);
  const maxQty = Math.max(...listRows.map((row) => row.qty), 1);
  const periods = listConsumptionPeriods(grain, earliestBusinessDate, today);
  const orderedPeriods = periods.includes(period)
    ? [...periods].reverse()
    : [period, ...[...periods].reverse()];

  const grainOptions: ReadonlyArray<{ id: MenuItemConsumptionGrain; label: string }> = [
    { id: 'month', label: i18n.grainMonth },
    { id: 'quarter', label: i18n.grainQuarter },
    { id: 'year', label: i18n.grainYear },
  ];

  const periodAriaLabel =
    grain === 'month'
      ? i18n.grainMonth
      : grain === 'quarter'
        ? i18n.grainQuarter
        : i18n.grainYear;

  return (
    <ValueAnalyticsTopTable
      title={i18n.rankingTitle}
      rows={listRows}
      emptyText={i18n.rankingEmpty}
      bottomSlot={pagination}
      headerExtra={
        <>
          <ValueAnalyticsSegmentedTabs
            options={grainOptions}
            value={grain}
            onChange={onGrainChange}
            ariaLabel={i18n.rankingTitle}
            surface="inset"
          />
          <NativeSelect
            variant="compact"
            className="text-[13px] py-1.5 min-w-[8.75rem]"
            value={period}
            onChange={(e) => onPeriodChange(e.target.value)}
            aria-label={periodAriaLabel}
          >
            {orderedPeriods.map((p) => (
              <option key={p} value={p}>
                {formatPeriodOptionLabel(grain, p, locale, i18n.quarterOption)}
              </option>
            ))}
          </NativeSelect>
        </>
      }
      columns={[
        {
          key: 'rank',
          header: i18n.colRank,
          widthClass: 'w-20',
          headerSuffix: sort === 'desc' ? '↓' : '↑',
          onHeaderClick: onToggleSort,
          render: (row) => (
            <span
              className={`tabular-nums ${
                row.rank <= 3
                  ? 'font-semibold text-brand-gold'
                  : 'text-brand-text-muted'
              }`}
            >
              {row.rank}
            </span>
          ),
        },
        {
          key: 'code',
          header: i18n.colCode,
          widthClass: 'w-28',
          render: (row) => (
            <span className="font-mono text-[13px] text-brand-text-muted tabular-nums">
              {row.code}
            </span>
          ),
        },
        { key: 'name', header: i18n.colDish, widthClass: 'min-w-[9rem]' },
        {
          key: 'qty',
          header: i18n.colQty,
          widthClass: 'w-44 sm:w-56',
          render: (row) => quantityBarCell(row.qty, maxQty, locale),
        },
        {
          key: 'amount',
          header: i18n.colAmount,
          align: 'right',
          widthClass: 'w-32',
          render: (row) => (
            <span className={DASHBOARD_METRIC_TYPE.money}>
              {formatAnalyticsMoney(row.amount, locale)}
            </span>
          ),
        },
      ]}
    />
  );
}
