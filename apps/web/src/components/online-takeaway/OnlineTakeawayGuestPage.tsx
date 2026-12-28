'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { holdWebAppReload } from '@mesa/shared/web-app-build-reconcile';
import {
  CustomerStorefrontBand,
  CustomerStorefrontWeekHoursList,
  formatCustomerStorefrontNextOpen,
} from '@/components/menu/CustomerStorefrontBand';
import { MenuItemListThumb } from '@/components/dashboard/MenuItemListThumb';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { AppearanceChromeGroup } from '@/components/ui/AppearanceChromeGroup';
import { Button } from '@/components/ui/Button';
import { customerMenuShellRootClass } from '@/lib/customer-menu-chrome-layout';
import {
  buildCustomerStorefrontBandModel,
  type CustomerStorefrontRestaurantFields,
} from '@/lib/customer-storefront-model';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getOnlineTakeawayMessages } from '@/lib/i18n/online-takeaway-messages';
import { resolveMenuItemLocalizedName } from '@/lib/menu-item-display';
import { mintBrowserUuid } from '@/lib/browser-uuid';
import {
  isValidPortugueseNif,
  isValidPortuguesePhone,
  onlineTakeawayTodayPickupSlots,
  type FulfillmentType,
  type OnlineTakeawayOrderRow,
  type OnlineTakeawaySettings,
} from '@/lib/online-takeaway/online-takeaway-rules';
import type { RestaurantBusinessHours } from '@/lib/restaurant-business-hours';
import type { RestaurantTimeZone } from '@/lib/zoned-time';
import type { MenuCategory, MenuItem } from '@/types';

type Props = {
  slug: string;
  restaurant: CustomerStorefrontRestaurantFields;
  openGate: { open: boolean; reason: 'ok' | 'paused' | 'pro_disabled' | 'closed' };
  hours: RestaurantBusinessHours;
  settings: OnlineTakeawaySettings;
  categories: MenuCategory[];
  items: MenuItem[];
  source: string | null;
  initialTrackId: string | null;
  initialTrackToken: string | null;
};

type CartEntry = {
  item: MenuItem;
  qty: number;
};

type DeliveryQuoteState = {
  provider: 'uber_direct' | 'glovo' | 'mock';
  quoteId: string;
  feeEur: number;
  etaMinutes: number;
} | null;

const TRACK_STORAGE_KEY_PREFIX = 'mesa-online-takeaway-track:';

