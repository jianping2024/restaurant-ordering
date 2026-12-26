import type { ChainSyncPaymentPart, ChainSyncTableSession } from '@mesa/shared';
import type { AnalyticsItemOrder } from '@/lib/analytics/analytics.repository';
import { sessionGuestCounts } from '@/lib/analytics/qualifying';
import { auditMoney } from '@/lib/audit/money';
import { billableLineAmount, buildBillableSessionItems } from '@/lib/billable-session-lines';
import type { SessionCollectedPayment } from '@/lib/checkout-session-payments';
import type { Order } from '@/types';

/** Recorded tenders only; amounts without a tender are left out rather than guessed. */
export function summarizeTenders(
  payments: readonly SessionCollectedPayment[],
): Pick<ChainSyncTableSession, 'paymentMethod' | 'paymentBreakdown'> {
  const totals = { MULTIBANCO: 0, CASH: 0 };
  for (const payment of payments) {
    if (payment.payment_method === 'CASH' || payment.payment_method === 'MULTIBANCO') {
      totals[payment.payment_method] += payment.amount;
    } else {
      for (const line of payment.payment_lines ?? []) totals[line.method] += Number(line.amount);
    }
  }
  const paymentBreakdown: ChainSyncPaymentPart[] = (['MULTIBANCO', 'CASH'] as const)
    .map((method) => ({ method, amount: auditMoney(totals[method]) }))
    .filter((part) => part.amount > 0);
  return {
    paymentMethod: paymentBreakdown.length > 1 ? 'MIXED' : (paymentBreakdown[0]?.method ?? null),
    paymentBreakdown,
  };
}

export function buildChainTableSession(input: {
  session: { id: string; opened_at: string; closed_at: string; ordering_channel?: string | null };
  displayName: string;
  operatorName: string | null;
  /** Revenue the store's own analytics counts for this bill (0 when closed unpaid). */
  revenue: number;
  closedUnpaid: boolean;
  itemOrders: AnalyticsItemOrder[];
  payments: readonly SessionCollectedPayment[];
}): ChainSyncTableSession {
  const items = buildBillableSessionItems(input.itemOrders as unknown as Order[]).map((row) => ({
    namePt: row.item.name_pt || row.item.name || row.item.id,
    nameEn: row.item.name_en ?? null,
    nameZh: row.item.name_zh ?? null,
    qty: Number(row.item.qty) || 0,
    unitPrice: Number(row.item.price) || 0,
    amount: auditMoney(billableLineAmount(row)),
  }));
  const itemsTotal = items.reduce((sum, item) => sum + item.amount, 0);
  const guests = sessionGuestCounts(input.itemOrders);
  return {
    sourceSessionId: input.session.id,
    displayName: input.displayName,
    orderingChannel: input.session.ordering_channel === 'takeaway' ? 'takeaway' : 'dine_in',
    openedAt: input.session.opened_at,
    closedAt: input.session.closed_at,
    adultCount: guests.adults,
    childCount: guests.children,
    payableAmount: input.revenue,
    discountAmount: input.closedUnpaid ? 0 : auditMoney(Math.max(0, itemsTotal - input.revenue)),
    ...summarizeTenders(input.payments),
    operatorName: input.operatorName,
    items,
  };
}
