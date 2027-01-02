import type { AbnormalOperationType, AbnormalRiskLevel } from '@/lib/abnormal-operations/types';

export const AUDIT_EVENT = {
  UNPAID_TABLE_CLOSED: 'UNPAID_TABLE_CLOSED',
  ITEM_DELETED: 'ITEM_DELETED',
  ITEM_VOIDED: 'ITEM_VOIDED',
  ITEM_QTY_DECREMENTED: 'ITEM_QTY_DECREMENTED',
  DISCOUNT_APPLIED: 'DISCOUNT_APPLIED',
  ABNORMAL_CONFIRMED: 'ABNORMAL_CONFIRMED',
  ABNORMAL_IGNORED: 'ABNORMAL_IGNORED',
  ABNORMAL_NOTE_ADDED: 'ABNORMAL_NOTE_ADDED',
  /** Staff operation log (dashboard list). */
  SESSION_OPENED: 'SESSION_OPENED',
  GUEST_COUNT_CHANGED: 'GUEST_COUNT_CHANGED',
  TABLE_CLOSED: 'TABLE_CLOSED',
  TABLE_TRANSFERRED: 'TABLE_TRANSFERRED',
  TABLE_MERGED: 'TABLE_MERGED',
  TABLE_PARTY: 'TABLE_PARTY',
  CHECKOUT_REQUESTED: 'CHECKOUT_REQUESTED',
  PAYMENT_CONFIRMED: 'PAYMENT_CONFIRMED',
  ORDER_APPENDED: 'ORDER_APPENDED',
  KITCHEN_PREP: 'KITCHEN_PREP',
  KITCHEN_PREP_REPRINT: 'KITCHEN_PREP_REPRINT',
  KITCHEN_SERVE: 'KITCHEN_SERVE',
  /** Dashboard buffet settings (price rules / calendar / Friday policy). */
  BUFFET_PRICE_RULE: 'BUFFET_PRICE_RULE',
  BUFFET_CALENDAR: 'BUFFET_CALENDAR',
  BUFFET_FRIDAY_POLICY: 'BUFFET_FRIDAY_POLICY',
  /** Customer program — rows are written by the SQL functions, in the same transaction. */
  CUSTOMER_UPDATED: 'CUSTOMER_UPDATED',
  CUSTOMER_ANONYMIZED: 'CUSTOMER_ANONYMIZED',
  CUSTOMER_PHONE_VERIFIED: 'CUSTOMER_PHONE_VERIFIED',
  CUSTOMER_PHONE_RELEASED: 'CUSTOMER_PHONE_RELEASED',
  CUSTOMER_EMAIL_CHANGED: 'CUSTOMER_EMAIL_CHANGED',
  CUSTOMER_DISABLED: 'CUSTOMER_DISABLED',
  CUSTOMER_ENABLED: 'CUSTOMER_ENABLED',
  COUPONS_ISSUED: 'COUPONS_ISSUED',
  COUPON_VOIDED: 'COUPON_VOIDED',
  COUPON_CAMPAIGN_SAVED: 'COUPON_CAMPAIGN_SAVED',
  COUPON_SETTINGS_SAVED: 'COUPON_SETTINGS_SAVED',
  LOYALTY_RULES_SAVED: 'LOYALTY_RULES_SAVED',
  LOYALTY_TIER_SAVED: 'LOYALTY_TIER_SAVED',
  LOYALTY_TIER_ENABLED: 'LOYALTY_TIER_ENABLED',
  LOYALTY_TIER_DISABLED: 'LOYALTY_TIER_DISABLED',
  LOYALTY_TIER_REDEEMED: 'LOYALTY_TIER_REDEEMED',
  LOYALTY_POINTS_ADJUSTED: 'LOYALTY_POINTS_ADJUSTED',
  LOYALTY_MEMBER_CORRECTED: 'LOYALTY_MEMBER_CORRECTED',
  GUEST_INFO_CLEARED: 'GUEST_INFO_CLEARED',
  GUEST_INFO_BULK_CLEARED: 'GUEST_INFO_BULK_CLEARED',
} as const;

