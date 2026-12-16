'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DatePicker, DATE_PICKER_COMPACT_TRIGGER_CLASS } from '@mesa/ui';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { ListPaginationBar, type ListPaginationBarLabels } from '@/components/ui/ListPaginationBar';
import {
  DASHBOARD_COMPACT_SELECT_CLASS,
  NativeSelect,
} from '@/components/ui/NativeSelect';
import { ProductTopBarBrand, ProductTopBarTrailing } from '@/components/ui/ProductTopBarChrome';
import { RightPushPanel } from '@/components/ui/RightPushPanel';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import { formatAbnormalOperationReasonText } from '@/lib/abnormal-operations/reason-display';
import type {
  AbnormalOperationStatus,
  AbnormalOperationType,
  AbnormalRiskLevel,
} from '@/lib/abnormal-operations/types';
import { type ListPageSize } from '@/lib/paginate-list';
import { createClient } from '@/lib/supabase/client';

type RankingPeriod = 'month' | 'quarter' | 'year';
type DatePreset = 'today' | '7d' | 'month';
type LowerLedgerTab = 'sessions' | 'abnormal';

type StoreMeta = {
  id: string;
  name: string;
  slug: string;
  deploymentMode: 'cloud' | 'on_prem';
  lastSyncedAt: string | null;
};

type DailyStatRow = {
  storeId: string;
  businessDate: string;
  revenue: number;
  dineInRevenue: number;
  takeawayRevenue: number;
  adultCount: number;
  childCount: number;
  customerCount: number;
  sessionCount: number;
};

type SessionLine = {
  namePt: string;
  nameEn: string | null;
  nameZh: string | null;
  qty: number;
  unitPrice: number;
  amount: number;
};

type SyncedSessionRow = {
  id: string;
  storeId: string;
  storeName: string;
  businessDate: string;
  displayName: string;
  channel: 'dine_in' | 'takeaway';
  openedAt: string;
  closedAt: string;
  adultCount: number;
  childCount: number;
  payableAmount: number;
  discountAmount: number;
  paymentMethod: 'MULTIBANCO' | 'CASH' | 'MIXED';
  paymentBreakdown: { method: 'MULTIBANCO' | 'CASH'; amount: number }[];
  operatorName: string | null;
  items: SessionLine[];
  syncedAt: string;
};

type DishRankRow = {
  key: string;
  itemCode: string | null;
  nameZh: string | null;
  namePt: string;
  qty: number;
  amount: number;
  absoluteRank: number;
};

type ChainAbnormalRow = {
  id: string;
  storeId: string;
  storeName: string;
  sessionKey: string | null;
  businessDate: string;
  type: AbnormalOperationType;
  riskLevel: AbnormalRiskLevel;
  status: AbnormalOperationStatus;
  tableName: string | null;
  operatorName: string;
  operatorRole: string;
  amountImpact: number;
  reason: string;
  reasonDetail: string | null;
  beforeData: Record<string, unknown>;
  afterData: Record<string, unknown>;
  ownerNote: string | null;
  confirmedAt: string | null;
  occurredAt: string;
  syncedAt: string | null;
};

type DashboardPayload = {
  owner: { displayName: string; email: string | null };
  today: string;
  stores: StoreMeta[];
  dailyStats: DailyStatRow[];
  tableSessions: SyncedSessionRow[];
  dishRanking: DishRankRow[];
  abnormalOperations: ChainAbnormalRow[];
};

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Consistent European grouping (groups 4-digit numbers too, unlike pt-PT minimumGroupingDigits=2)
const EUR_FORMATTER = new Intl.NumberFormat('fr-FR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const INT_FORMATTER = new Intl.NumberFormat('fr-FR', {
  maximumFractionDigits: 0,
});

function formatEur(value: number): string {
  return `€${EUR_FORMATTER.format(value)}`;
}

function formatEurCompact(value: number): string {
  return `€${INT_FORMATTER.format(Math.round(value))}`;
}

function formatInt(value: number): string {
  return INT_FORMATTER.format(value);
}

function formatHm(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--';
  return d.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
}

function formatShortDate(iso: string): string {
  return iso.length >= 10 ? iso.slice(5) : iso;
}

function formatSharePct(part: number, total: number): { label: string; barWidth: number } {
  if (part <= 0 || total <= 0) return { label: '0%', barWidth: 0 };
  const raw = (part / total) * 100;
  if (raw < 1) return { label: '<1%', barWidth: 2 };
  const rounded = Math.round(raw);
  return { label: `${rounded}%`, barWidth: Math.min(100, rounded) };
}

function formatSyncLabel(store: StoreMeta): { label: string; healthy: boolean } {
  if (store.deploymentMode === 'cloud') {
    return { label: '云端实时', healthy: true };
  }
  if (!store.lastSyncedAt) {
    return { label: '待首次同步', healthy: false };
  }
  const mins = Math.max(0, Math.round((Date.now() - Date.parse(store.lastSyncedAt)) / 60_000));
  if (mins < 2) return { label: '刚刚已同步', healthy: true };
  if (mins < 60) return { label: `${mins} 分钟前已同步`, healthy: mins <= 30 };
  const hours = Math.round(mins / 60);
  return { label: `${hours} 小时前同步`, healthy: false };
}

