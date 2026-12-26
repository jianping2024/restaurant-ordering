/**
 * Sole wire contract for On-Prem Store -> Central chain sync.
 * The unit is one complete business day (restaurant timezone, by table opening time).
 * Central replaces the whole day or rejects it; nothing is dropped or defaulted on the way.
 */

export type ChainSyncOrderingChannel = 'dine_in' | 'takeaway';
export type ChainSyncTender = 'MULTIBANCO' | 'CASH';
export type ChainSyncPaymentMethod = ChainSyncTender | 'MIXED';
export type ChainSyncAbnormalType =
  | 'DISCOUNT_APPLIED'
  | 'ITEM_DELETED'
  | 'UNPAID_TABLE_CLOSED'
  | 'GUEST_COUNT_REDUCED';
export type ChainSyncAbnormalRiskLevel = 'LOW' | 'MEDIUM' | 'HIGH';
export type ChainSyncAbnormalStatus = 'PENDING' | 'CONFIRMED' | 'IGNORED';

export interface ChainSyncDailyStat {
  revenue: number;
  dineInRevenue: number;
  takeawayRevenue: number;
  adultCount: number;
  childCount: number;
  customerCount: number;
  qualifyingSessionCount: number;
}

export interface ChainSyncDish {
  menuItemId: string;
  itemCode: string | null;
  namePt: string;
  nameEn: string | null;
  nameZh: string | null;
  consumedQuantity: number;
  amount: number;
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
  method: ChainSyncTender;
  amount: number;
}

export interface ChainSyncTableSession {
  sourceSessionId: string;
  displayName: string;
  orderingChannel: ChainSyncOrderingChannel;
  openedAt: string;
  closedAt: string;
  adultCount: number;
  childCount: number;
  payableAmount: number;
  discountAmount: number;
  /** null = the store recorded no tender for this bill. */
  paymentMethod: ChainSyncPaymentMethod | null;
  paymentBreakdown: ChainSyncPaymentPart[];
  operatorName: string | null;
  items: ChainSyncTableSessionLine[];
}

export interface ChainSyncAbnormalOperation {
  sourceAbnormalId: string;
  sourceSessionId: string | null;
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
  occurredAt: string;
}

export interface ChainSyncDay {
  businessDate: string;
  /** Store clock just before the day was read. */
  sourceAt: string;
  /** null = no business activity that day. */
  stat: ChainSyncDailyStat | null;
  dishes: ChainSyncDish[];
  tableSessions: ChainSyncTableSession[];
  abnormalOperations: ChainSyncAbnormalOperation[];
  /** What the store counted; central recounts after writing. */
  control: { sessionCount: number; dishQuantity: number };
}

/** `upToDate`: the store has nothing further to send after this request. */
export interface ChainSyncRequest {
  day: ChainSyncDay | null;
  upToDate: boolean;
}

/** What central already holds; the store sends days that are missing or older than its own changes. */
export interface ChainSyncState {
  restaurantId: string;
  days: { businessDate: string; sourceAt: string }[];
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Check = (value: unknown) => boolean;

const isNumber: Check = (v) => typeof v === 'number' && Number.isFinite(v);
const isCount: Check = (v) => Number.isInteger(v) && (v as number) >= 0;
const isText: Check = (v) => typeof v === 'string' && v.trim().length > 0;
const isUuid: Check = (v) => typeof v === 'string' && UUID_RE.test(v);
const isInstant: Check = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const isRecord: Check = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isDate: Check = (v) => typeof v === 'string' && ISO_DATE_RE.test(v) && isInstant(v);
const isString: Check = (v) => typeof v === 'string';
const orNull =
  (check: Check): Check =>
  (v) =>
    v === null || check(v);
const oneOf =
  (...values: string[]): Check =>
  (v) =>
    values.includes(v as string);
const shape =
  (fields: Record<string, Check>): Check =>
  (v) =>
    isRecord(v) &&
    Object.entries(fields).every(([key, check]) => check((v as Record<string, unknown>)[key]));
const listOf =
  (check: Check): Check =>
  (v) =>
    Array.isArray(v) && v.every(check);

const isDay = shape({
  businessDate: isDate,
  sourceAt: isInstant,
  stat: orNull(
    shape({
      revenue: isNumber,
      dineInRevenue: isNumber,
      takeawayRevenue: isNumber,
      adultCount: isCount,
      childCount: isCount,
      customerCount: isCount,
      qualifyingSessionCount: isCount,
    }),
  ),
  dishes: listOf(
    shape({
      menuItemId: isText,
      itemCode: orNull(isString),
      namePt: isText,
      nameEn: orNull(isString),
      nameZh: orNull(isString),
      consumedQuantity: isNumber,
      amount: isNumber,
    }),
  ),
  tableSessions: listOf(
    shape({
      sourceSessionId: isUuid,
      displayName: isText,
      orderingChannel: oneOf('dine_in', 'takeaway'),
      openedAt: isInstant,
      closedAt: isInstant,
      adultCount: isCount,
      childCount: isCount,
      payableAmount: isNumber,
      discountAmount: isNumber,
      paymentMethod: orNull(oneOf('MULTIBANCO', 'CASH', 'MIXED')),
      paymentBreakdown: listOf(shape({ method: oneOf('MULTIBANCO', 'CASH'), amount: isNumber })),
      operatorName: orNull(isString),
      items: listOf(
        shape({
          namePt: isString,
          nameEn: orNull(isString),
          nameZh: orNull(isString),
          qty: isNumber,
          unitPrice: isNumber,
          amount: isNumber,
        }),
      ),
    }),
  ),
  abnormalOperations: listOf(
    shape({
      sourceAbnormalId: isUuid,
      sourceSessionId: orNull(isUuid),
      type: oneOf('DISCOUNT_APPLIED', 'ITEM_DELETED', 'UNPAID_TABLE_CLOSED', 'GUEST_COUNT_REDUCED'),
      riskLevel: oneOf('LOW', 'MEDIUM', 'HIGH'),
      status: oneOf('PENDING', 'CONFIRMED', 'IGNORED'),
      tableName: orNull(isString),
      operatorName: isString,
      operatorRole: isString,
      amountImpact: isNumber,
      reason: isString,
      reasonDetail: orNull(isString),
      beforeData: isRecord,
      afterData: isRecord,
      ownerNote: orNull(isString),
      confirmedAt: orNull(isInstant),
      occurredAt: isInstant,
    }),
  ),
  control: shape({ sessionCount: isCount, dishQuantity: isNumber }),
});

const isRequest = shape({ day: orNull(isDay), upToDate: (v) => typeof v === 'boolean' });

/** null = malformed; a day with one bad row is rejected as a whole. */
export function parseChainSyncRequest(raw: unknown): ChainSyncRequest | null {
  return isRequest(raw) ? (raw as ChainSyncRequest) : null;
}