/** Customer and coupon change log: kept forever — the nightly retention purge skips these. */
export const PERMANENT_ACTION_TYPES = [
  AUDIT_EVENT.CUSTOMER_UPDATED,
  AUDIT_EVENT.CUSTOMER_ANONYMIZED,
  AUDIT_EVENT.CUSTOMER_PHONE_VERIFIED,
  AUDIT_EVENT.CUSTOMER_PHONE_RELEASED,
  AUDIT_EVENT.CUSTOMER_EMAIL_CHANGED,
  AUDIT_EVENT.CUSTOMER_DISABLED,
  AUDIT_EVENT.CUSTOMER_ENABLED,
  AUDIT_EVENT.COUPONS_ISSUED,
  AUDIT_EVENT.COUPON_VOIDED,
  AUDIT_EVENT.COUPON_CAMPAIGN_SAVED,
  AUDIT_EVENT.COUPON_SETTINGS_SAVED,
  AUDIT_EVENT.LOYALTY_RULES_SAVED,
  AUDIT_EVENT.LOYALTY_TIER_SAVED,
  AUDIT_EVENT.LOYALTY_TIER_ENABLED,
  AUDIT_EVENT.LOYALTY_TIER_DISABLED,
  AUDIT_EVENT.LOYALTY_TIER_REDEEMED,
  AUDIT_EVENT.LOYALTY_POINTS_ADJUSTED,
  AUDIT_EVENT.LOYALTY_MEMBER_CORRECTED,
] as const;

/** Sole action_type set shown/filtered on 操作记录 (subset of AUDIT_EVENT). */
export const OPERATION_LOG_ACTION_TYPES = [
  AUDIT_EVENT.SESSION_OPENED,
  AUDIT_EVENT.GUEST_COUNT_CHANGED,
  AUDIT_EVENT.TABLE_CLOSED,
  AUDIT_EVENT.UNPAID_TABLE_CLOSED,
  AUDIT_EVENT.TABLE_TRANSFERRED,
  AUDIT_EVENT.TABLE_MERGED,
  AUDIT_EVENT.TABLE_PARTY,
  AUDIT_EVENT.CHECKOUT_REQUESTED,
  AUDIT_EVENT.PAYMENT_CONFIRMED,
  AUDIT_EVENT.ORDER_APPENDED,
  AUDIT_EVENT.ITEM_QTY_DECREMENTED,
  AUDIT_EVENT.KITCHEN_PREP,
  AUDIT_EVENT.KITCHEN_PREP_REPRINT,
  AUDIT_EVENT.KITCHEN_SERVE,
  AUDIT_EVENT.BUFFET_PRICE_RULE,
  AUDIT_EVENT.BUFFET_CALENDAR,
  AUDIT_EVENT.BUFFET_FRIDAY_POLICY,
  ...PERMANENT_ACTION_TYPES,
  AUDIT_EVENT.GUEST_INFO_CLEARED,
  AUDIT_EVENT.GUEST_INFO_BULK_CLEARED,
] as const;

export type OperationLogActionType = (typeof OPERATION_LOG_ACTION_TYPES)[number];

export function isOperationLogActionType(value: string): value is OperationLogActionType {
  return (OPERATION_LOG_ACTION_TYPES as readonly string[]).includes(value);
}

export type AuditEventKey = (typeof AUDIT_EVENT)[keyof typeof AUDIT_EVENT];

export type AuditEntityType =
  | 'table_session'
  | 'order'
  | 'bill_split'
  | 'abnormal_operation'
  | 'table_party'
  | 'buffet_price_rule'
  | 'buffet_calendar_override'
  | 'restaurant';

export type AuditActor =
  | { kind: 'owner'; userId: string; displayName: string }
  | { kind: 'frontdesk'; userId: string; displayName: string }
  | { kind: 'staff'; userId: string; displayName: string; role: string };

export type AuditBuiltPayload = {
  entityId: string;
  amountImpact: number;
  beforeData: Record<string, unknown>;
  afterData: Record<string, unknown>;
  orderId?: string | null;
  sessionId?: string | null;
  tableId?: string | null;
  tableName?: string | null;
  abnormalType?: AbnormalOperationType;
  riskLevel?: AbnormalRiskLevel;
};

export type AuditEventDefinition<TContext> = {
  actionType: AuditEventKey;
  entityType: AuditEntityType;
  createsAbnormal: boolean | ((context: TContext) => boolean);
  build: (context: TContext) => AuditBuiltPayload;
};

export type RecordAuditInput<TContext> = {
  restaurantId: string;
  actor: AuditActor;
  context: TContext;
  /** Required when createsAbnormal; optional for staff operation logs. */
  reason?: string | null;
  reasonDetail?: string | null;
  meta?: { ipAddress?: string | null; deviceInfo?: string | null };
};

export type RecordAuditResult = {
  operationLogId?: string;
  abnormalOperationId?: string;
  warnings: string[];
};
