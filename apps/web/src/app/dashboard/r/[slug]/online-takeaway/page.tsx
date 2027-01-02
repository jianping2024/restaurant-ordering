'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { parseOptionalDecimal } from '@mesa/shared';
import { useDashboardQueueBadges } from '@/components/dashboard/DashboardQueueBadgesProvider';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import {
  CheckoutPaymentTenderFields,
  cashTenderDefaultRaw,
  checkoutPaymentTenderBlocked,
} from '@/components/dashboard/checkout/CheckoutPaymentTenderFields';
import { PrintFiscalInvoiceModal } from '@/components/dashboard/checkout/PrintFiscalInvoiceModal';
import {
  ClearExpiredGuestInfoButton,
  ClearGuestInfoButton,
} from '@/components/dashboard/customers/GuestInfoButtons';
import { useOnlineTakeaway } from '@/components/dashboard/online-takeaway/OnlineTakeawayProvider';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { DecimalInput } from '@/components/ui/DecimalInput';
import { Modal } from '@/components/ui/Modal';
import { SoundAlertToggle } from '@/components/ui/SoundAlertToggle';
import { Spinner } from '@/components/ui/Spinner';
import { parseBillSyncPaymentMethod, type BillSyncPaymentMethod } from '@/lib/bill-sync-payload';
import { shouldAutoIssueFiscalAfterCollect } from '@/lib/checkout-print-ask';
import { writePendingCheckoutPrintAsk } from '@/lib/checkout-print-ask-store';
import { isTakeawayGuestInfoClearable } from '@/lib/customers/customer-rules';
import { dashboardStoreHref } from '@/lib/dashboard-store-routes';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getCustomerMessages } from '@/lib/i18n/customer-messages';
import { getMessages } from '@/lib/i18n/messages';
import { getOnlineTakeawayMessages } from '@/lib/i18n/online-takeaway-messages';
import {
  playTakeawayAlertSound,
  unlockTakeawayAlertSound,
} from '@/lib/online-takeaway/online-takeaway-alert-sound';
import {
  ONLINE_TAKEAWAY_SETTINGS_BOUNDS,
  formatOnlineTakeawayDailyLabel,
  isOnlineTakeawayOrderActive,
  isOnlineTakeawayOrderPending,
  isOnlineTakeawayReadyStatus,
  type OnlineTakeawayOrderListItem,
} from '@/lib/online-takeaway/online-takeaway-rules';
import type { StaffOnlineTakeawayAction } from '@/lib/online-takeaway/online-takeaway-server';
import type { OrderHistoryInvoiceTicket } from '@/lib/order-history/invoice-tickets';
import { STAFF_INBOX_COLUMN_CLASS } from '@/lib/staff-shell-layout';
import { useStaffPrintFiscalInvoice } from '@/lib/use-staff-print-fiscal-invoice';

type TabKey = 'pending' | 'active' | 'done';

