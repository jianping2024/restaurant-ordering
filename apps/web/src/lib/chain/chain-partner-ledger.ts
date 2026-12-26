import { formatAbnormalOperationReasonText } from '@/lib/abnormal-operations/reason-display';
import { AUDIT_EVENT, type OperationLogActionType } from '@/lib/audit/types';
import type { ChainAbnormalRow, ChainBillRow } from '@/lib/chain/chain-ledger';
import { formatOperationLogDetail } from '@/lib/operation-logs/detail-text';
import { isUuid } from '@/lib/print-agent-auth';
import { getZonedCalendarParts } from '@/lib/zoned-time';

/* Partner payload (mini program). Times are the store's own wall clock. */

type StoreLabel = { name: string; timezone: string };

/** `YYYY-MM-DD HH:mm` where the store is, whatever the reader's phone is set to. */
export function storeWallTime(iso: string, timeZone: string): string {
  const { dateKey, hour, minute } = getZonedCalendarParts(new Date(iso), timeZone);
  return `${dateKey} ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function toPartnerBill(row: ChainBillRow, store: StoreLabel) {
  return {
    id: row.source_session_id,
    storeId: row.restaurant_id,
    storeName: store.name,
    name: row.display_name,
    channel: row.ordering_channel,
    closedAt: storeWallTime(row.closed_at, store.timezone),
    adults: row.adult_count,
    children: row.child_count,
    amount: row.payable_amount,
    paymentMethod: row.payment_method,
    itemCount: row.items.length,
  };
}

export function toPartnerBillDetail(row: ChainBillRow, store: StoreLabel) {
  return {
    ...toPartnerBill(row, store),
    businessDate: row.business_date,
    openedAt: storeWallTime(row.opened_at, store.timezone),
    operatorName: row.operator_name,
    discount: row.discount_amount,
    payments: row.payment_breakdown,
    items: row.items.map(({ nameZh, namePt, qty, unitPrice, amount }) => ({
      nameZh,
      namePt,
      qty,
      unitPrice,
      amount,
    })),
    syncedAt: storeWallTime(row.synced_at, store.timezone),
  };
}

export function toPartnerAbnormal(row: ChainAbnormalRow, store: StoreLabel) {
  return {
    id: row.abnormal_id,
    storeId: row.restaurant_id,
    storeName: store.name,
    type: row.type,
    risk: row.risk_level,
    status: row.status,
    tableName: row.table_name,
    operatorName: row.operator_name,
    occurredAt: storeWallTime(row.occurred_at, store.timezone),
    amountImpact: row.amount_impact,
  };
}

const num = (value: unknown) => (typeof value === 'number' ? value : 0);
const eur = (value: unknown) => `€${num(value).toFixed(2)}`;

/** What changed, in words. Snapshots keep internal field names, so they are never shown raw. */
export function abnormalChangeText(
  row: Pick<ChainAbnormalRow, 'type' | 'before_data' | 'after_data'>,
): string {
  const { before_data: before, after_data: after } = row;
  const log = (action_type: OperationLogActionType) =>
    formatOperationLogDetail('zh', { action_type, before_data: before, after_data: after });
  switch (row.type) {
    case 'UNPAID_TABLE_CLOSED':
      return log(AUDIT_EVENT.UNPAID_TABLE_CLOSED);
    case 'GUEST_COUNT_REDUCED':
      return log(AUDIT_EVENT.GUEST_COUNT_CHANGED);
    case 'ITEM_DELETED':
      return 'qtyRemoved' in after
        ? log(AUDIT_EVENT.ITEM_QTY_DECREMENTED)
        : before.itemName
          ? `${before.itemName} × ${num(before.qty)}，${eur(before.lineAmount)}`
          : '—';
    case 'DISCOUNT_APPLIED':
      return `${eur(before.originalTotal)} → ${eur(after.finalTotal)}，优惠 ${eur(after.discountAmount)}`;
  }
}

export function toPartnerAbnormalDetail(
  row: ChainAbnormalRow,
  store: StoreLabel,
  billId: string | null,
) {
  return {
    ...toPartnerAbnormal(row, store),
    businessDate: row.business_date,
    reasonText: formatAbnormalOperationReasonText('zh', row),
    changeText: abnormalChangeText(row),
    ownerNote: row.owner_note,
    billId,
    syncedAt: row.synced_at && storeWallTime(row.synced_at, store.timezone),
  };
}

/* —— Paging —— */

/** Last row already read; both lists sort by time, store and id, newest first. */
export type ChainCursor = { at: string; storeId: string; id: string };

const CURSOR_TIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?\+00:00$/;

export function encodeChainCursor(c: ChainCursor): string {
  return Buffer.from(`${c.at}|${c.storeId}|${c.id}`).toString('base64url');
}

/** null = not a cursor this server made. */
export function decodeChainCursor(raw: string): ChainCursor | null {
  const [at, storeId, id, ...rest] = Buffer.from(raw, 'base64url').toString().split('|');
  if (rest.length || !storeId || !id || !isUuid(storeId) || !isUuid(id)) return null;
  if (!CURSOR_TIME_RE.test(at) || Number.isNaN(Date.parse(at))) return null;
  return { at, storeId, id };
}
