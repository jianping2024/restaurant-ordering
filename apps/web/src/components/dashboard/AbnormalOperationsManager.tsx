'use client';

import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { OrderHistoryDetailModal } from '@/components/dashboard/OrderHistoryDetailModal';
import { Button } from '@/components/ui/Button';
import { ListPaginationBar } from '@/components/ui/ListPaginationBar';
import { Modal } from '@/components/ui/Modal';
import {
  DASHBOARD_COMPACT_SELECT_CLASS,
  NativeSelect,
} from '@/components/ui/NativeSelect';
import { showToast } from '@/components/ui/Toast';
import {
  fetchAbnormalOperations,
  patchAbnormalOperationClient,
} from '@/lib/abnormal-operations/client-api';
import type { AbnormalOperationsListResult } from '@/lib/abnormal-operations/owner-query';
import {
  abnormalOperationHasSessionHistory,
  formatAbnormalOperationReasonText,
} from '@/lib/abnormal-operations/reason-display';
import type {
  AbnormalOperationRow,
  AbnormalOperationStatus,
  AbnormalOperationType,
  AbnormalRiskLevel,
} from '@/lib/abnormal-operations/types';
import {
  addCalendarDays,
  calendarDateInTimezone,
} from '@/lib/abnormal-operations';
import { mergePatchedAbnormalOperationRow } from '@/lib/abnormal-operations/list-patch-merge';
import { invalidateDashboardListCache } from '@/lib/dashboard-list-query-cache';
import { getMessages, UI_LOCALE_BY_LANG } from '@/lib/i18n/messages';
import type { OrderHistoryEntry } from '@/lib/order-history/types';
import {
  type ListPageSize,
} from '@/lib/paginate-list';
import { fetchOrderHistoryPage } from '@/lib/use-order-history-feed';
import { useDashboardListQuery } from '@/lib/use-dashboard-list-query';

const REFRESH_COOLDOWN_MS = 60_000;

type Filters = {
  startDate: string;
  endDate: string;
  type: AbnormalOperationType | '';
  riskLevel: AbnormalRiskLevel | '';
  status: AbnormalOperationStatus | '';
};

type DatePreset = 'today' | 'last7' | 'last30';

const DEFAULT_FILTERS = (today: string): Filters => ({
  startDate: today,
  endDate: today,
  type: '',
  riskLevel: '',
  status: '',
});

function detectDatePreset(
  startDate: string,
  endDate: string,
  today: string,
): DatePreset | null {
  if (startDate === today && endDate === today) return 'today';
  if (startDate === addCalendarDays(today, -6) && endDate === today) return 'last7';
  if (startDate === addCalendarDays(today, -29) && endDate === today) return 'last30';
  return null;
}

function typeLabel(
  t: ReturnType<typeof getMessages>['abnormalOps'],
  type: AbnormalOperationType,
) {
  if (type === 'DISCOUNT_APPLIED') return t.typeDiscount;
  if (type === 'ITEM_DELETED') return t.typeItemDeleted;
  if (type === 'GUEST_COUNT_REDUCED') return t.typeGuestCountReduced;
  return t.typeUnpaidClose;
}

function riskLabel(t: ReturnType<typeof getMessages>['abnormalOps'], risk: AbnormalRiskLevel) {
  if (risk === 'HIGH') return t.riskHigh;
  if (risk === 'MEDIUM') return t.riskMedium;
  return t.riskLow;
}

function statusLabel(
  t: ReturnType<typeof getMessages>['abnormalOps'],
  status: AbnormalOperationStatus,
) {
  if (status === 'CONFIRMED') return t.statusConfirmed;
  if (status === 'IGNORED') return t.statusIgnored;
  return t.statusPending;
}

const PRESET_BTN_BASE =
  'text-[13px] px-2.5 py-1 rounded-md border transition-colors whitespace-nowrap';
/** Sole list-row risk/status chip shell — single-line, never wrap under narrow table columns. */
const TABLE_BADGE_CHIP_CLASS =
  'inline-flex items-center whitespace-nowrap text-[11px] px-2 py-0.5 rounded-full';

