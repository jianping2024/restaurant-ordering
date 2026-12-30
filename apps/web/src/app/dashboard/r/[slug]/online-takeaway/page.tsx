'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { useOnlineTakeaway } from '@/components/dashboard/online-takeaway/OnlineTakeawayProvider';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { DecimalInput } from '@/components/ui/DecimalInput';
import { dashboardStoreHref } from '@/lib/dashboard-store-routes';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getOnlineTakeawayMessages } from '@/lib/i18n/online-takeaway-messages';
import {
  ONLINE_TAKEAWAY_SETTINGS_BOUNDS,
  isOnlineTakeawayOrderPending,
} from '@/lib/online-takeaway/online-takeaway-rules';
import type { StaffOnlineTakeawayAction } from '@/lib/online-takeaway/online-takeaway-server';

type TabKey = 'pending' | 'active' | 'done';

export default function DashboardOnlineTakeawayPage() {
  const router = useRouter();
  const { slug } = useDashboardStore();
  const {
    orders,
    onlinePaused,
    settings,
    soundEnabled,
    setSoundEnabled,
    canManage,
    canToggleOnline,
    canCheckout,
    reload,
  } = useOnlineTakeaway();
  const { lang } = useLanguage();
  const t = getOnlineTakeawayMessages(lang).staff;

  const [tab, setTab] = useState<TabKey>('pending');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [togglingOnline, setTogglingOnline] = useState(false);
  const [feeInput, setFeeInput] = useState<number>(settings.packagingFeeEur);
  const [savingFee, setSavingFee] = useState(false);
  const [feeSaved, setFeeSaved] = useState(false);

  useEffect(() => {
    setFeeInput(settings.packagingFeeEur);
  }, [settings.packagingFeeEur]);

  const pendingOrders = useMemo(
    () => orders.filter((o) => isOnlineTakeawayOrderPending(o.status)),
    [orders],
  );
  const activeOrders = useMemo(
    () =>
      orders.filter((o) =>
        ['accepted', 'preparing', 'ready', 'out_for_delivery'].includes(o.status),
      ),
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
        checkout?: { tableId: string; billSplitId: string };
      };
      if (!res.ok) {
        if (data.error === 'no_free_takeaway_table') {
          setActionError(t.noFreeTakeawayTable);
        } else if (data.error === 'close_linked_table_first') {
          setActionError(t.closeLinkedTableFirst);
        } else if (data.error === 'table_session_has_payment_or_closed') {
          setActionError(t.tableAlreadyPaidOrClosed);
        } else {
          setActionError(t.actionFailed);
        }
        return;
      }
      if (action === 'start_checkout' && data.checkout) {
        router.push(dashboardStoreHref(slug, '/checkout'));
        return;
      }
      await reload();
    } finally {
      setBusyId(null);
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
    <div className="mx-auto max-w-5xl px-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-bold text-brand-ink">🛵 {t.title}</h1>
          <p className="mt-1 text-sm text-brand-text-muted">
            {onlinePaused ? t.onlinePaused : t.onlineOpen}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setSoundEnabled(!soundEnabled)}
          >
            {soundEnabled ? `🔔 ${t.soundOn}` : `🔕 ${t.soundOff}`}
          </Button>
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

      {actionError ? (
        <div className="mt-4 rounded-xl border border-red-400/40 bg-red-500/10 px-4 py-2.5 text-sm font-medium text-red-600">
          {actionError}
        </div>
      ) : null}

      {shown.length === 0 ? (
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
                  <div className="flex items-center gap-2">
                    <span className="rounded-lg bg-brand-gold/15 px-2.5 py-1 text-sm font-bold text-brand-gold">
                      #{order.order_code}
                    </span>
                    <span className="text-sm font-semibold text-brand-ink">
                      {order.fulfillment_type === 'delivery' ? '🛵 Delivery' : '🛍️ Pickup'}
                      {order.pickup_slot_time ? ` (${order.pickup_slot_time})` : ''}
                    </span>
                    <span className="rounded-full border border-brand-border px-2 py-0.5 text-xs text-brand-text-muted">
                      {order.status === 'pending_payment'
                        ? t.statusPendingWhatsapp
                        : order.status}
                    </span>
                    {order.table_display_name ? (
                      <span className="rounded-full border border-brand-gold/40 bg-brand-gold/10 px-2 py-0.5 text-xs font-medium text-brand-ink">
                        {fillTemplate(t.tableTag, { table: order.table_display_name })}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1.5 text-sm text-brand-text">
                    {order.guest_name} ·{' '}
                    <a href={`tel:${order.guest_phone}`} className="underline">
                      {order.guest_phone}
                    </a>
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
                      ? `${order.payment_method.toUpperCase()} · ${order.payment_status}`
                      : t.statusPendingWhatsapp}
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
              </div>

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
                  {['accepted', 'preparing', 'ready', 'out_for_delivery'].includes(order.status) &&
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
                  {(order.status === 'ready' || order.status === 'out_for_delivery') &&
                  !order.table_session_id ? (
                    <Button
                      onClick={() => void handleAction(order.id, 'complete')}
                      loading={busyId === order.id}
                    >
                      {t.complete}
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
