'use client';

import { useMemo, useState } from 'react';

export interface ChainDailyTrendPoint {
  businessDate: string;
  revenue: number;
  guests: number;
  sessions: number;
}

export interface ChainDailyRevenueTrendChartProps {
  data: ChainDailyTrendPoint[];
  focusedDate: string | null;
  onFocusDate: (businessDate: string) => void;
  formatEur: (value: number) => string;
  formatInt?: (value: number) => string;
  emptyText?: string;
}

const DIRECT_LABEL_MAX_BARS = 10;

const DEFAULT_INT_FORMATTER = new Intl.NumberFormat('pt-PT', {
  maximumFractionDigits: 0,
});

function formatShortDate(iso: string): string {
  return iso.length >= 10 ? iso.slice(5) : iso;
}

/**
 * Compact Euro formatting for bar top labels and Y-axis ticks (e.g. €5.8k, €820, €0).
 */
function formatEurShort(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '€0';
  if (value < 1000) return `€${Math.round(value)}`;
  if (value < 100_000) {
    return `€${(value / 1000).toFixed(1)}k`;
  }
  if (value < 1_000_000) {
    return `€${Math.round(value / 1000)}k`;
  }
  return `€${(value / 1_000_000).toFixed(1)}M`;
}

/**
 * Compute a clean rounded Y-axis ceiling above maxValue so gridlines and bar heights stay crisp.
 */
function computeNiceCeiling(maxValue: number): number {
  if (!Number.isFinite(maxValue) || maxValue <= 0) return 100;
  const target = maxValue * 1.12;
  const magnitude = Math.pow(10, Math.floor(Math.log10(target)));
  const normalized = target / magnitude;
  let niceFactor: number;
  if (normalized <= 1.2) niceFactor = 1.2;
  else if (normalized <= 1.5) niceFactor = 1.5;
  else if (normalized <= 2) niceFactor = 2;
  else if (normalized <= 2.5) niceFactor = 2.5;
  else if (normalized <= 3) niceFactor = 3;
  else if (normalized <= 4) niceFactor = 4;
  else if (normalized <= 5) niceFactor = 5;
  else if (normalized <= 6) niceFactor = 6;
  else if (normalized <= 8) niceFactor = 8;
  else niceFactor = 10;
  return niceFactor * magnitude;
}

function shouldShowXAxisTick(index: number, total: number): boolean {
  if (total <= DIRECT_LABEL_MAX_BARS) return true;
  if (index === 0 || index === total - 1) return true;
  const step = Math.max(2, Math.ceil((total - 1) / 5));
  return index % step === 0 && total - 1 - index >= Math.ceil(step / 2);
}

