import type {
  AbnormalOperationStatus,
  AbnormalOperationType,
  AbnormalRiskLevel,
} from '@/lib/abnormal-operations/types';

type Tender = 'MULTIBANCO' | 'CASH';

export type ChainBillLine = {
  namePt: string;
  nameEn: string | null;
  nameZh: string | null;
  qty: number;
  unitPrice: number;
  amount: number;
};

/** `chain_synced_table_sessions` row. */
export type ChainBillRow = {
  restaurant_id: string;
  source_session_id: string;
  business_date: string;
  display_name: string;
  ordering_channel: 'dine_in' | 'takeaway';
  opened_at: string;
  closed_at: string;
  adult_count: number;
  child_count: number;
  payable_amount: number;
  discount_amount: number;
  /** null = the store recorded no tender. */
  payment_method: Tender | 'MIXED' | null;
  payment_breakdown: { method: Tender; amount: number }[];
  operator_name: string | null;
  items: ChainBillLine[];
  synced_at: string;
};

/** `chain_abnormal_rows` row. */
export type ChainAbnormalRow = {
  restaurant_id: string;
  abnormal_id: string;
  session_id: string | null;
  business_date: string;
  type: AbnormalOperationType;
  risk_level: AbnormalRiskLevel;
  status: AbnormalOperationStatus;
  table_name: string | null;
  operator_name: string;
  operator_role: string;
  amount_impact: number;
  reason: string;
  reason_detail: string | null;
  before_data: Record<string, unknown>;
  after_data: Record<string, unknown>;
  owner_note: string | null;
  confirmed_at: string | null;
  occurred_at: string;
  /** null = read live from a cloud store. */
  synced_at: string | null;
};

export type ChainLedgerTotals = {
  storeId: string;
  bills: number;
  abnormal: number;
  high: number;
  pending: number;
  amountImpact: number;
};

/** Rows `/chain` loads per list; totals come from `chain_ledger_totals`, never from list length. */
export const CHAIN_DASHBOARD_LIST_LIMIT = 500;

export function sumChainLedgerTotals(rows: readonly ChainLedgerTotals[]) {
  const sum = (pick: (r: ChainLedgerTotals) => number) => rows.reduce((s, r) => s + pick(r), 0);
  return {
    bills: sum((r) => r.bills),
    abnormal: sum((r) => r.abnormal),
    high: sum((r) => r.high),
    pending: sum((r) => r.pending),
    amountImpact: sum((r) => Math.round(r.amountImpact * 100)) / 100,
  };
}

export function toChainDashboardBill(row: ChainBillRow, storeName: string) {
  return {
    id: `${row.restaurant_id}:${row.source_session_id}`,
    storeId: row.restaurant_id,
    storeName,
    businessDate: row.business_date,
    displayName: row.display_name,
    channel: row.ordering_channel,
    openedAt: row.opened_at,
    closedAt: row.closed_at,
    adultCount: row.adult_count,
    childCount: row.child_count,
    payableAmount: row.payable_amount,
    discountAmount: row.discount_amount,
    paymentMethod: row.payment_method,
    paymentBreakdown: row.payment_breakdown,
    operatorName: row.operator_name,
    items: row.items,
    syncedAt: row.synced_at,
  };
}
export type ChainDashboardBill = ReturnType<typeof toChainDashboardBill>;

export function toChainDashboardAbnormal(row: ChainAbnormalRow, storeName: string) {
  return {
    id: `${row.restaurant_id}:${row.abnormal_id}`,
    storeId: row.restaurant_id,
    storeName,
    sessionKey: row.session_id ? `${row.restaurant_id}:${row.session_id}` : null,
    businessDate: row.business_date,
    type: row.type,
    riskLevel: row.risk_level,
    status: row.status,
    tableName: row.table_name,
    operatorName: row.operator_name,
    operatorRole: row.operator_role,
    amountImpact: row.amount_impact,
    reason: row.reason,
    reasonDetail: row.reason_detail,
    beforeData: row.before_data,
    afterData: row.after_data,
    ownerNote: row.owner_note,
    confirmedAt: row.confirmed_at,
    occurredAt: row.occurred_at,
    syncedAt: row.synced_at,
  };
}
export type ChainDashboardAbnormal = ReturnType<typeof toChainDashboardAbnormal>;