export function OnlineTakeawayGuestPage({
  slug,
  restaurant,
  openGate,
  hours,
  settings,
  categories,
  items,
  source,
  initialTrackId,
  initialTrackToken,
}: Props) {
  const { lang } = useLanguage();
  const t = getOnlineTakeawayMessages(lang).guest;
  const model = buildCustomerStorefrontBandModel(restaurant);

  const [trackRef, setTrackRef] = useState<{ id: string; token: string } | null>(
    initialTrackId && initialTrackToken
      ? { id: initialTrackId, token: initialTrackToken }
      : null,
  );
  const [trackedOrder, setTrackedOrder] = useState<OnlineTakeawayOrderRow | null>(null);
  const [trackLoading, setTrackLoading] = useState(false);

  // Restore last active order from localStorage if not explicitly in URL
  useEffect(() => {
    if (initialTrackId && initialTrackToken) {
      try {
        localStorage.setItem(
          `${TRACK_STORAGE_KEY_PREFIX}${slug}`,
          JSON.stringify({ id: initialTrackId, token: initialTrackToken }),
        );
      } catch {
        // ignore storage errors
      }
      return;
    }
    try {
      const raw = localStorage.getItem(`${TRACK_STORAGE_KEY_PREFIX}${slug}`);
      if (raw) {
        const parsed = JSON.parse(raw) as { id?: string; token?: string };
        if (parsed.id && parsed.token) {
          setTrackRef({ id: parsed.id, token: parsed.token });
        }
      }
    } catch {
      // ignore
    }
  }, [slug, initialTrackId, initialTrackToken]);

  const fetchTrackedOrder = useCallback(async () => {
    if (!trackRef) return;
    setTrackLoading(true);
    try {
      const res = await fetch(
        `/api/restaurants/${encodeURIComponent(slug)}/customer/online-takeaway/orders/${encodeURIComponent(trackRef.id)}?token=${encodeURIComponent(trackRef.token)}`,
      );
      if (res.ok) {
        const data = (await res.json()) as { order?: OnlineTakeawayOrderRow };
        if (data.order) setTrackedOrder(data.order);
      }
    } finally {
      setTrackLoading(false);
    }
  }, [slug, trackRef]);

  useEffect(() => {
    void fetchTrackedOrder();
  }, [fetchTrackedOrder]);

  // Ordering state
  const defaultFulfillment: FulfillmentType = settings.pickupEnabled ? 'pickup' : 'delivery';
  const [fulfillment, setFulfillment] = useState<FulfillmentType>(defaultFulfillment);
  const [pickupTimeMode, setPickupTimeMode] = useState<'asap' | 'scheduled'>('asap');
  const [pickupSlot, setPickupSlot] = useState<string>('');
  const [activeCatId, setActiveCatId] = useState<string>('all');
  const [cart, setCart] = useState<Record<string, CartEntry>>({});
  const cartHasItems = Object.keys(cart).length > 0;
  // The cart lives only in this page: do not let a new build reload it away.
  useEffect(() => (cartHasItems ? holdWebAppReload() : undefined), [cartHasItems]);
  const [checkoutOpen, setCheckoutOpen] = useState(false);

  // Delivery address + quote
  const [addressFormatted, setAddressFormatted] = useState('');
  const [addressPostal, setAddressPostal] = useState('');
  const [addressInstructions, setAddressInstructions] = useState('');
  const [quote, setQuote] = useState<DeliveryQuoteState>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  // Checkout form
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('+351');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestNif, setGuestNif] = useState('');
  const [guestNote, setGuestNote] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'mbway' | 'card'>('mbway');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [clientRequestId, setClientRequestId] = useState(() => mintBrowserUuid());

  const pickupSlots = useMemo(
    () =>
      onlineTakeawayTodayPickupSlots(
        hours,
        restaurant.timezone as RestaurantTimeZone,
        settings,
      ),
    [hours, restaurant.timezone, settings],
  );

  useEffect(() => {
    if (!pickupSlot && pickupSlots.length > 0) {
      setPickupSlot(pickupSlots[0]!);
    }
  }, [pickupSlots, pickupSlot]);

  const topCategories = useMemo(() => {
    const catIdsWithItems = new Set(items.map((i) => i.category_id).filter(Boolean));
    return categories.filter((c) => !c.parent_id && catIdsWithItems.has(c.id));
  }, [categories, items]);

  const visibleItems = useMemo(() => {
    if (activeCatId === 'all') return items;
    const childIds = new Set(
      categories.filter((c) => c.parent_id === activeCatId).map((c) => c.id),
    );
    return items.filter(
      (i) => i.category_id === activeCatId || (i.category_id && childIds.has(i.category_id)),
    );
  }, [items, categories, activeCatId]);

  const cartList = useMemo(() => Object.values(cart).filter((e) => e.qty > 0), [cart]);
  const cartCount = useMemo(() => cartList.reduce((sum, e) => sum + e.qty, 0), [cartList]);
  const subtotalEur = useMemo(
    () =>
      Number(
        cartList
          .reduce(
            (sum, e) => sum + Number(e.item.takeaway_price ?? e.item.price ?? 0) * e.qty,
            0,
          )
          .toFixed(2),
      ),
    [cartList],
  );

  const deliveryFeeEur = fulfillment === 'delivery' && quote ? quote.feeEur : 0;
  const totalEur = Number(
    (subtotalEur + settings.packagingFeeEur + deliveryFeeEur).toFixed(2),
  );

  function updateQty(item: MenuItem, delta: number) {
    setCart((prev) => {
      const current = prev[item.id]?.qty ?? 0;
      const next = Math.max(0, Math.min(99, current + delta));
      if (next === 0) {
        const copy = { ...prev };
        delete copy[item.id];
        return copy;
      }
      return { ...prev, [item.id]: { item, qty: next } };
    });
  }

  async function handleEstimateDelivery() {
    setQuoteError(null);
    if (addressFormatted.trim().length < 4) {
      setQuoteError(t.deliveryAddressPlaceholder);
      return;
    }
    setQuoting(true);
    try {
      const res = await fetch(
        `/api/restaurants/${encodeURIComponent(slug)}/customer/online-takeaway/quote`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            address: {
              formatted: addressFormatted.trim(),
              postalCode: addressPostal.trim() || null,
              instructions: addressInstructions.trim() || null,
            },
            subtotalEur,
          }),
        },
      );
      const data = (await res.json()) as { quote?: DeliveryQuoteState; error?: string };
      if (!res.ok || !data.quote) {
        setQuoteError(data.error ?? 'Failed to estimate delivery');
        return;
      }
      setQuote(data.quote);
    } finally {
      setQuoting(false);
    }
  }

  async function handleSubmitOrder(e: React.FormEvent) {
    e.preventDefault();
    setSubmitError(null);

    if (!guestName.trim() || !isValidPortuguesePhone(guestPhone)) {
      setSubmitError(`${t.nameLabel} / ${t.phoneLabel}`);
      return;
    }
    if (guestNif.trim() && !isValidPortugueseNif(guestNif)) {
      setSubmitError(t.nifLabel);
      return;
    }
    if (fulfillment === 'delivery') {
      if (!addressFormatted.trim()) {
        setSubmitError(t.deliveryAddressLabel);
        return;
      }
      if (subtotalEur < settings.minDeliveryOrderEur) {
        setSubmitError(
          fillTemplate(t.minOrderHint, { min: settings.minDeliveryOrderEur.toFixed(2) }),
        );
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = await fetch(
        `/api/restaurants/${encodeURIComponent(slug)}/customer/online-takeaway/orders`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            clientRequestId,
            fulfillmentType: fulfillment,
            pickupTimeMode,
            pickupSlotTime: pickupTimeMode === 'scheduled' ? pickupSlot : null,
            guestName: guestName.trim(),
            guestPhone: guestPhone.trim(),
            guestEmail: guestEmail.trim() || null,
            guestNif: guestNif.trim() || null,
            guestLocale: lang,
            guestNote: guestNote.trim() || null,
            deliveryAddress:
              fulfillment === 'delivery'
                ? {
                    formatted: addressFormatted.trim(),
                    postalCode: addressPostal.trim() || null,
                    instructions: addressInstructions.trim() || null,
                  }
                : null,
            paymentMethod,
            source,
            items: cartList.map((entry) => ({
              menuItemId: entry.item.id,
              qty: entry.qty,
            })),
          }),
        },
      );
      const data = (await res.json()) as {
        ok?: boolean;
        orderId?: string;
        trackingToken?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.orderId || !data.trackingToken) {
        setSubmitError(data.error ?? 'Order failed');
        return;
      }

      try {
        localStorage.setItem(
          `${TRACK_STORAGE_KEY_PREFIX}${slug}`,
          JSON.stringify({ id: data.orderId, token: data.trackingToken }),
        );
      } catch {
        // ignore
      }
      setCart({});
      setCheckoutOpen(false);
      setClientRequestId(mintBrowserUuid());
      setTrackRef({ id: data.orderId, token: data.trackingToken });
    } finally {
      setSubmitting(false);
    }
  }

  function handleStartNewOrder() {
    try {
      localStorage.removeItem(`${TRACK_STORAGE_KEY_PREFIX}${slug}`);
    } catch {
      // ignore
    }
    setTrackRef(null);
    setTrackedOrder(null);
  }

  function statusLabel(status: OnlineTakeawayOrderRow['status']): string {
    switch (status) {
      case 'paid':
        return t.trackStatusPaid;
      case 'accepted':
      case 'preparing':
        return t.trackStatusPreparing;
      case 'ready':
        return t.trackStatusReady;
      case 'out_for_delivery':
        return t.trackStatusOutForDelivery;
      case 'completed':
        return t.trackStatusCompleted;
      case 'declined':
      case 'refunded':
      case 'cancelled':
        return t.trackStatusDeclined;
      default:
        return status;
    }
  }

  const nextOpenLabel =
    openGate.reason === 'closed' ? formatCustomerStorefrontNextOpen(model.nextOpen, lang) : null;
  const orderingAllowed = openGate.open;

  return (
    <main className={`${customerMenuShellRootClass} min-h-dvh bg-brand-bg pb-28 lg:pb-12`}>
      <div className="relative">
        <CustomerStorefrontBand model={model} lang={lang} />
        <div className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[2]">
          <AppearanceChromeGroup />
        </div>
      </div>

      {/* Tracking view */}
      {trackRef && trackedOrder ? (
        <section className="mx-3 mt-4 max-w-2xl rounded-2xl border border-brand-border bg-brand-card p-5 shadow-sm lg:mx-auto">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xl font-bold text-brand-ink">
              {fillTemplate(t.trackTitle, { code: trackedOrder.order_code })}
            </h2>
            <span className="rounded-full bg-brand-gold/15 px-3 py-1 text-xs font-semibold text-brand-gold">
              {trackedOrder.fulfillment_type === 'pickup' ? t.trackPickup : t.trackDelivery}
            </span>
          </div>

          <div className="mt-4 rounded-xl bg-brand-bg p-4">
            <p className="text-sm font-semibold text-brand-text">{statusLabel(trackedOrder.status)}</p>
            {trackedOrder.delivery_tracking_url ? (
              <a
                href={trackedOrder.delivery_tracking_url}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-block text-xs font-medium text-brand-gold underline"
              >
                {trackedOrder.delivery_provider} tracking
              </a>
            ) : null}
          </div>

          <div className="mt-4 space-y-2 border-t border-brand-border pt-3 text-sm">
            {trackedOrder.items_snapshot.map((line, idx) => (
              <div key={`${line.menuItemId}-${idx}`} className="flex justify-between gap-2">
                <span className="text-brand-text">
                  {line.qty}× {lang === 'zh' ? line.nameZh : lang === 'en' ? line.nameEn : line.namePt}
                </span>
                <span className="font-medium text-brand-ink">€{line.lineTotalEur.toFixed(2)}</span>
              </div>
            ))}
            {Number(trackedOrder.packaging_fee_eur) > 0 ? (
              <div className="flex justify-between gap-2 text-brand-text-muted">
                <span>{t.packagingFee}</span>
                <span>€{Number(trackedOrder.packaging_fee_eur).toFixed(2)}</span>
              </div>
            ) : null}
            {Number(trackedOrder.delivery_fee_eur) > 0 ? (
              <div className="flex justify-between gap-2 text-brand-text-muted">
                <span>{t.deliveryFee}</span>
                <span>€{Number(trackedOrder.delivery_fee_eur).toFixed(2)}</span>
              </div>
            ) : null}
            <div className="flex justify-between border-t border-brand-border pt-2 font-bold text-brand-ink">
              <span>{t.total}</span>
              <span>€{Number(trackedOrder.total_eur).toFixed(2)}</span>
            </div>
          </div>

          <div className="mt-5 flex gap-2">
            <Button variant="outline" onClick={() => void fetchTrackedOrder()} disabled={trackLoading}>
              ↻
            </Button>
            <Button className="flex-1" onClick={handleStartNewOrder}>
              {t.newOrderBtn}
            </Button>
          </div>
        </section>
      ) : (
        <div className="px-3 pt-3">
          {/* Closed / paused notice banner — menu remains browsable below */}
          {!orderingAllowed ? (
            <section className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-brand-gold/40 bg-brand-gold/10 px-4 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <span
                  aria-hidden
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-brand-gold/20 text-sm text-brand-gold"
                >
                  ◷
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <h2 className="whitespace-nowrap text-sm font-bold text-brand-ink">
                      {openGate.reason === 'paused'
                        ? t.pausedTitle
                        : openGate.reason === 'closed'
                          ? t.closedTitle
                          : t.unavailableTitle}
                    </h2>
                    {nextOpenLabel ? (
                      <span className="whitespace-nowrap text-xs font-semibold text-brand-gold">
                        {nextOpenLabel}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-xs leading-snug text-brand-text-muted">
                    {openGate.reason === 'closed' ? t.closedBrowseBanner : t.pausedBody}
                  </p>
                </div>
              </div>
              {restaurant.phone ? (
                <a
                  href={`tel:${restaurant.phone.replace(/\s+/g, '')}`}
                  className="hidden min-h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-brand-ink px-4 text-xs font-semibold text-brand-on-ink sm:inline-flex"
                >
                  <span aria-hidden>☎</span>
                  {t.callStore}
                </a>
              ) : null}
            </section>
          ) : null}

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
            {/* Left column: fulfillment toggle (when open) + categories + menu grid */}
            <div className="min-w-0 space-y-4">
              {orderingAllowed ? (
                <section className="rounded-2xl border border-brand-border bg-brand-card p-4 shadow-sm">
                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-brand-bg p-1">
                    {settings.pickupEnabled ? (
                      <button
                        type="button"
                        onClick={() => setFulfillment('pickup')}
                        className={`min-h-10 rounded-lg text-sm font-semibold transition-colors ${
                          fulfillment === 'pickup'
                            ? 'bg-brand-ink text-brand-on-ink'
                            : 'text-brand-text-muted hover:text-brand-ink'
                        }`}
                      >
                        🛍️ {t.pickup}
                      </button>
                    ) : null}
                    {settings.deliveryEnabled ? (
                      <button
                        type="button"
                        onClick={() => setFulfillment('delivery')}
                        className={`min-h-10 rounded-lg text-sm font-semibold transition-colors ${
                          fulfillment === 'delivery'
                            ? 'bg-brand-ink text-brand-on-ink'
                            : 'text-brand-text-muted hover:text-brand-ink'
                        }`}
                      >
                        🛵 {t.delivery}
                      </button>
                    ) : null}
                  </div>

                  {fulfillment === 'pickup' ? (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPickupTimeMode('asap')}
                        className={`rounded-full border px-3 py-1.5 text-xs font-medium ${
                          pickupTimeMode === 'asap'
                            ? 'border-brand-gold bg-brand-gold/15 text-brand-ink'
                            : 'border-brand-border text-brand-text-muted'
                        }`}
                      >
                        {fillTemplate(t.pickupTimeAsap, { min: String(settings.prepMinutes) })}
                      </button>
                      {pickupSlots.length > 0 ? (
                        <select
                          value={pickupTimeMode === 'scheduled' ? pickupSlot : ''}
                          onChange={(e) => {
                            if (e.target.value) {
                              setPickupTimeMode('scheduled');
                              setPickupSlot(e.target.value);
                            }
                          }}
                          className="rounded-full border border-brand-border bg-brand-bg px-3 py-1.5 text-xs text-brand-text"
                        >
                          <option value="">{t.pickupTimeScheduled}</option>
                          {pickupSlots.map((slot) => (
                            <option key={slot} value={slot}>
                              {slot}
                            </option>
                          ))}
                        </select>
                      ) : null}
                    </div>
                  ) : (
                    <div className="mt-3 space-y-2">
                      <input
                        type="text"
                        value={addressFormatted}
                        onChange={(e) => {
                          setAddressFormatted(e.target.value);
                          setQuote(null);
                        }}
                        placeholder={t.deliveryAddressPlaceholder}
                        className="w-full rounded-xl border border-brand-border bg-brand-bg px-3 py-2 text-sm text-brand-text"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={addressPostal}
                          onChange={(e) => setAddressPostal(e.target.value)}
                          placeholder={t.deliveryPostalPlaceholder}
                          className="rounded-xl border border-brand-border bg-brand-bg px-3 py-2 text-sm text-brand-text"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => void handleEstimateDelivery()}
                          disabled={quoting}
                        >
                          {quoting ? t.estimating : t.estimateDelivery}
                        </Button>
                      </div>
                      <input
                        type="text"
                        value={addressInstructions}
                        onChange={(e) => setAddressInstructions(e.target.value)}
                        placeholder={t.deliveryInstructionsPlaceholder}
                        className="w-full rounded-xl border border-brand-border bg-brand-bg px-3 py-2 text-sm text-brand-text"
                      />
                      {quote ? (
                        <p className="text-xs font-medium text-brand-gold">
                          {t.deliveryFeeLabel}: €{quote.feeEur.toFixed(2)} ·{' '}
                          {fillTemplate(t.etaLabel, { min: String(quote.etaMinutes) })}
                        </p>
                      ) : null}
                      {quoteError ? <p className="text-xs text-red-500">{quoteError}</p> : null}
                      {settings.minDeliveryOrderEur > 0 ? (
                        <p className="text-xs text-brand-text-muted">
                          {fillTemplate(t.minOrderHint, {
                            min: settings.minDeliveryOrderEur.toFixed(2),
                          })}
                        </p>
                      ) : null}
                    </div>
                  )}
                </section>
              ) : null}

              {/* Category chips */}
              <div className="mesa-chip-scroll flex gap-2 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setActiveCatId('all')}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                    activeCatId === 'all'
                      ? 'bg-brand-ink text-brand-on-ink'
                      : 'border border-brand-border bg-brand-card text-brand-text-muted hover:text-brand-ink'
                  }`}
                >
                  {t.allCategories}
                </button>
                {topCategories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setActiveCatId(cat.id)}
                    className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                      activeCatId === cat.id
                        ? 'bg-brand-ink text-brand-on-ink'
                        : 'border border-brand-border bg-brand-card text-brand-text-muted hover:text-brand-ink'
                    }`}
                  >
                    {lang === 'zh'
                      ? cat.name_zh || cat.name_pt || cat.name_en
                      : lang === 'en'
                        ? cat.name_en || cat.name_pt || cat.name_zh
                        : cat.name_pt || cat.name_en || cat.name_zh}
                  </button>
                ))}
              </div>

              {/* Responsive menu grid */}
              <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {visibleItems.map((item) => {
                  const title = resolveMenuItemLocalizedName(item, lang);
                  const price = Number(item.takeaway_price ?? item.price ?? 0);
                  const qty = cart[item.id]?.qty ?? 0;
                  return (
                    <article
                      key={item.id}
                      className={`flex items-center gap-3 rounded-2xl border bg-brand-card p-3 transition-shadow ${
                        qty > 0
                          ? 'border-brand-gold/60 ring-1 ring-brand-gold/25'
                          : 'border-brand-border'
                      }`}
                    >
                      <MenuItemListThumb item={item} size={56} />
                      <div className="min-w-0 flex-1">
                        <h3 className="line-clamp-2 text-sm font-semibold text-brand-ink">
                          {title}
                        </h3>
                        <p className="mt-1 text-sm font-bold tabular-nums text-brand-gold">
                          €{price.toFixed(2)}
                        </p>
                      </div>
                      {!orderingAllowed ? (
                        <span className="shrink-0 rounded-full bg-brand-bg px-2.5 py-1 text-[11px] font-medium text-brand-text-muted">
                          {t.closedShort}
                        </span>
                      ) : qty === 0 ? (
                        <button
                          type="button"
                          onClick={() => updateQty(item, 1)}
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-gold text-base font-bold text-brand-on-ink shadow-sm"
                          aria-label={t.addToCart}
                        >
                          +
                        </button>
                      ) : (
                        <div className="flex shrink-0 items-center gap-1 rounded-full border border-brand-border bg-brand-bg px-1.5 py-1">
                          <button
                            type="button"
                            onClick={() => updateQty(item, -1)}
                            className="flex h-7 w-7 items-center justify-center rounded-full text-sm font-bold text-brand-ink"
                          >
                            −
                          </button>
                          <span className="min-w-5 text-center text-sm font-semibold tabular-nums text-brand-ink">
                            {qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateQty(item, 1)}
                            className="flex h-7 w-7 items-center justify-center rounded-full text-sm font-bold text-brand-ink"
                          >
                            +
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}
              </section>
            </div>

            {/* Right sticky sidebar on desktop */}
            <aside className="hidden lg:sticky lg:top-4 lg:block">
              {orderingAllowed ? (
                <div className="rounded-2xl border border-brand-border bg-brand-card p-5 shadow-sm">
                  <div className="flex items-center justify-between border-b border-brand-border/70 pb-3">
                    <h2 className="text-sm font-bold text-brand-ink">{t.orderSummaryTitle}</h2>
                    {cartCount > 0 ? (
                      <span className="rounded-full bg-brand-bg px-2 py-0.5 text-[11px] font-medium text-brand-text-muted">
                        {fillTemplate(t.itemCount, { count: String(cartCount) })}
                      </span>
                    ) : null}
                  </div>

                  {cartList.length === 0 ? (
                    <p className="py-8 text-center text-xs text-brand-text-muted">{t.emptyCart}</p>
                  ) : (
                    <>
                      <div className="mt-3 max-h-64 space-y-2.5 overflow-y-auto pr-1 text-xs">
                        {cartList.map(({ item, qty }) => {
                          const unit = Number(item.takeaway_price ?? item.price ?? 0);
                          return (
                            <div key={item.id} className="flex items-start justify-between gap-2">
                              <span className="min-w-0 flex-1 text-brand-text">
                                <strong className="tabular-nums text-brand-ink">{qty}×</strong>{' '}
                                {resolveMenuItemLocalizedName(item, lang)}
                              </span>
                              <span className="shrink-0 font-semibold tabular-nums text-brand-ink">
                                €{(unit * qty).toFixed(2)}
                              </span>
                            </div>
                          );
                        })}
                      </div>

                      <div className="mt-4 space-y-1.5 border-t border-brand-border/70 pt-3 text-xs text-brand-text-muted">
                        <div className="flex justify-between">
                          <span>{t.subtotal}</span>
                          <span className="tabular-nums text-brand-text">
                            €{subtotalEur.toFixed(2)}
                          </span>
                        </div>
                        {settings.packagingFeeEur > 0 ? (
                          <div className="flex justify-between">
                            <span>{t.packagingFee}</span>
                            <span className="tabular-nums text-brand-text">
                              €{settings.packagingFeeEur.toFixed(2)}
                            </span>
                          </div>
                        ) : null}
                        {fulfillment === 'delivery' && quote ? (
                          <div className="flex justify-between">
                            <span>{t.deliveryFee}</span>
                            <span className="tabular-nums text-brand-text">
                              €{deliveryFeeEur.toFixed(2)}
                            </span>
                          </div>
                        ) : null}
                        <div className="flex justify-between pt-2 text-sm font-bold text-brand-ink">
                          <span>{t.total}</span>
                          <span className="tabular-nums">€{totalEur.toFixed(2)}</span>
                        </div>
                      </div>

                      <Button className="mt-4 w-full" onClick={() => setCheckoutOpen(true)}>
                        {fillTemplate(t.cartButton, {
                          count: String(cartCount),
                          total: totalEur.toFixed(2),
                        })}
                      </Button>
                    </>
                  )}
                </div>
              ) : (
                <div className="rounded-2xl border border-brand-border bg-brand-card p-5 shadow-sm">
                  <div className="mb-3">
                    <h2 className="text-sm font-bold text-brand-ink">
                      {openGate.reason === 'closed' ? t.closedTitle : t.pausedTitle}
                    </h2>
                    {nextOpenLabel ? (
                      <p className="mt-0.5 text-xs font-medium text-brand-gold">{nextOpenLabel}</p>
                    ) : null}
                  </div>
                  <CustomerStorefrontWeekHoursList
                    weekHours={model.weekHours}
                    todayWeekday={model.todayWeekday}
                    lang={lang}
                  />
                  {model.address || model.phone ? (
                    <div className="mt-4 border-t border-brand-border/70 pt-3.5">
                      {model.address ? (
                        <p className="text-xs text-brand-text-muted">{model.address}</p>
                      ) : null}
                      {model.phone ? (
                        <a
                          href={`tel:${model.phone.replace(/\s+/g, '')}`}
                          className="mt-3 flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-brand-ink text-xs font-semibold text-brand-on-ink"
                        >
                          <span aria-hidden>☎</span>
                          {t.callStore} ({model.phone})
                        </a>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              )}
            </aside>
          </div>

          {/* Mobile sticky bottom CTA */}
          {orderingAllowed && cartCount > 0 ? (
            <div className="fixed inset-x-0 bottom-0 z-20 border-t border-brand-border bg-brand-card/95 p-3 backdrop-blur lg:hidden">
              <div className="mx-auto max-w-xl">
                {settings.packagingFeeEur > 0 ? (
                  <p className="mb-1.5 text-center text-[11px] text-brand-text-muted">
                    {fillTemplate(t.packagingFeeNotice, {
                      fee: settings.packagingFeeEur.toFixed(2),
                    })}
                  </p>
                ) : null}
                <Button className="w-full" onClick={() => setCheckoutOpen(true)}>
                  {fillTemplate(t.cartButton, {
                    count: String(cartCount),
                    total: totalEur.toFixed(2),
                  })}
                </Button>
              </div>
            </div>
          ) : !orderingAllowed && restaurant.phone ? (
            <div className="fixed inset-x-0 bottom-0 z-20 border-t border-brand-border bg-brand-card/95 p-3 backdrop-blur lg:hidden">
              <a
                href={`tel:${restaurant.phone.replace(/\s+/g, '')}`}
                className="mx-auto flex min-h-11 max-w-xl items-center justify-center gap-1.5 rounded-xl bg-brand-ink px-5 text-sm font-semibold text-brand-on-ink"
              >
                <span aria-hidden>☎</span>
                {t.callStore} ({restaurant.phone})
              </a>
            </div>
          ) : null}

          {/* Checkout drawer */}
          {orderingAllowed && checkoutOpen ? (
            <div className="fixed inset-0 z-30 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4">
              <form
                onSubmit={handleSubmitOrder}
                className="max-h-[90dvh] w-full max-w-[32rem] overflow-y-auto rounded-t-2xl bg-brand-card p-5 shadow-xl sm:rounded-2xl"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-bold text-brand-ink">{t.checkoutTitle}</h2>
                  <button
                    type="button"
                    onClick={() => setCheckoutOpen(false)}
                    className="rounded-lg px-2 py-1 text-sm text-brand-text-muted"
                  >
                    ✕
                  </button>
                </div>

                <div className="mt-4 space-y-3">
                  <div>
                    <label className="text-xs font-medium text-brand-text-muted">{t.nameLabel}</label>
                    <input
                      type="text"
                      required
                      value={guestName}
                      onChange={(e) => setGuestName(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-brand-border bg-brand-bg px-3 py-2 text-sm text-brand-text"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-brand-text-muted">{t.phoneLabel}</label>
                    <input
                      type="tel"
                      required
                      value={guestPhone}
                      onChange={(e) => setGuestPhone(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-brand-border bg-brand-bg px-3 py-2 text-sm text-brand-text"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-xs font-medium text-brand-text-muted">{t.nifLabel}</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={9}
                        value={guestNif}
                        onChange={(e) => setGuestNif(e.target.value.replace(/\D/g, ''))}
                        className="mt-1 w-full rounded-xl border border-brand-border bg-brand-bg px-3 py-2 text-sm text-brand-text"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-brand-text-muted">{t.emailLabel}</label>
                      <input
                        type="email"
                        value={guestEmail}
                        onChange={(e) => setGuestEmail(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-brand-border bg-brand-bg px-3 py-2 text-sm text-brand-text"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-brand-text-muted">{t.noteLabel}</label>
                    <input
                      type="text"
                      value={guestNote}
                      onChange={(e) => setGuestNote(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-brand-border bg-brand-bg px-3 py-2 text-sm text-brand-text"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-medium text-brand-text-muted">
                      {t.paymentMethodLabel}
                    </label>
                    <div className="mt-1 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('mbway')}
                        className={`rounded-xl border py-2 text-sm font-semibold ${
                          paymentMethod === 'mbway'
                            ? 'border-brand-gold bg-brand-gold/15 text-brand-ink'
                            : 'border-brand-border text-brand-text-muted'
                        }`}
                      >
                        {t.paymentMbway}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('card')}
                        className={`rounded-xl border py-2 text-sm font-semibold ${
                          paymentMethod === 'card'
                            ? 'border-brand-gold bg-brand-gold/15 text-brand-ink'
                            : 'border-brand-border text-brand-text-muted'
                        }`}
                      >
                        {t.paymentCard}
                      </button>
                    </div>
                    <p className="mt-1.5 text-[11px] text-brand-text-muted">{t.paymentMockHint}</p>
                  </div>
                </div>

                <div className="mt-4 space-y-1 border-t border-brand-border pt-3 text-sm">
                  <div className="flex justify-between text-brand-text-muted">
                    <span>{t.subtotal}</span>
                    <span>€{subtotalEur.toFixed(2)}</span>
                  </div>
                  {settings.packagingFeeEur > 0 ? (
                    <div className="flex justify-between text-brand-text-muted">
                      <span>{t.packagingFee}</span>
                      <span>€{settings.packagingFeeEur.toFixed(2)}</span>
                    </div>
                  ) : null}
                  {fulfillment === 'delivery' ? (
                    <div className="flex justify-between text-brand-text-muted">
                      <span>{t.deliveryFee}</span>
                      <span>€{deliveryFeeEur.toFixed(2)}</span>
                    </div>
                  ) : null}
                  <div className="flex justify-between pt-1 text-base font-bold text-brand-ink">
                    <span>{t.total}</span>
                    <span>€{totalEur.toFixed(2)}</span>
                  </div>
                </div>

                {submitError ? <p className="mt-2 text-xs text-red-500">{submitError}</p> : null}

                <Button type="submit" className="mt-4 w-full" disabled={submitting}>
                  {submitting
                    ? t.submitting
                    : fillTemplate(t.payAndOrder, { total: totalEur.toFixed(2) })}
                </Button>
              </form>
            </div>
          ) : null}
        </div>
      )}
    </main>
  );
}
