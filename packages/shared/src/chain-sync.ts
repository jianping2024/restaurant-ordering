/**
 * Sole wire contract for On-Prem Store -> Central Server chain sync.
 * Upserts are strictly idempotent by (restaurant_id, business_date / source_session_id).
 */

export type ChainSyncOrderingChannel = 'dine_in' | 'takeaway';
export type ChainSyncPaymentMethod = 'MULTIBANCO' | 'CASH' | 'MIXED';
export type ChainSyncAbnormalType =
  | 'DISCOUNT_APPLIED'
  | 'ITEM_DELETED'
  | 'UNPAID_TABLE_CLOSED'
  | 'GUEST_COUNT_REDUCED';
export type ChainSyncAbnormalRiskLevel = 'LOW' | 'MEDIUM' | 'HIGH';
export type ChainSyncAbnormalStatus = 'PENDING' | 'CONFIRMED' | 'IGNORED';

export interface ChainSyncDailyStat {
  businessDate: string; // YYYY-MM-DD
  revenue: number;
  dineInRevenue: number;
  takeawayRevenue: number;
  adultCount: number;
  childCount: number;
  customerCount: number;
  qualifyingSessionCount: number;
  sealedAt: string; // ISO timestamp
  computedAt: string; // ISO timestamp
}

export interface ChainSyncDishConsumption {
  businessDate: string; // YYYY-MM-DD
  menuItemId: string;
  itemCode: string | null;
  namePt: string;
  nameEn: string | null;
  nameZh: string | null;
  consumedQuantity: number;
  amount: number;
  sealedAt: string; // ISO timestamp
}

export interface ChainSyncTableSessionLine {
  namePt: string;
  nameEn: string | null;
  nameZh: string | null;
  qty: number;
  unitPrice: number;
  amount: number;
}

export interface ChainSyncPaymentPart {
  method: 'MULTIBANCO' | 'CASH';
  amount: number;
}

export interface ChainSyncTableSession {
  sourceSessionId: string; // UUID
  businessDate: string; // YYYY-MM-DD
  displayName: string;
  orderingChannel: ChainSyncOrderingChannel;
  openedAt: string; // ISO timestamp
  closedAt: string; // ISO timestamp
  adultCount: number;
  childCount: number;
  payableAmount: number;
  discountAmount: number;
  paymentMethod: ChainSyncPaymentMethod;
  paymentBreakdown: ChainSyncPaymentPart[];
  operatorName: string | null;
  items: ChainSyncTableSessionLine[];
}

export interface ChainSyncAbnormalOperation {
  sourceAbnormalId: string; // UUID
  sourceSessionId: string | null; // UUID
  businessDate: string; // YYYY-MM-DD
  type: ChainSyncAbnormalType;
  riskLevel: ChainSyncAbnormalRiskLevel;
  status: ChainSyncAbnormalStatus;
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
  occurredAt: string; // ISO timestamp
}

