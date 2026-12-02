'use client';

import { dashboardStoreHref } from '@/lib/dashboard-store-routes';
import { useState } from 'react';
import type { Buffet } from '@/types';
import {
  WaiterBuffetPackagesEditor,
  isBuffetPackagesEditorReady,
} from '@/components/waiter/WaiterBuffetPackagesEditor';
import {
  formatBuffetPriceTemplate,
  type BuffetOpenPricePreview,
  type ResolvedBuffetPriceRow,
  type TableBuffetSelection,
} from '@/lib/buffet-order';
import type { UILanguage } from '@/lib/i18n';
import { CartQtyStepper } from '@/components/menu/CartQtyStepper';
import { CloseTableSessionAction } from '@/components/dashboard/CloseTableSessionAction';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { Button } from '@/components/ui/Button';
import { showToast } from '@/components/ui/Toast';
import { getMessages } from '@/lib/i18n/messages';
import { runWaiterTableCheckoutClose } from '@/lib/waiter-table-checkout-close';
import { requestEnsureStaffCheckoutEntry } from '@/lib/request-ensure-staff-checkout-entry';
import { messageForCheckoutRequestError } from '@/lib/checkout-request-error-message';
import { useRouter } from 'next/navigation';
import type { WaiterDetailSessionBusyKind } from '@/lib/use-waiter-detail-session-busy';
import {
  WaiterBillIcon,
  WaiterClocheIcon,
  WaiterMergeIcon,
  WaiterPlusIcon,
  WaiterPowerIcon,
  WaiterTableIcon,
  WaiterTransferIcon,
} from '@/components/waiter/waiter-table-detail-icons';
import { WaiterOrderQtyMinus } from '@/components/waiter/WaiterOrderQtyMinus';
import { chargeableShareOf } from '@/lib/billable-session-lines';
import type { WaiterOrderLine } from '@/components/waiter/waiter-table-card';
import type { WaiterOrderedItemsSessionAmount } from '@/lib/waiter-table-detail-display';
import type { WAITER_TEXT } from '@/components/waiter/waiter-messages';
import {
  buttonIcon,
  WaiterDetailCard,
  waiterDetailLayout,
  waiterFloorType,
  WaiterTablePrimaryButton,
  WaiterTableSecondaryButton,
} from '@/components/waiter/waiter-table-detail-ui';

type WaiterCopy = (typeof WAITER_TEXT)[keyof typeof WAITER_TEXT];

export function WaiterCheckoutPendingBanner({ message }: { message: string }) {
  return (
    <div
      role="status"
      className="rounded-xl border border-amber-500/45 bg-amber-500/12 px-3 py-2.5"
    >
      <p className="text-[13px] font-medium text-amber-950/95 dark:text-amber-100/95 leading-snug">
        {message}
      </p>
    </div>
  );
}

type BuffetPanelProps = {
  lang: UILanguage;
  buffetOptions: Buffet[];
  draft: TableBuffetSelection | null;
  onSelectBuffet: (buffetId: string) => void;
  onSetGuestCount: (which: 'adults' | 'children', value: number) => void;
  /** False while the open list is loading (no「没有可开的套餐」flash). */
  openableLoaded: boolean;
  /** Occupied table with a confirmed package: choice locked (headcount still editable). */
  packageLocked?: boolean;
  /** Optional notice above the locked package. */
  packageLockedHint?: string | null;
  resolvedByBuffetId: Record<string, ResolvedBuffetPriceRow | null>;
  buffetPriceLoading: boolean;
  /** Session-write mutex — freeze headcount while another write is in flight. */
  sessionBusy?: boolean;
  /** Takeaway: steppers locked (visible); no buffet charge. */
  headcountLocked?: boolean;
  lockedHint?: string | null;
  /**
   * Cold open only (`intent=open`). Occupied tables autosave headcount — no confirm row.
   * Takeaway cold open still uses confirm → open-takeaway.
   */
  confirmOpen: {
    label: string;
    submitting: boolean;
    onConfirm: () => void;
  } | null;
};

