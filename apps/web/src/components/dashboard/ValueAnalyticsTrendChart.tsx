'use client';

import { useId } from 'react';
import type { AnalyticsRange } from '@/lib/analytics/analytics.types';
import { formatPeriodLabel } from '@/lib/analytics/period-aggregate';
import { DASHBOARD_METRIC_TYPE } from '@/lib/dashboard-metric-type';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Rectangle,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

type TrendPoint = {
  date: string;
  dateLabel: string;
  value: number;
  adultCount: number;
  childCount: number;
};

type Props = {
  title: string;
  data: TrendPoint[];
  valueFormatter: (value: number) => string;
  axisFormatter: (value: number) => string;
  intFormatter?: (value: number) => string;
  variant: 'revenue' | 'customer';
  tooltipLabels: {
    total: string;
    adults: string;
    children: string;
  };
};

export function buildTrendChartPoints<T extends { date: string }>(
  rows: T[],
  grain: AnalyticsRange,
  pickValue: (row: T) => number,
  pickGuests?: (row: T) => { adultCount?: number; childCount?: number },
): TrendPoint[] {
  return rows.map((row) => {
    const value = pickValue(row);
    const guests = pickGuests?.(row);
    const rawAdults = guests?.adultCount ?? 0;
    const rawChildren = guests?.childCount ?? 0;
    const adultCount = rawAdults + rawChildren === 0 && value > 0 ? value : rawAdults;
    return {
      date: row.date,
      dateLabel: formatPeriodLabel(row.date, grain),
      value,
      adultCount,
      childCount: rawChildren,
    };
  });
}