export interface ChainSyncPayload {
  dailyStats: ChainSyncDailyStat[];
  dishConsumption: ChainSyncDishConsumption[];
  tableSessions: ChainSyncTableSession[];
  abnormalOperations: ChainSyncAbnormalOperation[];
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function num(v: unknown, fallback = 0): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function intNonNeg(v: unknown): number {
  return Math.max(0, Math.round(num(v, 0)));
}

function strOrNull(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const trimmed = v.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function isoOrNow(v: unknown, fallbackIso: string): string {
  if (typeof v === 'string' && !Number.isNaN(Date.parse(v))) return v;
  return fallbackIso;
}

function isoOrNull(v: unknown): string | null {
  if (typeof v === 'string' && !Number.isNaN(Date.parse(v))) return v;
  return null;
}

function recordOrEmpty(v: unknown): Record<string, unknown> {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    return v as Record<string, unknown>;
  }
  return {};
}

const VALID_ABNORMAL_TYPES = new Set<ChainSyncAbnormalType>([
  'DISCOUNT_APPLIED',
  'ITEM_DELETED',
  'UNPAID_TABLE_CLOSED',
  'GUEST_COUNT_REDUCED',
]);
const VALID_ABNORMAL_RISKS = new Set<ChainSyncAbnormalRiskLevel>(['LOW', 'MEDIUM', 'HIGH']);
const VALID_ABNORMAL_STATUSES = new Set<ChainSyncAbnormalStatus>([
  'PENDING',
  'CONFIRMED',
  'IGNORED',
]);

export function normalizeChainSyncPayload(
  raw: unknown,
  nowIso = new Date().toISOString(),
): { ok: true; payload: ChainSyncPayload } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'invalid_payload' };
  }
  const obj = raw as Record<string, unknown>;

  const rawDaily = Array.isArray(obj.dailyStats) ? obj.dailyStats : [];
  const rawDishes = Array.isArray(obj.dishConsumption) ? obj.dishConsumption : [];
  const rawSessions = Array.isArray(obj.tableSessions) ? obj.tableSessions : [];
  const rawAbnormal = Array.isArray(obj.abnormalOperations) ? obj.abnormalOperations : [];

  if (
    rawDaily.length > 100 ||
    rawDishes.length > 5000 ||
    rawSessions.length > 1000 ||
    rawAbnormal.length > 1000
  ) {
    return { ok: false, error: 'batch_too_large' };
  }

  const dailyStats: ChainSyncDailyStat[] = [];
  for (const item of rawDaily) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const businessDate = typeof r.businessDate === 'string' ? r.businessDate.trim() : '';
    if (!ISO_DATE_RE.test(businessDate)) continue;
    dailyStats.push({
      businessDate,
      revenue: num(r.revenue),
      dineInRevenue: num(r.dineInRevenue),
      takeawayRevenue: num(r.takeawayRevenue),
      adultCount: intNonNeg(r.adultCount),
      childCount: intNonNeg(r.childCount),
      customerCount: intNonNeg(r.customerCount),
      qualifyingSessionCount: intNonNeg(r.qualifyingSessionCount),
      sealedAt: isoOrNow(r.sealedAt, nowIso),
      computedAt: isoOrNow(r.computedAt, nowIso),
    });
  }

  const dishConsumption: ChainSyncDishConsumption[] = [];
  for (const item of rawDishes) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const businessDate = typeof r.businessDate === 'string' ? r.businessDate.trim() : '';
    const menuItemId = typeof r.menuItemId === 'string' ? r.menuItemId.trim() : '';
    const namePt = typeof r.namePt === 'string' ? r.namePt.trim() : '';
    if (!ISO_DATE_RE.test(businessDate) || !menuItemId || !namePt) continue;
    dishConsumption.push({
      businessDate,
      menuItemId,
      itemCode: strOrNull(r.itemCode),
      namePt,
      nameEn: strOrNull(r.nameEn),
      nameZh: strOrNull(r.nameZh),
      consumedQuantity: num(r.consumedQuantity),
      amount: num(r.amount),
      sealedAt: isoOrNow(r.sealedAt, nowIso),
    });
  }

  const tableSessions: ChainSyncTableSession[] = [];
  for (const item of rawSessions) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const sourceSessionId =
      typeof r.sourceSessionId === 'string' ? r.sourceSessionId.trim() : '';
    const businessDate = typeof r.businessDate === 'string' ? r.businessDate.trim() : '';
    const displayName = typeof r.displayName === 'string' ? r.displayName.trim() : '';
    if (!UUID_RE.test(sourceSessionId) || !ISO_DATE_RE.test(businessDate) || !displayName) {
      continue;
    }

    const orderingChannel: ChainSyncOrderingChannel =
      r.orderingChannel === 'takeaway' ? 'takeaway' : 'dine_in';

    const paymentMethod: ChainSyncPaymentMethod =
      r.paymentMethod === 'CASH' || r.paymentMethod === 'MIXED'
        ? r.paymentMethod
        : 'MULTIBANCO';

    const paymentBreakdown: ChainSyncPaymentPart[] = Array.isArray(r.paymentBreakdown)
      ? r.paymentBreakdown
          .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
          .map((p) => ({
            method: (p.method === 'CASH' ? 'CASH' : 'MULTIBANCO') as 'MULTIBANCO' | 'CASH',
            amount: num(p.amount),
          }))
      : [];

    const items: ChainSyncTableSessionLine[] = Array.isArray(r.items)
      ? r.items
          .filter((l): l is Record<string, unknown> => Boolean(l && typeof l === 'object'))
          .map((l) => ({
            namePt: typeof l.namePt === 'string' ? l.namePt.trim() : '',
            nameEn: strOrNull(l.nameEn),
            nameZh: strOrNull(l.nameZh),
            qty: num(l.qty),
            unitPrice: num(l.unitPrice),
            amount: num(l.amount),
          }))
          .filter((l) => l.namePt.length > 0 || (l.nameZh && l.nameZh.length > 0))
      : [];

    tableSessions.push({
      sourceSessionId,
      businessDate,
      displayName,
      orderingChannel,
      openedAt: isoOrNow(r.openedAt, nowIso),
      closedAt: isoOrNow(r.closedAt, nowIso),
      adultCount: intNonNeg(r.adultCount),
      childCount: intNonNeg(r.childCount),
      payableAmount: num(r.payableAmount),
      discountAmount: num(r.discountAmount),
      paymentMethod,
      paymentBreakdown,
      operatorName: strOrNull(r.operatorName),
      items,
    });
  }

  const abnormalOperations: ChainSyncAbnormalOperation[] = [];
  for (const item of rawAbnormal) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const sourceAbnormalId =
      typeof r.sourceAbnormalId === 'string' ? r.sourceAbnormalId.trim() : '';
    const businessDate = typeof r.businessDate === 'string' ? r.businessDate.trim() : '';
    const type = typeof r.type === 'string' ? (r.type.trim() as ChainSyncAbnormalType) : null;
    const riskLevel =
      typeof r.riskLevel === 'string' ? (r.riskLevel.trim() as ChainSyncAbnormalRiskLevel) : null;
    if (
      !UUID_RE.test(sourceAbnormalId) ||
      !ISO_DATE_RE.test(businessDate) ||
      !type ||
      !VALID_ABNORMAL_TYPES.has(type) ||
      !riskLevel ||
      !VALID_ABNORMAL_RISKS.has(riskLevel)
    ) {
      continue;
    }

    const rawSessionId = typeof r.sourceSessionId === 'string' ? r.sourceSessionId.trim() : '';
    const sourceSessionId = UUID_RE.test(rawSessionId) ? rawSessionId : null;
    const rawStatus =
      typeof r.status === 'string' ? (r.status.trim() as ChainSyncAbnormalStatus) : 'PENDING';
    const status: ChainSyncAbnormalStatus = VALID_ABNORMAL_STATUSES.has(rawStatus)
      ? rawStatus
      : 'PENDING';

    abnormalOperations.push({
      sourceAbnormalId,
      sourceSessionId,
      businessDate,
      type,
      riskLevel,
      status,
      tableName: strOrNull(r.tableName),
      operatorName: strOrNull(r.operatorName) ?? 'Staff',
      operatorRole: strOrNull(r.operatorRole) ?? 'staff',
      amountImpact: Math.round(num(r.amountImpact) * 100) / 100,
      reason: strOrNull(r.reason) ?? '',
      reasonDetail: strOrNull(r.reasonDetail),
      beforeData: recordOrEmpty(r.beforeData),
      afterData: recordOrEmpty(r.afterData),
      ownerNote: strOrNull(r.ownerNote),
      confirmedAt: isoOrNull(r.confirmedAt),
      occurredAt: isoOrNow(r.occurredAt, nowIso),
    });
  }

  return {
    ok: true,
    payload: { dailyStats, dishConsumption, tableSessions, abnormalOperations },
  };
}