export default function DashboardOnlineTakeawayPage() {
  const router = useRouter();
  const { restaurantId, slug } = useDashboardStore();
  const {
    onlineTakeawaySoundEnabled: soundEnabled,
    setOnlineTakeawaySoundEnabled: setSoundEnabled,
    refreshBadges,
  } = useDashboardQueueBadges();
  const {
    status,
    orders,
    onlinePaused,
    settings,
    canManage,
    canToggleOnline,
    canCheckout,
    canPrintInvoice,
    reload,
  } = useOnlineTakeaway();
  const { lang } = useLanguage();
  const t = getOnlineTakeawayMessages(lang).staff;
  const customerT = getCustomerMessages(lang);
  const messages = getMessages(lang);
  const checkoutT = messages.checkout;
  const billT = messages.bill;
  const { busy: invoiceBusy, printFiscalInvoice } = useStaffPrintFiscalInvoice(slug);
  const [invoiceModalOrder, setInvoiceModalOrder] = useState<OnlineTakeawayOrderListItem | null>(
    null,
  );

  const [tab, setTab] = useState<TabKey>('pending');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [togglingOnline, setTogglingOnline] = useState(false);
  const [feeInput, setFeeInput] = useState<number>(settings.packagingFeeEur);
  const [savingFee, setSavingFee] = useState(false);
  const [feeSaved, setFeeSaved] = useState(false);
  const [payOrder, setPayOrder] = useState<OnlineTakeawayOrderListItem | null>(null);
  const [cancelOrder, setCancelOrder] = useState<OnlineTakeawayOrderListItem | null>(null);
  const [payMethod, setPayMethod] = useState<BillSyncPaymentMethod>('CASH');
  const [tenderRaw, setTenderRaw] = useState('');
  const [multibancoRaw, setMultibancoRaw] = useState('');
  const [payBusy, setPayBusy] = useState(false);

  useEffect(() => {
    setFeeInput(settings.packagingFeeEur);
  }, [settings.packagingFeeEur]);

  const pendingOrders = useMemo(
    () => orders.filter((o) => isOnlineTakeawayOrderPending(o.status)),
    [orders],
  );
  const activeOrders = useMemo(
    () =>
      orders.filter((o) => isOnlineTakeawayOrderActive(o.status)),
    [orders],
  );
  const doneOrders = useMemo(
    () =>
      orders.filter((o) =>
        ['completed', 'declined', 'cancelled', 'refunded'].includes(o.status),
      ),
    [orders],
  );

  const shown =
    tab === 'pending' ? pendingOrders : tab === 'active' ? activeOrders : doneOrders;

  function formatPaymentMethodLabel(method: OnlineTakeawayOrderListItem['payment_method']): string {
    if (method === 'CASH') return t.cashLabel;
    if (method === 'MULTIBANCO') return t.multibancoLabel;
    if (method === 'MIXED') return t.mixedLabel;
    if (method === 'mbway') return 'MB WAY';
    if (method === 'card') return t.multibancoLabel;
    return method.toUpperCase();
  }

  async function handleAction(orderId: string, action: StaffOnlineTakeawayAction) {
    setBusyId(orderId);
    setActionError(null);
    try {
      const res = await fetch(
        `/api/restaurants/${encodeURIComponent(slug)}/online-takeaway/${encodeURIComponent(orderId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action }),
        },
      );
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        ticketPrintError?: string;
        checkout?: { tableId: string; billSplitId: string };
      };
      if (!res.ok) {
        if (data.error === 'close_linked_table_first') {
          setActionError(t.closeLinkedTableFirst);
        } else if (data.error === 'table_session_has_payment_or_closed') {
          setActionError(t.tableAlreadyPaidOrClosed);
        } else if (data.error === 'cannot_decline_paid_order') {
          setActionError(t.cannotDeclinePaidOrder);
        } else {
          setActionError(t.actionFailed);
        }
        return;
      }
      if (action === 'accept' && data.ticketPrintError) {
        setActionError(t.ticketPrintFailed);
      }
      if (action === 'start_checkout' && data.checkout) {
        router.push(dashboardStoreHref(slug, '/checkout'));
        return;
      }
      await Promise.all([reload(), refreshBadges()]);
    } finally {
      setBusyId(null);
    }
  }

  function openCollectModal(order: OnlineTakeawayOrderListItem) {
    const due = Number(order.total_eur);
    setPayOrder(order);
    setPayMethod('CASH');
    setTenderRaw(cashTenderDefaultRaw(due));
    setMultibancoRaw(cashTenderDefaultRaw(due));
    setActionError(null);
  }

  async function handleConfirmCollect() {
    if (!payOrder) return;
    const due = Number(payOrder.total_eur);
    if (
      checkoutPaymentTenderBlocked({
        payment: payMethod,
        due,
        tenderRaw,
        multibancoRaw,
      })
    ) {
      return;
    }
    setPayBusy(true);
    setActionError(null);
    try {
      const multibancoAmount =
        payMethod === 'MIXED' ? parseOptionalDecimal(multibancoRaw) : null;
      const res = await fetch(
        `/api/restaurants/${encodeURIComponent(slug)}/online-takeaway/${encodeURIComponent(payOrder.id)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'collect_payment',
            paymentMethod: payMethod,
            multibancoAmount,
          }),
        },
      );
      if (!res.ok) {
        setActionError(t.actionFailed);
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        invoiceTicketId?: string;
        order?: { payment_method?: string | null; paid_at?: string | null };
      };
      const paidOrder = payOrder;
      const resolvedMethod =
        parseBillSyncPaymentMethod(data.order?.payment_method) ?? payMethod;
      const customerNif = paidOrder.guest_nif ?? '';
      const customerName = paidOrder.guest_name ?? '';
      setPayOrder(null);
      if (canPrintInvoice && data.invoiceTicketId) {
        const askBase = {
          fiscal: true,
          paymentMethod: resolvedMethod,
          customerNif,
        };
        writePendingCheckoutPrintAsk(restaurantId, {
          billSplitId: paidOrder.id,
          sessionId: '',
          tableId: '',
          discountRate: 0,
          fiscal: true,
          wholeTable: true,
          allPaid: true,
          obligation: due,
          paymentMethod: resolvedMethod,
          customerNif,
          customerName,
          cashTendered:
            resolvedMethod === 'CASH' ? parseOptionalDecimal(tenderRaw) : null,
          collection: {
            id: `takeaway:${data.invoiceTicketId}`,
            party_id: null,
            person_index: null,
            person_name: customerName || `#${paidOrder.order_code}`,
            amount: due,
            gross_amount: due,
            coupon_amount: 0,
            created_at: data.order?.paid_at ?? new Date().toISOString(),
            payment_method: resolvedMethod,
            payment_lines: null,
            invoice_ticket_id: data.invoiceTicketId,
          },
          autoIssueFiscal: shouldAutoIssueFiscalAfterCollect(askBase),
        });
      }
      await Promise.all([reload(), refreshBadges()]);
    } finally {
      setPayBusy(false);
    }
  }

  async function handleToggleOnline() {
    setTogglingOnline(true);
    try {
      await fetch(`/api/restaurants/${encodeURIComponent(slug)}/online-takeaway/online`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paused: !onlinePaused }),
      });
      await reload();
    } finally {
      setTogglingOnline(false);
    }
  }

  async function handleSavePackagingFee(e: React.FormEvent) {
    e.preventDefault();
    setSavingFee(true);
    setFeeSaved(false);
    try {
      const res = await fetch(
        `/api/restaurants/${encodeURIComponent(slug)}/online-takeaway/packaging-fee`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ packagingFeeEur: Number(feeInput.toFixed(2)) }),
        },
      );
      if (res.ok) {
        await reload();
        setFeeSaved(true);
        setTimeout(() => setFeeSaved(false), 2000);
      }
    } finally {
      setSavingFee(false);
    }
  }

  return (
    <div className={STAFF_INBOX_COLUMN_CLASS}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-bold text-brand-ink">🛵 {t.title}</h1>
          <p className="mt-1 text-sm text-brand-text-muted">
            {onlinePaused ? t.onlinePaused : t.onlineOpen}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <SoundAlertToggle
            checked={soundEnabled}
            onChange={setSoundEnabled}
            label={t.soundLabel}
            onTest={() => {
              unlockTakeawayAlertSound();
              playTakeawayAlertSound();
            }}
          />
          {canManage ? (
            <form
              onSubmit={handleSavePackagingFee}
              className="flex items-center gap-2 rounded-xl border border-brand-border bg-brand-card px-3 py-1.5"
            >
              <label
                htmlFor="online-takeaway-quick-packaging-fee"
                className="text-xs font-medium text-brand-text-muted"
              >
                {t.packagingFee}
              </label>
              <DecimalInput
                id="online-takeaway-quick-packaging-fee"
                min={ONLINE_TAKEAWAY_SETTINGS_BOUNDS.packagingFeeEur.min}
                max={ONLINE_TAKEAWAY_SETTINGS_BOUNDS.packagingFeeEur.max}
                value={feeInput}
                onChange={setFeeInput}
                className="w-20 rounded-lg border border-brand-border bg-brand-bg px-2 py-1 text-sm text-brand-text tabular-nums"
              />
              <Button type="submit" size="sm" variant="outline" loading={savingFee}>
                {feeSaved ? t.saved : t.savePackagingFee}
              </Button>
            </form>
          ) : null}
          {canToggleOnline ? (
            <Button
              variant={onlinePaused ? 'gold' : 'outline'}
              onClick={() => void handleToggleOnline()}
              loading={togglingOnline}
            >
              {onlinePaused ? t.resumeBtn : t.pauseBtn}
            </Button>
          ) : null}
        </div>
      </div>

      <div className="mt-5 flex gap-2 border-b border-brand-border pb-2">
        <button
          type="button"
          onClick={() => setTab('pending')}
          className={`rounded-xl px-4 py-2 text-sm font-semibold ${
            tab === 'pending'
              ? 'bg-brand-ink text-brand-on-ink'
              : 'text-brand-text-muted hover:text-brand-ink'
          }`}
        >
          {fillTemplate(t.tabPending, { count: String(pendingOrders.length) })}
        </button>
        <button
          type="button"
          onClick={() => setTab('active')}
          className={`rounded-xl px-4 py-2 text-sm font-semibold ${
            tab === 'active'
              ? 'bg-brand-ink text-brand-on-ink'
              : 'text-brand-text-muted hover:text-brand-ink'
          }`}
        >
          {fillTemplate(t.tabActive, { count: String(activeOrders.length) })}
        </button>
        <button
          type="button"
          onClick={() => setTab('done')}
          className={`rounded-xl px-4 py-2 text-sm font-semibold ${
            tab === 'done'
              ? 'bg-brand-ink text-brand-on-ink'
              : 'text-brand-text-muted hover:text-brand-ink'
          }`}
        >
          {t.tabDone}
        </button>
      </div>

      {tab === 'done' ? (
        <div className="mt-3 flex justify-end">
          <ClearExpiredGuestInfoButton onCleared={reload} />
        </div>
      ) : null}

      {actionError ? (
        <div className="mt-4 rounded-xl border border-red-400/40 bg-red-500/10 px-4 py-2.5 text-sm font-medium text-red-600">
          {actionError}
        </div>
      ) : null}

      {status === 'loading' ? (
        <div className="mt-6 flex items-center justify-center rounded-2xl border border-brand-border bg-brand-card p-8">
          <Spinner className="h-6 w-6" />
        </div>
      ) : status === 'failed' ? (
        <div className="mt-6 rounded-2xl border border-red-400/40 bg-red-500/10 p-8 text-center">
          <p className="text-sm font-medium text-red-600">{t.actionFailed}</p>
          <Button className="mt-4" variant="outline" size="sm" onClick={() => void reload()}>
            {lang === 'zh' ? '重试' : lang === 'en' ? 'Retry' : 'Tentar novamente'}
          </Button>
        </div>
      ) : shown.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-brand-border bg-brand-card p-8 text-center text-sm text-brand-text-muted">
          {t.noOrders}
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {shown.map((order) => (
            <div
              key={order.id}
              className="rounded-2xl border border-brand-border bg-brand-card p-4 shadow-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    {order.daily_seq != null ? (
                      <span className="rounded-lg bg-brand-ink px-2.5 py-1 text-sm font-bold text-brand-on-ink">
                        {formatOnlineTakeawayDailyLabel(order.daily_seq, lang)}
                      </span>
                    ) : null}
                    <span className="rounded-lg bg-brand-gold/15 px-2.5 py-1 text-sm font-bold text-brand-gold">
                      #{order.order_code}
                    </span>
                    <span className="text-sm font-semibold text-brand-ink">
                      {order.fulfillment_type === 'delivery' ? '🛵 ' : '🛍️ '}
                      {t.fulfillmentLabels[order.fulfillment_type]}
                      {order.pickup_slot_time ? ` (${order.pickup_slot_time})` : ''}
                    </span>
                    <span className="rounded-full border border-brand-border px-2 py-0.5 text-xs text-brand-text-muted">
                      {t.orderStatusLabels[order.status]}
                    </span>
                    {!order.table_session_id &&
                    !['declined', 'cancelled', 'refunded'].includes(order.status) ? (
                      order.payment_status === 'paid' ? (
                        <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-700">
                          {t.paidBadge}
                        </span>
                      ) : (
                        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-700">
                          {t.unpaidBadge}
                        </span>
                      )
                    ) : null}
                    {order.table_display_name ? (
                      <span className="rounded-full border border-brand-gold/40 bg-brand-gold/10 px-2 py-0.5 text-xs font-medium text-brand-ink">
                        {fillTemplate(t.tableTag, { table: order.table_display_name })}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1.5 text-sm text-brand-text">
                    {order.guest_name ?? (
                      <span className="text-brand-text-muted">{customerT.cleared}</span>
                    )}
                    {order.guest_phone ? (
                      <>
                        {' '}
                        ·{' '}
                        <a href={`tel:${order.guest_phone}`} className="underline">
                          {order.guest_phone}
                        </a>
                      </>
                    ) : null}
                    {order.guest_nif ? ` · ${t.nifLabel}: ${order.guest_nif}` : ''}
                  </p>
                  {order.delivery_address?.formatted ? (
                    <p className="mt-1 text-xs text-brand-text-muted">
                      📍 {order.delivery_address.formatted}
                      {order.delivery_address.postalCode
                        ? ` (${order.delivery_address.postalCode})`
                        : ''}
                    </p>
                  ) : null}
                  {order.guest_note ? (
                    <p className="mt-1 text-xs text-brand-gold">📝 {order.guest_note}</p>
                  ) : null}
                  {order.merchant_note ? (
                    <p className="mt-1 text-xs font-medium text-brand-ink">
                      🏷️ {order.merchant_note}
                    </p>
                  ) : null}
                </div>
                <div className="text-right">
                  <p className="text-lg font-bold text-brand-ink">
                    €{Number(order.total_eur).toFixed(2)}
                  </p>
                  <p className="text-xs text-brand-text-muted">
                    {order.payment_status === 'paid'
                      ? `${formatPaymentMethodLabel(order.payment_method)} · ${t.paidBadge}`
                      : t.unpaidBadge}
                  </p>
                </div>
              </div>

              <div className="mt-3 space-y-1 border-t border-brand-border pt-2 text-sm">
                {order.items_snapshot.map((line, i) => (
                  <div key={`${line.menuItemId}-${i}`} className="flex justify-between">
                    <span>
                      {line.qty}× {lang === 'zh' ? line.nameZh : lang === 'en' ? line.nameEn : line.namePt}
                    </span>
                    <span className="text-brand-text-muted">€{line.lineTotalEur.toFixed(2)}</span>
                  </div>
                ))}
                {Number(order.coupon_amount ?? 0) > 0 ? (
                  <div className="flex justify-between text-brand-gold">
                    <span>{t.couponDiscount}</span>
                    <span className="tabular-nums">−€{Number(order.coupon_amount).toFixed(2)}</span>
                  </div>
                ) : null}
              </div>

              {isTakeawayGuestInfoClearable(order) ? (
                <div className="mt-3 flex justify-end">
                  <ClearGuestInfoButton
                    kind="online_takeaway_order"
                    id={order.id}
                    onCleared={reload}
                  />
                </div>
              ) : null}

              {!order.table_session_id &&
              order.payment_status === 'paid' &&
              order.invoice_ticket_id &&
              canPrintInvoice ? (
                <div className="mt-3 flex justify-end">
                  <Button
                    variant="outline"
                    onClick={() => setInvoiceModalOrder(order)}
                    loading={invoiceBusy && invoiceModalOrder?.id === order.id}
                  >
                    {invoiceBusy && invoiceModalOrder?.id === order.id
                      ? checkoutT.printInvoiceOperating
                      : checkoutT.printInvoice}
                  </Button>
                </div>
              ) : null}

              {canManage ? (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {isOnlineTakeawayOrderPending(order.status) ? (
                    <>
                      <Button
                        onClick={() => void handleAction(order.id, 'accept')}
                        loading={busyId === order.id}
                      >
                        {t.accept}
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => void handleAction(order.id, 'decline')}
                        loading={busyId === order.id}
                      >
                        {t.decline}
                      </Button>
                    </>
                  ) : null}
                  {(order.status === 'preparing' || order.status === 'accepted') ? (
                    <Button
                      onClick={() => void handleAction(order.id, 'mark_ready')}
                      loading={busyId === order.id}
                    >
                      {order.fulfillment_type === 'delivery'
                        ? t.markReadyDelivery
                        : t.markReadyPickup}
                    </Button>
                  ) : null}
                  {!order.table_session_id &&
                  isOnlineTakeawayOrderActive(order.status) &&
                  order.payment_status !== 'paid' ? (
                    canCheckout ? (
                      <Button
                        variant={
                          order.status === 'ready' || order.status === 'out_for_delivery'
                            ? 'gold'
                            : 'outline'
                        }
                        onClick={() => openCollectModal(order)}
                        loading={busyId === order.id}
                      >
                        {t.collectPayment}
                      </Button>
                    ) : (
                      <span className="rounded-full border border-brand-border px-3 py-1.5 text-xs font-medium text-brand-text-muted">
                        {t.awaitingCashier}
                      </span>
                    )
                  ) : null}
                  {!order.table_session_id &&
                  isOnlineTakeawayOrderActive(order.status) ? (
                    <Button
                      variant="outline"
                      onClick={() => void handleAction(order.id, 'reprint_ticket')}
                      loading={busyId === order.id}
                    >
                      {t.reprintTicket}
                    </Button>
                  ) : null}
                  {!order.table_session_id &&
                  isOnlineTakeawayOrderActive(order.status) &&
                  order.payment_status !== 'paid' ? (
                    <Button
                      variant="outline"
                      onClick={() => setCancelOrder(order)}
                      loading={busyId === order.id}
                    >
                      {t.cancelOrder}
                    </Button>
                  ) : null}
                  {isOnlineTakeawayOrderActive(order.status) &&
                  order.table_session_id &&
                  order.table_session_status !== 'closed' ? (
                    canCheckout ? (
                      <Button
                        variant={order.status === 'ready' || order.status === 'out_for_delivery' ? 'gold' : 'outline'}
                        onClick={() => void handleAction(order.id, 'start_checkout')}
                        loading={busyId === order.id}
                      >
                        {order.table_session_status === 'billing'
                          ? t.continueCheckout
                          : t.goCheckout}
                      </Button>
                    ) : (
                      <span className="rounded-full border border-brand-border px-3 py-1.5 text-xs font-medium text-brand-text-muted">
                        {t.awaitingCashier}
                      </span>
                    )
                  ) : null}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}

      <Modal
        open={payOrder != null}
        onClose={() => {
          if (!payBusy) setPayOrder(null);
        }}
        title={
          payOrder
            ? `${t.collectPayment} · ${
                payOrder.daily_seq != null
                  ? formatOnlineTakeawayDailyLabel(payOrder.daily_seq, lang)
                  : `#${payOrder.order_code}`
              }`
            : t.collectPayment
        }
        size="sm"
        footer={
          payOrder ? (
            <div className="flex justify-end gap-2">
              {/* ui-guard-ignore: no-button-disabled-without-loading 取消按钮在提交期间仅禁用不转圈 */}
              <Button variant="outline" onClick={() => setPayOrder(null)} disabled={payBusy}>
                {t.cancelLabel}
              </Button>
              <Button
                variant="gold"
                loading={payBusy}
                disabled={checkoutPaymentTenderBlocked({
                  payment: payMethod,
                  due: Number(payOrder.total_eur),
                  tenderRaw,
                  multibancoRaw,
                })}
                onClick={() => void handleConfirmCollect()}
              >
                {t.confirmCollect} · €{Number(payOrder.total_eur).toFixed(2)}
              </Button>
            </div>
          ) : null
        }
      >
        {payOrder ? (
          <div className="space-y-4">
            <p className="text-lg font-bold text-brand-ink tabular-nums">
              €{Number(payOrder.total_eur).toFixed(2)}
            </p>
            <CheckoutPaymentTenderFields
              due={Number(payOrder.total_eur)}
              payment={payMethod}
              tenderRaw={tenderRaw}
              multibancoRaw={multibancoRaw}
              busy={payBusy}
              paymentLabels={{
                CASH: t.cashLabel,
                MULTIBANCO: t.multibancoLabel,
                MIXED: t.mixedLabel,
              }}
              labels={{
                paymentMethod: t.paymentMethodLabel,
                cashReceived: t.cashReceived,
                changeDue: t.changeDue,
                cashShort: t.cashShort,
                multibancoAmount: t.multibancoAmount,
                cashRemainder: t.cashRemainder,
                mixedNeedBothSides: t.mixedNeedBothSides,
              }}
              onPaymentChange={setPayMethod}
              onTenderRawChange={setTenderRaw}
              onMultibancoRawChange={setMultibancoRaw}
            />
          </div>
        ) : null}
      </Modal>

      <ConfirmModal
        open={cancelOrder != null}
        onClose={() => {
          if (busyId == null) setCancelOrder(null);
        }}
        title={
          cancelOrder
            ? `${t.cancelOrder} · ${
                cancelOrder.daily_seq != null
                  ? formatOnlineTakeawayDailyLabel(cancelOrder.daily_seq, lang)
                  : `#${cancelOrder.order_code}`
              }`
            : t.cancelOrder
        }
        message={
          cancelOrder && isOnlineTakeawayReadyStatus(cancelOrder.status)
            ? t.cancelReadyConfirm
            : t.cancelAfterAcceptConfirm
        }
        confirmLabel={t.cancelOrder}
        cancelLabel={t.cancelLabel}
        variant="danger"
        confirming={cancelOrder != null && busyId === cancelOrder.id}
        onConfirm={async () => {
          if (!cancelOrder) return;
          const id = cancelOrder.id;
          await handleAction(id, 'cancel');
          setCancelOrder(null);
        }}
      />

      <PrintFiscalInvoiceModal
        ticket={
          invoiceModalOrder?.invoice_ticket_id
            ? ({
                id: invoiceModalOrder.invoice_ticket_id,
                personIndex: null,
                amount: Number(invoiceModalOrder.total_eur),
                paymentMethod: parseBillSyncPaymentMethod(invoiceModalOrder.payment_method),
              } satisfies OrderHistoryInvoiceTicket)
            : null
        }
        busy={invoiceBusy}
        initialCustomerNif={invoiceModalOrder?.guest_nif}
        initialCustomerName={invoiceModalOrder?.guest_name}
        labels={{
          title: checkoutT.printInvoiceModalTitle,
          nif: checkoutT.printInvoiceNif,
          nifOptional: checkoutT.printInvoiceOptional,
          nifInvalid: billT.nifInvalid,
          name: checkoutT.printInvoiceName,
          nameOptional: checkoutT.printInvoiceOptional,
          documentTypeHint: checkoutT.printInvoiceDocumentTypeHint,
          confirm: checkoutT.printInvoice,
          cancel: checkoutT.printInvoiceCancel,
        }}
        paymentLabels={{
          CASH: checkoutT.paymentMethodCash,
          MULTIBANCO: checkoutT.paymentMethodMultibanco,
          MIXED: checkoutT.paymentMethodMixed,
        }}
        onClose={() => {
          if (!invoiceBusy) setInvoiceModalOrder(null);
        }}
        onConfirm={(buyer) => {
          const ticketId = invoiceModalOrder?.invoice_ticket_id;
          if (!ticketId) return;
          void printFiscalInvoice({ ticketId, ...buyer }).finally(() =>
            setInvoiceModalOrder(null),
          );
        }}
      />
    </div>
  );
}
