'use client';

import { getCouponMessages } from '@/lib/i18n/coupon-messages';
import { useMemo, type ReactNode } from 'react';
import { CheckoutTableItemsSection } from '@/components/dashboard/checkout/CheckoutTableItemsSection';
import { OrderHistoryPaymentDetails } from '@/components/dashboard/OrderHistoryPaymentDetails';
import { OrderHistoryPersonLedgerSection } from '@/components/dashboard/OrderHistoryPersonLedgerSection';
import { OrderHistorySettlementDetails } from '@/components/dashboard/OrderHistorySettlementDetails';
import { buildOrderHistoryBillDetailView } from '@/lib/order-history/build-bill-detail-view';
import type { OrderHistoryDetailSection } from '@/lib/order-history/build-detail-presentation';
import {
  ORDER_HISTORY_FORCED_CALLOUT_CLASS,
  ORDER_HISTORY_FORCED_CALLOUT_DETAIL_CLASS,
  ORDER_HISTORY_FORCED_CALLOUT_TITLE_CLASS,
} from '@/lib/order-history/build-lifecycle-presentation';
import { formatForcedUnpaidCloseAnnotation } from '@/lib/order-history/resolve-close-annotation-label';
import type { SessionCollectedPayment } from '@/lib/checkout-session-payments';
import type { OrderHistoryInvoiceTicket } from '@/lib/order-history/invoice-tickets';
import type { OrderHistoryEntry } from '@/lib/order-history/types';
import type { UILanguage } from '@/lib/i18n';
import { getMessages } from '@/lib/i18n/messages';

type PrintHandlers = {
  showSplitReceiptActions: boolean;
  onPrintReceipt: (payment: SessionCollectedPayment) => void;
  onPrintInvoice?: (ticket: OrderHistoryInvoiceTicket) => void;
  printInvoiceBusy?: boolean;
  isPrintReceiptBusy: (payment: SessionCollectedPayment) => boolean;
  printReceiptCooldownSeconds: (payment: SessionCollectedPayment) => number;
  isPrintReceiptOnCooldown: (payment: SessionCollectedPayment) => boolean;
};

type Props = {
  entry: OrderHistoryEntry;
  itemCodeByMenuId: Record<string, string>;
  lang: UILanguage;
  printHandlers?: PrintHandlers;
  canCorrectLoyalty?: boolean;
};

export function OrderHistoryBillDetailPanel({
  entry,
  itemCodeByMenuId,
  lang,
  printHandlers,
  canCorrectLoyalty = false,
}: Props) {
  const checkoutT = getMessages(lang).checkout;
  const orderHistoryT = getMessages(lang).orderHistory;

  const detail = useMemo(
    () => buildOrderHistoryBillDetailView(entry, itemCodeByMenuId, lang),
    [entry, itemCodeByMenuId, lang],
  );

  const forcedClose = formatForcedUnpaidCloseAnnotation(lang, entry.closeAnnotation);

  const personShareLabels = {
    expand: checkoutT.personShareItemsExpand,
    collapse: checkoutT.personShareItemsCollapse,
    empty: checkoutT.personShareItemsEmpty,
  };

  const tableItemsSection = (
    <CheckoutTableItemsSection
      key={entry.sessionId}
      lines={detail.tableLines}
      total={detail.tableLinesTotal}
      defaultOpen={detail.tableItemsDefaultOpen}
      labels={{
        orderItemsCount: checkoutT.orderItemsCount,
        orderItemsEmpty: checkoutT.orderItemsEmpty,
        orderItemsTotal: checkoutT.orderItemsTotal,
      }}
    />
  );

  const sectionNodes: Record<OrderHistoryDetailSection, ReactNode> = {
    settlement:
      detail.settlement != null ? (
        <div className="space-y-3">
          <OrderHistorySettlementDetails
            variant={detail.settlement.variant}
            summary={detail.settlement.summary}
            checkoutT={checkoutT}
            couponLabel={getCouponMessages(lang).billCoupon}
            orderHistoryT={orderHistoryT}
          />
          <OrderHistoryPaymentDetails
            payments={entry.settlement.collectedPayments}
            lang={lang}
            checkoutT={checkoutT}
            canCorrectLoyalty={canCorrectLoyalty}
          />
        </div>
      ) : null,
    table_items: tableItemsSection,
    person_ledger: (
      <OrderHistoryPersonLedgerSection
        ledger={detail.personLedger}
        lang={lang}
        checkoutT={checkoutT}
        orderHistoryT={orderHistoryT}
        canExpandPersonDishes={detail.canExpandPersonDishes}
        shareLabels={personShareLabels}
        printHandlers={printHandlers}
      />
    ),
  };

  return (
    <div className="space-y-4">
      {forcedClose ? (
        <div className={ORDER_HISTORY_FORCED_CALLOUT_CLASS}>
          <p className={ORDER_HISTORY_FORCED_CALLOUT_TITLE_CLASS}>{forcedClose.summary}</p>
          {forcedClose.detail ? (
            <p className={ORDER_HISTORY_FORCED_CALLOUT_DETAIL_CLASS}>{forcedClose.detail}</p>
          ) : null}
        </div>
      ) : null}

      {detail.sectionOrder.map((section) => {
        const node = sectionNodes[section];
        return node ? <div key={section}>{node}</div> : null;
      })}
    </div>
  );
}
