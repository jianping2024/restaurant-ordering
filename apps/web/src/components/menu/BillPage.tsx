'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { totalCouponAmount, type SessionCollectedPayment } from '@/lib/checkout-session-payments';
import {
  buildGuestSplitDisplayRows,
  buildCustomerTableSettlementSummary,
  orderCustomerTableSplitRows,
} from '@/lib/customer-bill-split-display';
import { checkoutLinesFromOrders } from '@/lib/checkout-session-lines';
import { resolveGuestBillCollectionFooter } from '@/lib/checkout-settlement';
import { formatCheckoutDiscountLabel } from '@/lib/checkout-split-math';
import { formatChargeableShareHint } from '@/lib/format-chargeable-share-hint';
import { getMessages } from '@/lib/i18n/messages';
import type { StaffAssistedFlow } from '@/lib/staff-routes';
import { isPartyMemberCountAllowedForCheckout } from '@/lib/table-party-groups';
import type { IndividualTicketInfo } from '@/lib/individual-checkout';
import { splitPartyKey, splitResultTicketKey } from '@/lib/split-party-id';
import { IndividualCheckoutNotice } from '@/components/menu/IndividualCheckoutNotice';
import { useGuestClientId } from '@/lib/table-order-round/use-guest-client-id';
import { CustomerOrderingHeader } from '@/components/menu/CustomerOrderingHeader';
import { useCustomerBillReadModel } from '@/lib/use-customer-bill-read-model';
import { customerTableSessionRealtimeEnabled } from '@/lib/customer-table-session-realtime-enabled';
import { CustomerTableSessionRealtimeLazy } from '@/components/menu/CustomerTableSessionRealtimeLazy';
import { guestCalledTicket } from '@/lib/guest-claim';
import { useGuestClaim } from '@/lib/use-guest-claim';
import { useGuestCallCheckout } from '@/lib/use-guest-call-checkout';
import {
  DISH_FEEDBACK_REASON_KEYS,
  parseDishFeedbackReasons,
  type DishFeedbackReasonKey,
} from '@/lib/dish-feedback-reasons';
import { GuestBillBottomDock } from '@/components/menu/GuestBillBottomDock';
import { customerMenuShellRootClass } from '@/lib/customer-menu-chrome-layout';
import type {
  BillSplit,
  DishFeedbackVote,
  Order,
  SessionStatus,
  SplitPerson,
  SplitResult,
} from '@/types';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { staffAssistedReturnLabel } from '@/lib/i18n/staff-assisted-messages';
import { showToast } from '@/components/ui/Toast';
import {
  BillDetailsSection,
  type BillDetailsCollectionFooter,
} from '@/components/menu/BillDetailsSection';
import { GUEST_CLAIM_NAME_INPUT_ID, GuestClaimPanel } from '@/components/menu/GuestClaimPanel';
import { BillSplitPanel } from '@/components/menu/BillSplitPanel';
import { BillCheckoutSubmittedScreen } from '@/components/menu/BillCheckoutSubmittedScreen';
import { buildGuestReviewableItems } from '@/lib/guest-reviewable-items';
import { getGuestSplitGuidance } from '@/lib/i18n/guest-split-mode-messages';
import { type GuestBillSplitMode, resolveGuestBillSplitMode } from '@/lib/guest-bill-split-mode';
import { guestBillSurfaceShowsSubmitted } from '@/lib/guest-bill-surface-phase';
import { useGuestEvenSplit } from '@/lib/use-guest-even-split';
import type { SplitMode } from '@/types';
import { CouponChoiceList } from '@/components/coupons/CouponChoiceList';
import { MemberJoinCard } from '@/components/member/MemberJoinCard';
import { CHECKOUT_ERROR_COPY, type CheckoutErrorCode } from '@/lib/checkout-error-codes';
import { billCouponTotal } from '@/lib/coupons/bill-coupons';
import { useGuestCheckoutCoupons } from '@/lib/coupons/use-guest-checkout-coupons';
import { restaurantApiPath } from '@/lib/dashboard-store-routes';
import { getCouponMessages, type CouponMessages } from '@/lib/i18n/coupon-messages';

/** Sole UI binder for bill-card collection rows (money already from resolveGuestBillCollectionFooter). */
function billDetailsCollectionFooterProps(
  money: NonNullable<ReturnType<typeof resolveGuestBillCollectionFooter>>,
  checkoutT: ReturnType<typeof getMessages>['checkout'],
  couponT: CouponMessages,
): BillDetailsCollectionFooter {
  return {
    collected: money.collected,
    pending: money.pending,
    payable: money.payable,
    payableLabel: checkoutT.finalAmount,
    collectedLabel: checkoutT.settlementCollected,
    pendingLabel: checkoutT.settlementPending,
    discountLabel:
      money.discountRate > 0
        ? formatCheckoutDiscountLabel(
            checkoutT.settlementDiscount,
            money.discountRate,
            money.discountSaved,
          )
        : null,
    couponLabel:
      money.couponSaved > 0 ? `${couponT.billCoupon} −€${money.couponSaved.toFixed(2)}` : null,
  };
}