function shiftDays(iso: string, delta: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function isEmptyZeroSession(session: SyncedSessionRow): boolean {
  return session.payableAmount === 0 && session.items.length === 0;
}

const PAYMENT_LABEL: Record<'MULTIBANCO' | 'CASH' | 'MIXED', string> = {
  MULTIBANCO: '刷卡 MB',
  CASH: '现金',
  MIXED: '混合收款',
};

const PERIOD_LABELS: Record<RankingPeriod, string> = {
  month: '本月',
  quarter: '本季',
  year: '本年',
};

const ABNORMAL_TYPE_LABEL: Record<AbnormalOperationType, string> = {
  DISCOUNT_APPLIED: '打折优惠',
  ITEM_DELETED: '删菜 / 退菜',
  UNPAID_TABLE_CLOSED: '未结账关台',
  GUEST_COUNT_REDUCED: '调减人数',
};

const ABNORMAL_RISK_LABEL: Record<AbnormalRiskLevel, string> = {
  HIGH: '高风险',
  MEDIUM: '中风险',
  LOW: '低风险',
};

const ABNORMAL_STATUS_LABEL: Record<AbnormalOperationStatus, string> = {
  PENDING: '待确认',
  CONFIRMED: '已确认',
  IGNORED: '已忽略',
};

function abnormalRiskBadgeClass(risk: AbnormalRiskLevel): string {
  if (risk === 'HIGH') return 'bg-status-danger/12 text-status-danger';
  if (risk === 'MEDIUM') return 'bg-status-warning/15 text-status-warning';
  return 'bg-status-success/12 text-status-success';
}

function abnormalStatusBadgeClass(status: AbnormalOperationStatus): string {
  if (status === 'CONFIRMED') return 'bg-status-success/12 text-status-success';
  if (status === 'IGNORED') return 'bg-brand-border/60 text-brand-text-muted';
  return 'bg-status-warning/15 text-status-warning';
}

function formatAbnormalReason(row: ChainAbnormalRow): string {
  return formatAbnormalOperationReasonText('zh', {
    type: row.type,
    reason: row.reason,
    reason_detail: row.reasonDetail,
  });
}

function summarizeSnapshotObject(data: Record<string, unknown>): string[] {
  const entries = Object.entries(data).filter(
    ([, val]) => val !== null && val !== undefined && val !== '',
  );
  return entries.slice(0, 6).map(([key, val]) => {
    if (typeof val === 'object') return `${key}: ${JSON.stringify(val)}`;
    return `${key}: ${String(val)}`;
  });
}

const PAGINATION_LABELS = (page: number, totalPages: number, total: number): ListPaginationBarLabels => ({
  pageInfo: `第 ${page} / ${totalPages} 页 · 共 ${formatInt(total)} 条`,
  pageSizeLabel: '每页',
  pageFirst: '第一页',
  pagePrev: '上一页',
  pageNext: '下一页',
  pageLast: '最后一页',
});

/** Scalable store scope dropdown — stays one clean row whether the boss owns 3 or 50 stores. */
function StoreScopeDropdown({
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
            {formatEurCompact(selectedStore ? selectedStore.revenue : allStoresTotalRevenue)}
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
                  {formatEurCompact(allStoresTotalRevenue)}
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
                const share = formatSharePct(store.revenue, allStoresTotalRevenue);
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
                        {formatEurCompact(store.revenue)}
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
function DateRangePopover({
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
  activePreset: DatePreset | null;
  onApplyPreset: (preset: DatePreset) => void;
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

  const presetLabel =
    activePreset === 'today'
      ? '今日'
      : activePreset === '7d'
        ? '近 7 天'
        : activePreset === 'month'
          ? '本月'
          : null;
  const rangeCompact =
    startDate === endDate
      ? formatShortDate(startDate)
      : `${formatShortDate(startDate)}–${formatShortDate(endDate)}`;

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
              options={[
                { id: 'today', label: '今日' },
                { id: '7d', label: '近 7 天' },
                { id: 'month', label: '本月' },
              ]}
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

/** Sole segmented control on the Chain Boss dashboard — one consistent active treatment everywhere. */
function SegmentedGroup<T extends string>({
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

export function ChainBossClient() {
  const initialToday = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [selectedStore, setSelectedStore] = useState<string>('all');
  const [startDate, setStartDate] = useState<string>(() => shiftDays(initialToday, -6));
  const [endDate, setEndDate] = useState<string>(initialToday);
  const [rankingPeriod, setRankingPeriod] = useState<RankingPeriod>('month');
  const [urlHydrated, setUrlHydrated] = useState(false);

  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const [lowerTab, setLowerTab] = useState<LowerLedgerTab>('sessions');
  const [channelFilter, setChannelFilter] = useState<'all' | 'dine_in' | 'takeaway'>('all');
  const [storeCompareQuery, setStoreCompareQuery] = useState('');
  const [hideEmptyZero, setHideEmptyZero] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sessionPage, setSessionPage] = useState(1);
  const [sessionPageSize, setSessionPageSize] = useState<ListPageSize>(10);
  const [activeSession, setActiveSession] = useState<SyncedSessionRow | null>(null);

  const [abnormalRiskFilter, setAbnormalRiskFilter] = useState<'all' | AbnormalRiskLevel>('all');
  const [abnormalTypeFilter, setAbnormalTypeFilter] = useState<'' | AbnormalOperationType>('');
  const [abnormalPendingOnly, setAbnormalPendingOnly] = useState(false);
  const [abnormalSearch, setAbnormalSearch] = useState('');
  const [abnormalPage, setAbnormalPage] = useState(1);
  const [abnormalPageSize, setAbnormalPageSize] = useState<ListPageSize>(10);
  const [activeAbnormal, setActiveAbnormal] = useState<ChainAbnormalRow | null>(null);
  const [returnAbnormal, setReturnAbnormal] = useState<ChainAbnormalRow | null>(null);

  const [rankingSort, setRankingSort] = useState<'desc' | 'asc'>('desc');
  const [rankingPage, setRankingPage] = useState(1);
  const [rankingPageSize, setRankingPageSize] = useState<ListPageSize>(10);
  const [focusedDate, setFocusedDate] = useState<string | null>(null);
  const [filterBarVisible, setFilterBarVisible] = useState(true);
  const [storeMenuOpen, setStoreMenuOpen] = useState(false);
  const [dateMenuOpen, setDateMenuOpen] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const lastScrollYRef = useRef(0);
  const lowerLedgerRef = useRef<HTMLDivElement | null>(null);

  // Auto-hide the filter bar when scrolling down to read data, reveal immediately on scroll up or near top
  useEffect(() => {
    lastScrollYRef.current = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      if (y <= 32 || storeMenuOpen || dateMenuOpen) {
        setFilterBarVisible(true);
        lastScrollYRef.current = y;
        return;
      }
      const delta = y - lastScrollYRef.current;
      if (delta > 12) {
        setFilterBarVisible(false);
        lastScrollYRef.current = y;
      } else if (delta < -12) {
        setFilterBarVisible(true);
        lastScrollYRef.current = y;
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [storeMenuOpen, dateMenuOpen]);

  // Hydrate filters from URL once on mount (keeps SSR deterministic and supports deep links / refresh)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlStore = params.get('store');
    const urlFrom = params.get('from');
    const urlTo = params.get('to');
    const urlPeriod = params.get('period');
    const urlTab = params.get('tab');
    if (urlStore) setSelectedStore(urlStore);
    if (urlFrom && ISO_DATE_RE.test(urlFrom)) setStartDate(urlFrom);
    if (urlTo && ISO_DATE_RE.test(urlTo)) setEndDate(urlTo);
    if (urlPeriod === 'month' || urlPeriod === 'quarter' || urlPeriod === 'year') {
      setRankingPeriod(urlPeriod);
    }
    if (urlTab === 'abnormal') {
      setLowerTab('abnormal');
    }
    setUrlHydrated(true);
  }, []);

  // Keep URL query params aligned with active filters
  useEffect(() => {
    if (!urlHydrated) return;
    const params = new URLSearchParams();
    if (selectedStore !== 'all') params.set('store', selectedStore);
    params.set('from', startDate);
    params.set('to', endDate);
    if (rankingPeriod !== 'month') params.set('period', rankingPeriod);
    if (lowerTab === 'abnormal') params.set('tab', 'abnormal');
    const nextUrl = `${window.location.pathname}?${params.toString()}`;
    window.history.replaceState(null, '', nextUrl);
  }, [urlHydrated, selectedStore, startDate, endDate, rankingPeriod, lowerTab]);

  const load = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setErrorCode(null);
    try {
      const qs = new URLSearchParams({
        storeId: selectedStore,
        startDate,
        endDate,
        rankingPeriod,
      });
      const res = await fetch(`/api/chain/dashboard?${qs.toString()}`, {
        credentials: 'include',
        signal: controller.signal,
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorCode(json.error || 'load_failed');
        return;
      }
      setData(json as DashboardPayload);
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setErrorCode('network_error');
    } finally {
      if (abortRef.current === controller) {
        setLoading(false);
      }
    }
  }, [selectedStore, startDate, endDate, rankingPeriod]);

  useEffect(() => {
    if (!urlHydrated) return;
    void load();
    return () => abortRef.current?.abort();
  }, [urlHydrated, load]);

  const today = data?.today ?? initialToday;
  const stores = useMemo(() => data?.stores ?? [], [data?.stores]);
  const dailyStats = useMemo(() => data?.dailyStats ?? [], [data?.dailyStats]);

  const abnormalOps = useMemo(() => data?.abnormalOperations ?? [], [data?.abnormalOperations]);

  const abnormalCountsByStore = useMemo(() => {
    const map = new Map<string, { total: number; high: number }>();
    for (const row of abnormalOps) {
      const prev = map.get(row.storeId) ?? { total: 0, high: 0 };
      prev.total += 1;
      if (row.riskLevel === 'HIGH') prev.high += 1;
      map.set(row.storeId, prev);
    }
    return map;
  }, [abnormalOps]);

  const abnormalSummary = useMemo(() => {
    let high = 0;
    let pending = 0;
    let amountImpact = 0;
    for (const row of abnormalOps) {
      if (row.riskLevel === 'HIGH') high += 1;
      if (row.status === 'PENDING') pending += 1;
      amountImpact += row.amountImpact;
    }
    return {
      total: abnormalOps.length,
      high,
      pending,
      amountImpact: Math.round(amountImpact * 100) / 100,
    };
  }, [abnormalOps]);

  const filteredAbnormals = useMemo(() => {
    const q = abnormalSearch.trim().toLowerCase();
    return abnormalOps.filter((row) => {
      if (abnormalRiskFilter !== 'all' && row.riskLevel !== abnormalRiskFilter) return false;
      if (abnormalTypeFilter && row.type !== abnormalTypeFilter) return false;
      if (abnormalPendingOnly && row.status !== 'PENDING') return false;
      if (q) {
        const hitTable = (row.tableName || '').toLowerCase().includes(q);
        const hitStore = row.storeName.toLowerCase().includes(q);
        const hitOp = row.operatorName.toLowerCase().includes(q);
        const hitReason = formatAbnormalReason(row).toLowerCase().includes(q);
        if (!hitTable && !hitStore && !hitOp && !hitReason) return false;
      }
      return true;
    });
  }, [abnormalOps, abnormalRiskFilter, abnormalTypeFilter, abnormalPendingOnly, abnormalSearch]);

  const filteredAbnormalAmount = useMemo(
    () =>
      Math.round(filteredAbnormals.reduce((sum, r) => sum + r.amountImpact, 0) * 100) / 100,
    [filteredAbnormals],
  );

  const abnormalTotalPages = Math.max(1, Math.ceil(filteredAbnormals.length / abnormalPageSize));
  const safeAbnormalPage = Math.min(abnormalPage, abnormalTotalPages);
  const pagedAbnormals = filteredAbnormals.slice(
    (safeAbnormalPage - 1) * abnormalPageSize,
    safeAbnormalPage * abnormalPageSize,
  );

  const sessionById = useMemo(() => {
    const map = new Map<string, SyncedSessionRow>();
    for (const s of data?.tableSessions ?? []) {
      map.set(s.id, s);
    }
    return map;
  }, [data?.tableSessions]);

  // Rank stores by revenue descending so top contributors appear first in both switcher and comparison list
  const storeRollups = useMemo(() => {
    return stores
      .map((store) => {
        const rows = dailyStats.filter((r) => r.storeId === store.id);
        const revenue = rows.reduce((s, r) => s + r.revenue, 0);
        const adultCount = rows.reduce((s, r) => s + r.adultCount, 0);
        const childCount = rows.reduce((s, r) => s + r.childCount, 0);
        const sessionCount = rows.reduce((s, r) => s + r.sessionCount, 0);
        const sync = formatSyncLabel(store);
        const abnormalCounts = abnormalCountsByStore.get(store.id) ?? { total: 0, high: 0 };
        return {
          ...store,
          revenue,
          totalGuests: adultCount + childCount,
          sessionCount,
          abnormalCount: abnormalCounts.total,
          highRiskAbnormalCount: abnormalCounts.high,
          syncLabel: sync.label,
          syncHealthy: sync.healthy,
        };
      })
      .sort((a, b) => b.revenue - a.revenue || a.name.localeCompare(b.name));
  }, [stores, dailyStats, abnormalCountsByStore]);

  const scopedStats = useMemo(
    () =>
      selectedStore === 'all'
        ? dailyStats
        : dailyStats.filter((r) => r.storeId === selectedStore),
    [dailyStats, selectedStore],
  );

  const totals = useMemo(() => {
    const revenue = scopedStats.reduce((s, r) => s + r.revenue, 0);
    const dineInRevenue = scopedStats.reduce((s, r) => s + r.dineInRevenue, 0);
    const takeawayRevenue = scopedStats.reduce((s, r) => s + r.takeawayRevenue, 0);
    const adultCount = scopedStats.reduce((s, r) => s + r.adultCount, 0);
    const childCount = scopedStats.reduce((s, r) => s + r.childCount, 0);
    const sessionCount = scopedStats.reduce((s, r) => s + r.sessionCount, 0);
    const totalGuests = adultCount + childCount;
    const dineInShare = formatSharePct(dineInRevenue, revenue);
    const takeawayShare = formatSharePct(takeawayRevenue, revenue);
    return {
      revenue,
      dineInRevenue,
      takeawayRevenue,
      adultCount,
      childCount,
      totalGuests,
      sessionCount,
      avgPerGuest: totalGuests > 0 ? revenue / totalGuests : 0,
      avgPerSession: sessionCount > 0 ? revenue / sessionCount : 0,
      dineInPctLabel: dineInShare.label,
      dineInBarWidth: dineInShare.barWidth,
      takeawayPctLabel: takeawayShare.label,
      takeawayBarWidth: takeawayShare.barWidth,
    };
  }, [scopedStats]);

  const dailyTrend = useMemo(() => {
    const byDate = new Map<
      string,
      { businessDate: string; revenue: number; guests: number; sessions: number }
    >();
    for (const r of scopedStats) {
      const prev = byDate.get(r.businessDate) ?? {
        businessDate: r.businessDate,
        revenue: 0,
        guests: 0,
        sessions: 0,
      };
      prev.revenue += r.revenue;
      prev.guests += r.adultCount + r.childCount;
      prev.sessions += r.sessionCount;
      byDate.set(r.businessDate, prev);
    }
    return Array.from(byDate.values()).sort((a, b) =>
      a.businessDate.localeCompare(b.businessDate),
    );
  }, [scopedStats]);

  const maxTrendRevenue = Math.max(1, ...dailyTrend.map((d) => d.revenue));
  const focusedTrendPoint =
    (focusedDate ? dailyTrend.find((d) => d.businessDate === focusedDate) : null) ??
    dailyTrend[dailyTrend.length - 1] ??
    null;

  const emptyZeroCount = useMemo(
    () => (data?.tableSessions ?? []).filter(isEmptyZeroSession).length,
    [data?.tableSessions],
  );

  const filteredSessions = useMemo(() => {
    const list = data?.tableSessions ?? [];
    const q = searchQuery.trim().toLowerCase();
    return list.filter((s) => {
      if (channelFilter !== 'all' && s.channel !== channelFilter) return false;
      if (hideEmptyZero && isEmptyZeroSession(s)) return false;
      if (q) {
        const hitTable = s.displayName.toLowerCase().includes(q);
        const hitStore = s.storeName.toLowerCase().includes(q);
        const hitDish = s.items.some(
          (i) =>
            (i.nameZh || '').toLowerCase().includes(q) ||
            (i.namePt || '').toLowerCase().includes(q),
        );
        if (!hitTable && !hitStore && !hitDish) return false;
      }
      return true;
    });
  }, [data?.tableSessions, channelFilter, hideEmptyZero, searchQuery]);

  const sessionTotalPages = Math.max(1, Math.ceil(filteredSessions.length / sessionPageSize));
  const safeSessionPage = Math.min(sessionPage, sessionTotalPages);
  const pagedSessions = filteredSessions.slice(
    (safeSessionPage - 1) * sessionPageSize,
    safeSessionPage * sessionPageSize,
  );

  const orderedDishes = useMemo(() => {
    const list = data?.dishRanking ?? [];
    return rankingSort === 'desc' ? list : [...list].reverse();
  }, [data?.dishRanking, rankingSort]);

  const maxDishQty = Math.max(1, ...(data?.dishRanking ?? []).map((d) => d.qty));
  const rankingTotalPages = Math.max(1, Math.ceil(orderedDishes.length / rankingPageSize));
  const safeRankingPage = Math.min(rankingPage, rankingTotalPages);
  const pagedDishes = orderedDishes.slice(
    (safeRankingPage - 1) * rankingPageSize,
    safeRankingPage * rankingPageSize,
  );

  const allStoresTotalRevenue = storeRollups.reduce((s, r) => s + r.revenue, 0);
  const activeStore = storeRollups.find((s) => s.id === selectedStore) ?? null;

  const activeDatePreset: DatePreset | null = useMemo(() => {
    if (endDate !== today) return null;
    if (startDate === today) return 'today';
    if (startDate === shiftDays(today, -6)) return '7d';
    if (startDate === `${today.slice(0, 8)}01`) return 'month';
    return null;
  }, [startDate, endDate, today]);

  const applyPreset = (preset: DatePreset) => {
    if (preset === 'today') {
      setStartDate(today);
      setEndDate(today);
    } else if (preset === '7d') {
      setStartDate(shiftDays(today, -6));
      setEndDate(today);
    } else {
      setStartDate(`${today.slice(0, 8)}01`);
      setEndDate(today);
    }
    setSessionPage(1);
    setAbnormalPage(1);
    setFocusedDate(null);
  };

  const selectStoreScope = (storeId: string) => {
    setSelectedStore(storeId);
    setSessionPage(1);
    setAbnormalPage(1);
    setRankingPage(1);
    setFocusedDate(null);
  };

  const jumpToAbnormalTab = () => {
    setLowerTab('abnormal');
    setAbnormalPage(1);
    lowerLedgerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const closeDetailPanel = () => {
    setActiveSession(null);
    setActiveAbnormal(null);
    setReturnAbnormal(null);
  };

  const dateRangeShortLabel =
    startDate === endDate
      ? formatShortDate(startDate)
      : `${formatShortDate(startDate)} 至 ${formatShortDate(endDate)}`;

  const handleSignOut = async () => {
    const supabase = createClient();
    await supabase.auth.signOut({ scope: 'local' });
    window.location.replace('/auth/login');
  };

  if (errorCode === 'not_chain_owner') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-brand-bg px-4 text-center text-brand-text">
        <h1 className="font-heading text-xl font-semibold">当前账号未开通连锁老板权限</h1>
        <p className="mt-2 max-w-md text-sm text-brand-text-muted">
          请联系平台管理员在 Ops 后台的「连锁老板」页面为你开通账号并勾选门店，或切换为已开通的老板账号登录。
        </p>
        <div className="mt-5">
          <Button variant="ghost" size="sm" onClick={() => void handleSignOut()}>
            退出并切换账号
          </Button>
        </div>
      </div>
    );
  }

  const isInitialLoading = loading && !data;
  const showFilterBar = filterBarVisible || storeMenuOpen || dateMenuOpen;

  return (
    <div className="min-h-screen bg-brand-bg text-brand-text">
      <div className="sticky top-0 z-30">
        <header className="relative z-30 border-b border-brand-border bg-brand-bg/95 backdrop-blur-md">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <ProductTopBarBrand
              href="/chain"
              restaurantName={
                data?.owner?.displayName
                  ? `${data.owner.displayName} · ${stores.length} 家门店`
                  : '连锁总览'
              }
            />
            <ProductTopBarTrailing>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void load()}
                disabled={loading}
                aria-label={loading ? '正在刷新数据' : '刷新数据'}
                className="gap-1.5"
              >
                <svg
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden="true"
                  className={`h-3.5 w-3.5 shrink-0 ${loading ? 'motion-safe:animate-spin' : ''}`}
                >
                  <path
                    d="M13.5 8a5.5 5.5 0 1 1-1.4-3.67M13.5 2.75v2.75h-2.75"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <span>刷新</span>
              </Button>
              <Button variant="ghost" size="sm" onClick={() => void handleSignOut()}>
                退出
              </Button>
              <ThemeToggle />
            </ProductTopBarTrailing>
          </div>
        </header>

        {/* Scroll-aware Compact Context Bar — slides smoothly under header on scroll down (zero document jump), reveals on scroll up */}
        <div
          className={`absolute inset-x-0 top-full z-20 border-b border-brand-border bg-brand-bg/92 backdrop-blur-md transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-none ${
            showFilterBar
              ? 'translate-y-0 opacity-100'
              : 'pointer-events-none -translate-y-full opacity-0'
          }`}
        >
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-4 py-2 sm:px-6">
            <div className="min-w-0 flex-1 sm:flex-none">
              <StoreScopeDropdown
                stores={storeRollups}
                selectedStoreId={selectedStore}
                allStoresTotalRevenue={allStoresTotalRevenue}
                onSelect={selectStoreScope}
                onOpenChange={setStoreMenuOpen}
              />
            </div>

            <DateRangePopover
              startDate={startDate}
              endDate={endDate}
              today={today}
              activePreset={activeDatePreset}
              onApplyPreset={applyPreset}
              onOpenChange={setDateMenuOpen}
              onStartDateChange={(val) => {
                setStartDate(val);
                if (val > endDate) setEndDate(val);
                setSessionPage(1);
                setAbnormalPage(1);
                setFocusedDate(null);
              }}
              onEndDateChange={(val) => {
                setEndDate(val);
                if (val < startDate) setStartDate(val);
                setSessionPage(1);
                setAbnormalPage(1);
                setFocusedDate(null);
              }}
            />
          </div>
        </div>
      </div>

      <main className="mx-auto max-w-7xl space-y-6 px-4 pb-6 pt-[4.5rem] sm:px-6 sm:pb-8 sm:pt-[4.75rem]">
        {errorCode && (
          <div
            role="alert"
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-danger/35 bg-status-danger/10 px-4 py-3 text-sm text-status-danger"
          >
            <span>数据加载失败（{errorCode}），请重试。</span>
            <Button variant="ghost" size="sm" onClick={() => void load()}>
              重新加载
            </Button>
          </div>
        )}

        {/* Hero Financial Ledger Band */}
        <section
          aria-busy={loading}
          className="overflow-hidden rounded-2xl border border-brand-border bg-brand-card"
        >
          {isInitialLoading ? (
            <div className="grid grid-cols-1 divide-y divide-brand-border lg:grid-cols-12 lg:divide-x lg:divide-y-0">
              <div className="space-y-4 p-5 sm:p-6 lg:col-span-6">
                <div className="h-5 w-40 rounded bg-brand-bg" />
                <div className="h-11 w-56 rounded bg-brand-bg" />
                <div className="h-2 w-full rounded-full bg-brand-bg" />
                <div className="grid grid-cols-2 gap-4 border-t border-brand-border pt-4 sm:grid-cols-4">
                  <div className="h-12 rounded bg-brand-bg" />
                  <div className="h-12 rounded bg-brand-bg" />
                  <div className="h-12 rounded bg-brand-bg" />
                  <div className="h-12 rounded bg-brand-bg" />
                </div>
              </div>
              <div className="space-y-3 p-5 sm:p-6 lg:col-span-6 lg:h-[344px]">
                <div className="h-5 w-32 rounded bg-brand-bg" />
                <div className="h-20 rounded-xl bg-brand-bg" />
                <div className="h-20 rounded-xl bg-brand-bg" />
                <div className="h-20 rounded-xl bg-brand-bg" />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 divide-y divide-brand-border lg:grid-cols-12 lg:divide-x lg:divide-y-0">
              <div className="flex flex-col justify-between p-5 sm:p-6 lg:col-span-6">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h1 className="font-heading text-lg font-semibold text-brand-text sm:text-xl">
                      {activeStore ? activeStore.name : `名下 ${stores.length} 家门店汇总`}
                    </h1>
                    <span className="tabular-nums text-xs text-brand-text-muted">
                      {activeStore
                        ? activeStore.syncLabel
                        : startDate === endDate
                          ? startDate
                          : `${startDate} — ${endDate}`}
                    </span>
                  </div>

                  <div className="mt-5">
                    <div className="tabular-nums text-4xl font-semibold tracking-tight text-brand-gold sm:text-[42px]">
                      {formatEur(totals.revenue)}
                    </div>
                    <div className="mt-1 text-xs text-brand-text-muted">区间实收营业额</div>
                  </div>

                  <div className="mt-5 space-y-2">
                    <div className="flex h-2 w-full overflow-hidden rounded-full bg-brand-bg">
                      <div
                        className="h-full bg-brand-gold transition-[width] duration-300"
                        style={{ width: `${totals.dineInBarWidth}%` }}
                      />
                      <div
                        className="h-full bg-brand-ink transition-[width] duration-300"
                        style={{ width: `${totals.takeawayBarWidth}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-brand-gold" aria-hidden="true" />
                        <span className="text-brand-text-muted">堂食</span>
                        <span className="tabular-nums font-medium text-brand-text">
                          {formatEur(totals.dineInRevenue)}
                        </span>
                        <span className="tabular-nums text-brand-text-muted">
                          ({totals.dineInPctLabel})
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-brand-ink" aria-hidden="true" />
                        <span className="text-brand-text-muted">外卖</span>
                        <span className="tabular-nums font-medium text-brand-text">
                          {formatEur(totals.takeawayRevenue)}
                        </span>
                        <span className="tabular-nums text-brand-text-muted">
                          ({totals.takeawayPctLabel})
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mt-6 grid grid-cols-2 gap-4 border-t border-brand-border pt-4 sm:grid-cols-4">
                  <div>
                    <div className="text-xs text-brand-text-muted">总客流</div>
                    <div className="mt-1 tabular-nums text-xl font-semibold text-brand-text">
                      {formatInt(totals.totalGuests)}
                      <span className="ml-1 text-xs font-normal text-brand-text-muted">人</span>
                    </div>
                    <div className="mt-0.5 tabular-nums text-[11px] text-brand-text-muted">
                      成人 {formatInt(totals.adultCount)} / 儿童 {formatInt(totals.childCount)}
                    </div>
                  </div>

                  <div>
                    <div className="text-xs text-brand-text-muted">开台桌数</div>
                    <div className="mt-1 tabular-nums text-xl font-semibold text-brand-text">
                      {formatInt(totals.sessionCount)}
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
                    <div className="mt-0.5 text-[11px] text-brand-text-muted">按实收折算</div>
                  </div>

                  <button
                    type="button"
                    onClick={jumpToAbnormalTab}
                    className="group -m-1.5 rounded-lg p-1.5 text-left transition-colors hover:bg-brand-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold"
                  >
                    <div className="flex items-center gap-1.5 text-xs text-brand-text-muted">
                      <span>异常记录</span>
                      {abnormalSummary.high > 0 && (
                        <span
                          className="h-1.5 w-1.5 rounded-full bg-status-danger"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    <div
                      className={`mt-1 tabular-nums text-xl font-semibold ${
                        abnormalSummary.high > 0
                          ? 'text-status-danger'
                          : abnormalSummary.total > 0
                            ? 'text-status-warning'
                            : 'text-brand-text'
                      }`}
                    >
                      {formatInt(abnormalSummary.total)}
                      <span className="ml-1 text-xs font-normal text-brand-text-muted">条</span>
                    </div>
                    <div className="mt-0.5 tabular-nums text-[11px] text-brand-text-muted group-hover:text-brand-gold">
                      {abnormalSummary.high > 0
                        ? `高风险 ${formatInt(abnormalSummary.high)} 条 →`
                        : abnormalSummary.pending > 0
                          ? `待确认 ${formatInt(abnormalSummary.pending)} 条 →`
                          : abnormalSummary.total > 0
                            ? '查看异常明细 →'
                            : '区间内无异常'}
                    </div>
                  </button>
                </div>
              </div>

              <div className="flex flex-col p-5 sm:p-6 lg:col-span-6 lg:h-[344px]">
                {selectedStore === 'all' ? (
                  <>
                    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-semibold text-brand-text">
                          各门店营业对比（{storeRollups.length} 家 · 高→低）
                        </h2>
                        <p className="mt-0.5 text-xs text-brand-text-muted">
                          点击任意门店进入单店视角
                        </p>
                      </div>
                      {storeRollups.length > 5 && (
                        <div className="w-36 sm:w-40">
                          <Input
                            value={storeCompareQuery}
                            aria-label="筛选对比门店"
                            onChange={(e) => setStoreCompareQuery(e.target.value)}
                            placeholder="搜门店…"
                            clearable
                            clearLabel="清除门店筛选"
                            className="!py-1 !text-xs"
                          />
                        </div>
                      )}
                    </div>
                    <div className="mt-3 min-h-0 flex-1 divide-y divide-brand-border/70 overflow-y-auto overscroll-contain rounded-xl border border-brand-border/80 bg-brand-bg/50 max-lg:max-h-[268px]">
                      {(() => {
                        const q = storeCompareQuery.trim().toLowerCase();
                        const visibleStores = q
                          ? storeRollups.filter((s) => s.name.toLowerCase().includes(q))
                          : storeRollups;
                        if (visibleStores.length === 0) {
                          return (
                            <div className="py-10 text-center text-sm text-brand-text-muted">
                              {storeRollups.length === 0 ? '暂未绑定门店' : '没有匹配的门店'}
                            </div>
                          );
                        }
                        return visibleStores.map((store, idx) => {
                          const share = formatSharePct(store.revenue, allStoresTotalRevenue);
                          return (
                            <button
                              key={store.id}
                              type="button"
                              onClick={() => selectStoreScope(store.id)}
                              className="group block w-full px-3.5 py-2.5 text-left transition-colors hover:bg-brand-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-gold"
                            >
                              <div className="flex items-center justify-between gap-3">
                                <div className="flex min-w-0 items-center gap-2">
                                  <span className="w-4 shrink-0 tabular-nums text-[11px] font-medium text-brand-text-muted">
                                    {idx + 1}
                                  </span>
                                  <span
                                    className={`h-2 w-2 shrink-0 rounded-full ${
                                      store.syncHealthy ? 'bg-status-success' : 'bg-status-warning'
                                    }`}
                                    title={store.syncLabel}
                                    aria-hidden="true"
                                  />
                                  <span className="truncate text-sm font-semibold text-brand-text group-hover:text-brand-gold">
                                    {store.name}
                                  </span>
                                  {store.abnormalCount > 0 && (
                                    <span
                                      className={`shrink-0 rounded-full px-1.5 py-0.5 tabular-nums text-[10px] font-medium ${
                                        store.highRiskAbnormalCount > 0
                                          ? 'bg-status-danger/12 text-status-danger'
                                          : 'bg-status-warning/15 text-status-warning'
                                      }`}
                                    >
                                      异常 {formatInt(store.abnormalCount)}
                                    </span>
                                  )}
                                </div>
                                <div className="flex shrink-0 items-baseline gap-2">
                                  <span className="tabular-nums text-sm font-semibold text-brand-gold">
                                    {formatEur(store.revenue)}
                                  </span>
                                  <span className="w-8 text-right tabular-nums text-xs text-brand-text-muted">
                                    {share.label}
                                  </span>
                                </div>
                              </div>
                              <div className="mt-1.5 flex items-center gap-3 pl-6">
                                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-brand-card">
                                  {share.barWidth > 0 && (
                                    <div
                                      className="h-full min-w-[6px] rounded-full bg-brand-gold/85 transition-[width] duration-300"
                                      style={{ width: `${share.barWidth}%` }}
                                    />
                                  )}
                                </div>
                                <span className="shrink-0 tabular-nums text-[11px] text-brand-text-muted">
                                  {formatInt(store.totalGuests)} 人 · {formatInt(store.sessionCount)} 桌 · {store.syncLabel}
                                </span>
                              </div>
                            </button>
                          );
                        });
                      })()}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex shrink-0 items-baseline justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-semibold text-brand-text">每日营业额趋势</h2>
                        <p className="mt-0.5 min-h-[1rem] tabular-nums text-xs text-brand-text-muted">
                          {focusedTrendPoint
                            ? `${focusedTrendPoint.businessDate}：${formatEur(focusedTrendPoint.revenue)} · ${formatInt(focusedTrendPoint.guests)} 人 · ${formatInt(focusedTrendPoint.sessions)} 桌`
                            : '\u00a0'}
                        </p>
                      </div>
                      <Button variant="ghost" size="sm" onClick={() => selectStoreScope('all')}>
                        返回全部汇总
                      </Button>
                    </div>

                    {dailyTrend.length === 0 ? (
                      <div className="flex flex-1 items-center justify-center text-sm text-brand-text-muted max-lg:py-12">
                        该时间段暂无同步营业数据
                      </div>
                    ) : (
                      <div className="mt-4 flex min-h-0 flex-1 items-end gap-1.5 max-lg:h-44 sm:gap-2">
                        {dailyTrend.map((day) => {
                          const heightPct = Math.max(
                            8,
                            Math.round((day.revenue / maxTrendRevenue) * 100),
                          );
                          const isSelected = focusedTrendPoint?.businessDate === day.businessDate;
                          return (
                            <button
                              key={day.businessDate}
                              type="button"
                              aria-label={`${day.businessDate} 营业额 ${formatEur(day.revenue)}`}
                              aria-pressed={isSelected}
                              onMouseEnter={() => setFocusedDate(day.businessDate)}
                              onFocus={() => setFocusedDate(day.businessDate)}
                              onClick={() => setFocusedDate(day.businessDate)}
                              className="group flex h-full flex-1 flex-col items-center justify-end gap-1.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold"
                            >
                              <div className="flex w-full flex-1 items-end">
                                <div
                                  className={`w-full rounded-t-md transition-[height,background-color] duration-200 ${
                                    isSelected
                                      ? 'bg-brand-gold'
                                      : 'bg-brand-gold/35 group-hover:bg-brand-gold/70'
                                  }`}
                                  style={{ height: `${heightPct}%` }}
                                />
                              </div>
                              <span
                                className={`tabular-nums text-[10px] ${
                                  isSelected
                                    ? 'font-semibold text-brand-gold'
                                    : 'text-brand-text-muted'
                                }`}
                              >
                                {formatShortDate(day.businessDate)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Lower Operational Split */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div
            ref={lowerLedgerRef}
            className="flex scroll-mt-24 flex-col rounded-2xl border border-brand-border bg-brand-card lg:col-span-7"
          >
            <div className="flex flex-col gap-3 border-b border-brand-border p-4 sm:px-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  role="tablist"
                  aria-label="经营明细视图"
                  className="inline-flex items-center gap-1 rounded-lg border border-brand-border bg-brand-bg p-0.5"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={lowerTab === 'sessions'}
                    onClick={() => setLowerTab('sessions')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold ${
                      lowerTab === 'sessions'
                        ? 'bg-brand-card text-brand-text shadow-sm'
                        : 'text-brand-text-muted hover:text-brand-text'
                    }`}
                  >
                    <span>每日桌次</span>
                    <span className="tabular-nums text-xs font-normal text-brand-text-muted">
                      {formatInt(filteredSessions.length)}
                    </span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={lowerTab === 'abnormal'}
                    onClick={() => setLowerTab('abnormal')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold ${
                      lowerTab === 'abnormal'
                        ? 'bg-brand-card text-brand-text shadow-sm'
                        : 'text-brand-text-muted hover:text-brand-text'
                    }`}
                  >
                    <span>异常记录</span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 tabular-nums text-[11px] font-medium ${
                        abnormalSummary.high > 0
                          ? 'bg-status-danger/12 text-status-danger'
                          : abnormalSummary.total > 0
                            ? 'bg-status-warning/15 text-status-warning'
                            : 'bg-brand-border/50 text-brand-text-muted'
                      }`}
                    >
                      {formatInt(abnormalSummary.total)}
                    </span>
                  </button>
                </div>

                <p className="tabular-nums text-xs text-brand-text-muted">
                  {lowerTab === 'sessions'
                    ? `${dateRangeShortLabel} · 点击查看小票快照`
                    : `${dateRangeShortLabel} · 点击查看异常详情`}
                </p>
              </div>

              {lowerTab === 'sessions' ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <SegmentedGroup
                    label="筛选渠道"
                    options={[
                      { id: 'all', label: '全部' },
                      { id: 'dine_in', label: '堂食' },
                      { id: 'takeaway', label: '外卖' },
                    ]}
                    value={channelFilter}
                    onChange={(next) => {
                      setChannelFilter(next);
                      setSessionPage(1);
                    }}
                  />
                  <div className="w-40 sm:w-48">
                    <Input
                      value={searchQuery}
                      aria-label="搜桌号、门店或菜名"
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        setSessionPage(1);
                      }}
                      placeholder="搜桌号 / 菜名…"
                      clearable
                      clearLabel="清除搜索"
                      className="!py-1.5 !text-xs"
                    />
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <SegmentedGroup
                      label="筛选风险等级"
                      options={[
                        { id: 'all', label: '全部' },
                        { id: 'HIGH', label: '高风险' },
                        { id: 'MEDIUM', label: '中风险' },
                        { id: 'LOW', label: '低风险' },
                      ]}
                      value={abnormalRiskFilter}
                      onChange={(next) => {
                        setAbnormalRiskFilter(next);
                        setAbnormalPage(1);
                      }}
                    />
                    <NativeSelect
                      aria-label="筛选异常类型"
                      value={abnormalTypeFilter}
                      onChange={(e) => {
                        setAbnormalTypeFilter(e.target.value as '' | AbnormalOperationType);
                        setAbnormalPage(1);
                      }}
                      className={DASHBOARD_COMPACT_SELECT_CLASS}
                    >
                      <option value="">全部类型</option>
                      <option value="DISCOUNT_APPLIED">打折优惠</option>
                      <option value="ITEM_DELETED">删菜 / 退菜</option>
                      <option value="UNPAID_TABLE_CLOSED">未结账关台</option>
                      <option value="GUEST_COUNT_REDUCED">调减人数</option>
                    </NativeSelect>
                  </div>
                  <div className="w-40 sm:w-48">
                    <Input
                      value={abnormalSearch}
                      aria-label="搜桌号、操作人或原因"
                      onChange={(e) => {
                        setAbnormalSearch(e.target.value);
                        setAbnormalPage(1);
                      }}
                      placeholder="搜桌号 / 操作人 / 原因…"
                      clearable
                      clearLabel="清除异常搜索"
                      className="!py-1.5 !text-xs"
                    />
                  </div>
                </div>
              )}
            </div>

            {lowerTab === 'sessions' ? (
              <>
                <div className="flex h-9 items-center justify-between border-b border-brand-border/60 bg-brand-bg/40 px-4 text-xs text-brand-text-muted sm:px-5">
                  <span className="tabular-nums">
                    {emptyZeroCount > 0 ? `含 ${formatInt(emptyZeroCount)} 笔 €0 空单` : '无 €0 空单'}
                  </span>
                  <label
                    className={`inline-flex items-center gap-1.5 select-none ${
                      emptyZeroCount > 0 ? 'cursor-pointer hover:text-brand-text' : 'opacity-45'
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={emptyZeroCount === 0}
                      checked={hideEmptyZero}
                      onChange={(e) => {
                        setHideEmptyZero(e.target.checked);
                        setSessionPage(1);
                      }}
                      className="h-3.5 w-3.5 rounded border-brand-border accent-brand-gold"
                    />
                    <span>隐藏空单</span>
                  </label>
                </div>

                <div className="min-h-[260px] divide-y divide-brand-border/70">
                  {pagedSessions.length === 0 ? (
                    <div className="px-5 py-12 text-center text-sm text-brand-text-muted">
                      {isInitialLoading ? '正在加载桌次记录…' : '当前筛选条件下暂无已同步的桌次记录'}
                    </div>
                  ) : (
                    pagedSessions.map((session) => {
                      const emptyZero = isEmptyZeroSession(session);
                      return (
                        <button
                          key={session.id}
                          type="button"
                          onClick={() => {
                            setActiveAbnormal(null);
                            setReturnAbnormal(null);
                            setActiveSession(session);
                          }}
                          className={`flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-brand-bg/65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-gold sm:px-5 ${
                            emptyZero ? 'opacity-70' : ''
                          }`}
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
                              {emptyZero && (
                                <span className="rounded border border-brand-border px-1.5 py-0.5 text-[11px] text-brand-text-muted">
                                  空单
                                </span>
                              )}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 tabular-nums text-xs text-brand-text-muted">
                              <span>
                                {formatShortDate(session.businessDate)} {formatHm(session.openedAt)}–
                                {formatHm(session.closedAt)}
                              </span>
                              <span>{PAYMENT_LABEL[session.paymentMethod]}</span>
                            </div>
                          </div>
                          <div className="shrink-0 text-right">
                            <div
                              className={`tabular-nums text-base font-semibold ${
                                emptyZero ? 'text-brand-text-muted' : 'text-brand-gold'
                              }`}
                            >
                              {formatEur(session.payableAmount)}
                            </div>
                            <div className="mt-0.5 tabular-nums text-[11px] text-brand-text-muted">
                              {formatInt(session.items.length)} 项菜品
                            </div>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>

                <div className="mt-auto border-t border-brand-border px-4 py-3 sm:px-5">
                  <ListPaginationBar
                    page={safeSessionPage}
                    totalPages={sessionTotalPages}
                    total={filteredSessions.length}
                    pageSize={sessionPageSize}
                    labels={PAGINATION_LABELS(
                      safeSessionPage,
                      sessionTotalPages,
                      filteredSessions.length,
                    )}
                    onPageChange={setSessionPage}
                    onPageSizeChange={(size) => {
                      setSessionPageSize(size);
                      setSessionPage(1);
                    }}
                  />
                </div>
              </>
            ) : (
              <>
                <div className="flex h-9 items-center justify-between gap-2 border-b border-brand-border/60 bg-brand-bg/40 px-4 text-xs text-brand-text-muted sm:px-5">
                  <span className="truncate tabular-nums">
                    共 {formatInt(filteredAbnormals.length)} 条 · 涉及金额{' '}
                    {formatEur(filteredAbnormalAmount)}
                  </span>
                  <label
                    className={`inline-flex shrink-0 items-center gap-1.5 select-none ${
                      abnormalSummary.pending > 0
                        ? 'cursor-pointer hover:text-brand-text'
                        : 'opacity-45'
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={abnormalSummary.pending === 0}
                      checked={abnormalPendingOnly}
                      onChange={(e) => {
                        setAbnormalPendingOnly(e.target.checked);
                        setAbnormalPage(1);
                      }}
                      className="h-3.5 w-3.5 rounded border-brand-border accent-brand-gold"
                    />
                    <span>只看待确认 ({formatInt(abnormalSummary.pending)})</span>
                  </label>
                </div>

                <div className="min-h-[260px] divide-y divide-brand-border/70">
                  {pagedAbnormals.length === 0 ? (
                    <div className="px-5 py-12 text-center text-sm text-brand-text-muted">
                      {isInitialLoading
                        ? '正在加载异常记录…'
                        : '当前筛选条件下暂无异常记录'}
                    </div>
                  ) : (
                    pagedAbnormals.map((row) => {
                      const reasonText = formatAbnormalReason(row);
                      return (
                        <button
                          key={row.id}
                          type="button"
                          onClick={() => {
                            setActiveSession(null);
                            setReturnAbnormal(null);
                            setActiveAbnormal(row);
                          }}
                          className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-brand-bg/65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-gold sm:px-5"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {selectedStore === 'all' && (
                                <span className="rounded bg-brand-bg px-1.5 py-0.5 text-[11px] font-medium text-brand-ink">
                                  {row.storeName}
                                </span>
                              )}
                              <span className="font-semibold text-brand-text">
                                {ABNORMAL_TYPE_LABEL[row.type]}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${abnormalRiskBadgeClass(
                                  row.riskLevel,
                                )}`}
                              >
                                {ABNORMAL_RISK_LABEL[row.riskLevel]}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[11px] ${abnormalStatusBadgeClass(
                                  row.status,
                                )}`}
                              >
                                {ABNORMAL_STATUS_LABEL[row.status]}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-brand-text-muted">
                              <span className="tabular-nums">
                                {formatShortDate(row.businessDate)} {formatHm(row.occurredAt)}
                              </span>
                              {row.tableName && <span>{row.tableName}</span>}
                              <span>{row.operatorName}</span>
                              {reasonText && (
                                <span className="truncate text-brand-text/80">{reasonText}</span>
                              )}
                            </div>
                          </div>
                          <div className="shrink-0 text-right">
                            <div
                              className={`tabular-nums text-base font-semibold ${
                                row.amountImpact > 0
                                  ? row.riskLevel === 'HIGH'
                                    ? 'text-status-danger'
                                    : 'text-brand-gold'
                                  : 'text-brand-text-muted'
                              }`}
                            >
                              {row.amountImpact > 0 ? formatEur(row.amountImpact) : '—'}
                            </div>
                            <div className="mt-0.5 text-[11px] text-brand-text-muted">
                              {row.sessionKey && sessionById.has(row.sessionKey)
                                ? '含桌次快照'
                                : '查看详情'}
                            </div>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>

                <div className="mt-auto border-t border-brand-border px-4 py-3 sm:px-5">
                  <ListPaginationBar
                    page={safeAbnormalPage}
                    totalPages={abnormalTotalPages}
                    total={filteredAbnormals.length}
                    pageSize={abnormalPageSize}
                    labels={PAGINATION_LABELS(
                      safeAbnormalPage,
                      abnormalTotalPages,
                      filteredAbnormals.length,
                    )}
                    onPageChange={setAbnormalPage}
                    onPageSizeChange={(size) => {
                      setAbnormalPageSize(size);
                      setAbnormalPage(1);
                    }}
                  />
                </div>
              </>
            )}
          </div>

          <div className="flex flex-col rounded-2xl border border-brand-border bg-brand-card lg:col-span-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-brand-border p-4 sm:px-5">
              <div>
                <h2 className="text-base font-semibold text-brand-text">菜品销量排行</h2>
                <p className="mt-0.5 text-xs text-brand-text-muted">
                  按独立自然周期统计（不随上方日期变化）
                </p>
              </div>
              <SegmentedGroup
                label="菜品排行周期"
                options={[
                  { id: 'month', label: PERIOD_LABELS.month },
                  { id: 'quarter', label: PERIOD_LABELS.quarter },
                  { id: 'year', label: PERIOD_LABELS.year },
                ]}
                value={rankingPeriod}
                onChange={(period) => {
                  setRankingPeriod(period);
                  setRankingPage(1);
                }}
              />
            </div>

            <div className="flex items-center justify-between border-b border-brand-border/60 px-4 py-2 text-xs text-brand-text-muted sm:px-5">
              <button
                type="button"
                onClick={() => {
                  setRankingSort((prev) => (prev === 'desc' ? 'asc' : 'desc'));
                  setRankingPage(1);
                }}
                className="inline-flex items-center gap-1 rounded font-medium text-brand-text transition-colors hover:text-brand-gold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold"
              >
                <span>排名</span>
                <span className="text-[11px] text-brand-gold">
                  {rankingSort === 'desc' ? '高→低' : '低→高'}
                </span>
              </button>
              <span>销量 / 销售额</span>
            </div>

            <div className="min-h-[260px] divide-y divide-brand-border/60">
              {pagedDishes.length === 0 ? (
                <div className="px-5 py-12 text-center text-sm text-brand-text-muted">
                  {isInitialLoading ? '正在加载菜品排行…' : '该周期暂无菜品销量记录'}
                </div>
              ) : (
                pagedDishes.map((dish) => {
                  const barPct = Math.max(6, Math.round((dish.qty / maxDishQty) * 100));
                  return (
                    <div key={dish.key} className="relative overflow-hidden px-4 py-3 sm:px-5">
                      <div
                        className="pointer-events-none absolute inset-y-0 left-0 bg-brand-gold/[0.06]"
                        style={{ width: `${barPct}%` }}
                      />
                      <div className="relative flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md tabular-nums text-xs font-semibold ${
                              dish.absoluteRank <= 3
                                ? 'bg-brand-gold/20 text-brand-gold'
                                : 'bg-brand-bg text-brand-text-muted'
                            }`}
                          >
                            {dish.absoluteRank}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium text-brand-text">
                              {dish.nameZh || dish.namePt}
                            </div>
                            <div className="truncate text-[11px] text-brand-text-muted">
                              {dish.itemCode ? `${dish.itemCode} · ` : ''}
                              {dish.namePt}
                            </div>
                          </div>
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          <div className="text-sm font-semibold text-brand-text">
                            {formatInt(dish.qty)} 份
                          </div>
                          <div className="text-[11px] text-brand-text-muted">
                            {formatEurCompact(dish.amount)}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="mt-auto border-t border-brand-border px-4 py-3 sm:px-5">
              <ListPaginationBar
                page={safeRankingPage}
                totalPages={rankingTotalPages}
                total={orderedDishes.length}
                pageSize={rankingPageSize}
                labels={PAGINATION_LABELS(
                  safeRankingPage,
                  rankingTotalPages,
                  orderedDishes.length,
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

      <RightPushPanel
        open={activeSession !== null || activeAbnormal !== null}
        onClose={closeDetailPanel}
        width="form"
        title={
          activeSession
            ? `${activeSession.storeName} · ${activeSession.displayName}`
            : activeAbnormal
              ? `${activeAbnormal.storeName} · ${ABNORMAL_TYPE_LABEL[activeAbnormal.type]}`
              : '详情'
        }
      >
        {activeSession && (
          <div className="space-y-5 overscroll-contain p-4 sm:p-5">
            {returnAbnormal && (
              <button
                type="button"
                onClick={() => {
                  setActiveAbnormal(returnAbnormal);
                  setActiveSession(null);
                  setReturnAbnormal(null);
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-brand-gold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold"
              >
                ← 返回异常详情
              </button>
            )}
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
                  {formatHm(activeSession.openedAt)} – {formatHm(activeSession.closedAt)}
                </div>
                <div className="text-brand-text-muted">渠道</div>
                <div className="text-right text-brand-text">
                  {activeSession.channel === 'takeaway' ? '外卖' : '堂食'}
                </div>
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-brand-text-muted">点单明细</h3>
              <div className="mt-2 divide-y divide-brand-border/70 rounded-xl border border-brand-border bg-brand-bg/50">
                {activeSession.items.length === 0 ? (
                  <div className="px-3.5 py-4 text-center text-xs text-brand-text-muted">
                    本桌无点单记录（空单）
                  </div>
                ) : (
                  activeSession.items.map((line, idx) => (
                    <div
                      key={`${line.namePt}-${idx}`}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-brand-text">
                          {line.nameZh || line.namePt}
                        </div>
                        <div className="truncate text-[11px] text-brand-text-muted">
                          {line.namePt} · {formatEur(line.unitPrice)} × {line.qty}
                        </div>
                      </div>
                      <div className="shrink-0 tabular-nums text-sm font-medium text-brand-text">
                        {formatEur(line.amount)}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-brand-text-muted">收款记录</h3>
              <div className="mt-2 space-y-2 rounded-xl border border-brand-border bg-brand-bg/50 p-3.5 text-sm">
                {activeSession.discountAmount > 0 && (
                  <div className="flex items-center justify-between text-xs text-status-warning">
                    <span>优惠差额</span>
                    <span className="tabular-nums">
                      -{formatEur(activeSession.discountAmount)}
                    </span>
                  </div>
                )}
                {activeSession.paymentBreakdown.length === 0 ? (
                  <div className="text-xs text-brand-text-muted">无收款流水</div>
                ) : (
                  activeSession.paymentBreakdown.map((p, idx) => (
                    <div key={`${p.method}-${idx}`} className="flex items-center justify-between">
                      <span className="text-brand-text-muted">
                        {p.method === 'MULTIBANCO' ? '刷卡 Multibanco' : '现金 Cash'}
                      </span>
                      <span className="tabular-nums font-medium text-brand-text">
                        {formatEur(p.amount)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-status-success/30 bg-status-success/10 px-3 py-2 text-xs text-status-success">
              <span>来自本地店小票快照</span>
              <span className="tabular-nums">同步于 {formatHm(activeSession.syncedAt)}</span>
            </div>
          </div>
        )}

        {activeAbnormal && (() => {
          const linkedSession = activeAbnormal.sessionKey
            ? sessionById.get(activeAbnormal.sessionKey) ?? null
            : null;
          const beforeLines = summarizeSnapshotObject(activeAbnormal.beforeData);
          const afterLines = summarizeSnapshotObject(activeAbnormal.afterData);
          return (
            <div className="space-y-5 overscroll-contain p-4 sm:p-5">
              <div className="rounded-xl border border-brand-border bg-brand-bg p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${abnormalRiskBadgeClass(
                        activeAbnormal.riskLevel,
                      )}`}
                    >
                      {ABNORMAL_RISK_LABEL[activeAbnormal.riskLevel]}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs ${abnormalStatusBadgeClass(
                        activeAbnormal.status,
                      )}`}
                    >
                      {ABNORMAL_STATUS_LABEL[activeAbnormal.status]}
                    </span>
                  </div>
                  <span
                    className={`tabular-nums text-2xl font-semibold ${
                      activeAbnormal.amountImpact > 0
                        ? activeAbnormal.riskLevel === 'HIGH'
                          ? 'text-status-danger'
                          : 'text-brand-gold'
                        : 'text-brand-text-muted'
                    }`}
                  >
                    {activeAbnormal.amountImpact > 0
                      ? formatEur(activeAbnormal.amountImpact)
                      : '€0,00'}
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-y-2 border-t border-brand-border pt-3 text-xs">
                  <div className="text-brand-text-muted">所属门店</div>
                  <div className="text-right font-medium text-brand-text">
                    {activeAbnormal.storeName}
                  </div>
                  <div className="text-brand-text-muted">发生时间</div>
                  <div className="text-right tabular-nums text-brand-text">
                    {activeAbnormal.businessDate} {formatHm(activeAbnormal.occurredAt)}
                  </div>
                  <div className="text-brand-text-muted">桌号</div>
                  <div className="text-right text-brand-text">
                    {activeAbnormal.tableName || '—'}
                  </div>
                  <div className="text-brand-text-muted">操作人</div>
                  <div className="text-right text-brand-text">
                    {activeAbnormal.operatorName}
                    {activeAbnormal.operatorRole ? ` (${activeAbnormal.operatorRole})` : ''}
                  </div>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-brand-text-muted">原因说明</h3>
                <div className="mt-2 rounded-xl border border-brand-border bg-brand-bg/50 px-3.5 py-3 text-sm text-brand-text">
                  {formatAbnormalReason(activeAbnormal) || '未填写原因'}
                </div>
              </div>

              {(beforeLines.length > 0 || afterLines.length > 0) && (
                <div>
                  <h3 className="text-xs font-semibold text-brand-text-muted">变更前后快照</h3>
                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="rounded-xl border border-brand-border bg-brand-bg/50 p-3">
                      <div className="text-[11px] font-medium text-brand-text-muted">变更前</div>
                      <div className="mt-1.5 space-y-1 text-xs text-brand-text">
                        {beforeLines.length === 0 ? (
                          <span className="text-brand-text-muted">—</span>
                        ) : (
                          beforeLines.map((line, i) => (
                            <div key={i} className="break-all">
                              {line}
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                    <div className="rounded-xl border border-brand-border bg-brand-bg/50 p-3">
                      <div className="text-[11px] font-medium text-brand-text-muted">变更后</div>
                      <div className="mt-1.5 space-y-1 text-xs text-brand-text">
                        {afterLines.length === 0 ? (
                          <span className="text-brand-text-muted">—</span>
                        ) : (
                          afterLines.map((line, i) => (
                            <div key={i} className="break-all">
                              {line}
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeAbnormal.ownerNote && (
                <div>
                  <h3 className="text-xs font-semibold text-brand-text-muted">门店老板备注</h3>
                  <div className="mt-2 rounded-xl border border-brand-border bg-brand-bg/50 px-3.5 py-3 text-sm text-brand-text">
                    {activeAbnormal.ownerNote}
                  </div>
                </div>
              )}

              {linkedSession && (
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full"
                  onClick={() => {
                    setReturnAbnormal(activeAbnormal);
                    setActiveAbnormal(null);
                    setActiveSession(linkedSession);
                  }}
                >
                  查看该桌小票快照（{linkedSession.displayName} ·{' '}
                  {formatEur(linkedSession.payableAmount)}）
                </Button>
              )}

              <div className="flex items-center justify-between rounded-lg border border-status-success/30 bg-status-success/10 px-3 py-2 text-xs text-status-success">
                <span>
                  {activeAbnormal.syncedAt ? '来自本地店异常快照' : '来自云端门店实时数据'}
                </span>
                {activeAbnormal.syncedAt && (
                  <span className="tabular-nums">同步于 {formatHm(activeAbnormal.syncedAt)}</span>
                )}
              </div>
            </div>
          );
        })()}
      </RightPushPanel>
    </div>
  );
}