function renderTrendTooltip(
  valueFormatter: (value: number) => string,
  intFormatter: (value: number) => string,
  variant: 'revenue' | 'customer',
  tooltipLabels: Props['tooltipLabels'],
) {
  return function TrendTooltipContent({
    active,
    payload,
  }: {
    active?: boolean;
    payload?: ReadonlyArray<{ payload?: TrendPoint }>;
  }) {
    if (!active || !payload?.length) return null;
    const point = payload[0]?.payload;
    if (!point) return null;

    return (
      <div className="rounded-xl border border-brand-border bg-brand-card px-3.5 py-2.5 text-[13px] shadow-md">
        <p className="text-[12px] text-brand-text-muted mb-1 tabular-nums">{point.dateLabel}</p>
        {variant === 'revenue' ? (
          <p className={`${DASHBOARD_METRIC_TYPE.money} text-base font-semibold text-brand-gold`}>
            {valueFormatter(point.value)}
          </p>
        ) : (
          <div className="space-y-1 tabular-nums">
            <p className="text-brand-text font-semibold">
              {tooltipLabels.total}: {valueFormatter(point.value)}
            </p>
            <div className="flex items-center gap-3 text-[12px] text-brand-text-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm bg-brand-ink" aria-hidden />
                {tooltipLabels.adults}: {intFormatter(point.adultCount)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm bg-brand-gold" aria-hidden />
                {tooltipLabels.children}: {intFormatter(point.childCount)}
              </span>
            </div>
          </div>
        )}
      </div>
    );
  };
}

function AdultStackBarShape(props: {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  fill?: string;
  payload?: TrendPoint;
}) {
  const hasChildTop = (props.payload?.childCount ?? 0) > 0;
  return (
    <Rectangle
      x={props.x}
      y={props.y}
      width={props.width}
      height={props.height}
      fill={props.fill}
      radius={hasChildTop ? [0, 0, 0, 0] : [4, 4, 0, 0]}
    />
  );
}

const AXIS_TICK_STYLE = {
  fontSize: 12,
  fill: 'rgb(var(--color-brand-text-muted))',
};

export function ValueAnalyticsTrendChart({
  title,
  data,
  valueFormatter,
  axisFormatter,
  intFormatter = (v) => String(v),
  variant,
  tooltipLabels,
}: Props) {
  const gradientId = useId();
  const useDiscreteRevenueBars = variant === 'revenue' && data.length <= 3;
  const showLineDots = data.length <= 12;

  return (
    <section className="bg-brand-card border border-brand-border rounded-2xl p-5 sm:p-6 shadow-sm h-full flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h2 className="font-heading text-lg font-semibold text-brand-text">{title}</h2>
        {variant === 'customer' ? (
          <div className="flex items-center gap-3 text-[12px] text-brand-text-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-brand-ink" aria-hidden />
              {tooltipLabels.adults}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-brand-gold" aria-hidden />
              {tooltipLabels.children}
            </span>
          </div>
        ) : null}
      </div>

      <div className="h-[232px] sm:h-[248px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          {variant === 'customer' ? (
            <BarChart data={data} margin={{ top: 8, right: 8, left: -4, bottom: 0 }} barCategoryGap="24%">
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="rgb(var(--color-brand-border))"
                strokeOpacity={0.65}
              />
              <XAxis
                dataKey="dateLabel"
                axisLine={false}
                tickLine={false}
                tickMargin={8}
                minTickGap={16}
                tick={AXIS_TICK_STYLE}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tickMargin={6}
                width={52}
                allowDecimals={false}
                tickFormatter={axisFormatter}
                tick={AXIS_TICK_STYLE}
              />
              <Tooltip
                cursor={{ fill: 'rgb(var(--color-brand-border) / 0.25)' }}
                content={renderTrendTooltip(valueFormatter, intFormatter, variant, tooltipLabels)}
              />
              <Bar
                dataKey="adultCount"
                stackId="guests"
                fill="rgb(var(--color-brand-ink))"
                maxBarSize={36}
                shape={<AdultStackBarShape />}
              />
              <Bar
                dataKey="childCount"
                stackId="guests"
                fill="rgb(var(--color-brand-gold))"
                radius={[4, 4, 0, 0]}
                maxBarSize={36}
              />
            </BarChart>
          ) : useDiscreteRevenueBars ? (
            <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="32%">
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="rgb(var(--color-brand-border))"
                strokeOpacity={0.65}
              />
              <XAxis
                dataKey="dateLabel"
                axisLine={false}
                tickLine={false}
                tickMargin={8}
                tick={AXIS_TICK_STYLE}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tickMargin={6}
                width={58}
                tickFormatter={axisFormatter}
                tick={AXIS_TICK_STYLE}
              />
              <Tooltip
                cursor={{ fill: 'rgb(var(--color-brand-border) / 0.25)' }}
                content={renderTrendTooltip(valueFormatter, intFormatter, variant, tooltipLabels)}
              />
              <Bar
                dataKey="value"
                fill="rgb(var(--color-brand-gold))"
                radius={[6, 6, 0, 0]}
                maxBarSize={52}
              />
            </BarChart>
          ) : (
            <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="rgb(var(--color-brand-gold))" stopOpacity={0.26} />
                  <stop offset="100%" stopColor="rgb(var(--color-brand-gold))" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="rgb(var(--color-brand-border))"
                strokeOpacity={0.65}
              />
              <XAxis
                dataKey="dateLabel"
                axisLine={false}
                tickLine={false}
                tickMargin={8}
                minTickGap={16}
                tick={AXIS_TICK_STYLE}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tickMargin={6}
                width={58}
                tickFormatter={axisFormatter}
                tick={AXIS_TICK_STYLE}
              />
              <Tooltip
                content={renderTrendTooltip(valueFormatter, intFormatter, variant, tooltipLabels)}
              />
              <Area
                type="monotone"
                dataKey="value"
                stroke="rgb(var(--color-brand-gold))"
                strokeWidth={2.25}
                fill={`url(#${gradientId})`}
                dot={
                  showLineDots
                    ? { r: 3, fill: 'rgb(var(--color-brand-gold))', strokeWidth: 0 }
                    : false
                }
                activeDot={{
                  r: 5,
                  strokeWidth: 2,
                  stroke: 'rgb(var(--color-brand-card))',
                  fill: 'rgb(var(--color-brand-gold))',
                }}
              />
            </AreaChart>
          )}
        </ResponsiveContainer>
      </div>
    </section>
  );
}
