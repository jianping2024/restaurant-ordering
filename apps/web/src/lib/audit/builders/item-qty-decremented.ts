import { riskLevelForVoidedItem } from '@/lib/abnormal-operations/owner-query';
import { auditMoney } from '@/lib/audit/money';
import type { AuditEventDefinition } from '@/lib/audit/types';
import { AUDIT_EVENT } from '@/lib/audit/types';
import type { OrderItemStatus } from '@/types';

export type ItemQtyDecrementedAuditContext = {
  orderId: string;
  sessionId: string | null;
  tableId: string | null;
  tableName: string | null;
  itemIndex: number;
  itemId: string;
  itemName: string;
  itemStatusBefore: OrderItemStatus;
  qtyBefore: number;
  qtyAfter: number;
  unitAmount: number;
  /** True when decrementing a charged menu dish (writes abnormal_operations as ITEM_DELETED). */
  isChargedDish?: boolean;
};

function createsAbnormalForDecrement(context: ItemQtyDecrementedAuditContext): boolean {
  return Boolean(context.isChargedDish && auditMoney(context.unitAmount) > 0);
}

export const itemQtyDecrementedDefinition: AuditEventDefinition<ItemQtyDecrementedAuditContext> = {
  actionType: AUDIT_EVENT.ITEM_QTY_DECREMENTED,
  entityType: 'order',
  createsAbnormal: createsAbnormalForDecrement,
  build(context) {
    const unitAmount = auditMoney(context.unitAmount);
    const abnormal = createsAbnormalForDecrement(context);
    return {
      entityId: context.orderId,
      orderId: context.orderId,
      sessionId: context.sessionId,
      tableId: context.tableId,
      tableName: context.tableName,
      amountImpact: unitAmount,
      ...(abnormal
        ? {
            abnormalType: 'ITEM_DELETED' as const,
            riskLevel: riskLevelForVoidedItem(context.itemStatusBefore),
          }
        : {}),
      beforeData: {
        itemIndex: context.itemIndex,
        itemId: context.itemId,
        itemName: context.itemName,
        itemStatus: context.itemStatusBefore,
        qty: context.qtyBefore,
        unitAmount,
      },
      afterData: {
        tableName: context.tableName,
        itemName: context.itemName,
        qty: context.qtyAfter,
        qtyRemoved: 1,
        unitAmount,
      },
    };
  },
};
