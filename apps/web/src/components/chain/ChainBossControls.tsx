'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { DatePicker, DATE_PICKER_COMPACT_TRIGGER_CLASS } from '@mesa/ui';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import {
  CHAIN_DATE_PRESET_LABELS,
  formatChainEurCompact,
  formatChainSharePct,
  formatChainShortDate,
} from '@/lib/chain/chain-boss-format';
import { CHAIN_RANGE_PRESETS, type ChainRangePreset } from '@/lib/chain/chain-date-range';

/** Sole segmented control on the Chain Boss dashboard — one consistent active treatment everywhere. */
export function SegmentedGroup<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { id: T; label: string }[];
  value: T | null;
  onChange: (next: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex h-9 items-center rounded-lg border border-brand-border bg-brand-bg p-0.5"
    >
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.id)}
            className={`h-full rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold ${
              active
                ? 'bg-brand-card text-brand-text shadow-sm'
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

/** Scalable store scope dropdown — stays one clean row whether the boss owns 3 or 50 stores. */
export function StoreScopeDropdown({
  stores,
  selectedStoreId,
  allStoresTotalRevenue,
  onSelect,
  onOpenChange,
}: {
  stores: {
    id: string;
    name: string;
    revenue: number;
    syncHealthy: boolean;
    syncLabel: string;
  }[];
  selectedStoreId: string;
  allStoresTotalRevenue: number;
  onSelect: (storeId: string) => void;
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    onOpenChange?.(open);
  }, [open, onOpenChange]);

  const selectedStore = stores.find((s) => s.id === selectedStoreId) ?? null;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return stores;
    return stores.filter((s) => s.name.toLowerCase().includes(q));
  }, [stores, query]);

  return (
    <div ref={containerRef} className="relative flex items-center gap-2">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setOpen((v) => !v);
          setQuery('');
        }}
        className="flex h-9 w-full items-center justify-between gap-3 rounded-lg border border-brand-border bg-brand-card px-3 text-left transition-colors hover:border-brand-gold/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold sm:w-[272px]"
      >
        <span className="flex min-w-0 items-center gap-2">
          {selectedStore ? (
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                selectedStore.syncHealthy ? 'bg-status-success' : 'bg-status-warning'
              }`}
              title={selectedStore.syncLabel}
              aria-hidden="true"
            />
          ) : (
            <span className="h-2 w-2 shrink-0 rounded-full bg-brand-gold" aria-hidden="true" />
          )}
          <span className="truncate text-sm font-semibold text-brand-text">
            {selectedStore ? selectedStore.name : `全部门店（${stores.length}）`}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <span className="tabular-nums text-xs font-medium text-brand-gold">
            {formatChainEurCompact(selectedStore ? selectedStore.revenue : allStoresTotalRevenue)}
          </span>
          <svg
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
            className={`h-3.5 w-3.5 text-brand-text-muted transition-transform duration-150 ${
              open ? 'rotate-180' : ''
            }`}
          >
            <path
              d="M4 6l4 4 4-4"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="切换门店视角"
          className="absolute left-0 top-full z-40 mt-1.5 w-72 overflow-hidden rounded-xl border border-brand-border bg-brand-card shadow-lg sm:w-80"
        >
          {stores.length > 5 && (
            <div className="border-b border-brand-border p-2">
              <Input
                value={query}
                aria-label="搜索门店"
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜门店名…"
                clearable
                clearLabel="清除门店搜索"
                className="!py-1.5 !text-xs"
              />
            </div>
          )}

          <div className="max-h-72 overflow-y-auto overscroll-contain p-1">
            {!query.trim() && (
              <button
                type="button"
                role="option"
                aria-selected={selectedStoreId === 'all'}
                onClick={() => {
                  onSelect('all');
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold ${
                  selectedStoreId === 'all'
                    ? 'bg-brand-bg font-semibold text-brand-text'
                    : 'text-brand-text hover:bg-brand-bg/60'
                }`}
              >
                <span className="flex items-center gap-2">
                  <span className="h-2 w-2 shrink-0 rounded-full bg-brand-gold" aria-hidden="true" />
                  <span>全部门店（{stores.length}）</span>
                </span>
                <span className="tabular-nums text-xs font-medium text-brand-gold">
                  {formatChainEurCompact(allStoresTotalRevenue)}
                </span>
              </button>
            )}

            {filtered.length === 0 ? (
              <div className="px-3 py-5 text-center text-xs text-brand-text-muted">
                没有匹配的门店
              </div>
            ) : (
              filtered.map((store) => {
                const active = selectedStoreId === store.id;
                const share = formatChainSharePct(store.revenue, allStoresTotalRevenue);
                return (
                  <button
                    key={store.id}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => {
                      onSelect(store.id);
                      setOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold ${
                      active
                        ? 'bg-brand-bg font-semibold text-brand-text'
                        : 'text-brand-text hover:bg-brand-bg/60'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          store.syncHealthy ? 'bg-status-success' : 'bg-status-warning'
                        }`}
                        title={store.syncLabel}
                        aria-hidden="true"
                      />
                      <span className="truncate">{store.name}</span>
                    </span>
                    <span className="flex shrink-0 items-baseline gap-1.5 tabular-nums text-xs">
                      <span className="font-medium text-brand-gold">
                        {formatChainEurCompact(store.revenue)}
                      </span>
                      <span className="w-7 text-right text-brand-text-muted">{share.label}</span>
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Compact date-range trigger + popover — keeps filter controls hidden while browsing so data owns the viewport. */
export function DateRangePopover({
  startDate,
  endDate,
  today,
  activePreset,
  onApplyPreset,
  onStartDateChange,
  onEndDateChange,
  onOpenChange,
}: {
  startDate: string;
  endDate: string;
  today: string;
  activePreset: ChainRangePreset | null;
  onApplyPreset: (preset: ChainRangePreset) => void;
  onStartDateChange: (val: string) => void;
  onEndDateChange: (val: string) => void;
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    onOpenChange?.(open);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (containerRef.current?.contains(target)) return;
      // Do not close while interacting with the portaled DatePicker calendar popup
      if (target?.closest('.mesa-rdp')) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const presetLabel = activePreset ? CHAIN_DATE_PRESET_LABELS[activePreset] : null;
  const rangeCompact =
    startDate === endDate
      ? formatChainShortDate(startDate)
      : `${formatChainShortDate(startDate)}–${formatChainShortDate(endDate)}`;

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="筛选日期范围"
        onClick={() => setOpen((v) => !v)}
        className="flex h-9 items-center gap-2 rounded-lg border border-brand-border bg-brand-card px-3 text-left text-xs font-medium text-brand-text transition-colors hover:border-brand-gold/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold"
      >
        <svg
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
          className="h-3.5 w-3.5 shrink-0 text-brand-text-muted"
        >
          <rect
            x="2.25"
            y="3.25"
            width="11.5"
            height="10.5"
            rx="1.75"
            stroke="currentColor"
            strokeWidth="1.4"
          />
          <path
            d="M5.25 1.75v2.5M10.75 1.75v2.5M2.25 6.5h11.5"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </svg>
        {presetLabel ? (
          <span className="flex items-center gap-1.5 whitespace-nowrap">
            <span className="font-semibold text-brand-text">{presetLabel}</span>
            <span className="hidden tabular-nums text-brand-text-muted sm:inline">
              {rangeCompact}
            </span>
          </span>
        ) : (
          <span className="whitespace-nowrap tabular-nums text-brand-text">{rangeCompact}</span>
        )}
        <svg
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
          className={`h-3.5 w-3.5 shrink-0 text-brand-text-muted transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        >
          <path
            d="M4 6l4 4 4-4"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="选择日期范围"
          className="absolute right-0 top-full z-40 mt-1.5 w-[304px] space-y-3 rounded-xl border border-brand-border bg-brand-card p-3 shadow-lg"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-brand-text-muted">快捷区间</span>
            <SegmentedGroup
              label="快捷日期范围"
              options={CHAIN_RANGE_PRESETS.map((id) => ({ id, label: CHAIN_DATE_PRESET_LABELS[id] }))}
              value={activePreset}
              onChange={(preset) => {
                onApplyPreset(preset);
                setOpen(false);
              }}
            />
          </div>

          <div className="border-t border-brand-border/70 pt-3">
            <div className="mb-1.5 text-xs font-medium text-brand-text-muted">自定义日期</div>
            <div className="flex items-center gap-1.5">
              <div className="min-w-0 flex-1">
                <DatePicker
                  value={startDate}
                  onChange={(val) => {
                    if (!val) return;
                    onStartDateChange(val);
                  }}
                  lang="zh"
                  max={today}
                  triggerClassName={`${DATE_PICKER_COMPACT_TRIGGER_CLASS} flex h-9 items-center rounded-lg !py-0 !text-xs`}
                />
              </div>
              <span className="shrink-0 text-xs text-brand-text-muted">至</span>
              <div className="min-w-0 flex-1">
                <DatePicker
                  value={endDate}
                  onChange={(val) => {
                    if (!val) return;
                    onEndDateChange(val);
                  }}
                  lang="zh"
                  min={startDate}
                  max={today}
                  triggerClassName={`${DATE_PICKER_COMPACT_TRIGGER_CLASS} flex h-9 items-center rounded-lg !py-0 !text-xs`}
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end border-t border-brand-border/70 pt-2">
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
              完成
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
