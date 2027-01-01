'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { getMessages } from '@/lib/i18n/messages';
import { checkoutSplitModeUiLabels } from '@/lib/i18n/guest-split-mode-messages';
import type { BillSplit } from '@/types';
import { playStaffAlertChime, unlockStaffAlertSound } from '@/lib/staff-alert-sound';
import {
  loadCheckoutSoundEnabled,
  saveCheckoutSoundEnabled,
} from '@/lib/receipt-printer-preference';
import { CheckoutRequestDetailHost } from '@/components/dashboard/checkout/CheckoutRequestDetailHost';
import { CheckoutRequestListCard } from '@/components/dashboard/checkout/CheckoutRequestListCard';
import {
  buildCheckoutSettlementSummary,
  formatCheckoutBillCollectionProgressLabel,
  checkoutSplitModeLabel,
  hasCheckoutCollections,
} from '@/lib/checkout-settlement';
import { useCheckoutBillDiscount } from '@/lib/checkout-discount/use-checkout-bill-discount';
import { useCheckoutRequests } from '@/components/dashboard/CheckoutRequestsProvider';
import { usePendingCheckoutPrintAsk } from '@/lib/checkout-print-ask-store';
import { DashboardQuickNavLink } from '@/components/dashboard/DashboardQuickNavLink';
import { SoundAlertToggle } from '@/components/ui/SoundAlertToggle';
import { Spinner } from '@/components/ui/Spinner';
import { Button } from '@/components/ui/Button';
import type { CapabilitiesPayload } from '@/lib/permissions/can';
import { fromCapabilitiesPayload } from '@/lib/permissions/can';
import {
  DASHBOARD_NAV_ITEMS,
} from '@/lib/dashboard-feature-registry';
import { waiterBoardHref } from '@/lib/staff-routes';
import { can } from '@/lib/permissions/can';
import {
  checkoutQueueFocusKey,
  hasCheckoutQueueFocus,
  resolveFocusedRequestId,
  type CheckoutQueueFocus,
} from '@/lib/checkout-queue-focus';

type CheckoutSelection =
  | { mode: 'follow_focus' }
  | { mode: 'picked'; requestId: string }
  | { mode: 'list' };

interface Props {
  restaurantId: string;
  restaurantSlug: string;
  capabilities: CapabilitiesPayload;
  billSyncToFiscal?: boolean;
  /** Store on signed bills: no unsigned bill or receipt can be printed. */
  consultaViaFiscal?: boolean;
  /** Store has the membership program: coupons at checkout. */
  customerProgram: boolean;
  /** URL intent: auto-open this checkout request after queue is fresh. */
  initialFocus?: CheckoutQueueFocus;
}

