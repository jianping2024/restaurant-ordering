'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  CheckoutRequestsContext,
  type CheckoutRequestsLoadStatus,
} from '@/components/dashboard/checkout-requests-context';
import { useDashboardQueueBadges } from '@/components/dashboard/DashboardQueueBadgesProvider';
import {
  applyConfirmPaymentToRequests,
  appendCollectedPaymentToSessionMap,
  mergeCollectedLedgersBySession,
  type ConfirmPaymentClientOutcome,
} from '@/lib/checkout-confirm-payment-outcome';
import { mergeBillSplitsFromRefresh } from '@/lib/checkout-request-state';
import { upsertCheckoutRequestInQueue } from '@/lib/checkout-request-submit';
import { type SessionCollectedPayment } from '@/lib/checkout-session-payments';
import { groupCollectedPaymentsBySession } from '@/lib/checkout-settlement';
import { requestCheckoutRequestsQueue } from '@/lib/request-checkout-requests-queue';
import {
  readPendingCheckoutPrintAsk,
  usePendingCheckoutPrintAsk,
} from '@/lib/checkout-print-ask-store';
import type { BillSplit } from '@/types';

export { useCheckoutRequests } from '@/components/dashboard/checkout-requests-context';
export type {
  CheckoutRequestsContextValue,
  CheckoutRequestsLoadStatus,
} from '@/components/dashboard/checkout-requests-context';

type Props = {
  restaurantId: string;
  restaurantSlug: string;
  enabled: boolean;
  initialRequests?: BillSplit[];
  children: ReactNode;
};

/**
 * Route-scoped checkout detail provider mounted only under `/dashboard/r/[slug]/checkout`.
 * Nav badge, `bill_splits` Realtime, and post-payment print ask live at the store layout level.
 */
export function CheckoutRequestsProvider({
  restaurantId,
  restaurantSlug,
  enabled,
  initialRequests = [],
  children,
}: Props) {
  const { checkoutChangeSeq, refreshBadges } = useDashboardQueueBadges();
  const printAsk = usePendingCheckoutPrintAsk(restaurantId);
  const [status, setStatus] = useState<CheckoutRequestsLoadStatus>(enabled ? 'loading' : 'ready');
  const [requests, setRequests] = useState<BillSplit[]>(() =>
    enabled ? initialRequests : [],
  );
  const [collectedPaymentsBySession, setCollectedPaymentsBySession] = useState<
    Map<string, SessionCollectedPayment[]>
  >(() => new Map());

  const reloadSeqRef = useRef(0);
  const lastSeenChangeSeqRef = useRef(checkoutChangeSeq);
  const prevPrintAskRef = useRef(printAsk);

  const reload = useCallback(async () => {
    if (!enabled) return;
    const seq = ++reloadSeqRef.current;
    try {
      const { requests: incoming, collectedPayments } =
        await requestCheckoutRequestsQueue(restaurantSlug);
      if (seq !== reloadSeqRef.current) return;
      setRequests((prev) => {
        const merged = mergeBillSplitsFromRefresh(prev, incoming);
        const ask = readPendingCheckoutPrintAsk(restaurantId);
        // Keep the paid row on screen until staff answers the print question.
        if (!ask) return merged;
        if (merged.some((row) => row.id === ask.billSplitId)) return merged;
        const held = prev.find((row) => row.id === ask.billSplitId);
        return held ? [...merged, held] : merged;
      });
      setCollectedPaymentsBySession((prev) =>
        mergeCollectedLedgersBySession(
          groupCollectedPaymentsBySession(collectedPayments),
          prev,
        ),
      );
      setStatus('ready');
    } catch {
      if (seq !== reloadSeqRef.current) return;
      setStatus((prev) => (prev === 'ready' ? prev : 'failed'));
    }
  }, [enabled, restaurantId, restaurantSlug]);

  useEffect(() => {
    void reload();
    return () => {
      reloadSeqRef.current += 1;
    };
  }, [reload]);

  useEffect(() => {
    if (checkoutChangeSeq === lastSeenChangeSeqRef.current) return;
    lastSeenChangeSeqRef.current = checkoutChangeSeq;
    void reload();
  }, [checkoutChangeSeq, reload]);

  // Remove the held allPaid row when the global print-ask host clears it.
  useEffect(() => {
    const prevAsk = prevPrintAskRef.current;
    prevPrintAskRef.current = printAsk;
    if (prevAsk && !printAsk && prevAsk.allPaid) {
      setRequests((prev) => prev.filter((row) => row.id !== prevAsk.billSplitId));
      void refreshBadges();
    }
  }, [printAsk, refreshBadges]);

  const updateRequests = useCallback((updater: (prev: BillSplit[]) => BillSplit[]) => {
    setRequests(updater);
  }, []);

  const upsertRequestFromSubmit = useCallback((row: BillSplit) => {
    setRequests((prev) => upsertCheckoutRequestInQueue(prev, row));
  }, []);

  useEffect(() => {
    if (!enabled) {
      setCollectedPaymentsBySession(new Map());
    }
  }, [enabled]);

  const getCollectedForSession = useCallback(
    (sessionId: string | null | undefined) => {
      if (!sessionId) return [];
      return collectedPaymentsBySession.get(sessionId) ?? [];
    },
    [collectedPaymentsBySession],
  );

  const applyConfirmPaymentOutcome = useCallback(
    (params: {
      billSplitId: string;
      sessionId: string | null | undefined;
      outcome: ConfirmPaymentClientOutcome;
      holdRowForPrintAsk?: boolean;
      heldRow?: BillSplit;
    }) => {
      const { billSplitId, sessionId, outcome } = params;
      // Keep the queue row until staff answers the print question after the last payment.
      const queueOutcome = params.holdRowForPrintAsk
        ? { ...outcome, all_paid: false }
        : outcome;
      setRequests((prev) => {
        let next = applyConfirmPaymentToRequests(prev, billSplitId, queueOutcome);
        if (
          params.holdRowForPrintAsk &&
          params.heldRow &&
          !next.some((row) => row.id === billSplitId)
        ) {
          next = [
            ...next,
            {
              ...params.heldRow,
              result: outcome.result,
            },
          ];
        }
        return next;
      });
      if (sessionId) {
        const toAppend =
          outcome.collections && outcome.collections.length > 0
            ? outcome.collections
            : outcome.collection
              ? [outcome.collection]
              : [];
        if (toAppend.length > 0) {
          setCollectedPaymentsBySession((prev) => {
            let next = prev;
            for (const item of toAppend) {
              next = appendCollectedPaymentToSessionMap(next, sessionId, item);
            }
            return next;
          });
        }
      }
      void refreshBadges();
    },
    [refreshBadges],
  );

  const value = useMemo(
    () => ({
      status,
      requests,
      pendingCount: requests.length,
      reload,
      updateRequests,
      upsertRequestFromSubmit,
      getCollectedForSession,
      applyConfirmPaymentOutcome,
    }),
    [
      status,
      requests,
      reload,
      updateRequests,
      upsertRequestFromSubmit,
      getCollectedForSession,
      applyConfirmPaymentOutcome,
    ],
  );

  return (
    <CheckoutRequestsContext.Provider value={value}>
      {children}
    </CheckoutRequestsContext.Provider>
  );
}