/** Floor buffet headcount: − / n / + only (no typed qty). */
export function BuffetGuestCounter({
  label,
  qty,
  onDecrement,
  onIncrement,
  layout = 'detail',
  disabled = false,
}: {
  label: string;
  qty: number;
  onDecrement: () => void;
  onIncrement: () => void;
  layout?: 'detail' | 'sheet';
  disabled?: boolean;
}) {
  const rowClass =
    layout === 'sheet'
      ? 'flex items-center justify-between gap-3'
      : 'flex items-center justify-start gap-3 xl:justify-center';

  return (
    <div className={rowClass}>
      <span className={waiterFloorType.guestLabel}>{label}</span>
      <CartQtyStepper
        qty={qty}
        onDecrement={onDecrement}
        onIncrement={onIncrement}
        disabled={disabled}
      />
    </div>
  );
}

export function BuffetPriceMeta({
  t,
  buffetPriceLoading,
  buffetPriceDisplay,
}: {
  t: WaiterCopy;
  buffetPriceLoading: boolean;
  buffetPriceDisplay: BuffetOpenPricePreview;
}) {
  if (buffetPriceLoading) {
    return <p className={waiterFloorType.priceLineLoading}>{t.buffetPriceLoading}</p>;
  }
  if (buffetPriceDisplay.ok) {
    const values = {
      adultPrice: buffetPriceDisplay.adultPrice,
      childPrice: buffetPriceDisplay.childPrice,
    };
    // Disabled side (rule toggle off) is never shown.
    return (
      <p className={waiterFloorType.priceLine}>
        {[
          buffetPriceDisplay.adultEnabled
            ? formatBuffetPriceTemplate(t.buffetPriceAdultRate, values)
            : null,
          buffetPriceDisplay.childEnabled
            ? formatBuffetPriceTemplate(t.buffetPriceChildRate, values)
            : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
    );
  }
  return <p className="mt-1 text-[15px] font-medium mesa-text-warning">{t.buffetNoRule}</p>;
}

export function WaiterTableBuffetPanel({
  lang,
  buffetOptions,
  draft,
  onSelectBuffet,
  onSetGuestCount,
  openableLoaded,
  packageLocked = false,
  packageLockedHint = null,
  resolvedByBuffetId,
  buffetPriceLoading,
  sessionBusy = false,
  headcountLocked = false,
  lockedHint = null,
  confirmOpen,
}: BuffetPanelProps) {
  const confirmDisabled =
    !confirmOpen
    || confirmOpen.submitting
    || sessionBusy
    || (
      !headcountLocked
      && !isBuffetPackagesEditorReady(draft, resolvedByBuffetId, buffetPriceLoading)
    );

  return (
    <WaiterDetailCard>
      <div className={waiterDetailLayout.cardBody}>
        <WaiterBuffetPackagesEditor
          lang={lang}
          buffetOptions={buffetOptions}
          draft={draft}
          onSelectBuffet={onSelectBuffet}
          onSetGuestCount={onSetGuestCount}
          openableLoaded={openableLoaded}
          packageLocked={packageLocked}
          packageLockedHint={packageLockedHint}
          resolvedByBuffetId={resolvedByBuffetId}
          priceLoading={buffetPriceLoading}
          layout="detail"
          disabled={sessionBusy || headcountLocked}
          lockedHint={lockedHint}
        />
        {confirmOpen ? (
          <div className={waiterDetailLayout.buffetDetailSummaryRow}>
            <div aria-hidden className="hidden sm:block" />
            <div className={waiterDetailLayout.buffetDetailSummaryActions}>
              <WaiterTablePrimaryButton
                onClick={confirmOpen.onConfirm}
                disabled={confirmDisabled}
                icon={<WaiterTableIcon className={buttonIcon.sm} />}
              >
                {confirmOpen.submitting ? '…' : confirmOpen.label}
              </WaiterTablePrimaryButton>
            </div>
          </div>
        ) : null}
      </div>
    </WaiterDetailCard>
  );
}

function ContinueOrderingControl({
  label,
  checkoutLocked,
  sessionBusy,
  onCheckoutLocked,
  onContinueOrdering,
}: {
  label: string;
  checkoutLocked: boolean;
  sessionBusy: boolean;
  onCheckoutLocked: () => void;
  onContinueOrdering: () => void;
}) {
  const icon = <WaiterPlusIcon className={buttonIcon.sm} />;

  if (checkoutLocked) {
    return (
      <WaiterTablePrimaryButton
        type="button"
        onClick={onCheckoutLocked}
        disabled={sessionBusy}
        icon={icon}
      >
        {label}
      </WaiterTablePrimaryButton>
    );
  }

  return (
    <WaiterTablePrimaryButton
      type="button"
      onClick={onContinueOrdering}
      disabled={sessionBusy}
      icon={icon}
    >
      {label}
    </WaiterTablePrimaryButton>
  );
}

function ToolbarCloseTableControl({
  restaurantSlug,
  tableId,
  isCheckoutPending,
  showForceClose,
  isDemo,
  sessionBusy,
  closeBusy,
  closeLabel,
  onDemoCloseClick,
  onTableClosed,
  onBeginForceCloseBusy,
  onEndSessionBusy,
}: {
  restaurantSlug: string;
  tableId: string;
  isCheckoutPending: boolean;
  showForceClose: boolean;
  isDemo: boolean;
  sessionBusy: boolean;
  closeBusy: boolean;
  closeLabel: string;
  onDemoCloseClick: () => void;
  onTableClosed: () => void;
  onBeginForceCloseBusy: () => boolean;
  onEndSessionBusy: () => void;
}) {
  if (!showForceClose) return null;

  const closeIcon = <WaiterPowerIcon className={buttonIcon.sm} />;

  if (isDemo) {
    return (
      <WaiterTablePrimaryButton
        type="button"
        variant="close"
        onClick={onDemoCloseClick}
        disabled={sessionBusy && !closeBusy}
        loading={closeBusy}
        aria-label={closeLabel}
        icon={closeIcon}
      >
        {closeLabel}
      </WaiterTablePrimaryButton>
    );
  }

  return (
    <CloseTableSessionAction
      restaurantSlug={restaurantSlug}
      tableId={tableId}
      isCheckoutPending={isCheckoutPending}
      showSuccessToast={false}
      onClosed={onTableClosed}
      variant="close"
      size="action"
      className={waiterDetailLayout.primaryAction}
      leadingIcon={closeIcon}
      disabled={sessionBusy && !closeBusy}
      onBeginSessionBusy={onBeginForceCloseBusy}
      onEndSessionBusy={onEndSessionBusy}
    />
  );
}

/** Floor「关台结账」when feature quick_table_close is on. */
function WaiterTableSettledCloseControl({
  lang,
  t,
  restaurantSlug,
  tableId,
  sessionId,
  label,
  printBillOnClose,
  checkoutLocked,
  sessionBusy,
  settledCloseBusy,
  onCheckoutLocked,
  onClosed,
  tryBeginSessionBusy,
  endSessionBusy,
}: {
  lang: UILanguage;
  restaurantSlug: string;
  t: WaiterCopy;
  tableId: string;
  sessionId: string | null;
  label: string;
  printBillOnClose: boolean;
  checkoutLocked: boolean;
  sessionBusy: boolean;
  settledCloseBusy: boolean;
  onCheckoutLocked: () => void;
  onClosed: () => void;
  tryBeginSessionBusy: (kind: WaiterDetailSessionBusyKind) => boolean;
  endSessionBusy: () => void;
}) {
  const messages = getMessages(lang);
  const orderHistory = messages.orderHistory;
  const [confirmOpen, setConfirmOpen] = useState(false);

  const icon = <WaiterBillIcon className={buttonIcon.sm} />;
  const confirmTitle = printBillOnClose
    ? t.checkoutCloseConfirmTitle
    : t.checkoutCloseConfirmTitleCashier;

  const handleClick = () => {
    if (sessionBusy) return;
    if (checkoutLocked) {
      onCheckoutLocked();
      return;
    }
    if (!sessionId) {
      showToast(t.checkoutCloseNoSession, 'error');
      return;
    }
    setConfirmOpen(true);
  };

  const handleConfirm = async () => {
    if (!sessionId) return;
    if (!tryBeginSessionBusy('settled_close')) return;
    let keepBusy = false;
    try {
      const outcome = await runWaiterTableCheckoutClose(restaurantSlug, {
        tableId,
        printBill: printBillOnClose,
      });
      if (!outcome.ok) {
        if (outcome.code === 'no_session') {
          showToast(t.checkoutCloseNoSession, 'error');
          return;
        }
        showToast(t.checkoutCloseFailed, 'error');
        return;
      }
      setConfirmOpen(false);
      showToast(orderHistory.closeTableSuccess, 'success');
      if (outcome.printFailed) {
        showToast(t.checkoutClosePrintFailed, 'error');
      }
      keepBusy = true;
      onClosed();
    } catch {
      showToast(t.checkoutCloseFailed, 'error');
    } finally {
      if (!keepBusy) endSessionBusy();
    }
  };

  return (
    <>
      <WaiterTableSecondaryButton
        type="button"
        onClick={handleClick}
        disabled={sessionBusy && !settledCloseBusy}
        loading={settledCloseBusy}
        aria-label={label}
        icon={icon}
      >
        {label}
      </WaiterTableSecondaryButton>
      <ConfirmModal
        open={confirmOpen}
        onClose={() => {
          if (settledCloseBusy) return;
          setConfirmOpen(false);
        }}
        title={confirmTitle}
        message=""
        confirmLabel={orderHistory.closeTableConfirmButton}
        cancelLabel={orderHistory.closeTableCancel}
        confirming={settledCloseBusy}
        onConfirm={handleConfirm}
      />
    </>
  );
}

/** Floor「呼叫结账」: ensure checkout entry → dashboard checkout. */
function WaiterTableCallCheckoutControl({
  lang,
  t,
  restaurantSlug,
  tableId,
  sessionId,
  checkoutLocked,
  sessionBusy,
  callCheckoutBusy,
  onCheckoutLocked,
  tryBeginSessionBusy,
  endSessionBusy,
}: {
  lang: UILanguage;
  t: WaiterCopy;
  restaurantSlug: string;
  tableId: string;
  sessionId: string | null;
  checkoutLocked: boolean;
  sessionBusy: boolean;
  callCheckoutBusy: boolean;
  onCheckoutLocked: () => void;
  tryBeginSessionBusy: (kind: WaiterDetailSessionBusyKind) => boolean;
  endSessionBusy: () => void;
}) {
  const router = useRouter();
  const messages = getMessages(lang);
  const checkout = messages.checkout;
  const bill = messages.bill;

  const handleClick = async () => {
    if (checkoutLocked) {
      onCheckoutLocked();
      return;
    }
    if (!sessionId) {
      showToast(t.callCheckoutNoSession, 'error');
      return;
    }
    if (!tryBeginSessionBusy('call_checkout')) return;
    let keepBusy = false;
    try {
      const outcome = await requestEnsureStaffCheckoutEntry({
        slug: restaurantSlug,
        tableId,
      });
      if (!outcome.ok) {
        showToast(
          messageForCheckoutRequestError(outcome.error, {
            guestCountRequired: checkout.callCheckoutGuestCountRequired,
            partyMergeRequired: checkout.callCheckoutPartyMergeRequired,
            emptySession: checkout.callCheckoutEmptySession,
            noActiveSession: checkout.callCheckoutNoActiveSession,
            tableNotAvailable: checkout.callCheckoutTableNotAvailable,
            invalidNif: bill.nifInvalid,
            splitPlanLocked: bill.splitPlanLocked,
            fallback: checkout.callCheckoutFailed,
          }),
          'error',
        );
        return;
      }
      keepBusy = true;
      router.push(
        dashboardStoreHref(
          restaurantSlug,
          `/checkout?table_id=${encodeURIComponent(tableId)}&request_id=${encodeURIComponent(outcome.bill_split_id)}`,
        ),
      );
    } catch {
      showToast(checkout.callCheckoutFailed, 'error');
    } finally {
      if (!keepBusy) endSessionBusy();
    }
  };

  return (
    <WaiterTableSecondaryButton
      type="button"
      onClick={() => void handleClick()}
      disabled={sessionBusy && !callCheckoutBusy}
      loading={callCheckoutBusy}
      aria-label={checkout.callCheckout}
      icon={<WaiterBillIcon className={buttonIcon.sm} />}
    >
      {callCheckoutBusy ? checkout.callCheckoutOperating : checkout.callCheckout}
    </WaiterTableSecondaryButton>
  );
}

type OccupiedToolbarProps = {
  t: WaiterCopy;
  lang: UILanguage;
  restaurantSlug: string;
  tableId: string;
  sessionId: string | null;
  onContinueOrdering: () => void;
  isCheckoutPending: boolean;
  /** Together-group member — transfer/merge disabled. */
  inTableParty: boolean;
  onCheckoutLocked: () => void;
  onTransfer: () => void;
  onMerge: () => void;
  showTransfer: boolean;
  showMerge: boolean;
  showCallCheckout: boolean;
  showCheckoutClose: boolean;
  /** When true, 关台结账 also enqueues checkout_bill (checkout.print_pre_bill). */
  printBillOnCheckoutClose: boolean;
  showForceClose: boolean;
  isDemo: boolean;
  sessionBusy: boolean;
  sessionBusyKind: WaiterDetailSessionBusyKind | null;
  tryBeginSessionBusy: (kind: WaiterDetailSessionBusyKind) => boolean;
  endSessionBusy: () => void;
  onDemoCloseClick: () => void;
  onTableClosed: () => void;
};

export function WaiterTableOccupiedToolbar({
  t,
  lang,
  restaurantSlug,
  tableId,
  sessionId,
  onContinueOrdering,
  isCheckoutPending,
  inTableParty,
  onCheckoutLocked,
  onTransfer,
  onMerge,
  showTransfer,
  showMerge,
  showCallCheckout,
  showCheckoutClose,
  printBillOnCheckoutClose,
  showForceClose,
  isDemo,
  sessionBusy,
  sessionBusyKind,
  tryBeginSessionBusy,
  endSessionBusy,
  onDemoCloseClick,
  onTableClosed,
}: OccupiedToolbarProps) {
  const transferMergeDisabled = isCheckoutPending || inTableParty || sessionBusy;
  const callCheckoutBusy = sessionBusyKind === 'call_checkout';
  const settledCloseBusy = sessionBusyKind === 'settled_close';
  const closeBusy =
    sessionBusyKind === 'force_close' || sessionBusyKind === 'demo_close';
  return (
    <WaiterDetailCard>
      <div className={waiterDetailLayout.cardBody}>
        <div className={waiterDetailLayout.occupiedToolbarRow}>
          <ContinueOrderingControl
            label={t.continueOrdering}
            checkoutLocked={isCheckoutPending}
            sessionBusy={sessionBusy}
            onCheckoutLocked={onCheckoutLocked}
            onContinueOrdering={onContinueOrdering}
          />
          {showTransfer ? (
            <WaiterTableSecondaryButton
              type="button"
              onClick={onTransfer}
              disabled={transferMergeDisabled}
              icon={<WaiterTransferIcon className={buttonIcon.sm} />}
            >
              {t.transfer}
            </WaiterTableSecondaryButton>
          ) : null}
          {showMerge ? (
            <WaiterTableSecondaryButton
              type="button"
              onClick={onMerge}
              disabled={transferMergeDisabled}
              icon={<WaiterMergeIcon className={buttonIcon.sm} />}
            >
              {t.merge}
            </WaiterTableSecondaryButton>
          ) : null}
          {showCheckoutClose ? (
            <WaiterTableSettledCloseControl
              lang={lang}
              t={t}
              restaurantSlug={restaurantSlug}
              tableId={tableId}
              sessionId={sessionId}
              label={t.goToBill}
              printBillOnClose={printBillOnCheckoutClose}
              checkoutLocked={isCheckoutPending}
              sessionBusy={sessionBusy}
              settledCloseBusy={settledCloseBusy}
              onCheckoutLocked={onCheckoutLocked}
              onClosed={onTableClosed}
              tryBeginSessionBusy={tryBeginSessionBusy}
              endSessionBusy={endSessionBusy}
            />
          ) : null}
          {showCallCheckout ? (
            <WaiterTableCallCheckoutControl
              lang={lang}
              t={t}
              restaurantSlug={restaurantSlug}
              tableId={tableId}
              sessionId={sessionId}
              checkoutLocked={isCheckoutPending}
              sessionBusy={sessionBusy}
              callCheckoutBusy={callCheckoutBusy}
              onCheckoutLocked={onCheckoutLocked}
              tryBeginSessionBusy={tryBeginSessionBusy}
              endSessionBusy={endSessionBusy}
            />
          ) : null}
          <ToolbarCloseTableControl
            restaurantSlug={restaurantSlug}
            tableId={tableId}
            isCheckoutPending={isCheckoutPending}
            showForceClose={showForceClose}
            isDemo={isDemo}
            sessionBusy={sessionBusy}
            closeBusy={closeBusy}
            closeLabel={t.closeTable}
            onDemoCloseClick={onDemoCloseClick}
            onTableClosed={onTableClosed}
            onBeginForceCloseBusy={() => tryBeginSessionBusy('force_close')}
            onEndSessionBusy={endSessionBusy}
          />
        </div>
      </div>
    </WaiterDetailCard>
  );
}

type OrderedItemsProps = {
  title: string;
  /**
   * Sole UI gate for sticky 饮食/合计, line unit €, and chargeable € hints —
   * same canViewTableDetailAmounts as board-card amountText.
   */
  showAmounts: boolean;
  /** Session amount lines for sticky chrome; null hides the amount block when showAmounts. */
  sessionAmount: WaiterOrderedItemsSessionAmount | null;
  /** Frontdesk manual pre_bill — presentational only; null hides the control. */
  preBillPrint: {
    label: string;
    busy: boolean;
    disabled?: boolean;
    onPrint: () => void;
  } | null;
  /** Active buffet package label(s) after the section title; null when none. */
  buffetTitle: string | null;
  lines: WaiterOrderLine[];
  /** Optional: format chargeable qty hint; null/omit hides the hint. */
  formatChargeableHint?: (qty: number, unitPrice: number) => string;
  isCheckoutPending: boolean;
  sessionBusy: boolean;
  decrementingKey: string | null;
  servingKey: string | null;
  orderLineKey: (orderId: string, itemIdx: number) => string;
  onDecrement: (orderId: string, itemIdx: number) => void;
  onServe: (orderId: string, itemIdx: number) => void;
  serveLabel: string;
};

export function WaiterTableOrderedItemsPanel({
  title,
  showAmounts,
  sessionAmount,
  preBillPrint,
  buffetTitle,
  lines,
  formatChargeableHint,
  isCheckoutPending,
  sessionBusy,
  decrementingKey,
  servingKey,
  orderLineKey,
  onDecrement,
  onServe,
  serveLabel,
}: OrderedItemsProps) {
  if (lines.length === 0 && !buffetTitle) return null;

  const lineActionsLocked = isCheckoutPending || sessionBusy;
  const amountChrome = showAmounts ? sessionAmount : null;

  return (
    <WaiterDetailCard>
      {amountChrome || preBillPrint ? (
        <div className={waiterDetailLayout.orderedItemsMoneyChrome}>
          {amountChrome?.mealsLine ? (
            <p className={waiterDetailLayout.orderedItemsMoneyLine}>{amountChrome.mealsLine}</p>
          ) : null}
          {amountChrome?.totalLine ? (
            <p className={waiterDetailLayout.orderedItemsMoneyLine}>{amountChrome.totalLine}</p>
          ) : null}
          {preBillPrint ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={waiterDetailLayout.orderedItemsPreBillAction}
              loading={preBillPrint.busy}
              disabled={preBillPrint.disabled || (sessionBusy && !preBillPrint.busy)}
              onClick={preBillPrint.onPrint}
            >
              {preBillPrint.label}
            </Button>
          ) : null}
        </div>
      ) : null}
      <div className={waiterDetailLayout.sectionBody}>
        <div className={waiterDetailLayout.orderedItemsTitleRow}>
          <WaiterClocheIcon className={`${buttonIcon.md} shrink-0 text-brand-gold`} />
          <h2 className={waiterDetailLayout.orderedItemsTitle}>{title}</h2>
          {buffetTitle ? (
            <p className={waiterDetailLayout.orderedItemsBuffetTitle}>
              <span className="text-brand-text-muted" aria-hidden="true">
                ·{' '}
              </span>
              {buffetTitle}
            </p>
          ) : null}
        </div>
        {lines.map((line) => {
          const share = chargeableShareOf({
            chargeableQty: line.chargeableQty ?? undefined,
            chargeableUnitPrice: line.chargeableUnitPrice ?? undefined,
          });
          const chargeableHint =
            showAmounts && formatChargeableHint && share
              ? formatChargeableHint(share.qty, share.unitPrice)
              : null;
          const serveKey =
            line.canServe && line.serveOrderId != null && line.serveItemIdx != null
              ? orderLineKey(line.serveOrderId, line.serveItemIdx)
              : null;
          const thisDecrementBusy =
            decrementingKey === orderLineKey(line.orderId, line.itemIdx);
          const thisServeBusy = serveKey != null && servingKey === serveKey;
          const showUnitPrice =
            showAmounts && line.unitPrice != null && Number.isFinite(line.unitPrice);
          const showMid =
            showUnitPrice ||
            Boolean(line.statusLabel) ||
            Boolean(line.quantityLabel) ||
            line.canDecrement ||
            line.canServe;

          return (
            <div key={line.catalogKey} className="min-w-0">
              <div className={waiterDetailLayout.orderedItemRow}>
                {line.itemCode ? (
                  <span className={waiterDetailLayout.orderedItemCode} title={line.itemCode}>
                    {line.itemCode}
                  </span>
                ) : (
                  <span className={waiterDetailLayout.orderedItemCode} aria-hidden="true" />
                )}
                <div className={waiterDetailLayout.orderedItemNameLeader}>
                  <p className={waiterDetailLayout.orderedItemLabel}>{line.label}</p>
                  {showMid ? (
                    <span className={waiterDetailLayout.orderedItemLeader} aria-hidden="true" />
                  ) : null}
                </div>
                {showMid ? (
                  <div className={waiterDetailLayout.orderedItemMid}>
                    {showUnitPrice ? (
                      <span className={waiterDetailLayout.orderedItemUnitPrice}>
                        €{line.unitPrice!.toFixed(2)}
                      </span>
                    ) : null}
                    {line.statusLabel ? (
                      <span className={waiterDetailLayout.orderedItemStatus}>
                        {line.statusLabel}
                      </span>
                    ) : null}
                    {line.quantityLabel ? (
                      <span className={waiterDetailLayout.orderedItemQty}>
                        {line.quantityLabel}
                      </span>
                    ) : null}
                    {line.canServe || line.canDecrement ? (
                      <div className={waiterDetailLayout.orderedItemActions}>
                        {line.canServe &&
                        line.serveOrderId != null &&
                        line.serveItemIdx != null ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={lineActionsLocked && !thisServeBusy}
                            loading={thisServeBusy}
                            onClick={() => onServe(line.serveOrderId!, line.serveItemIdx!)}
                          >
                            {serveLabel}
                          </Button>
                        ) : null}
                        {line.canDecrement ? (
                          <WaiterOrderQtyMinus
                            onDecrement={() => onDecrement(line.orderId, line.itemIdx)}
                            disabled={lineActionsLocked && !thisDecrementBusy}
                            busy={thisDecrementBusy}
                          />
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}
                <span className={waiterDetailLayout.orderedItemBalance} aria-hidden="true" />
              </div>
              {line.note ? (
                <p className={waiterDetailLayout.orderedItemNote}>{line.note}</p>
              ) : null}
              {chargeableHint ? (
                <p className={waiterDetailLayout.orderedItemChargeableHint}>{chargeableHint}</p>
              ) : null}
            </div>
          );
        })}
      </div>
    </WaiterDetailCard>
  );
}
