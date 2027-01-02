import type { ListPaginationBarLabels } from '@/components/ui/ListPaginationBar';
import { formatAbnormalOperationReasonText } from '@/lib/abnormal-operations/reason-display';
import type {
  AbnormalOperationStatus,
  AbnormalOperationType,
  AbnormalRiskLevel,
} from '@/lib/abnormal-operations/types';
import type { ChainRangePreset } from '@/lib/chain/chain-date-range';
import type { ChainDashboardAbnormal, ChainDashboardBill } from '@/lib/chain/chain-ledger';
import { isChainStoreStale, type ChainStore } from '@/lib/chain/chain-summary';

export type ChainRankingPeriod = 'month' | 'quarter' | 'year';

export const CHAIN_DATE_PRESET_LABELS: Record<ChainRangePreset, string> = {
  today: '今日',
  yesterday: '昨日',
  '7d': '近 7 天',
  month: '本月',
};

// Consistent European grouping (groups 4-digit numbers too, unlike pt-PT minimumGroupingDigits=2)
const EUR_FORMATTER = new Intl.NumberFormat('fr-FR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const INT_FORMATTER = new Intl.NumberFormat('fr-FR', {
  maximumFractionDigits: 0,
});

export function formatChainEur(value: number): string {
  return `€${EUR_FORMATTER.format(value)}`;
}

export function formatChainEurCompact(value: number): string {
  return `€${INT_FORMATTER.format(Math.round(value))}`;
}

export function formatChainInt(value: number): string {
  return INT_FORMATTER.format(value);
}

export function formatChainHm(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--';
  return d.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
}

export function formatChainShortDate(iso: string): string {
  return iso.length >= 10 ? iso.slice(5) : iso;
}

export function formatChainSharePct(part: number, total: number): { label: string; barWidth: number } {
  if (part <= 0 || total <= 0) return { label: '0%', barWidth: 0 };
  const raw = (part / total) * 100;
  if (raw < 1) return { label: '<1%', barWidth: 2 };
  const rounded = Math.round(raw);
  return { label: `${rounded}%`, barWidth: Math.min(100, rounded) };
}

export function formatChainSyncLabel(
  store: ChainStore,
  now: Date = new Date(),
): { label: string; healthy: boolean } {
  const healthy = !isChainStoreStale(store, now);
  if (store.deploymentMode === 'cloud') return { label: '云端实时', healthy };
  if (!store.lastSyncedAt) return { label: '待首次同步', healthy };
  const mins = Math.max(0, Math.round((now.getTime() - Date.parse(store.lastSyncedAt)) / 60_000));
  if (mins < 2) return { label: '刚刚已同步', healthy };
  if (mins < 60) return { label: `${mins} 分钟前已同步`, healthy };
  return { label: `${Math.round(mins / 60)} 小时前同步`, healthy };
}

export function isEmptyZeroSession(session: ChainDashboardBill): boolean {
  return session.payableAmount === 0 && session.items.length === 0;
}

export const CHAIN_PAYMENT_LABEL: Record<'MULTIBANCO' | 'CASH' | 'MIXED', string> = {
  MULTIBANCO: '刷卡 MB',
  CASH: '现金',
  MIXED: '混合收款',
};

export const CHAIN_PERIOD_LABELS: Record<ChainRankingPeriod, string> = {
  month: '本月',
  quarter: '本季',
  year: '本年',
};

export const ABNORMAL_TYPE_LABEL: Record<AbnormalOperationType, string> = {
  DISCOUNT_APPLIED: '打折优惠',
  ITEM_DELETED: '删菜 / 退菜',
  UNPAID_TABLE_CLOSED: '未结账关台',
  GUEST_COUNT_REDUCED: '调减人数',
};

export const ABNORMAL_RISK_LABEL: Record<AbnormalRiskLevel, string> = {
  HIGH: '高风险',
  MEDIUM: '中风险',
  LOW: '低风险',
};

export const ABNORMAL_STATUS_LABEL: Record<AbnormalOperationStatus, string> = {
  PENDING: '待确认',
  CONFIRMED: '已确认',
  IGNORED: '已忽略',
};

export function abnormalRiskBadgeClass(risk: AbnormalRiskLevel): string {
  if (risk === 'HIGH') return 'bg-status-danger/12 text-status-danger';
  if (risk === 'MEDIUM') return 'bg-status-warning/15 text-status-warning';
  return 'bg-status-success/12 text-status-success';
}

export function abnormalStatusBadgeClass(status: AbnormalOperationStatus): string {
  if (status === 'CONFIRMED') return 'bg-status-success/12 text-status-success';
  if (status === 'IGNORED') return 'bg-brand-border/60 text-brand-text-muted';
  return 'bg-status-warning/15 text-status-warning';
}

export function formatAbnormalReason(row: ChainDashboardAbnormal): string {
  return formatAbnormalOperationReasonText('zh', {
    type: row.type,
    reason: row.reason,
    reason_detail: row.reasonDetail,
  });
}

export function summarizeSnapshotObject(data: Record<string, unknown>): string[] {
  const entries = Object.entries(data).filter(
    ([, val]) => val !== null && val !== undefined && val !== '',
  );
  return entries.slice(0, 6).map(([key, val]) => {
    if (typeof val === 'object') return `${key}: ${JSON.stringify(val)}`;
    return `${key}: ${String(val)}`;
  });
}

export function chainPaginationLabels(
  page: number,
  totalPages: number,
  total: number,
): ListPaginationBarLabels {
  return {
    pageInfo: `第 ${page} / ${totalPages} 页 · 共 ${formatChainInt(total)} 条`,
    pageSizeLabel: '每页',
    pageFirst: '第一页',
    pagePrev: '上一页',
    pageNext: '下一页',
    pageLast: '最后一页',
  };
}
