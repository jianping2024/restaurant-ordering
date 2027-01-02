'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { holdWebAppReload } from '@mesa/shared/web-app-build-reconcile';
import {
  CustomerStorefrontWeekHoursList,
  formatCustomerStorefrontNextOpen,
} from '@/components/menu/CustomerStorefrontBand';
import {
  CustomerMenuStorefrontScroll,
  customerMenuCategoryScrollModeForStorefront,
} from '@/components/menu/CustomerMenuStorefrontScroll';
import { MemberEntryLink } from '@/components/member/MemberEntryLink';
import { MemberJoinAfterOrder } from '@/components/member/MemberJoinCard';
import { TakeawayCheckoutSummary } from '@/components/online-takeaway/TakeawayCheckoutSummary';
import { useTakeawayCouponPicker } from '@/components/online-takeaway/useTakeawayCouponPicker';
import { CustomerMenuCategoryNav } from '@/components/menu/CustomerMenuCategoryNav';
import { CustomerMenuBottomSheet } from '@/components/menu/CustomerMenuBottomSheet';
import { CustomerMenuItemDetailSheet } from '@/components/menu/CustomerMenuItemDetailSheet';
import { CustomerRecommendedRail } from '@/components/menu/CustomerRecommendedRail';
import { MenuItemCard } from '@/components/menu/MenuItemCard';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { AppearanceChromeGroup } from '@/components/ui/AppearanceChromeGroup';
import { Button, buttonClasses } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { NativeSelect } from '@/components/ui/NativeSelect';
import { PhoneInput } from '@/components/ui/PhoneInput';
import { composeE164Phone, DEFAULT_PHONE_DIAL } from '@/lib/phone-input';
import {
  CUSTOMER_MENU_SHELL_WIDTH_CLASS,
  customerMenuShellRootClass,
} from '@/lib/customer-menu-chrome-layout';
import { customerBottomDockSurfaceClass } from '@/lib/customer-menu-bottom-bar-layout';
import { CUSTOMER_MENU_ITEM_LIST_CLASS } from '@/lib/menu-item-card-layout';
import {
  mesaSelectionChipShellClass,
  mesaSelectionChipSoftClass,
} from '@/lib/mesa-selection-chip';
import {
  menuItemWithChannelDisplayPrice,
  type TablePriced,
} from '@/lib/instore-takeaway';
import {
  customerMenuNavTopCategories,
  resolveCustomerMenuCatalogView,
} from '@/lib/menu-recommended';
import { getMenuCategoryLabel } from '@/lib/menu-admin';
import type { MenuNotePresetCatalog } from '@/lib/menu-note-presets';
import { MENU_PAGE_MESSAGES } from '@/lib/i18n/menu-page-messages';
import {
  buildCustomerStorefrontBandModel,
  type CustomerStorefrontRestaurantFields,
} from '@/lib/customer-storefront-model';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getOnlineTakeawayMessages } from '@/lib/i18n/online-takeaway-messages';
import { resolveMenuItemLocalizedName } from '@/lib/menu-item-display';
import { mintBrowserUuid } from '@/lib/browser-uuid';
import {
  isOnlineTakeawayOrderTerminal,
  onlineTakeawayTodayPickupSlots,
  type GuestOnlineTakeawayOrderView,
  type OnlineTakeawayOrderStatus,
  type OnlineTakeawaySettings,
} from '@/lib/online-takeaway/online-takeaway-rules';
import { normalizePortugueseNif, validatePortugueseNif } from '@/lib/pt-nif';
import { isValidE164Phone } from '@/lib/phone-input';
import { isValidEmail } from '@/lib/form-validation';
import { createGuestClient } from '@/lib/supabase/guest-client';
import {
  buildWhatsAppOrderUrl,
  formatWhatsAppTakeawayMessage,
  resolveStoreWhatsAppPhone,
} from '@/lib/online-takeaway/whatsapp-order';
import type { RestaurantBusinessHours } from '@/lib/restaurant-business-hours';
import type { GuestOnlineTakeawayOpenGate } from '@/lib/online-takeaway/online-takeaway-server';
import type { RestaurantTimeZone } from '@/lib/zoned-time';
import type { Language, MenuCategory, MenuItem } from '@/types';

const EMPTY_NOTE_PRESET_CATALOG: MenuNotePresetCatalog = { groups: [] };

type Props = {
  slug: string;
  /** Store has the membership program. */
  memberEntry: boolean;
  restaurant: CustomerStorefrontRestaurantFields;
  openGate: GuestOnlineTakeawayOpenGate;
  hours: RestaurantBusinessHours;
  settings: OnlineTakeawaySettings;
  categories: MenuCategory[];
  items: MenuItem[];
  recommendedItemIds?: string[];
  listMotionEnabled?: boolean;
  source: string | null;
  initialTrackId: string | null;
  initialTrackToken: string | null;
};

