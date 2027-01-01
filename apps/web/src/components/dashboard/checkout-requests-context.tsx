'use client';

import { createContext, useContext } from 'react';
import type { BillSplit } from '@/types';
import type { ConfirmPaymentClientOutcome } from '@/lib/checkout-confirm-payment-outcome';
import type { SessionCollectedPayment } from '@/lib/checkout-session-payments';

export type CheckoutRequestsLoadStatus = 'loading' | 'ready' | 'failed';

export type CheckoutRequestsContextValue = {
  status: CheckoutRequestsLoadStatus;
  requests: BillSplit[];
  pendingCount: number;
  reload: () => Promise<void>;
  updateRequests: (updater: (prev: BillSplit[]) => BillSplit[]) => void;
  upsertRequestFromSubmit: (row: BillSplit) => void;
  getCollectedForSession: (sessionId: string | null | undefined) => SessionCollectedPayment[];
  applyConfirmPaymentOutcome: (params: {
    billSplitId: string;
    sessionId: string | null | undefined;
    outcome: ConfirmPaymentClientOutcome;
    /** True when the caller already wrote an allPaid print ask to `checkout-print-ask-store`. */
    holdRowForPrintAsk?: boolean;
    /** Re-insert if Realtime already dropped the paid row before this client update. */
    heldRow?: BillSplit;
  }) => void;
};

export const CheckoutRequestsContext = createContext<CheckoutRequestsContextValue | null>(null);

export function useCheckoutRequests(): CheckoutRequestsContextValue {
  const ctx = useContext(CheckoutRequestsContext);
  if (!ctx) {
    throw new Error('useCheckoutRequests must be used within CheckoutRequestsProvider');
  }
  return ctx;
}