function riskBadgeClass(risk: AbnormalRiskLevel) {
  if (risk === 'HIGH') return 'mesa-badge-danger';
  if (risk === 'MEDIUM') return 'mesa-badge-warning';
  return 'mesa-badge-success';
}

function statusBadgeClass(status: AbnormalOperationStatus) {
  if (status === 'CONFIRMED') return 'mesa-badge-success';
  if (status === 'IGNORED') return 'bg-brand-border/60 text-brand-text-muted';
  return 'mesa-badge-warning';
}

function ReasonCell({ text }: { text: string }) {
  if (!text) return <span className="text-brand-text-muted">—</span>;
  return (
    <span className="block max-w-[10rem] truncate text-[13px] text-brand-text" title={text}>
      {text}
    </span>
  );
}

type Props = {
  restaurantId: string;
  restaurantSlug: string;
};

export function AbnormalOperationsManager({ restaurantId, restaurantSlug }: Props) {
  const { timeZone } = useDashboardStore();
  const { lang } = useLanguage();
  const t = getMessages(lang).abnormalOps;
  const locale = UI_LOCALE_BY_LANG[lang];
  const today = useMemo(() => calendarDateInTimezone(new Date(), timeZone), [timeZone]);

  const [selected, setSelected] = useState<AbnormalOperationRow | null>(null);
  const [ownerNoteDraft, setOwnerNoteDraft] = useState('');
  const [patching, setPatching] = useState(false);
  const [refreshCooldownSec, setRefreshCooldownSec] = useState(0);
  const lastRefreshAtRef = useRef(0);
  const [historyEntry, setHistoryEntry] = useState<OrderHistoryEntry | null>(null);
  const [historyEntries, setHistoryEntries] = useState<OrderHistoryEntry[]>([]);
  const [historyItemCodes, setHistoryItemCodes] = useState<Record<string, string>>({});
  const [historyLoadingSessionId, setHistoryLoadingSessionId] = useState<string | null>(null);

  const fetchList = useCallback(
    async ({
      filters,
      page,
      pageSize,
      signal,
    }: {
      filters: Filters;
      page: number;
      pageSize: ListPageSize;
      signal: AbortSignal;
    }) => {
      const result = await fetchAbnormalOperations(
        restaurantSlug,
        {
          startDate: filters.startDate,
          endDate: filters.endDate,
          type: filters.type || undefined,
          riskLevel: filters.riskLevel || undefined,
          status: filters.status || undefined,
          page,
          pageSize,
        },
        { signal },
      );
      if (!result.ok) return result;
      return { ok: true as const, data: result.data };
    },
    [restaurantSlug],
  );

  const {
    draftFilters,
    patchDraftFilters,
    replaceDraftFilters,
    query,
    data,
    setData,
    loading,
    setPage,
    setPageSize,
    refresh,
  } = useDashboardListQuery<Filters, AbnormalOperationsListResult>({
    initialFilters: DEFAULT_FILTERS(today),
    fetchList,
    cache: {
      scope: 'abnormal-operations',
      restaurantId,
      today,
      rangeEndDate: (filters) => filters.endDate,
    },
    onFetchError: () => showToast(t.actionFailed, 'error'),
    onSuccess: (next) => {
      setSelected((prev) => {
        if (!prev) return prev;
        return next.items.find((row) => row.id === prev.id) ?? prev;
      });
    },
  });

  useEffect(() => {
    if (refreshCooldownSec <= 0) return;
    const timer = window.setTimeout(() => {
      setRefreshCooldownSec((sec) => Math.max(0, sec - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [refreshCooldownSec]);

  const handleRefresh = () => {
    const now = Date.now();
    const elapsed = now - lastRefreshAtRef.current;
    if (lastRefreshAtRef.current > 0 && elapsed < REFRESH_COOLDOWN_MS) {
      setRefreshCooldownSec(Math.ceil((REFRESH_COOLDOWN_MS - elapsed) / 1000));
      return;
    }
    lastRefreshAtRef.current = now;
    setRefreshCooldownSec(Math.ceil(REFRESH_COOLDOWN_MS / 1000));
    refresh();
  };

  const activeDatePreset = detectDatePreset(draftFilters.startDate, draftFilters.endDate, today);

  const applyDatePreset = (preset: DatePreset) => {
    const next =
      preset === 'today'
        ? { startDate: today, endDate: today }
        : preset === 'last7'
          ? { startDate: addCalendarDays(today, -6), endDate: today }
          : { startDate: addCalendarDays(today, -29), endDate: today };
    patchDraftFilters(next);
  };

  const resetFilters = () => {
    replaceDraftFilters(DEFAULT_FILTERS(today));
  };

  const updateFilter = <K extends keyof Filters>(key: K, value: Filters[K]) => {
    patchDraftFilters({ [key]: value } as Partial<Filters>);
  };

  const handlePageSizeChange = (next: ListPageSize) => {
    setPageSize(next);
  };

  const presetBtnClass = (active: boolean) =>
    `${PRESET_BTN_BASE} ${
      active
        ? 'border-brand-gold bg-brand-gold/10 text-brand-text'
        : 'border-brand-border text-brand-text-muted hover:border-brand-gold/40 hover:text-brand-text'
    }`;

  const openDetail = (row: AbnormalOperationRow) => {
    setSelected(row);
    setOwnerNoteDraft(row.owner_note ?? '');
  };

  const closeDetail = useCallback(() => {
    setSelected(null);
    setOwnerNoteDraft('');
  }, []);

  const openSessionHistory = useCallback(
    async (row: Pick<AbnormalOperationRow, 'session_id'>) => {
      const sessionId = row.session_id?.trim();
      if (!sessionId) return;
      setHistoryLoadingSessionId(sessionId);
      const result = await fetchOrderHistoryPage(restaurantSlug, 0, 1, { tableIds: [], sessionId });
      setHistoryLoadingSessionId(null);
      const entry = result?.items[0];
      if (!entry || !result) {
        showToast(t.actionFailed, 'error');
        return;
      }
      setHistoryItemCodes(result.itemCodeByMenuId);
      setHistoryEntries([entry]);
      setHistoryEntry(entry);
    },
    [t.actionFailed, restaurantSlug],
  );

  const closeSessionHistory = useCallback(() => {
    setHistoryEntry(null);
  }, []);

  const selectHistoryEntry = useCallback((entry: OrderHistoryEntry) => {
    setHistoryEntry(entry);
    setHistoryEntries((prev) =>
      prev.some((row) => row.sessionId === entry.sessionId) ? prev : [...prev, entry],
    );
  }, []);

  const applyPatch = async (patch: {
    status?: AbnormalOperationStatus;
    owner_note?: string | null;
  }) => {
    if (!selected) return;
    const previous = selected;
    setPatching(true);
    const result = await patchAbnormalOperationClient(restaurantSlug, selected.id, patch);
    setPatching(false);
    if (!result.ok) {
      showToast(t.actionFailed, 'error');
      return;
    }
    closeDetail();
    // Drop sibling pages for this surface; write-through restores the current page below.
    invalidateDashboardListCache('abnormal-operations', restaurantId);
    setData((prev) =>
      prev
        ? mergePatchedAbnormalOperationRow(
            prev,
            previous,
            result.row,
            query.filters.status,
          )
        : prev,
    );
  };

  const stats = data?.stats;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const showInitialLoading = loading && !data;
  const tableBusy = loading && !!data;

  return (
    <div>
      <header className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <p className="text-sm text-brand-text-muted">{t.subtitle}</p>
        <Button
          variant="outline"
          size="sm"
          onClick={handleRefresh}
          disabled={loading || refreshCooldownSec > 0}
        >
          {refreshCooldownSec > 0
            ? t.refreshCooldown.replace('{n}', String(refreshCooldownSec))
            : t.refresh}
        </Button>
      </header>

      <div className="bg-brand-card border border-brand-border rounded-xl overflow-hidden">
        <div className="px-4 pt-3 pb-2 border-b border-brand-border/70">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 mb-2.5">
            <h2 className="text-sm font-medium text-brand-text">{t.tableTitle}</h2>
            {stats ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px]">
                <span>
                  <span className="text-brand-text-muted">{t.statsTotal}</span>{' '}
                  <span className="font-medium text-brand-text">{stats.total_count}</span>
                </span>
                <span className="text-brand-border/80 hidden sm:inline" aria-hidden>
                  ｜
                </span>
                <span>
                  <span className="text-brand-text-muted">{t.statsHighRisk}</span>{' '}
                  <span className="font-medium text-brand-text">{stats.high_risk_count}</span>
                </span>
                <span className="text-brand-border/80 hidden sm:inline" aria-hidden>
                  ｜
                </span>
                <span>
                  <span className="text-brand-text-muted">{t.statsAmountImpact}</span>{' '}
                  <span className="font-semibold text-brand-gold">
                    €{stats.amount_impact_sum.toFixed(2)}
                  </span>
                </span>
                <span className="text-brand-border/80 hidden sm:inline" aria-hidden>
                  ｜
                </span>
                <span>
                  <span className="text-brand-text-muted">{t.statsPending}</span>{' '}
                  <span className="font-medium text-brand-text">{stats.pending_count}</span>
                </span>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => applyDatePreset('today')}
                className={presetBtnClass(activeDatePreset === 'today')}
              >
                {t.presetToday}
              </button>
              <button
                type="button"
                onClick={() => applyDatePreset('last7')}
                className={presetBtnClass(activeDatePreset === 'last7')}
              >
                {t.presetLast7}
              </button>
              <button
                type="button"
                onClick={() => applyDatePreset('last30')}
                className={presetBtnClass(activeDatePreset === 'last30')}
              >
                {t.presetLast30}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 ml-auto">
              <label className="inline-flex items-center gap-1 text-[13px] text-brand-text-muted">
                <span>{t.filterType}</span>
                <NativeSelect
                  value={draftFilters.type}
                  onChange={(e) =>
                    updateFilter('type', e.target.value as Filters['type'])
                  }
                  className={DASHBOARD_COMPACT_SELECT_CLASS}
                  aria-label={t.filterType}
                >
                  <option value="">{t.filterAll}</option>
                  <option value="DISCOUNT_APPLIED">{t.typeDiscount}</option>
                  <option value="ITEM_DELETED">{t.typeItemDeleted}</option>
                  <option value="GUEST_COUNT_REDUCED">{t.typeGuestCountReduced}</option>
                  <option value="UNPAID_TABLE_CLOSED">{t.typeUnpaidClose}</option>
                </NativeSelect>
              </label>
              <label className="inline-flex items-center gap-1 text-[13px] text-brand-text-muted">
                <span>{t.filterRisk}</span>
                <NativeSelect
                  value={draftFilters.riskLevel}
                  onChange={(e) =>
                    updateFilter('riskLevel', e.target.value as Filters['riskLevel'])
                  }
                  className={DASHBOARD_COMPACT_SELECT_CLASS}
                  aria-label={t.filterRisk}
                >
                  <option value="">{t.filterAll}</option>
                  <option value="HIGH">{t.riskHigh}</option>
                  <option value="MEDIUM">{t.riskMedium}</option>
                  <option value="LOW">{t.riskLow}</option>
                </NativeSelect>
              </label>
              <label className="inline-flex items-center gap-1 text-[13px] text-brand-text-muted">
                <span>{t.filterStatus}</span>
                <NativeSelect
                  value={draftFilters.status}
                  onChange={(e) =>
                    updateFilter('status', e.target.value as Filters['status'])
                  }
                  className={DASHBOARD_COMPACT_SELECT_CLASS}
                  aria-label={t.filterStatus}
                >
                  <option value="">{t.filterAll}</option>
                  <option value="PENDING">{t.statusPending}</option>
                  <option value="CONFIRMED">{t.statusConfirmed}</option>
                  <option value="IGNORED">{t.statusIgnored}</option>
                </NativeSelect>
              </label>
              <button
                type="button"
                onClick={resetFilters}
                className="text-[13px] px-2 py-1 rounded-md border border-brand-border text-brand-text-muted hover:text-brand-text hover:border-brand-gold/40 whitespace-nowrap"
              >
                {t.filterReset}
              </button>
            </div>
          </div>
        </div>

        {showInitialLoading ? (
          <p className="px-4 py-6 text-center text-brand-text-muted text-sm">{t.loading}</p>
        ) : !data?.items.length ? (
          <p className="px-4 py-10 text-center text-brand-text-muted text-sm">{t.empty}</p>
        ) : (
          <div className={`overflow-x-auto ${tableBusy ? 'opacity-60' : ''}`} aria-busy={loading || undefined}>
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b border-brand-border text-brand-text-muted text-left text-[13px]">
                  <th className="px-4 py-2 font-medium">{t.colTime}</th>
                  <th className="px-4 py-2 font-medium">{t.colType}</th>
                  <th className="px-4 py-2 font-medium">{t.colTable}</th>
                  <th className="px-4 py-2 font-medium whitespace-nowrap">{t.colRisk}</th>
                  <th className="px-4 py-2 font-medium whitespace-nowrap">{t.colStatus}</th>
                  <th className="px-4 py-2 font-medium whitespace-nowrap">{t.colAmount}</th>
                  <th className="px-4 py-2 font-medium">{t.colReason}</th>
                  <th className="px-4 py-2 font-medium">{t.colOperator}</th>
                  <th className="px-4 py-2 font-medium">{t.colAction}</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((row) => {
                  const reasonText = formatAbnormalOperationReasonText(lang, row);
                  const canOpenHistory = abnormalOperationHasSessionHistory(row);
                  const historyBusy = historyLoadingSessionId === row.session_id?.trim();

                  return (
                  <tr
                    key={row.id}
                    className="border-b border-brand-border/60 hover:bg-brand-border/15"
                  >
                    <td className="px-4 py-2 whitespace-nowrap text-brand-text-muted text-[13px]">
                      {new Date(row.created_at).toLocaleString(locale)}
                    </td>
                    <td className="px-4 py-2 whitespace-nowrap text-[13px]">{typeLabel(t, row.type)}</td>
                    <td className="px-4 py-2 whitespace-nowrap text-[13px]">
                      {canOpenHistory ? (
                        <button
                          type="button"
                          onClick={() => void openSessionHistory(row)}
                          disabled={historyBusy}
                          className="text-brand-gold hover:underline whitespace-nowrap disabled:opacity-50"
                        >
                          {row.table_name ?? '—'}
                        </button>
                      ) : (
                        row.table_name ?? '—'
                      )}
                    </td>
                    <td className="px-4 py-2 whitespace-nowrap">
                      <span
                        className={`${TABLE_BADGE_CHIP_CLASS} ${riskBadgeClass(row.risk_level)}`}
                      >
                        {riskLabel(t, row.risk_level)}
                      </span>
                    </td>
                    <td className="px-4 py-2 whitespace-nowrap">
                      <span
                        className={`${TABLE_BADGE_CHIP_CLASS} ${statusBadgeClass(row.status)}`}
                      >
                        {statusLabel(t, row.status)}
                      </span>
                    </td>
                    <td className="px-4 py-2 whitespace-nowrap text-brand-gold font-medium text-[13px]">
                      €{Number(row.amount_impact).toFixed(2)}
                    </td>
                    <td className="px-4 py-2 max-w-[10rem]">
                      <ReasonCell text={reasonText} />
                    </td>
                    <td className="px-4 py-2 text-[13px]">
                      {row.operator_name}
                      <span className="text-brand-text-muted text-[12px] ml-1">
                        ({row.operator_role})
                      </span>
                    </td>
                    <td className="px-4 py-2">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <button
                          type="button"
                          onClick={() => openDetail(row)}
                          className="text-[13px] text-brand-gold hover:underline whitespace-nowrap"
                        >
                          {t.viewDetail}
                        </button>
                        {canOpenHistory ? (
                          <button
                            type="button"
                            onClick={() => void openSessionHistory(row)}
                            disabled={historyBusy}
                            className="text-[13px] text-brand-text-muted hover:text-brand-gold hover:underline whitespace-nowrap disabled:opacity-50"
                          >
                            {t.viewTableOrders}
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {data && data.total > 0 ? (
          <ListPaginationBar
            page={query.page}
            totalPages={totalPages}
            total={data.total}
            pageSize={query.pageSize}
            labels={{
              pageInfo: t.pageInfo,
              pageSizeLabel: t.pageSizeLabel,
              pageFirst: t.pageFirst,
              pagePrev: t.pagePrev,
              pageNext: t.pageNext,
              pageLast: t.pageLast,
            }}
            onPageChange={setPage}
            onPageSizeChange={handlePageSizeChange}
            disabled={loading}
          />
        ) : null}
      </div>

      <Modal
        open={selected != null}
        onClose={closeDetail}
        title={t.detailTitle}
        size="md"
      >
        {selected ? (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <p className="text-brand-text-muted text-[13px]">{t.colType}</p>
                <p className="text-brand-text">{typeLabel(t, selected.type)}</p>
              </div>
              <div>
                <p className="text-brand-text-muted text-[13px]">{t.colTable}</p>
                <p className="text-brand-text">
                  {abnormalOperationHasSessionHistory(selected) ? (
                    <button
                      type="button"
                      onClick={() => void openSessionHistory(selected)}
                      disabled={historyLoadingSessionId === selected.session_id?.trim()}
                      className="text-brand-gold hover:underline disabled:opacity-50"
                    >
                      {selected.table_name ?? '—'}
                    </button>
                  ) : (
                    selected.table_name ?? '—'
                  )}
                </p>
              </div>
              <div>
                <p className="text-brand-text-muted text-[13px]">{t.colOperator}</p>
                <p className="text-brand-text">
                  {selected.operator_name} ({selected.operator_role})
                </p>
              </div>
              <div>
                <p className="text-brand-text-muted text-[13px]">{t.colAmount}</p>
                <p className="text-brand-gold">€{Number(selected.amount_impact).toFixed(2)}</p>
              </div>
            </div>
            <div>
              <p className="text-brand-text-muted text-[13px]">{t.reason}</p>
              <p className="text-brand-text">
                {formatAbnormalOperationReasonText(lang, selected)}
              </p>
            </div>
            {abnormalOperationHasSessionHistory(selected) ? (
              <div>
                <button
                  type="button"
                  onClick={() => void openSessionHistory(selected)}
                  disabled={historyLoadingSessionId === selected.session_id?.trim()}
                  className="text-sm text-brand-gold hover:underline disabled:opacity-50"
                >
                  {t.viewTableOrders}
                </button>
              </div>
            ) : null}
            <label className="block">
              <span className="text-brand-text-muted text-[13px] block mb-1">{t.ownerNote}</span>
              <textarea
                value={ownerNoteDraft}
                onChange={(e) => setOwnerNoteDraft(e.target.value)}
                placeholder={t.ownerNotePlaceholder}
                rows={3}
                className="w-full rounded-lg border border-brand-border bg-brand-bg px-3 py-2 text-base"
              />
            </label>
            <div className="flex flex-wrap gap-2 justify-end pt-2">
              {selected.status === 'PENDING' ? (
                <>
                  <Button
                    variant="outline"
                    loading={patching}
                    onClick={() => void applyPatch({ status: 'IGNORED' })}
                  >
                    {t.ignore}
                  </Button>
                  <Button loading={patching} onClick={() => void applyPatch({ status: 'CONFIRMED' })}>
                    {t.confirm}
                  </Button>
                </>
              ) : null}
              <Button
                variant="outline"
                loading={patching}
                onClick={() =>
                  void applyPatch({
                    owner_note: ownerNoteDraft.trim() || null,
                  })
                }
              >
                {t.saveNote}
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>

      <OrderHistoryDetailModal
        entry={historyEntry}
        entries={historyEntries}
        itemCodeByMenuId={historyItemCodes}
        restaurantSlug={restaurantSlug}
        onClose={closeSessionHistory}
        onSelectEntry={selectHistoryEntry}
      />
    </div>
  );
}