export function ChainDailyRevenueTrendChart({
  data,
  focusedDate,
  onFocusDate,
  formatEur,
  formatInt = (v) => DEFAULT_INT_FORMATTER.format(v),
  emptyText = '该时间段暂无同步营业数据',
}: ChainDailyRevenueTrendChartProps) {
  const [hoveredDate, setHoveredDate] = useState<string | null>(null);

  const metrics = useMemo(() => {
    if (data.length === 0) {
      return {
        maxRevenue: 0,
        peakIndex: -1,
        avgRevenue: 0,
        scaleMax: 100,
      };
    }
    let maxRevenue = 0;
    let peakIndex = 0;
    let sum = 0;
    data.forEach((d, idx) => {
      sum += d.revenue;
      if (d.revenue > maxRevenue) {
        maxRevenue = d.revenue;
        peakIndex = idx;
      }
    });
    const avgRevenue = sum / data.length;
    const scaleMax = computeNiceCeiling(maxRevenue);
    return { maxRevenue, peakIndex, avgRevenue, scaleMax };
  }, [data]);

  if (data.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-brand-text-muted max-lg:py-12">
        {emptyText}
      </div>
    );
  }

  const isDirectLabelMode = data.length <= DIRECT_LABEL_MAX_BARS;
  const activeDate =
    (focusedDate && data.some((d) => d.businessDate === focusedDate) ? focusedDate : null) ??
    data[data.length - 1]?.businessDate ??
    null;
  const activeIndex = data.findIndex((d) => d.businessDate === activeDate);

  const showAverageLine = data.length >= 2 && metrics.avgRevenue > 0;
  const avgPct = Math.min(96, Math.max(4, (metrics.avgRevenue / metrics.scaleMax) * 100));

  return (
    <div
      className="mt-4 flex min-h-0 flex-1 flex-col max-lg:h-52 max-lg:flex-none"
      onMouseLeave={() => setHoveredDate(null)}
    >
      <div className="flex min-h-0 flex-1">
        {/* Dense mode (>10 days): minimal left Y-axis */}
        {!isDirectLabelMode && (
          <div
            aria-hidden="true"
            className="flex w-11 shrink-0 flex-col justify-between pb-6 pt-6 pr-2 text-right tabular-nums text-[10px] text-brand-text-muted"
          >
            <span>{formatEurShort(metrics.scaleMax)}</span>
            <span>{formatEurShort(metrics.scaleMax / 2)}</span>
            <span>€0</span>
          </div>
        )}

        {/* Main chart column: plot area + X-axis */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Plot area (outer pt-6 gives top cushion; inner relative box has 0 padding so bars, gridlines, and avg line share exact 0-100% coordinates) */}
          <div className="relative flex min-h-0 flex-1 pt-6">
            {/* Average benchmark legend tucked cleanly in top-right cushion — never collides with bar labels */}
            {showAverageLine && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute right-0 top-0 z-10 inline-flex items-center gap-1.5 tabular-nums text-[10px] font-medium text-brand-text-muted"
              >
                <span className="inline-block w-3.5 border-t border-dashed border-brand-gold/70" />
                <span>日均 {formatEurShort(metrics.avgRevenue)}</span>
              </div>
            )}

            <div className="relative h-full w-full">
              {/* Subtle horizontal reference gridlines */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex flex-col justify-between"
              >
                <div
                  className={
                    isDirectLabelMode
                      ? 'border-t border-brand-border/30'
                      : 'border-t border-brand-border/50'
                  }
                />
                <div
                  className={
                    isDirectLabelMode
                      ? 'border-t border-brand-border/30'
                      : 'border-t border-brand-border/50'
                  }
                />
                <div className="border-t border-brand-border/70" />
              </div>

              {/* Period average dashed benchmark line */}
              {showAverageLine && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 z-10 border-t border-dashed border-brand-gold/55 transition-[bottom] duration-200"
                  style={{ bottom: `${avgPct}%` }}
                />
              )}

              {/* Bars layer */}
              <div
                className={`relative z-10 flex h-full w-full items-end ${
                  data.length === 1
                    ? 'justify-center'
                    : isDirectLabelMode
                      ? 'gap-1.5 sm:gap-2.5'
                      : 'gap-0.5 sm:gap-1'
                }`}
              >
                {data.map((day, idx) => {
                  const rawPct =
                    metrics.scaleMax > 0 ? (day.revenue / metrics.scaleMax) * 100 : 0;
                  const barPct = day.revenue <= 0 ? 0 : Math.min(100, Math.max(3, rawPct));
                  const isSelected = activeDate === day.businessDate;
                  const isHovered = hoveredDate === day.businessDate;
                  const isPeak = idx === metrics.peakIndex && metrics.maxRevenue > 0;

                  // Direct label visibility:
                  // - <= 10 bars: show on every bar
                  // - > 10 bars: show on selected/hovered bar, plus peak bar if not immediately adjacent to active bar
                  const showLabel =
                    isDirectLabelMode ||
                    isSelected ||
                    isHovered ||
                    (isPeak && Math.abs(idx - activeIndex) > 2);

                  const prevDay = idx > 0 ? data[idx - 1] : null;
                  const deltaPct =
                    prevDay && prevDay.revenue > 0
                      ? ((day.revenue - prevDay.revenue) / prevDay.revenue) * 100
                      : null;

                  // Horizontal anchor for desktop hover popover so it never clips left/right edges
                  const tooltipAnchorClass =
                    data.length <= 2 ||
                    (idx > 0 &&
                      idx < data.length - 1 &&
                      idx / data.length >= 0.2 &&
                      idx / data.length <= 0.8)
                      ? 'left-1/2 -translate-x-1/2'
                      : idx / Math.max(1, data.length - 1) < 0.5
                        ? 'left-0'
                        : 'right-0';

                  return (
                    <button
                      key={day.businessDate}
                      type="button"
                      aria-label={`${day.businessDate} 营业额 ${formatEur(day.revenue)}，${formatInt(day.guests)} 人，${formatInt(day.sessions)} 桌`}
                      aria-pressed={isSelected}
                      onMouseEnter={() => {
                        setHoveredDate(day.businessDate);
                        onFocusDate(day.businessDate);
                      }}
                      onFocus={() => onFocusDate(day.businessDate)}
                      onClick={() => onFocusDate(day.businessDate)}
                      className={`group relative flex h-full items-end rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold ${
                        data.length === 1 ? 'w-20' : 'min-w-0 flex-1'
                      }`}
                    >
                      {/* Direct value label anchored right above the bar */}
                      {showLabel && (
                        <span
                          className={`pointer-events-none absolute left-1/2 -translate-x-1/2 whitespace-nowrap pb-1 tabular-nums leading-none transition-colors duration-150 ${
                            isSelected
                              ? 'z-20 text-[11px] font-semibold text-brand-gold'
                              : 'text-[10px] font-medium text-brand-text-muted group-hover:text-brand-text'
                          }`}
                          style={{ bottom: `${barPct}%` }}
                        >
                          {formatEurShort(day.revenue)}
                        </span>
                      )}

                      {/* Bar visual */}
                      <div
                        className={`w-full rounded-t-md transition-[height,background-color] duration-200 ${
                          isSelected
                            ? 'bg-brand-gold shadow-sm'
                            : 'bg-brand-gold/35 group-hover:bg-brand-gold/65'
                        }`}
                        style={{ height: `${barPct}%` }}
                      />

                      {/* Desktop rich hover popover */}
                      {isHovered && (
                        <div
                          role="tooltip"
                          className={`pointer-events-none absolute bottom-full z-30 mb-2 hidden w-max min-w-[152px] rounded-xl border border-brand-border bg-brand-card px-3 py-2 text-left shadow-lg sm:block ${tooltipAnchorClass}`}
                        >
                          <div className="flex items-center justify-between gap-3">
                            <span className="tabular-nums text-[11px] font-medium text-brand-text-muted">
                              {day.businessDate}
                            </span>
                            {deltaPct !== null && (
                              <span
                                className={`tabular-nums text-[10px] font-semibold ${
                                  deltaPct >= 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {deltaPct >= 0 ? '↑' : '↓'} {Math.abs(deltaPct).toFixed(1)}%
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 tabular-nums text-sm font-semibold text-brand-text">
                            {formatEur(day.revenue)}
                          </div>
                          <div className="mt-0.5 tabular-nums text-[11px] text-brand-text-muted">
                            {formatInt(day.guests)} 人 · {formatInt(day.sessions)} 桌
                          </div>
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* X-axis dates */}
          <div
            className={`mt-1.5 flex h-4 shrink-0 items-center ${
              data.length === 1
                ? 'justify-center'
                : isDirectLabelMode
                  ? 'gap-1.5 sm:gap-2.5'
                  : 'gap-0.5 sm:gap-1'
            }`}
          >
            {data.map((day, idx) => {
              const isSelected = activeDate === day.businessDate;
              const showTick = shouldShowXAxisTick(idx, data.length);
              return (
                <div
                  key={day.businessDate}
                  className={`flex justify-center ${
                    data.length === 1 ? 'w-20' : 'min-w-0 flex-1'
                  }`}
                >
                  {showTick ? (
                    <span
                      className={`whitespace-nowrap tabular-nums text-[10px] ${
                        isSelected
                          ? 'font-semibold text-brand-gold'
                          : 'text-brand-text-muted'
                      }`}
                    >
                      {formatShortDate(day.businessDate)}
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