type CartEntry = {
  item: TablePriced<MenuItem>;
  qty: number;
};

const TRACK_STORAGE_KEY_PREFIX = 'mesa-online-takeaway-track:';

type SubmittedContact = {
  guest_name: string;
  guest_phone: string;
  guest_nif: string | null;
};

function syncTrackingUrlParams(ref: { id: string; token: string } | null) {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (ref) {
      url.searchParams.set('track', ref.id);
      url.searchParams.set('token', ref.token);
    } else {
      url.searchParams.delete('track');
      url.searchParams.delete('token');
    }
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // ignore history API errors
  }
}

function buildTrackingShareUrl(ref: { id: string; token: string } | null): string | null {
  if (!ref || typeof window === 'undefined') return null;
  const url = new URL(window.location.pathname, window.location.origin);
  url.searchParams.set('track', ref.id);
  url.searchParams.set('token', ref.token);
  return url.toString();
}

export function OnlineTakeawayGuestPage({
  slug,
  memberEntry,
  restaurant,
  openGate,
  hours,
  settings,
  categories,
  items,
  recommendedItemIds = [],
  listMotionEnabled = false,
  source,
  initialTrackId,
  initialTrackToken,
}: Props) {
  const { lang } = useLanguage();
  const menuLang: Language = lang === 'zh' || lang === 'en' ? lang : 'pt';
  const menuT = MENU_PAGE_MESSAGES[menuLang];
  const t = getOnlineTakeawayMessages(lang).guest;
  const model = buildCustomerStorefrontBandModel(restaurant);

  const [trackRef, setTrackRef] = useState<{ id: string; token: string } | null>(
    initialTrackId && initialTrackToken
      ? { id: initialTrackId, token: initialTrackToken }
      : null,
  );
  const [trackedOrder, setTrackedOrder] = useState<GuestOnlineTakeawayOrderView | null>(null);
  const [submittedContact, setSubmittedContact] = useState<SubmittedContact | null>(null);
  const [trackLoading, setTrackLoading] = useState(false);
  const copiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
    };
  }, []);

  const clearTrackingState = useCallback(() => {
    try {
      localStorage.removeItem(`${TRACK_STORAGE_KEY_PREFIX}${slug}`);
    } catch {
      // ignore
    }
    syncTrackingUrlParams(null);
    setTrackRef(null);
    setTrackedOrder(null);
    setSubmittedContact(null);
  }, [slug]);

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

  const trackInFlightRef = useRef(false);
  const trackQueuedRef = useRef(false);
  const lastTrackFetchAtRef = useRef(0);

  const fetchTrackedOrder = useCallback(async (opts?: { resume?: boolean }) => {
    if (!trackRef) return;
    if (trackInFlightRef.current) {
      // Queue non-resume triggers (e.g. Realtime broadcast) so an in-flight GET never drops a newer status.
      if (!opts?.resume) trackQueuedRef.current = true;
      return;
    }
    if (
      opts?.resume &&
      lastTrackFetchAtRef.current > 0 &&
      Date.now() - lastTrackFetchAtRef.current < 2000
    ) {
      return;
    }
    trackInFlightRef.current = true;
    setTrackLoading(true);
    try {
      const res = await fetch(
        `/api/restaurants/${encodeURIComponent(slug)}/customer/online-takeaway/orders/${encodeURIComponent(trackRef.id)}?token=${encodeURIComponent(trackRef.token)}`,
        { cache: 'no-store' },
      );
      lastTrackFetchAtRef.current = Date.now();
      if (res.status === 404 || res.status === 400) {
        clearTrackingState();
        return;
      }
      if (res.ok) {
        const data = (await res.json()) as { order?: GuestOnlineTakeawayOrderView };
        if (data.order) setTrackedOrder(data.order);
      }
    } finally {
      trackInFlightRef.current = false;
      setTrackLoading(false);
      if (trackQueuedRef.current) {
        trackQueuedRef.current = false;
        void fetchTrackedOrder();
      }
    }
  }, [slug, trackRef, clearTrackingState]);

  useEffect(() => {
    void fetchTrackedOrder();
  }, [fetchTrackedOrder]);

  const isTrackingTerminal = trackedOrder
    ? isOnlineTakeawayOrderTerminal(trackedOrder.status)
    : false;
  const activeRealtimeChannel =
    trackRef && trackedOrder && !isTrackingTerminal ? trackedOrder.realtimeChannel : null;

  // Live doorbell via opaque Broadcast channel; disconnects as soon as the order reaches a terminal status.
  useEffect(() => {
    if (!activeRealtimeChannel) return;
    const supabase = createGuestClient();
    const channel = supabase
      .channel(activeRealtimeChannel)
      .on('broadcast', { event: 'status_changed' }, () => {
        void fetchTrackedOrder();
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [activeRealtimeChannel, fetchTrackedOrder]);

  // Foreground catch-up (e.g. returning from WhatsApp or waking the phone after a drop).
  useEffect(() => {
    if (!trackRef || isTrackingTerminal) return;
    const onResume = () => {
      if (document.visibilityState === 'visible') {
        void fetchTrackedOrder({ resume: true });
      }
    };
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('focus', onResume);
    return () => {
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('focus', onResume);
    };
  }, [trackRef, isTrackingTerminal, fetchTrackedOrder]);

  // Ordering state (pickup-only while on WhatsApp flow)
  const [pickupTimeMode, setPickupTimeMode] = useState<'asap' | 'scheduled'>('asap');
  const [pickupSlot, setPickupSlot] = useState<string>('');
  const [activeTopId, setActiveTopId] = useState<string>('');
  const [activeSubpath, setActiveSubpath] = useState<string>('');
  const [cart, setCart] = useState<Record<string, CartEntry>>({});
  const [itemNotes, setItemNotes] = useState<Record<string, string>>({});
  const [detailItemId, setDetailItemId] = useState<string | null>(null);
  const cartHasItems = Object.keys(cart).length > 0;
  // The cart lives only in this page: do not let a new build reload it away.
  useEffect(() => (cartHasItems ? holdWebAppReload() : undefined), [cartHasItems]);
  const [checkoutOpen, setCheckoutOpen] = useState(false);

  // Checkout form
  const [guestName, setGuestName] = useState('');
  const [guestDial, setGuestDial] = useState(DEFAULT_PHONE_DIAL);
  const [guestPhone, setGuestPhone] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestNif, setGuestNif] = useState('');
  const [guestNote, setGuestNote] = useState('');
  const [touchedFields, setTouchedFields] = useState<
    Partial<Record<'name' | 'phone' | 'nif' | 'email', boolean>>
  >({});
  const nameInputRef = useRef<HTMLInputElement>(null);
  const phoneInputRef = useRef<HTMLInputElement>(null);
  const nifInputRef = useRef<HTMLInputElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const [copiedOrder, setCopiedOrder] = useState(false);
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

  const pricedItems = useMemo<TablePriced<MenuItem>[]>(
    () =>
      items.map((item) =>
        menuItemWithChannelDisplayPrice(item, {
          channel: 'takeaway',
          buffetId: null,
          buffetPrices: {},
        }),
      ),
    [items],
  );
  const pricedItemById = useMemo(
    () => new Map(pricedItems.map((item) => [item.id, item])),
    [pricedItems],
  );

  const catalogView = useMemo(
    () =>
      resolveCustomerMenuCatalogView({
        menuCategories: categories,
        menuItems: pricedItems,
        recommendedItemIds,
        menuAvailability: null,
        activeTopId,
        activeSubpath,
        orderingChannel: 'takeaway',
        tableBuffet: null,
      }),
    [categories, pricedItems, recommendedItemIds, activeTopId, activeSubpath],
  );

  const cartList = useMemo(() => Object.values(cart).filter((e) => e.qty > 0), [cart]);
  const cartCount = useMemo(() => cartList.reduce((sum, e) => sum + e.qty, 0), [cartList]);
  const navTopCategories = useMemo(
    () =>
      customerMenuNavTopCategories(
        catalogView,
        (cat) => getMenuCategoryLabel(cat, menuLang),
        cartList.map((entry) => ({ menuItemId: entry.item.id, qty: entry.qty })),
      ),
    [catalogView, menuLang, cartList],
  );
  const navSubCategories = useMemo(
    () =>
      catalogView.subCategories.map((cat) => ({
        id: cat.id,
        label: getMenuCategoryLabel(cat, menuLang),
      })),
    [catalogView.subCategories, menuLang],
  );

  const detailItem = useMemo(
    () => (detailItemId ? pricedItems.find((i) => i.id === detailItemId) ?? null : null),
    [detailItemId, pricedItems],
  );

  const subtotalEur = useMemo(
    () =>
      Number(
        cartList
          .reduce((sum, e) => sum + e.item.price * e.qty, 0)
          .toFixed(2),
      ),
    [cartList],
  );
  const couponPicker = useTakeawayCouponPicker({
    slug,
    memberEntry: Boolean(memberEntry),
    open: checkoutOpen,
    cartList,
  });
  const couponDiscountEur = couponPicker.discountEur;
  const totalEur = Number(
    (subtotalEur + settings.packagingFeeEur - couponDiscountEur).toFixed(2),
  );
  const categoryScrollMode = customerMenuCategoryScrollModeForStorefront(true, restaurant);

  function updateQty(item: MenuItem, delta: number) {
    const priced = pricedItemById.get(item.id);
    if (!priced) return;
    setCart((prev) => {
      const current = prev[priced.id]?.qty ?? 0;
      const next = Math.max(0, Math.min(99, current + delta));
      if (next === 0) {
        const copy = { ...prev };
        delete copy[priced.id];
        return copy;
      }
      return { ...prev, [priced.id]: { item: priced, qty: next } };
    });
  }

  function getCheckoutFieldError(field: 'name' | 'phone' | 'nif' | 'email'): string | null {
    if (field === 'name') {
      return guestName.trim() ? null : t.invalidName;
    }
    if (field === 'phone') {
      const composed = composeE164Phone(guestDial, guestPhone);
      return isValidE164Phone(composed) ? null : t.invalidPhone;
    }
    if (field === 'nif') {
      return !guestNif.trim() || validatePortugueseNif(guestNif) ? null : t.invalidNif;
    }
    const email = guestEmail.trim();
    return !email || isValidEmail(email) ? null : t.invalidEmail;
  }

  function markFieldTouched(field: 'name' | 'phone' | 'nif' | 'email') {
    setTouchedFields((prev) => (prev[field] ? prev : { ...prev, [field]: true }));
  }

  async function handleSubmitOrder(e: React.FormEvent) {
    e.preventDefault();
    setSubmitError(null);

    const fieldOrder: Array<'name' | 'phone' | 'nif' | 'email'> = ['name', 'phone', 'nif', 'email'];
    const fieldRefs = {
      name: nameInputRef,
      phone: phoneInputRef,
      nif: nifInputRef,
      email: emailInputRef,
    };
    setTouchedFields({ name: true, phone: true, nif: true, email: true });
    for (const field of fieldOrder) {
      const err = getCheckoutFieldError(field);
      if (err) {
        setSubmitError(err);
        fieldRefs[field].current?.focus();
        return;
      }
    }

    const composedPhone = composeE164Phone(guestDial, guestPhone);

    setSubmitting(true);
    try {
      const res = await fetch(
        `/api/restaurants/${encodeURIComponent(slug)}/customer/online-takeaway/orders`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            clientRequestId,
            fulfillmentType: 'pickup',
            pickupTimeMode,
            pickupSlotTime: pickupTimeMode === 'scheduled' ? pickupSlot : null,
            guestName: guestName.trim(),
            guestPhone: composedPhone,
            guestEmail: guestEmail.trim() || null,
            guestNif: guestNif.trim() || null,
            guestLocale: lang,
            guestNote: guestNote.trim() || null,
            deliveryAddress: null,
            source,
            couponId: couponPicker.activeCouponId,
            items: cartList.map((entry) => ({
              menuItemId: entry.item.id,
              qty: entry.qty,
              note: itemNotes[entry.item.id]?.trim() || null,
            })),
          }),
        },
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        orderId?: string;
        trackingToken?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.orderId || !data.trackingToken) {
        setSubmitError(data.error ?? 'Order failed');
        return;
      }

      const nextRef = { id: data.orderId, token: data.trackingToken };
      try {
        localStorage.setItem(`${TRACK_STORAGE_KEY_PREFIX}${slug}`, JSON.stringify(nextRef));
      } catch {
        // ignore
      }
      syncTrackingUrlParams(nextRef);
      setSubmittedContact({
        guest_name: guestName.trim(),
        guest_phone: composedPhone,
        guest_nif: guestNif.trim() || null,
      });
      setCart({});
      setCheckoutOpen(false);
      setClientRequestId(mintBrowserUuid());
      setTrackRef(nextRef);
    } finally {
      setSubmitting(false);
    }
  }

  function handleStartNewOrder() {
    clearTrackingState();
  }

  function statusLabel(status: OnlineTakeawayOrderStatus): string {
    switch (status) {
      case 'pending_payment':
        return t.trackStatusPending;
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
        return t.trackStatusDeclined;
      case 'cancelled':
        return t.trackStatusCancelled;
      default:
        return status;
    }
  }

  const closedHeading =
    openGate.reason === 'paused'
      ? t.pausedTitle
      : openGate.reason === 'cutoff'
        ? fillTemplate(t.cutoffTitle, { time: openGate.cutoffTime ?? '' })
        : openGate.reason === 'closed'
          ? t.closedTitle
          : t.unavailableTitle;
  const closedBody =
    openGate.reason === 'closed' || openGate.reason === 'cutoff'
      ? t.closedBrowseBanner
      : t.pausedBody;
  const nextOpenLabel =
    openGate.reason === 'closed' || openGate.reason === 'cutoff'
      ? formatCustomerStorefrontNextOpen(openGate.nextOpen, lang)
      : null;
  const orderingAllowed = openGate.open;

  const storeWhatsAppPhone = resolveStoreWhatsAppPhone(settings, restaurant.phone);
  const trackingShareUrl = buildTrackingShareUrl(trackRef);
  const whatsappMessage = trackedOrder
    ? formatWhatsAppTakeawayMessage(
        {
          ...trackedOrder,
          guest_name: submittedContact?.guest_name,
          guest_phone: submittedContact?.guest_phone,
          guest_nif: submittedContact?.guest_nif,
        },
        {
          storeName: restaurant.name,
          locale: trackedOrder.guest_locale ?? lang,
          trackingUrl: trackingShareUrl,
        },
      )
    : '';
  const whatsappUrl =
    trackedOrder && storeWhatsAppPhone
      ? buildWhatsAppOrderUrl(storeWhatsAppPhone, whatsappMessage)
      : null;

  async function handleCopyOrderMessage() {
    if (!whatsappMessage) return;
    try {
      await navigator.clipboard.writeText(whatsappMessage);
      setCopiedOrder(true);
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = window.setTimeout(() => setCopiedOrder(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <main className={`${customerMenuShellRootClass} flex h-dvh flex-col bg-brand-bg`}>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div className="pointer-events-none absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-30">
          <div className="pointer-events-auto flex items-center gap-2">
            {memberEntry ? <MemberEntryLink slug={slug} source="order" /> : null}
            <AppearanceChromeGroup />
          </div>
        </div>
        <CustomerMenuStorefrontScroll restaurant={restaurant} lang={lang} enabled>
          {/* Tracking view */}
          {trackRef && trackedOrder ? (
            <section className="mx-3 my-4 max-w-2xl rounded-2xl border border-brand-border bg-brand-card p-5 shadow-sm lg:mx-auto">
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
              </div>

              {trackedOrder.status === 'pending_payment' ? (
                <div className="mt-4 rounded-xl border border-brand-gold/40 bg-brand-gold/10 p-4">
                  <p className="text-xs font-medium text-brand-ink">
                    {whatsappUrl ? t.whatsappHint : t.whatsappNoPhone}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {whatsappUrl ? (
                      <a
                        href={whatsappUrl}
                        target="_blank"
                        rel="noreferrer"
                        className={buttonClasses({ variant: 'gold', size: 'md', className: 'flex-1' })}
                      >
                        {t.whatsappSendBtn}
                      </a>
                    ) : null}
                    <Button
                      type="button"
                      variant="outline"
                      className={whatsappUrl ? '' : 'flex-1'}
                      onClick={() => void handleCopyOrderMessage()}
                    >
                      {copiedOrder ? t.whatsappCopied : t.whatsappCopyBtn}
                    </Button>
                  </div>
                  <details className="mt-3">
                    <summary className="cursor-pointer text-xs text-brand-text-muted">
                      {t.whatsappPreviewLabel}
                    </summary>
                    <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-brand-card p-3 font-sans text-xs text-brand-text">
                      {whatsappMessage}
                    </pre>
                  </details>
                </div>
              ) : null}

              <div className="mt-4 space-y-2 border-t border-brand-border pt-3 text-sm">
                {trackedOrder.items_snapshot.map((line, idx) => (
                  <div key={`${line.menuItemId}-${idx}`} className="flex justify-between gap-2">
                    <span className="text-brand-text">
                      <span className="tabular-nums">{line.qty}×</span>{' '}
                      {resolveMenuItemLocalizedName(
                        { name_pt: line.namePt, name_en: line.nameEn, name_zh: line.nameZh },
                        menuLang,
                      )}
                    </span>
                    <span className="font-medium tabular-nums text-brand-ink">
                      €{line.lineTotalEur.toFixed(2)}
                    </span>
                  </div>
                ))}
                {Number(trackedOrder.packaging_fee_eur) > 0 ? (
                  <div className="flex justify-between gap-2 text-brand-text-muted">
                    <span>{t.packagingFee}</span>
                    <span className="tabular-nums">
                      €{Number(trackedOrder.packaging_fee_eur).toFixed(2)}
                    </span>
                  </div>
                ) : null}
                {Number(trackedOrder.delivery_fee_eur) > 0 ? (
                  <div className="flex justify-between gap-2 text-brand-text-muted">
                    <span>{t.deliveryFee}</span>
                    <span className="tabular-nums">
                      €{Number(trackedOrder.delivery_fee_eur).toFixed(2)}
                    </span>
                  </div>
                ) : null}
                <div className="flex justify-between border-t border-brand-border pt-2 font-bold text-brand-ink">
                  <span>{t.total}</span>
                  <span className="tabular-nums">€{Number(trackedOrder.total_eur).toFixed(2)}</span>
                </div>
              </div>

              {memberEntry && submittedContact ? (
                <div className="mt-4">
                  <MemberJoinAfterOrder
                    slug={slug}
                    source="order"
                    dismissKey={trackedOrder.order_code}
                    contact={{
                      name: submittedContact.guest_name,
                      phone: submittedContact.guest_phone,
                    }}
                  />
                </div>
              ) : null}

              <div className="mt-5 flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  loading={trackLoading}
                  aria-label="refresh"
                  onClick={() => void fetchTrackedOrder()}
                >
                  ↻
                </Button>
                <Button type="button" className="flex-1" onClick={handleStartNewOrder}>
                  {t.newOrderBtn}
                </Button>
              </div>
            </section>
          ) : (
            <div className="pb-28 lg:pb-12">
              {/* Closed / paused notice banner — menu remains browsable below */}
              {!orderingAllowed ? (
                <section className="mx-3 mt-3 flex items-center justify-between gap-3 rounded-2xl border border-brand-gold/40 bg-brand-gold/10 px-4 py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      aria-hidden
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-brand-gold/20 text-sm text-brand-gold"
                    >
                      ◷
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <h2 className="text-sm font-bold text-brand-ink">{closedHeading}</h2>
                        {nextOpenLabel ? (
                          <span className="whitespace-nowrap text-xs font-semibold text-brand-gold">
                            {nextOpenLabel}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-xs leading-snug text-brand-text-muted">
                        {closedBody}
                      </p>
                    </div>
                  </div>
                  {restaurant.phone ? (
                    <a
                      href={`tel:${restaurant.phone.replace(/\s+/g, '')}`}
                      className={buttonClasses({
                        variant: 'gold',
                        size: 'sm',
                        className: 'hidden shrink-0 whitespace-nowrap sm:inline-flex',
                      })}
                    >
                      {t.callStore}
                    </a>
                  ) : null}
                </section>
              ) : null}

              {/* Pickup time toolbar (uniform h-9 baseline, shared selection chip + NativeSelect) */}
              {orderingAllowed ? (
                <section className="mx-3 mt-3 rounded-2xl border border-brand-border bg-brand-card px-4 py-3 shadow-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-brand-ink">{t.pickup}</span>
                    <button
                      type="button"
                      aria-pressed={pickupTimeMode === 'asap'}
                      onClick={() => setPickupTimeMode('asap')}
                      className={`inline-flex h-9 items-center px-3.5 text-xs font-semibold tabular-nums ${mesaSelectionChipShellClass} ${mesaSelectionChipSoftClass(pickupTimeMode === 'asap')}`}
                    >
                      {fillTemplate(t.pickupTimeAsap, { min: String(settings.prepMinutes) })}
                    </button>
                    {pickupSlots.length > 0 ? (
                      <div className="min-w-[10rem]">
                        <NativeSelect
                          variant="compact"
                          aria-label={t.pickupTimeScheduled}
                          value={pickupTimeMode === 'scheduled' ? pickupSlot : ''}
                          onChange={(e) => {
                            if (e.target.value) {
                              setPickupTimeMode('scheduled');
                              setPickupSlot(e.target.value);
                            } else {
                              setPickupTimeMode('asap');
                            }
                          }}
                          className="h-9 rounded-full text-xs"
                        >
                          <option value="">{t.pickupTimeScheduled}</option>
                          {pickupSlots.map((slot) => (
                            <option key={slot} value={slot}>
                              {slot}
                            </option>
                          ))}
                        </NativeSelect>
                      </div>
                    ) : null}
                  </div>
                </section>
              ) : null}

              <div className="mt-3 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
                {/* Left: sole CustomerMenuCategoryNav (3D vertical rail + sticky subchips + cards) */}
                <CustomerMenuCategoryNav
                  topCategories={navTopCategories}
                  activeTopId={catalogView.currentTopId}
                  onSelectTop={(id) => {
                    setActiveTopId(id);
                    setActiveSubpath('');
                  }}
                  subCategories={navSubCategories}
                  activeSubpath={catalogView.currentSubpath}
                  onSelectSubpath={setActiveSubpath}
                  subcategoryAllLabel={t.allCategories}
                  scrollMode={categoryScrollMode}
                  catalogLeading={
                    catalogView.recommendedItems.length > 0 ? (
                      <CustomerRecommendedRail
                        items={catalogView.recommendedItems}
                        lang={menuLang}
                        title={menuT.recommended}
                        onOpenDetail={(id) => setDetailItemId(id)}
                      />
                    ) : null
                  }
                >
                  <div className={CUSTOMER_MENU_ITEM_LIST_CLASS}>
                    {catalogView.currentItems.map((item) => (
                      <MenuItemCard
                        key={item.id}
                        item={item}
                        lang={menuLang}
                        cartQty={cart[item.id]?.qty ?? 0}
                        incrementDisabled={!orderingAllowed}
                        listMotionEnabled={listMotionEnabled}
                        onOpenDetail={() => setDetailItemId(item.id)}
                        onIncrement={() => {
                          if (orderingAllowed) updateQty(item, 1);
                        }}
                        onDecrement={() => {
                          if (orderingAllowed) updateQty(item, -1);
                        }}
                      />
                    ))}
                  </div>
                </CustomerMenuCategoryNav>

                {/* Right sticky sidebar on desktop */}
                <aside className="hidden pr-3 lg:sticky lg:top-3 lg:block">
                  {orderingAllowed ? (
                    <div className="rounded-2xl border border-brand-border bg-brand-card p-5 shadow-sm">
                      <div className="flex items-center justify-between border-b border-brand-border/70 pb-3">
                        <h2 className="text-sm font-bold text-brand-ink">{t.orderSummaryTitle}</h2>
                        {cartCount > 0 ? (
                          <span className="rounded-full bg-brand-bg px-2 py-0.5 text-[11px] font-medium tabular-nums text-brand-text-muted">
                            {fillTemplate(t.itemCount, { count: String(cartCount) })}
                          </span>
                        ) : null}
                      </div>

                      {cartList.length === 0 ? (
                        <p className="py-8 text-center text-xs text-brand-text-muted">{t.emptyCart}</p>
                      ) : (
                        <>
                          <div className="mt-3 max-h-64 space-y-2.5 overflow-y-auto pr-1 text-xs">
                            {cartList.map(({ item, qty }) => (
                              <div key={item.id} className="flex items-start justify-between gap-2">
                                <span className="min-w-0 flex-1 text-brand-text">
                                  <strong className="tabular-nums text-brand-ink">{qty}×</strong>{' '}
                                  {resolveMenuItemLocalizedName(item, menuLang)}
                                </span>
                                <span className="shrink-0 font-semibold tabular-nums text-brand-ink">
                                  €{(item.price * qty).toFixed(2)}
                                </span>
                              </div>
                            ))}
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
                            {couponDiscountEur > 0 ? (
                              <div className="flex justify-between text-brand-gold">
                                <span>{t.couponDiscount}</span>
                                <span className="tabular-nums">
                                  −€{couponDiscountEur.toFixed(2)}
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
                        <h2 className="text-sm font-bold text-brand-ink">{closedHeading}</h2>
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
                              className={buttonClasses({
                                variant: 'gold',
                                size: 'sm',
                                className: 'mt-3 w-full',
                              })}
                            >
                              {t.callStore} ({model.phone})
                            </a>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  )}
                </aside>
              </div>
            </div>
          )}
        </CustomerMenuStorefrontScroll>
      </div>

      {/* Mobile sticky bottom dock — sole customerBottomDockSurfaceClass (outside scroll container) */}
      {!(trackRef && trackedOrder) && orderingAllowed && cartCount > 0 ? (
        <div
          className={`${customerBottomDockSurfaceClass} ${CUSTOMER_MENU_SHELL_WIDTH_CLASS} px-3 pt-2.5 lg:hidden`}
          data-mesa-bottom-dock=""
        >
          {settings.packagingFeeEur > 0 ? (
            <p className="mb-1.5 text-center text-[11px] tabular-nums text-brand-text-muted">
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
      ) : !(trackRef && trackedOrder) && !orderingAllowed && restaurant.phone ? (
        <div
          className={`${customerBottomDockSurfaceClass} ${CUSTOMER_MENU_SHELL_WIDTH_CLASS} px-3 pt-2.5 lg:hidden`}
          data-mesa-bottom-dock=""
        >
          <a
            href={`tel:${restaurant.phone.replace(/\s+/g, '')}`}
            className={buttonClasses({ variant: 'gold', size: 'md', className: 'w-full' })}
          >
            {t.callStore} ({restaurant.phone})
          </a>
        </div>
      ) : null}

      {/* Checkout bottom sheet — sole CustomerMenuBottomSheet */}
      {!(trackRef && trackedOrder) ? (
        <CustomerMenuBottomSheet
          open={orderingAllowed && checkoutOpen}
          onClose={() => setCheckoutOpen(false)}
          title={t.checkoutTitle}
          footer={
            <Button
              type="submit"
              form="online-takeaway-checkout-form"
              className="w-full"
              loading={submitting}
            >
              {fillTemplate(t.submitOrder, { total: totalEur.toFixed(2) })}
            </Button>
          }
        >
          <form
            id="online-takeaway-checkout-form"
            noValidate
            onSubmit={handleSubmitOrder}
            className="space-y-3 pb-2"
          >
            <Input
              ref={nameInputRef}
              label={t.nameLabel}
              type="text"
              required
              value={guestName}
              error={touchedFields.name ? getCheckoutFieldError('name') ?? undefined : undefined}
              onChange={(e) => setGuestName(e.target.value)}
              onBlur={() => markFieldTouched('name')}
            />
            <div>
              <label
                htmlFor="takeaway-guest-phone"
                className="mb-1 block text-xs font-medium text-brand-text-muted"
              >
                {t.phoneLabel}
              </label>
              <PhoneInput
                ref={phoneInputRef}
                id="takeaway-guest-phone"
                dial={guestDial}
                national={guestPhone}
                required
                invalid={touchedFields.phone && Boolean(getCheckoutFieldError('phone'))}
                onChange={({ dial, national }) => {
                  setGuestDial(dial);
                  setGuestPhone(national);
                }}
                onBlur={() => markFieldTouched('phone')}
              />
              {touchedFields.phone && getCheckoutFieldError('phone') ? (
                <p className="mt-1 text-xs mesa-text-danger">{getCheckoutFieldError('phone')}</p>
              ) : null}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                ref={nifInputRef}
                label={t.nifLabel}
                placeholder={t.nifPlaceholder}
                type="text"
                inputMode="numeric"
                maxLength={9}
                value={guestNif}
                error={touchedFields.nif ? getCheckoutFieldError('nif') ?? undefined : undefined}
                onChange={(e) => setGuestNif(normalizePortugueseNif(e.target.value))}
                onBlur={() => markFieldTouched('nif')}
              />
              <Input
                ref={emailInputRef}
                label={t.emailLabel}
                type="email"
                value={guestEmail}
                error={touchedFields.email ? getCheckoutFieldError('email') ?? undefined : undefined}
                onChange={(e) => setGuestEmail(e.target.value)}
                onBlur={() => markFieldTouched('email')}
              />
            </div>
            <Input
              label={t.noteLabel}
              type="text"
              value={guestNote}
              onChange={(e) => setGuestNote(e.target.value)}
            />
            <p className="text-xs leading-relaxed text-brand-text-muted">{t.privacy}</p>

            <div className="rounded-xl border border-brand-gold/40 bg-brand-gold/10 px-3 py-2.5">
              <p className="text-xs text-brand-ink">{t.whatsappPaymentHint}</p>
            </div>

            <TakeawayCheckoutSummary
              showCoupons={Boolean(memberEntry)}
              choices={couponPicker.choices}
              limits={couponPicker.limits}
              submitting={submitting}
              onToggleCoupon={(id, checked) => couponPicker.setSelectedCouponId(checked ? id : null)}
              subtotalEur={subtotalEur}
              packagingFeeEur={settings.packagingFeeEur}
              couponDiscountEur={couponDiscountEur}
              totalEur={totalEur}
              labels={t}
            />

            {submitError ? <p className="text-xs text-red-500">{submitError}</p> : null}
          </form>
        </CustomerMenuBottomSheet>
      ) : null}

      <CustomerMenuItemDetailSheet
        open={Boolean(detailItem)}
        item={detailItem}
        items={catalogView.currentItems}
        onSelectItem={(id) => setDetailItemId(id)}
        lang={menuLang}
        cartQty={detailItem ? cart[detailItem.id]?.qty ?? 0 : 0}
        treatZeroAsFree={false}
        incrementDisabled={!orderingAllowed}
        notePresetCatalog={EMPTY_NOTE_PRESET_CATALOG}
        note={detailItem ? itemNotes[detailItem.id] ?? '' : ''}
        selectedNotePresetIds={[]}
        onUpdateNote={(note) => {
          if (!detailItem) return;
          setItemNotes((prev) => ({ ...prev, [detailItem.id]: note }));
        }}
        onToggleNotePreset={() => {}}
        onClose={() => setDetailItemId(null)}
        onIncrement={() => {
          if (detailItem && orderingAllowed) updateQty(detailItem, 1);
        }}
        onDecrement={() => {
          if (detailItem && orderingAllowed) updateQty(detailItem, -1);
        }}
      />
    </main>
  );
}