function BillCheckoutGateBanner({ message }: { message: string }) {
  return (
    <div
      role="status"
      className="flex gap-2.5 rounded-xl border border-amber-500 bg-amber-100 px-4 py-3 text-[14px] font-medium text-amber-950"
    >
      <span className="shrink-0 text-base leading-5" aria-hidden>
        ⚠️
      </span>
      <p className="leading-snug">{message}</p>
    </div>
  );
}

interface Props {
  restaurant: {
    id: string;
    name: string;
    slug: string;
    feature_flags?: Record<string, boolean> | null;
  };
  tableId: string;
  displayName: string;
  orders: Order[];
  sessionId: string | null;
  sessionStatus: SessionStatus;
  existingSplit: BillSplit | null;
  initialCollectedPayments?: SessionCollectedPayment[];
  /** Waiter opened the bill from the floor: read-only bill details, no claiming or calling. */
  staffAssisted?: StaffAssistedFlow | null;
  /** Store has the membership program: join card and coupons at checkout. */
  memberEntry?: boolean;
  initialFeedbackSubmitted?: boolean;
  initialFeedbackSkipped?: boolean;
  itemCodeByMenuId?: Record<string, string>;
  /** Catalog photo per menu item id — feedback card thumb (emoji fallback). */
  imageUrlByMenuId?: Record<string, string>;
  initialPartyMemberCount?: number;
  initialIndividualTickets?: IndividualTicketInfo[];
}

/** Customer phone: claim your own dishes and call checkout. Waiter view: details only. */
export function BillPage(props: Props) {
  return props.staffAssisted ? (
    <StaffBillDetailsView {...props} staffAssisted={props.staffAssisted} />
  ) : (
    <GuestBillPage {...props} />
  );
}

function StaffBillDetailsView({
  restaurant,
  tableId,
  displayName,
  orders: initialOrders,
  sessionId,
  sessionStatus,
  existingSplit,
  initialCollectedPayments = [],
  staffAssisted,
  itemCodeByMenuId = {},
  initialPartyMemberCount = 0,
}: Props & { staffAssisted: StaffAssistedFlow }) {
  const { lang } = useLanguage();
  const t = getMessages(lang).bill;
  const checkoutT = getMessages(lang).checkout;
  const couponT = getCouponMessages(lang);
  const { orders, total, existingSplit: liveSplit, collectedPayments } = useCustomerBillReadModel(
    {
      orders: initialOrders,
      partyMemberCount: initialPartyMemberCount,
      existingSplit,
      collectedPayments: initialCollectedPayments,
      sessionId,
      sessionStatus,
    },
    { slug: restaurant.slug, tableId, reconcileOnMount: false },
  );
  const detailLines = useMemo(
    () => checkoutLinesFromOrders(orders, lang, itemCodeByMenuId),
    [orders, lang, itemCodeByMenuId],
  );
  const collectionMoney = useMemo(
    () =>
      resolveGuestBillCollectionFooter({
        orders,
        billSplit: liveSplit,
        collectedPayments,
      }),
    [orders, liveSplit, collectedPayments],
  );
  return (
    <div className={`min-h-screen bg-brand-bg ${customerMenuShellRootClass} pb-24`}>
      <CustomerOrderingHeader
        restaurantName={restaurant.name}
        displayName={displayName}
        tableLabel={t.table}
        staffAssisted={staffAssisted}
        headingSize="bill"
        backLink={{
          href: staffAssisted.returnHref,
          label: staffAssistedReturnLabel(staffAssisted, lang),
        }}
      />
      <BillDetailsSection
        title={t.details}
        notInvoiceNotice={t.notInvoiceNotice}
        totalLabel={t.total}
        lines={detailLines}
        total={total}
        formatChargeableHint={(qty, unitPrice) => formatChargeableShareHint(lang, qty, unitPrice)}
        collectionFooter={
          collectionMoney ? billDetailsCollectionFooterProps(collectionMoney, checkoutT, couponT) : null
        }
      />
    </div>
  );
}