export function CheckoutRequestsManager({
  restaurantId,
  restaurantSlug,
  capabilities: capabilitiesPayload,
  billSyncToFiscal = false,
  consultaViaFiscal = false,
  customerProgram,
  initialFocus,
}: Props) {
  const capabilities = fromCapabilitiesPayload(capabilitiesPayload);
  const { status, requests, reload, getCollectedForSession } = useCheckoutRequests();
  const printAsk = usePendingCheckoutPrintAsk(restaurantId);
  const billDiscount = useCheckoutBillDiscount();
  const { lang } = useLanguage();
  const t = getMessages(lang).checkout;
  const navT = getMessages(lang).nav;
  const showWaiterBoardLink = can(capabilities, 'dashboard.waiter_board.view');
  const waiterBoardNav = DASHBOARD_NAV_ITEMS.waiterBoard;
  const router = useRouter();
  const waiterBoardPath = waiterBoardHref(restaurantSlug, { embeddedInDashboard: true });
  const [selection, setSelection] = useState<CheckoutSelection>({ mode: 'follow_focus' });
  const [soundEnabled, setSoundEnabled] = useState(true);
  const prevRequestCountRef = useRef<number | null>(null);
  /** True after this mount has seen a non-empty queue — cold empty stay; after work → board. */
  const sawNonEmptyQueueRef = useRef(false);
  const reloadedFocusKeyRef = useRef('');

  const focusKey = checkoutQueueFocusKey(initialFocus);

  useEffect(() => {
    setSoundEnabled(loadCheckoutSoundEnabled());
  }, []);

  useEffect(() => {
    setSelection({ mode: 'follow_focus' });
  }, [focusKey]);

  useEffect(() => {
    if (!focusKey || reloadedFocusKeyRef.current === focusKey) return;
    if (status === 'loading') {
      // Initial provider fetch is already in flight; reuse it instead of issuing a duplicate pull.
      reloadedFocusKeyRef.current = focusKey;
      return;
    }
    reloadedFocusKeyRef.current = focusKey;
    void reload();
  }, [focusKey, reload, status]);

  const autoFocusedRequestId = useMemo(
    () => resolveFocusedRequestId(requests, initialFocus),
    [initialFocus, requests],
  );

  const selectedRequestId = useMemo(() => {
    if (selection.mode === 'picked') return selection.requestId;
    if (selection.mode === 'list') return null;
    return autoFocusedRequestId;
  }, [autoFocusedRequestId, selection]);

  // Sole queue observer: chime on grow (baseline is first `ready` count so entering
  // `/checkout` with pending requests never falsely chimes); after work completes and
  // the queue is empty with print ask closed, return to the floor board.
  useEffect(() => {
    if (status !== 'ready') return;
    const prev = prevRequestCountRef.current;
    prevRequestCountRef.current = requests.length;
    if (requests.length > 0) {
      sawNonEmptyQueueRef.current = true;
    }
    if (prev === null) return;
    if (soundEnabled && requests.length > prev) {
      playStaffAlertChime();
    }
    if (
      showWaiterBoardLink &&
      !printAsk &&
      sawNonEmptyQueueRef.current &&
      requests.length === 0
    ) {
      sawNonEmptyQueueRef.current = false;
      router.replace(waiterBoardPath);
    }
  }, [printAsk, requests.length, router, showWaiterBoardLink, soundEnabled, status, waiterBoardPath]);

  useEffect(() => {
    if (!selectedRequestId) return;
    if (printAsk?.billSplitId === selectedRequestId) return;
    if (!requests.some((row) => row.id === selectedRequestId)) {
      setSelection({ mode: 'follow_focus' });
    }
  }, [requests, selectedRequestId, printAsk?.billSplitId]);

  const pendingLabel = t.pendingBadge.replace('{n}', String(requests.length));
  const selectedRequest = selectedRequestId
    ? requests.find((row) => row.id === selectedRequestId)
    : undefined;
  const awaitingFocusResolve =
    hasCheckoutQueueFocus(initialFocus) && selection.mode === 'follow_focus' && !selectedRequest;

  const splitModeLabels = useMemo(
    () => checkoutSplitModeUiLabels(lang, t.splitModeWhole),
    [lang, t.splitModeWhole],
  );

  const getRequestCheckoutMeta = useCallback(
    (request: BillSplit) => {
      const collected = getCollectedForSession(request.session_id);
      const discountRate = billDiscount.getDisplayRate(request.id, request.discount_rate ?? 0);
      const summary = buildCheckoutSettlementSummary(request, discountRate, collected);
      const billCollectionProgressLabel = formatCheckoutBillCollectionProgressLabel(
        summary,
        t.billCollectionProgress,
      );
      return {
        collected,
        summary,
        splitModeLabel: checkoutSplitModeLabel(request.split_mode, splitModeLabels),
        billCollectionProgressLabel,
        partialPaid: hasCheckoutCollections(request, collected),
      };
    },
    [billDiscount, getCollectedForSession, splitModeLabels, t],
  );

  const selectRequest = useCallback((requestId: string) => {
    setSelection({ mode: 'picked', requestId });
  }, []);

  const showList = useCallback(() => {
    setSelection({ mode: 'list' });
  }, []);

  return (
    <div className="mb-8">
      <header className={`mb-6 ${selectedRequestId ? 'hidden lg:block' : ''}`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <p className="text-brand-text-muted text-sm flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="inline-flex items-center gap-1.5">
              <span
                className="h-2 w-2 rounded-full bg-emerald-500 shrink-0"
                aria-hidden
              />
              {t.liveConnected}
            </span>
            <span aria-hidden>·</span>
            <span className="font-medium text-brand-text">{pendingLabel}</span>
          </p>
          <div className="flex flex-wrap items-center justify-end gap-3">
            {showWaiterBoardLink ? (
              <DashboardQuickNavLink
                href={waiterBoardPath}
                icon={waiterBoardNav.icon}
                label={navT.viewWaiter}
              />
            ) : null}
            <SoundAlertToggle
              checked={soundEnabled}
              onChange={(next) => {
                setSoundEnabled(next);
                saveCheckoutSoundEnabled(next);
                unlockStaffAlertSound();
              }}
              label={t.soundLabel}
              onTest={() => {
                unlockStaffAlertSound();
                playStaffAlertChime();
              }}
            />
          </div>
        </div>
      </header>

      {status === 'loading' ? (
        <div className="bg-brand-card border border-brand-border rounded-2xl px-6 py-16 flex items-center justify-center">
          <Spinner className="h-6 w-6" />
        </div>
      ) : status === 'failed' ? (
        <div className="bg-brand-card border border-red-400/40 rounded-2xl px-6 py-16 text-center">
          <p className="text-red-600 text-sm font-medium">
            {lang === 'zh'
              ? '加载失败，请重试'
              : lang === 'en'
                ? 'Failed to load, please retry'
                : 'Falha ao carregar, tente novamente'}
          </p>
          <Button className="mt-4" variant="outline" size="sm" onClick={() => void reload()}>
            {lang === 'zh' ? '重试' : lang === 'en' ? 'Retry' : 'Tentar novamente'}
          </Button>
        </div>
      ) : requests.length === 0 ? (
        <div className="bg-brand-card border border-brand-border rounded-2xl px-6 py-16 text-center">
          <p className="text-5xl mb-4" aria-hidden>
            🧾
          </p>
          <h2 className="font-heading text-xl text-brand-text">{t.emptyTitle}</h2>
          <p className="text-brand-text-muted text-sm mt-2">{t.empty}</p>
          <p className="text-brand-text-muted text-[13px] mt-4 max-w-md mx-auto leading-relaxed">
            {t.emptyHint}
          </p>
        </div>
      ) : (
        <div className="lg:grid lg:grid-cols-[minmax(260px,320px)_minmax(0,1fr)] lg:gap-4 lg:items-start">
          <div className={`space-y-2 ${selectedRequestId ? 'hidden lg:block' : ''}`}>
            {requests.map((request) => {
              const meta = getRequestCheckoutMeta(request);
              return (
                <CheckoutRequestListCard
                  key={request.id}
                  request={request}
                  selected={request.id === selectedRequestId}
                  summary={meta.summary}
                  splitModeLabel={meta.splitModeLabel}
                  billCollectionProgressLabel={meta.billCollectionProgressLabel}
                  partialPaid={meta.partialPaid}
                  lang={lang}
                  t={t}
                  onSelect={() => selectRequest(request.id)}
                />
              );
            })}
          </div>

          <div className={selectedRequestId ? '' : 'hidden lg:block'}>
            {selectedRequest ? (
              <CheckoutRequestDetailHost
                key={selectedRequest.id}
                request={selectedRequest}
                restaurantId={restaurantId}
                restaurantSlug={restaurantSlug}
                capabilities={capabilities}
                billSyncToFiscal={billSyncToFiscal}
                consultaViaFiscal={consultaViaFiscal}
                customerProgram={customerProgram}
                showBackButton={!!selectedRequestId}
                onBack={showList}
              />
            ) : awaitingFocusResolve ? (
              <div className="flex bg-brand-card border border-brand-border rounded-xl px-6 py-16 text-center items-center justify-center min-h-[240px]">
                <p className="text-brand-text-muted text-sm">{t.selectTableHint}</p>
              </div>
            ) : (
              <div className="hidden lg:flex bg-brand-card border border-brand-border rounded-xl px-6 py-16 text-center items-center justify-center min-h-[240px]">
                <p className="text-brand-text-muted text-sm">{t.selectTableHint}</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
