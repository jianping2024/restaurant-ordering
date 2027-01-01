import {
  abnormalConfirmedDefinition,
  abnormalIgnoredDefinition,
  abnormalNoteAddedDefinition,
} from '@/lib/audit/builders/abnormal-owner-action';
import { discountAppliedDefinition } from '@/lib/audit/builders/discount-applied';
import { itemDeletedDefinition } from '@/lib/audit/builders/item-deleted';
import { itemQtyDecrementedDefinition } from '@/lib/audit/builders/item-qty-decremented';
import { itemVoidedDefinition } from '@/lib/audit/builders/item-voided';
import {
  buffetCalendarDefinition,
  buffetFridayPolicyDefinition,
  buffetPriceRuleDefinition,
} from '@/lib/audit/builders/buffet-settings';
import {
  checkoutRequestedDefinition,
  guestCountChangedDefinition,
  kitchenPrepDefinition,
  kitchenPrepReprintDefinition,
  kitchenServeDefinition,
  orderAppendedDefinition,
  paymentConfirmedDefinition,
  sessionOpenedDefinition,
  tableClosedDefinition,
  tableMergedDefinition,
  tablePartyDefinition,
  tableTransferredDefinition,
} from '@/lib/audit/builders/staff-operations';
import { unpaidTableClosedDefinition } from '@/lib/audit/builders/unpaid-table-closed';
import type { AuditEventDefinition } from '@/lib/audit/types';
import { AUDIT_EVENT, type AuditEventKey } from '@/lib/audit/types';

/** Logged inside the customer SQL functions, in the same transaction as the change. */
type SqlLoggedEvent =
  | typeof AUDIT_EVENT.CUSTOMER_UPDATED
  | typeof AUDIT_EVENT.CUSTOMER_ANONYMIZED
  | typeof AUDIT_EVENT.GUEST_INFO_CLEARED
  | typeof AUDIT_EVENT.GUEST_INFO_BULK_CLEARED;
type BuilderEvent = Exclude<AuditEventKey, SqlLoggedEvent>;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const REGISTRY: Record<BuilderEvent, AuditEventDefinition<any>> = {
  [AUDIT_EVENT.UNPAID_TABLE_CLOSED]: unpaidTableClosedDefinition,
  [AUDIT_EVENT.ITEM_DELETED]: itemDeletedDefinition,
  [AUDIT_EVENT.ITEM_VOIDED]: itemVoidedDefinition,
  [AUDIT_EVENT.ITEM_QTY_DECREMENTED]: itemQtyDecrementedDefinition,
  [AUDIT_EVENT.DISCOUNT_APPLIED]: discountAppliedDefinition,
  [AUDIT_EVENT.ABNORMAL_CONFIRMED]: abnormalConfirmedDefinition,
  [AUDIT_EVENT.ABNORMAL_IGNORED]: abnormalIgnoredDefinition,
  [AUDIT_EVENT.ABNORMAL_NOTE_ADDED]: abnormalNoteAddedDefinition,
  [AUDIT_EVENT.SESSION_OPENED]: sessionOpenedDefinition,
  [AUDIT_EVENT.GUEST_COUNT_CHANGED]: guestCountChangedDefinition,
  [AUDIT_EVENT.TABLE_CLOSED]: tableClosedDefinition,
  [AUDIT_EVENT.TABLE_TRANSFERRED]: tableTransferredDefinition,
  [AUDIT_EVENT.TABLE_MERGED]: tableMergedDefinition,
  [AUDIT_EVENT.TABLE_PARTY]: tablePartyDefinition,
  [AUDIT_EVENT.CHECKOUT_REQUESTED]: checkoutRequestedDefinition,
  [AUDIT_EVENT.PAYMENT_CONFIRMED]: paymentConfirmedDefinition,
  [AUDIT_EVENT.ORDER_APPENDED]: orderAppendedDefinition,
  [AUDIT_EVENT.KITCHEN_PREP]: kitchenPrepDefinition,
  [AUDIT_EVENT.KITCHEN_PREP_REPRINT]: kitchenPrepReprintDefinition,
  [AUDIT_EVENT.KITCHEN_SERVE]: kitchenServeDefinition,
  [AUDIT_EVENT.BUFFET_PRICE_RULE]: buffetPriceRuleDefinition,
  [AUDIT_EVENT.BUFFET_CALENDAR]: buffetCalendarDefinition,
  [AUDIT_EVENT.BUFFET_FRIDAY_POLICY]: buffetFridayPolicyDefinition,
};

export function getAuditEventDefinition(key: AuditEventKey): AuditEventDefinition<unknown> | null {
  return REGISTRY[key as BuilderEvent] ?? null;
}