function GuestBillPage({
  restaurant,
  tableId,
  displayName,
  orders: initialOrders,
  sessionId,
  sessionStatus,
  existingSplit,
  initialCollectedPayments = [],
  memberEntry = false,
  initialFeedbackSubmitted = false,
  initialFeedbackSkipped = false,
  itemCodeByMenuId = {},
  imageUrlByMenuId = {},
  initialPartyMemberCount = 0,
  initialIndividualTickets = [],
}: Props) {
  const { lang } = useLanguage();
  const t = getMessages(lang).bill;
  const checkoutT = getMessages(lang).checkout;
  const couponT = getCouponMessages(lang);
  const backHref = `/${restaurant.slug}/menu?table_id=${encodeURIComponent(tableId)}`;
  const guestClientId = useGuestClientId(restaurant.id, tableId);

  const {
    orders,
    partyMemberCount,
    existingSplit: liveSplit,
    collectedPayments,
    sessionId: liveSessionId,
    orderingHeld,
    surfacePhase,
    orderLines,
    splitOrderLines,
    lineSpecs,
    total,
    refreshOrders,
    commitOrders,
    lastSyncedAt,
    setCallBillBusy,
    commitIndividualCalled,
    commitTablePlanCalled,
    refreshBill,
    ticketsReady,
    individualTickets,
  } = useCustomerBillReadModel(
    {
      orders: initialOrders,
      partyMemberCount: initialPartyMemberCount,
      existingSplit,
      collectedPayments: initialCollectedPayments,
      sessionId,
      sessionStatus,
      individualTickets: initialIndividualTickets,
    },
    { slug: restaurant.slug, tableId, guestClientId, enabled: true, reconcileOnMount: false },
  );

  // Own just-called ticket: its realtime signal must not pop a notice on this phone.
  const ownCalledKeysRef = useRef(new Set<string>());
  const getIgnoreTicketKeys = useCallback(() => {
    const keys = new Set(ownCalledKeysRef.current);
    for (const ticket of individualTickets) {
      if (ticket.mine) keys.add(ticket.ticket_key);
    }
    return keys;
  }, [individualTickets]);
  // The phone id is only known after mount: reload once so `mine` ticket states are right.
  useEffect(() => {
    if (!guestClientId) return;
    void refreshBill();
  }, [guestClientId, refreshBill]);

  const onTableSessionRealtimeRefresh = useCallback(() => {
    void refreshBill();
  }, [refreshBill]);

  const tableSessionRealtimeEnabled = customerTableSessionRealtimeEnabled({
    staffAssisted: null,
    sessionResolved: true,
    tableId,
  });

  const tableSessionRealtime = (
    <CustomerTableSessionRealtimeLazy
      tableId={tableId}
      enabled={tableSessionRealtimeEnabled}
      onRefresh={onTableSessionRealtimeRefresh}
    />
  );

  /**
   * Live session from bill sync — never keep SSR session id after table reopen.
   * Settled (closed) keeps null so we do not hang signals on a dead session id.
   */
  const activeSessionId =
    surfacePhase === 'settled' ? liveSessionId : (liveSessionId ?? sessionId);

  const [draftMode, setDraftMode] = useState<GuestBillSplitMode>('whole_table');
  const { mode: guestMode, locked: modeLocked } = resolveGuestBillSplitMode({
    draft: draftMode,
    existingSplit: liveSplit,
    collectedPaymentCount: collectedPayments.length,
  });

  const guestName = useCallback((n: number) => `${t.guest} ${n}`, [t.guest]);
  const evenSplit = useGuestEvenSplit({
    existingSplit: liveSplit,
    total,
    guestName,
    collectedPayments,
    lang,
    locked: modeLocked,
  });

  const claim = useGuestClaim({
    restaurantId: restaurant.id,
    sessionId: activeSessionId,
    lineSpecs,
    orderLines: splitOrderLines,
    existingSplit: liveSplit,
    tickets: individualTickets,
    lang,
    submitted: orderingHeld,
  });

  const [feedbackDraft, setFeedbackDraft] = useState<Record<string, { vote?: DishFeedbackVote; reasons: DishFeedbackReasonKey[] }>>({});
  const [feedbackSubmitting, setFeedbackSubmitting] = useState(false);
  const [feedbackSubmitted, setFeedbackSubmitted] = useState(initialFeedbackSubmitted);
  const [feedbackSkipped, setFeedbackSkipped] = useState(initialFeedbackSkipped);
  const [feedbackHydrating, setFeedbackHydrating] = useState(
    () =>
      !!existingSplit &&
      !!activeSessionId &&
      !initialFeedbackSubmitted &&
      !initialFeedbackSkipped,
  );
  const [callBillBusy, setCallBillBusyState] = useState(false);

  useEffect(() => {
    setCallBillBusy(callBillBusy);
  }, [callBillBusy, setCallBillBusy]);

  const detailLines = useMemo(
    () => checkoutLinesFromOrders(orders, lang, itemCodeByMenuId),
    [orders, lang, itemCodeByMenuId],
  );
  const collectionMoney = useMemo(
    () =>
      resolveGuestBillCollectionFooter({
        orders,
        billSplit: liveSplit,
        collectedPayments,
      }),
    [orders, liveSplit, collectedPayments],
  );

  const billSubmitted = guestBillSurfaceShowsSubmitted(surfacePhase);

  const canChooseCoupons = !billSubmitted && guestMode === 'whole_table' && !modeLocked;
  const checkoutCoupons = useGuestCheckoutCoupons({
    memberUrl: memberEntry ? restaurantApiPath(restaurant.slug, '/customer/member') : null,
    orders,
    canChoose: canChooseCoupons,
  });

  const { myTicket } = claim;
  const { isCallBillBusy, submitCall } = useGuestCallCheckout({
    restaurant,
    tableId,
    orders,
    partyMemberCount,
    lastSyncedAt,
    refreshOrders,
    commitOrders,
    guestClientId,
    mode: guestMode,
    getTicket: () => myTicket,
    getEvenPayload: () => evenSplit.buildPayload(),
    total,
    couponIds: checkoutCoupons.couponIds,
    onWholeTableRefused: (error) => {
      const slot = CHECKOUT_ERROR_COPY[error as CheckoutErrorCode];
      if (slot === 'couponUnusable') checkoutCoupons.reset();
      if (slot === 'checkoutAlreadyCalled') void refreshBill();
    },
    onByItemCalled: async () => {
      ownCalledKeysRef.current.add(splitPartyKey(claim.claim.partyId, claim.claim.name));
      await commitIndividualCalled();
    },
    onTablePlanCalled: async () => {
      await commitTablePlanCalled();
    },
    onBusyChange: setCallBillBusyState,
    showToast,
    messages: {
      billSyncFailed: t.billSyncFailed,
      billIncomplete: t.billIncomplete,
      splitPlanLocked: t.splitPlanLocked,
      actionFailed: t.actionFailed,
      guestCountRequired: t.guestCountRequired,
      partyMergeRequired: t.partyMergeRequired,
      individualNothingClaimed: t.individualNothingClaimed,
      individualClaimConflict: t.individualClaimConflict,
      individualUnitMismatch: t.individualUnitMismatch,
      individualNameTaken: t.individualNameTaken,
      individualCallRefused: t.individualCallRefused,
      splitUnassignedItems: t.splitUnassignedItems,
      splitIncompleteQty: t.splitIncompleteQty,
      splitAmountMismatch: t.splitAmountMismatch,
      couponUnusable: couponT.callUnusable,
      checkoutAlreadyCalled: couponT.alreadyCalled,
    },
  });

  const handleModeClick = (mode: SplitMode) => {
    if (modeLocked) return;
    if (mode === 'whole_table' || mode === 'even' || mode === 'by_item') {
      setDraftMode(mode);
    }
  };

  const individualNotice = (
    <IndividualCheckoutNotice
      sessionId={activeSessionId}
      enabled
      suppressModal={billSubmitted}
      onSignals={() => void refreshBill()}
      getIgnoreTicketKeys={getIgnoreTicketKeys}
    />
  );

  /**
   * Called / settled screen money: plan rows when present.
   * Empty rows (e.g. closed-table sync cleared the split while orders were frozen) →
   * null so the screen falls back to the frozen bill `total` — never `0 ?? total`.
   */
  const calledMine = useMemo(() => {
    if (!billSubmitted) return null;
    const results = (liveSplit?.result ?? []) as SplitResult[];
    if (guestMode !== 'by_item') {
      const selected = billCouponTotal(liveSplit?.coupons);
      const rows = buildGuestSplitDisplayRows(results, collectedPayments, total, selected);
      if (rows.length === 0) return null;
      return {
        couponSaved: selected || totalCouponAmount(collectedPayments),
        rows,
        total: Math.round(rows.reduce((sum, row) => sum + row.obligationAmount, 0) * 100) / 100,
        tableSummary: null,
        calledTicket: null,
      };
    }
    const mineKeys = new Set(
      individualTickets.filter((ticket) => ticket.mine).map((ticket) => ticket.ticket_key),
    );
    const calledAtByKey = new Map(
      individualTickets.map((ticket) => [ticket.ticket_key, ticket.called_at]),
    );
    const rows = orderCustomerTableSplitRows(
      buildGuestSplitDisplayRows(results, collectedPayments, total).map((row, index) => {
        const key = splitResultTicketKey(results[index]!);
        return { ...row, mine: mineKeys.has(key), ticketKey: key, calledAt: calledAtByKey.get(key) };
      }),
    );
    if (rows.length === 0) return null;
    const mineUnpaid = rows.find((row) => row.mine && row.settlementStatus !== 'settled');
    const calledTicket = mineUnpaid?.ticketKey
      ? guestCalledTicket({
          persons: (liveSplit?.persons ?? []) as SplitPerson[],
          ticketKey: mineUnpaid.ticketKey,
          lineSpecs,
          orderLines,
          imageUrlByMenuId,
          lang,
        })
      : null;
    return {
      rows,
      total,
      couponSaved: 0,
      tableSummary: buildCustomerTableSettlementSummary(rows, total),
      calledTicket,
    };
  }, [
    billSubmitted,
    guestMode,
    liveSplit?.result,
    liveSplit?.persons,
    liveSplit?.coupons,
    individualTickets,
    collectedPayments,
    total,
    lineSpecs,
    orderLines,
    imageUrlByMenuId,
    lang,
  ]);

  const claimLabels = useMemo(
    () => ({
      left: t.claimLeft,
      over: t.claimOver,
      unitMismatch: t.claimUnitMismatch,
      unitMismatchNoUnit: t.claimUnitMismatchNoUnit,
      buffetAdultQtyLabel: t.byItemGuestTypeAdult,
      buffetChildQtyLabel: t.byItemGuestTypeChild,
      buffetGuestCounts: t.buffetGuestCounts,
      nameLabel: t.claimNameLabel,
      namePlaceholder: t.claimNamePlaceholder,
      nameTaken: t.individualNameTaken,
      nameRequired: t.claimNameRequired,
      nameRequiredTag: t.claimNameRequiredTag,
      nameHint: t.claimNameHint,
      stepMineTitle: t.claimStepMineTitle,
      stepMineHint: t.claimStepMineHint,
      progressTitle: t.claimProgressTitle,
      tableTotal: t.claimTableTotal,
      moneyMine: t.claimMoneyMine,
      moneyOthers: t.claimMoneyOthers,
      moneyLeft: t.claimMoneyLeft,
      restAmount: t.claimRestAmount,
      restDone: t.claimRestDone,
      othersSection: t.claimOthersSection,
      othersCalled: t.claimOthersCalled,
      mineQty: t.claimMineQty,
      minusAria: t.claimMinusAria,
      pricePortion: t.claimPricePortion,
      priceAdult: t.claimPriceAdult,
      priceBuffet: t.claimPriceBuffet,
      cutHint: t.claimCutHint,
      paidLockedHint: t.claimPaidLocked,
      othersLockedHint: t.claimOthersLocked,
    }),
    [t],
  );

  /** Toast / call-gate copy when claim has an issue (incl. nothing claimed). */
  const claimIssueMessage =
    claim.issue === 'nothing_claimed'
      ? t.individualNothingClaimed
      : claim.issue === 'over_claim'
        ? t.claimOver
        : claim.issue === 'invalid_qty'
          ? t.byItemInvalidQty
          : claim.issue === 'unit_mismatch'
            ? t.individualUnitMismatch
            : null;
  /** Inline under the dish list — over-claim / invalid qty only (no “claim at least one” tip). */
  const claimIssueBanner =
    claim.issue === 'over_claim'
      ? t.claimOver
      : claim.issue === 'invalid_qty'
        ? t.byItemInvalidQty
        : claim.issue === 'unit_mismatch'
          ? t.individualUnitMismatch
          : null;

  const partyCheckoutAllowed = isPartyMemberCountAllowedForCheckout(partyMemberCount);
  const checkoutGateMessage = !partyCheckoutAllowed ? t.partyMergeRequired : null;

  const [nameAsked, setNameAsked] = useState(false);
  const claimNameMissing = nameAsked && !claim.claim.name.trim();

  /** The name is the next step: mark it and focus the field — the phone reveals it as on a tap. */
  const askForClaimName = () => {
    setNameAsked(true);
    document.getElementById(GUEST_CLAIM_NAME_INPUT_ID)?.focus();
  };

  const handleCallBill = () => {
    if (!partyCheckoutAllowed) {
      showToast(t.partyMergeRequired, 'error');
      return;
    }
    if (guestMode === 'by_item' && claim.issue) {
      if (claim.issue === 'name_required' || claim.issue === 'name_taken') {
        askForClaimName();
        return;
      }
      showToast(claimIssueMessage ?? t.actionFailed, 'error');
      return;
    }
    void submitCall();
  };

  /** By-item dock: one CTA whose label is the next step (claim → name → call) + the bill summary. */
  const claimBlocked =
    claim.issue === 'over_claim' || claim.issue === 'invalid_qty' || claim.issue === 'unit_mismatch';
  const claimCtaKind: 'claim_first' | 'name' | 'rename' | 'call' = claimBlocked
    ? 'call'
    : !claim.hasClaim
      ? 'claim_first'
      : claim.issue === 'name_required'
        ? 'name'
        : claim.issue === 'name_taken'
          ? 'rename'
          : 'call';
  const claimOwnerName = claim.claim.name.trim();
  const byItemDockSummary =
    guestMode === 'by_item'
      ? {
          title: claimOwnerName
            ? t.claimDockTitle.replace('{name}', claimOwnerName)
            : claim.hasClaim
              ? t.claimDockNoName
              : t.claimDockMine,
          warn: claim.hasClaim && !claimOwnerName,
          amountLabel: `€${claim.money.mine.toFixed(2)}`,
          sub: claim.hasClaim
            ? t.claimDockDishes.replace('{n}', String(Object.keys(claim.lineAmounts).length))
            : t.claimDockNothing,
        }
      : null;
  const byItemDockCta =
    guestMode === 'by_item'
      ? {
          label:
            claimCtaKind === 'claim_first'
              ? t.claimCtaClaimFirst
              : claimCtaKind === 'name'
                ? t.claimCtaFillName
                : claimCtaKind === 'rename'
                  ? t.claimCtaChangeName
                  : t.callBill,
          icon:
            claimCtaKind === 'claim_first'
              ? undefined
              : claimCtaKind === 'call'
                ? '🔔'
                : '✏️',
          busy: isCallBillBusy,
          disabled:
            orderLines.length === 0
            || !activeSessionId
            || isCallBillBusy
            || !partyCheckoutAllowed
            || claimCtaKind === 'claim_first'
            || (claimCtaKind === 'call' && claim.issue !== null),
          onClick: handleCallBill,
        }
      : null;

  const reviewableItems = useMemo(() => {
    const mineTicketKeys = new Set(
      individualTickets.filter((ticket) => ticket.mine).map((ticket) => ticket.ticket_key),
    );
    return buildGuestReviewableItems({
      splitMode: guestMode,
      orderLines,
      splitOrderLines,
      persons: (liveSplit?.persons ?? []) as SplitPerson[],
      mineTicketKeys,
      lang,
      imageUrlByMenuId,
      fallbackOrderId: orders[0]?.id ?? '',
    });
  }, [
    guestMode,
    orderLines,
    splitOrderLines,
    liveSplit?.persons,
    individualTickets,
    lang,
    imageUrlByMenuId,
    orders,
  ]);

  const feedbackReasonLabels: Record<DishFeedbackReasonKey, string> = {
    taste: t.reasonTaste,
    temp: t.reasonTemp,
    slow: t.reasonSlow,
    mismatch: t.reasonMismatch,
    other: t.reasonOther,
  };

  const selectedFeedbackCount = Object.values(feedbackDraft).filter((entry) => !!entry.vote).length;

  useEffect(() => {
    if (!billSubmitted || !activeSessionId || initialFeedbackSubmitted || initialFeedbackSkipped) {
      return;
    }
    setFeedbackHydrating(true);
    const syncFeedbackState = async () => {
      const res = await fetch(
        `/api/restaurants/${encodeURIComponent(restaurant.slug)}/customer/dish-feedback?table_id=${encodeURIComponent(tableId)}`,
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        submitted?: boolean;
        skipped?: boolean;
        votes?: Array<{ menu_item_id?: string; vote?: string; reasons?: unknown }>;
      };
      if (data.skipped) {
        setFeedbackSkipped(true);
        return;
      }
      const votes = Array.isArray(data.votes) ? data.votes : [];
      if (!votes.length && !data.submitted) return;
      const nextDraft: Record<string, { vote?: DishFeedbackVote; reasons: DishFeedbackReasonKey[] }> = {};
      for (const row of votes) {
        const menuItemId =
          typeof row.menu_item_id === 'string' ? row.menu_item_id.trim() : '';
        if (!menuItemId) continue;
        const vote = row.vote === 'up' || row.vote === 'down' ? row.vote : undefined;
        const reasons =
          vote === 'down' ? parseDishFeedbackReasons(row.reasons) : [];
        nextDraft[menuItemId] = { vote, reasons };
      }
      setFeedbackDraft(nextDraft);
      if (data.submitted || votes.length > 0) setFeedbackSubmitted(true);
    };
    void syncFeedbackState().finally(() => setFeedbackHydrating(false));
  }, [
    billSubmitted,
    activeSessionId,
    restaurant.slug,
    tableId,
    initialFeedbackSubmitted,
    initialFeedbackSkipped,
  ]);

  const setVote = (menuItemId: string, vote: DishFeedbackVote) => {
    setFeedbackDraft((prev) => ({
      ...prev,
      [menuItemId]: {
        vote,
        reasons: vote === 'down' ? (prev[menuItemId]?.reasons || []) : [],
      },
    }));
  };

  const toggleReason = (menuItemId: string, reason: DishFeedbackReasonKey) => {
    setFeedbackDraft((prev) => {
      const existing = prev[menuItemId] || {
        vote: 'down' as DishFeedbackVote,
        reasons: [] as DishFeedbackReasonKey[],
      };
      const reasons = existing.reasons.includes(reason)
        ? existing.reasons.filter((item) => item !== reason)
        : [...existing.reasons, reason];
      return {
        ...prev,
        [menuItemId]: {
          vote: 'down',
          reasons,
        },
      };
    });
  };

  const handleSkipFeedback = async () => {
    if (!activeSessionId || feedbackSkipped || feedbackSubmitting) return;
    setFeedbackSubmitting(true);
    try {
      const res = await fetch(
        `/api/restaurants/${encodeURIComponent(restaurant.slug)}/customer/dish-feedback`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ table_id: tableId, action: 'skip' }),
        },
      );
      if (!res.ok) {
        showToast(t.actionFailed);
        return;
      }
      setFeedbackSkipped(true);
    } finally {
      setFeedbackSubmitting(false);
    }
  };

  const handleSubmitFeedback = async () => {
    if (!activeSessionId || selectedFeedbackCount === 0) return;
    setFeedbackSubmitting(true);
    try {
      const payload = reviewableItems
        .map((item) => {
          const draft = feedbackDraft[item.menu_item_id];
          if (!draft?.vote) return null;
          return {
            menu_item_id: item.menu_item_id,
            order_id: item.order_id,
            vote: draft.vote,
            reasons: draft.vote === 'down' ? draft.reasons : [],
          };
        })
        .filter((row): row is NonNullable<typeof row> => !!row);

      if (payload.length === 0) return;

      const res = await fetch(
        `/api/restaurants/${encodeURIComponent(restaurant.slug)}/customer/dish-feedback`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            table_id: tableId,
            action: 'submit',
            items: payload,
            ...(guestClientId ? { guest_client_id: guestClientId } : {}),
          }),
        },
      );
      if (!res.ok) {
        showToast(t.actionFailed);
        return;
      }

      setFeedbackSubmitted(true);
      setFeedbackSkipped(false);
    } finally {
      setFeedbackSubmitting(false);
    }
  };

  // The editor renders only after a read that carried this phone's id, so it never flashes
  // for a phone whose own ticket is already called.
  if (!ticketsReady) {
    return (
      <>
        {tableSessionRealtime}
        <div className="min-h-screen bg-brand-bg" aria-busy="true" />
      </>
    );
  }

  const memberCard = memberEntry ? (
    <MemberJoinCard
      slug={restaurant.slug}
      source="bill"
      member={checkoutCoupons.member}
      dismissKey={sessionId ?? tableId}
    >
      {checkoutCoupons.limits && checkoutCoupons.choices.length > 0 ? (
        <div className="space-y-2" data-testid="guest-coupon-choice">
          <p className="text-sm text-brand-text-muted">{couponT.choose}</p>
          <CouponChoiceList
            choices={checkoutCoupons.choices}
            limits={checkoutCoupons.limits}
            disabled={isCallBillBusy}
            onToggle={checkoutCoupons.toggle}
          />
        </div>
      ) : surfacePhase === 'awaiting_payment' ? (
        <p className="text-sm text-brand-text-muted">
          {calledMine && calledMine.couponSaved > 0 ? couponT.askStaffToChange : couponT.askStaff}
        </p>
      ) : surfacePhase === 'editing' && !canChooseCoupons ? (
        <p className="text-sm text-brand-text-muted">{couponT.wholeTableOnly}</p>
      ) : null}
    </MemberJoinCard>
  ) : null;

  if (billSubmitted) {
    return (
      <>
      {tableSessionRealtime}
      {individualNotice}
      <BillCheckoutSubmittedScreen
        restaurantName={restaurant.name}
        displayName={displayName}
        tableLabel={t.table}
        lang={lang}
        copy={{
          checkoutSubmittedHint:
            surfacePhase !== 'settled'
              ? t.checkoutSubmittedHint
              : calledMine?.rows.some((row) => row.settlementStatus !== 'settled')
                ? t.checkoutClosedUnpaidHint
                : t.checkoutSettledHint,
          totalLabel: t.totalLabel,
          splitResult: t.splitResult,
          splitResultAmountNote: t.splitResultAmountNote,
          splitPaid: t.splitPaid,
          splitPartialPaid: t.splitPartialPaid,
          splitAmountBreakdown: t.splitAmountBreakdown,
          feedbackTitle: t.feedbackTitle,
          feedbackHint: t.feedbackHint,
          feedbackSkip: t.feedbackSkip,
          feedbackSubmit: t.feedbackSubmit,
          feedbackThanks: t.feedbackThanks,
          thumbsUp: t.thumbsUp,
          thumbsDown: t.thumbsDown,
          noFeedbackItems: t.noFeedbackItems,
        }}
        total={calledMine?.total ?? total}
        splitRows={calledMine?.rows ?? []}
        tableSummary={calledMine?.tableSummary ?? null}
        couponSummary={
          calledMine && calledMine.couponSaved > 0
            ? {
                originalLabel: couponT.billOriginal,
                original: total,
                couponLabel: couponT.billCoupon,
                saved: calledMine.couponSaved,
              }
            : null
        }
        memberCard={memberCard}
        calledTicket={calledMine?.calledTicket ?? null}
        calledTicketTitle={t.claimDockTitle}
        buffetGuestCounts={t.buffetGuestCounts}
        tableSummaryCopy={{
          collected: t.splitPaid,
          called: t.claimOthersCalled,
          unclaimed: t.claimMoneyLeft,
          mine: t.claimMoneyMine,
        }}
        heldHint={
          guestMode === 'by_item' && orderingHeld && surfacePhase === 'awaiting_payment'
            ? t.individualCalledHint
            : null
        }
        backHref={backHref}
        backLabel={t.backToMenu}
        showFeedback={!feedbackSkipped}
        reviewableItems={reviewableItems}
        feedbackDraft={feedbackDraft}
        feedbackReasonLabels={feedbackReasonLabels}
        feedbackReasonKeys={DISH_FEEDBACK_REASON_KEYS}
        feedbackHydrating={feedbackHydrating}
        feedbackSubmitted={feedbackSubmitted}
        feedbackSubmitting={feedbackSubmitting}
        selectedFeedbackCount={selectedFeedbackCount}
        onVote={setVote}
        onToggleReason={toggleReason}
        onSkipFeedback={() => void handleSkipFeedback()}
        onSubmitFeedback={() => void handleSubmitFeedback()}
      />
      </>
    );
  }

  // Clears the solid dock (call + back, + gate banner) and the bottom safe area.
  const pagePadClass = checkoutGateMessage
    ? 'pb-[calc(12rem+var(--mesa-customer-menu-bottom-safe))]'
    : 'pb-[calc(9.5rem+var(--mesa-customer-menu-bottom-safe))]';

  return (
    <>
    {tableSessionRealtime}
    {individualNotice}
    <div
      data-guest-bill-page=""
      className={`min-h-screen bg-brand-bg ${customerMenuShellRootClass} ${pagePadClass}`}
    >
      <CustomerOrderingHeader
        restaurantName={restaurant.name}
        displayName={displayName}
        tableLabel={t.table}
        staffAssisted={null}
        headingSize="bill"
      />

      <BillDetailsSection
        title={t.details}
        notInvoiceNotice={t.notInvoiceNotice}
        totalLabel={t.total}
        lines={detailLines}
        total={total}
        formatChargeableHint={(qty, unitPrice) =>
          formatChargeableShareHint(lang, qty, unitPrice)
        }
        collectionFooter={
          collectionMoney ? billDetailsCollectionFooterProps(collectionMoney, checkoutT, couponT) : null
        }
      />

      <BillSplitPanel
        lang={lang}
        copy={{
          splitMode: t.splitMode,
          splitPlanLocked: t.splitPlanLocked,
          people: t.people,
          splitResult: t.splitResult,
          splitPaid: t.splitPaid,
          splitPartialPaid: t.splitPartialPaid,
          splitAmountBreakdown: t.splitAmountBreakdown,
        }}
        splitGuidance={getGuestSplitGuidance(lang)}
        splitMode={guestMode}
        splitLocked={modeLocked}
        submitting={isCallBillBusy}
        personCount={evenSplit.personCount}
        splitPeople={evenSplit.splitPeople}
        results={guestMode === 'even' ? evenSplit.results : []}
        splitDisplayRows={guestMode === 'even' ? evenSplit.splitDisplayRows : []}
        lockedPersonNames={new Set()}
        lockedPartyIds={evenSplit.lockedEvenPartyIds}
        splitValidationMessage={null}
        guestName={guestName}
        editingSplitNameIndex={evenSplit.editingSplitNameIndex}
        editingSplitNameValue={evenSplit.editingSplitNameValue}
        onSplitModeClick={handleModeClick}
        onDecrementPersonCount={evenSplit.decrementPersonCount}
        onIncrementPersonCount={evenSplit.incrementPersonCount}
        onStartInlineRename={evenSplit.startInlineRename}
        onCommitInlineRename={evenSplit.commitInlineRename}
        onEditingSplitNameValueChange={evenSplit.setEditingSplitNameValue}
        onCancelInlineRename={evenSplit.cancelInlineRename}
        byItemContent={
          guestMode === 'by_item' ? (
            <GuestClaimPanel
              lang={lang}
              labels={claimLabels}
              claim={claim.claim}
              lineSpecs={lineSpecs}
              orderLines={splitOrderLines}
              others={claim.others}
              othersBlocks={claim.othersBlocks}
              overClaimedKeys={claim.overClaimedKeys}
              unitMismatchKeys={claim.unitMismatchKeys}
              nameTaken={claim.nameTaken}
              nameMissing={claimNameMissing}
              money={claim.money}
              lineAmounts={claim.lineAmounts}
              hasClaim={claim.hasClaim}
              disabled={isCallBillBusy}
              itemCodeByMenuId={itemCodeByMenuId}
              onNameChange={claim.setName}
              onRowChange={claim.updateRow}
              onClaimAll={claim.claimRest}
            />
          ) : null
        }
      />

      {guestMode === 'by_item' && claimIssueBanner ? (
        <p className="px-4 pb-2 text-[13px] text-brand-text-muted">{claimIssueBanner}</p>
      ) : null}

      {memberCard ? <div className="px-4 pb-4 pt-2">{memberCard}</div> : null}

      <GuestBillBottomDock
        backHref={backHref}
        backLabel={t.backToMenu}
        gateBanner={
          checkoutGateMessage ? <BillCheckoutGateBanner message={checkoutGateMessage} /> : null
        }
        summary={byItemDockSummary}
        callCheckout={byItemDockCta ?? {
          label: t.callBill,
          icon: '🔔',
          amountLabel: `€${(total - checkoutCoupons.savedEur).toFixed(2)}`,
          busy: isCallBillBusy,
          disabled:
            orderLines.length === 0
            || !activeSessionId
            || isCallBillBusy
            || !partyCheckoutAllowed,
          onClick: handleCallBill,
        }}
      />
    </div>
    </>
  );
}
