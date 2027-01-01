'use client';

import { IndividualCheckoutNotice } from '@/components/menu/IndividualCheckoutNotice';
import { useIndividualCheckoutHold } from '@/lib/use-individual-checkout-hold';
import { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { holdWebAppReload } from '@mesa/shared/web-app-build-reconcile';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { APPEND_CART_QTY_MAX, clampAppendCartNote, type MenuItem, type CartItem, type MenuCategory } from '@/types';
import { MenuItemCard } from './MenuItemCard';
import { CustomerRecommendedRail } from './CustomerRecommendedRail';
import { CartDrawer } from './CartDrawer';
import { OrderedDrawer } from './OrderedDrawer';
import { GuestOrderStopNoticeSheet } from './GuestOrderStopNoticeSheet';
import { CustomerMenuItemDetailSheet } from './CustomerMenuItemDetailSheet';
import { resolveDetailBrowseItems } from '@/lib/customer-menu-item-detail-browse';
import {
  formatStaffOverageMessage,
  formatStaffSubmitOverageMessage,
  messageForSushiLimitError,
  MENU_PAGE_MESSAGES,
} from '@/lib/i18n/menu-page-messages';
import { resolveMenuItemLocalizedName } from '@/lib/menu-item-display';
import { customerMenuPageBottomPaddingClass } from '@/lib/customer-menu-bottom-bar-layout';
import {
  customerMenuContentHostClass,
  customerMenuDualPaneRootClass,
  customerMenuShellRootClass,
} from '@/lib/customer-menu-chrome-layout';
import {
  CUSTOMER_MENU_ITEM_LIST_CLASS,
} from '@/lib/menu-item-card-layout';
import { isRestaurantFeatureEnabled } from '@/lib/restaurant-features';
import { resolveGuestOrderStop } from '@/lib/guest-order-stop';
import type { RestaurantTimeZone } from '@/lib/zoned-time';
import {
  menuItemVisibleForOrderingChannel,
  menuItemWithChannelDisplayPrice,
  resolveTableOrderingChannel,
  type MenuItemBuffetPriceMap,
  type TablePriced,
} from '@/lib/instore-takeaway';
import {
  customerMenuNavTopCategories,
  resolveCustomerMenuCatalogView,
} from '@/lib/menu-recommended';
import {
  EMPTY_MENU_CALENDAR_CONFIG,
  type MenuCalendarConfig,
  type MenuItemBuffetAvailabilityMap,
  type MenuTimeSlot,
} from '@/lib/menu-time-slot';
import { useSessionMenuAvailabilityContext } from '@/lib/use-session-menu-time-slot';
import type { MenuNotePresetCatalog } from '@/lib/menu-note-presets';
import { toggleCartNotePresetSelection } from '@/lib/menu-note-presets';
import { type MenuChoiceCatalog } from '@/lib/menu-choice-options';
import {
  configuredDishDraftWarn,
  dishNeedsOrderConfig,
} from '@/lib/menu-dish-order-config';
import { deriveMenuPageFooter } from '@/lib/menu-page-footer';
import { getMenuCategoryLabel } from '@/lib/menu-admin';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { coerceCartQty } from '@/lib/cart-totals';
import { bumpCartAddFeedbackKeyIfIncreased } from '@/lib/customer-cart-add-feedback';
import {
  repriceCartLines,
  setCartLineQtyByLineId,
  updateCartLineNoteByLineId,
  updateCartLineNotePresetsByLineId,
  upsertCartItemQty,
  upsertCartLineByConfig,
} from '@/lib/customer-cart-lines';
import { showToast } from '@/components/ui/Toast';
import {
  completeGuestOrderSubmit,
  completeStaffAssistedOrderSubmit,
  completeStaffOverlayOrderSubmit,
} from '@/lib/menu-order-submit-outcome';
import type { MenuOrderSubmitSuccess } from '@/lib/menu-order-submit';
import { scheduleMenuOrderPostSubmitEffects } from '@/lib/menu-order-post-submit';
import {
  appendFailureNeedsSessionRefresh,
  appendCartFingerprint,
  executeMenuOrderSubmit,
  geoFailureFromMenuOrderSubmitFailure,
  resolveAppendClientRequestId,
  type MenuOrderSubmitFailure,
} from '@/lib/menu-order-submit';
import {
  clearWarmCustomerGeoSnapshot,
  isCustomerGeoLocalDevHost,
  prefetchCustomerGeoIfGranted,
  resolveCustomerGeoForOrder,
  type CustomerGeoOrderFailureDetail,
} from '@/lib/customer-geo-order';
import { CustomerGeoPromptModal } from '@/components/menu/CustomerGeoPromptModal';
import { guestOrderingEnabled } from '@/lib/guest-table-ordering';
import {
  guestOrderGateFromCachedState,
  guestOrderGateFromSessionContext,
  withIndividualHold,
  guestOrderingActionHint,
  guestOrderingBannerHint,
} from '@/lib/customer-menu-order-gate';
import type { CustomerSessionContext } from '@/lib/customer-session-context';
import { useCustomerSessionContext } from '@/lib/use-customer-session-context';
import type { StaffAssistedFlow } from '@/lib/staff-routes';
import { CustomerOrderingHeader } from '@/components/menu/CustomerOrderingHeader';
import { CustomerMenuDishSearch } from '@/components/menu/CustomerMenuDishSearch';
import { CustomerMenuTableGuestsChrome } from '@/components/menu/CustomerMenuTableGuestsChrome';
import { CustomerMenuCategoryNav } from '@/components/menu/CustomerMenuCategoryNav';
import { useGuestMenuDishLocate } from '@/lib/use-guest-menu-dish-locate';
import {
  CustomerMenuStorefrontScroll,
  customerMenuCategoryScrollModeForStorefront,
} from '@/components/menu/CustomerMenuStorefrontScroll';
import { CustomerMenuOrderGateBanner } from '@/components/menu/CustomerMenuOrderGateBanner';
import { staffAssistedReturnLabel } from '@/lib/i18n/staff-assisted-messages';
import { CustomerMenuFooter } from '@/components/menu/CustomerMenuFooter';
import { useCustomerMenuSubmitFeedback } from '@/lib/customer-menu-submit-feedback';
import { CustomerMenuCatalogSkeleton } from '@/components/menu/CustomerMenuCatalogSkeleton';
import { CustomerOrderingIntroModal } from '@/components/menu/CustomerOrderingIntroModal';
import { MemberEntryLink } from '@/components/member/MemberEntryLink';
import { CustomerGuestOrderingNotice } from '@/components/menu/CustomerGuestOrderingNotice';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { useSubmitCooldownRemaining } from '@/lib/use-submit-cooldown-remaining';
import { customerOrderingAudience } from '@/lib/customer-ordering-audience';
import { getCustomerOrderingIntroCopy } from '@/lib/i18n/customer-ordering-intro-messages';
import type { GuestWelcomeBuffetCard, GuestWelcomeConfig } from '@/lib/guest-welcome';
import { useCustomerOrderingIntro } from '@/lib/use-customer-ordering-intro';
import { menuItemCodeLookupFromRows } from '@/lib/menu-item-code';
import {
  classifyStaffQtyIncrease,
  guestCartHasLimitedSushiItems,
  previewGuestCartSushiGate,
  previewStaffCartOverage,
  sessionGuestCountForLimits,
  sessionOrderedQtyForMenuItem,
  sushiLimitHintParts,
} from '@/lib/sushi-buffet-limits';
import { normalizeBuffetServiceMode } from '@mesa/shared';
import type { BuffetServiceMode } from '@mesa/shared';
import {
  resolveGuestOrderingNoticeForDisplay,
  type GuestOrderingNotice,
} from '@/lib/guest-ordering-notice';
import { customerTableSessionRealtimeEnabled } from '@/lib/customer-table-session-realtime-enabled';
import { CustomerTableSessionRealtimeLazy } from '@/components/menu/CustomerTableSessionRealtimeLazy';
import { CustomerMenuPeerFloats } from '@/components/menu/CustomerMenuPeerFloats';

type StaffOverageDialog =
  | {
      kind: 'first_cross';
      menuItemId: string;
      nextQty: number;
      title: string;
      message: string;
    }
  | {
      kind: 'submit';
      cartFingerprint: string;
      title: string;
      message: string;
    };

export type MenuOrderingRestaurant = {
  id: string;
  name: string;
  slug: string;
  logo_url?: string | null;
  cover_url?: string | null;
  address?: string | null;
  phone?: string | null;
  geo_latitude?: number | null;
  geo_longitude?: number | null;
  order_radius_meters?: number | null;
  feature_flags?: Record<string, boolean> | null;
  order_cooldown_seconds?: number | null;
  buffet_service_mode?: BuffetServiceMode | string | null;
  /** Sole restaurant wall-clock zone (`restaurants.timezone`). */
  timezone: RestaurantTimeZone;
  business_hours?: unknown;
  guest_order_stop?: unknown;
  storefront_intro?: unknown;
  guest_ordering_notice?: GuestOrderingNotice | null;
  guest_welcome_config?: GuestWelcomeConfig | null;
  sushi_round_ordering_enabled?: boolean | null;
  sushi_per_person_per_round_cap?: number | null;
  sushi_round_confirm_timeout_seconds?: number | null;
  sushi_round_cooldown_seconds?: number | null;
};

export type MenuOrderingPresentationMode = 'page' | 'embedded';
export type StaffSubmitMode = 'navigate' | 'overlay';

interface Props {
  restaurant: MenuOrderingRestaurant;
  /** Catalog rows (original prices); priced per table before any use. */
  menuItems: MenuItem[];
  /** Catalog per-buffet dish prices (`menu_item_buffet_prices`). */
  menuItemBuffetPrices: MenuItemBuffetPriceMap;
  /** Catalog per-buffet availability overrides (`null` = inherit dish default). */
  menuItemBuffetAvailability?: MenuItemBuffetAvailabilityMap;
  menuCategories: MenuCategory[];
  recommendedItemIds?: string[];
  /** Slot windows from the catalog. */
  menuTimeSlots: MenuTimeSlot[];
  /** Calendar overrides + Friday weekend cutoff from the catalog. */
  menuCalendarConfig?: MenuCalendarConfig;
  notePresetCatalog?: MenuNotePresetCatalog;
  choiceCatalog?: MenuChoiceCatalog;
  /** When false, catalog is loading — block ordering until ready. Default true (embedded/demo). */
  catalogReady?: boolean;
  /** From catalog `guestListMotionEnabled` (Pro list add-on × store switch). */
  guestListMotionEnabled?: boolean;
  tableId: string;
  displayName: string;
  /** Table currently in the restaurant's is_takeaway group (browse / open stamp). */
  tableInTakeawayGroup?: boolean;
  orderCooldownSeconds: number;
  initialSessionContext?: CustomerSessionContext | null;
  welcomeBuffetCards?: GuestWelcomeBuffetCard[];
  memberEntry?: boolean;
  isDemo?: boolean;
  staffAssisted?: StaffAssistedFlow | null;
  presentationMode?: MenuOrderingPresentationMode;
  staffSubmitMode?: StaffSubmitMode;
  initialCart?: CartItem[];
  onCartDraftChange?: (cart: CartItem[]) => void;
  onStaffAppendSuccess?: (result: MenuOrderSubmitSuccess, cart: CartItem[]) => void;
  onSubmittingChange?: (submitting: boolean) => void;
}

export function MenuOrderingController({
  restaurant,
  menuItems: catalogMenuItems,
  menuItemBuffetPrices,
  menuItemBuffetAvailability = {},
  menuCategories,
  recommendedItemIds = [],
  menuTimeSlots,
  menuCalendarConfig = EMPTY_MENU_CALENDAR_CONFIG,
  notePresetCatalog = { groups: [] },
  choiceCatalog = { groups: [] },
  catalogReady = true,
  guestListMotionEnabled = false,
  tableId,
  displayName,
  tableInTakeawayGroup = false,
  orderCooldownSeconds,
  initialSessionContext = null,
  welcomeBuffetCards = [],
  memberEntry = false,
  isDemo,
  staffAssisted = null,
  presentationMode = 'page',
  staffSubmitMode = 'navigate',
  initialCart,
  onCartDraftChange,
  onStaffAppendSuccess,
  onSubmittingChange,
}: Props) {
  const router = useRouter();
  const { lang } = useLanguage();
  const isEmbedded = presentationMode === 'embedded';
  const [activeTopCategory, setActiveTopCategory] = useState<string>('Pratos');
  const [activeSubpath, setActiveSubpath] = useState<string>('');
  const [cart, setCartState] = useState<CartItem[]>(initialCart ?? []);
  const cartHasItems = cart.length > 0;
  // The cart lives only in this page: do not let a new build reload it away.
  useEffect(() => (cartHasItems ? holdWebAppReload() : undefined), [cartHasItems]);
  const [cartAddFeedbackKey, setCartAddFeedbackKey] = useState(0);
  const { submitFeedback, signalSubmitFeedback } = useCustomerMenuSubmitFeedback();
  const cartRef = useRef(cart);
  cartRef.current = cart;
  // Mirror the cart to the parent draft after commit — never inside a state updater
  // (that updates WaiterTableDetail while this component renders).
  useEffect(() => {
    onCartDraftChange?.(cart);
  }, [cart, onCartDraftChange]);
  const [cartOpen, setCartOpen] = useState(false);
  const [orderedOpen, setOrderedOpen] = useState(false);
  const [orderStopNotice, setOrderStopNotice] = useState<{
    stopAt: string;
    hoursLabel: string;
  } | null>(null);
  const [detailMenuItemId, setDetailMenuItemId] = useState<string | null>(null);
  const [draftChoicePicks, setDraftChoicePicks] = useState<Record<string, string>>({});
  const [draftToppingPicks, setDraftToppingPicks] = useState<
    { menuItemId: string; qty: number }[]
  >([]);
  const [draftNote, setDraftNote] = useState('');
  const [draftNotePresets, setDraftNotePresets] = useState<string[]>([]);
  const [draftConfigWarn, setDraftConfigWarn] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [geoPromptFailure, setGeoPromptFailure] =
    useState<CustomerGeoOrderFailureDetail | null>(null);
  const [staffOverageDialog, setStaffOverageDialog] = useState<StaffOverageDialog | null>(null);
  const submittingRef = useRef(false);
  const pendingAppendIntentRef = useRef<{ clientRequestId: string; fingerprint: string } | null>(
    null,
  );
  const [demoToast, setDemoToast] = useState(false);
  const selfBatchIdsRef = useRef<Set<string>>(new Set());
  const [selfBatchIds, setSelfBatchIds] = useState<ReadonlySet<string>>(() => new Set());
  const {
    submitCooldownRemaining,
    isSubmitCooldownActive,
    restartSubmitCooldown,
  } = useSubmitCooldownRemaining(orderCooldownSeconds);

  const {
    activeSession,
    recentOrders,
    kitchenProgress,
    sessionResolved,
    ordersSnapshotReady,
    refresh: refreshSessionContext,
    isSessionContextFresh,
  } = useCustomerSessionContext(initialSessionContext, {
    slug: restaurant.slug,
    tableId,
    isDemo,
    // Staff overlay: full orders (buffet headcount) — gate would leave chrome-stub empty.
    // Guest: full while ordered drawer open; otherwise gate.
    resumeScope: orderedOpen || !!staffAssisted ? 'full' : 'gate',
  });
  const menuAvailability = useSessionMenuAvailabilityContext(
    menuTimeSlots,
    activeSession?.opened_at,
    restaurant.timezone,
    menuCalendarConfig,
  );

  const refreshOrderedFromRealtime = useCallback(() => {
    void refreshSessionContext('full');
  }, [refreshSessionContext]);

  const tableSessionRealtimeEnabled = customerTableSessionRealtimeEnabled({
    isDemo,
    staffAssisted,
    sessionResolved,
    tableId,
  });

  const orderingAudience = useMemo(
    () => customerOrderingAudience(staffAssisted),
    [staffAssisted],
  );
  const { visible: introVisible, dismiss: dismissIntro } = useCustomerOrderingIntro({
    restaurantSlug: restaurant.slug,
    audience: orderingAudience,
    sessionResolved,
    welcomeConfig: restaurant.guest_welcome_config,
  });
  const introCopy = getCustomerOrderingIntroCopy(lang);

  // Individual checkout: a phone with a called, unpaid ticket cannot add dishes (table stays open).
  const individualHold = useIndividualCheckoutHold({
    slug: restaurant.slug,
    restaurantId: restaurant.id,
    tableId,
    sessionId: activeSession?.id,
    enabled: !!activeSession && !isDemo && !staffAssisted,
  });

  const markIndividualHold = individualHold.markHold;

  const ensureGuestCanPlaceOrder = useCallback(async () => {
    const gate = await (async () => {
      if (!sessionResolved) {
        const data = await refreshSessionContext('gate');
        return guestOrderGateFromSessionContext(data);
      }
      const cached = guestOrderGateFromCachedState(isDemo ?? false, activeSession);
      if (cached) return cached;
      const data = await refreshSessionContext('gate');
      return guestOrderGateFromSessionContext(data);
    })();
    return withIndividualHold(gate, individualHold.hold);
  }, [activeSession, individualHold.hold, isDemo, refreshSessionContext, sessionResolved]);

  const orderingChannel = useMemo(
    () =>
      resolveTableOrderingChannel({
        takeawayOrderingEnabled: isRestaurantFeatureEnabled(
          restaurant.feature_flags,
          'takeaway_ordering',
        ),
        tableInTakeawayGroup: tableInTakeawayGroup === true,
        sessionChannel: activeSession?.ordering_channel,
      }),
    [
      restaurant.feature_flags,
      tableInTakeawayGroup,
      activeSession?.ordering_channel,
    ],
  );

  useEffect(() => {
    if (isDemo || staffAssisted) return;
    void prefetchCustomerGeoIfGranted({
      restaurant,
      isWaiterFlow: false,
      orderingChannel,
      isLocalDevHost: isCustomerGeoLocalDevHost(),
    });
  }, [isDemo, orderingChannel, restaurant, staffAssisted]);
  const tableBuffetId = activeSession?.current_buffet_id ?? null;
  /** Sole priced catalog for this table — every list / cart / detail / limit read uses it. */
  const menuItems = useMemo(
    () =>
      catalogMenuItems.map((item) =>
        menuItemWithChannelDisplayPrice(item, {
          channel: orderingChannel,
          buffetId: tableBuffetId,
          buffetPrices: menuItemBuffetPrices,
        }),
      ),
    [catalogMenuItems, menuItemBuffetPrices, orderingChannel, tableBuffetId],
  );
  const catalogView = useMemo(
    () =>
      resolveCustomerMenuCatalogView({
        menuCategories,
        menuItems,
        recommendedItemIds,
        menuAvailability,
        buffetAvailability: menuItemBuffetAvailability,
        activeTopId: activeTopCategory,
        activeSubpath,
        orderingChannel,
        tableBuffet: {
          buffetId: tableBuffetId,
          buffetPrices: menuItemBuffetPrices,
          staffAssisted: !!staffAssisted,
        },
      }),
    [
      menuCategories,
      menuItems,
      recommendedItemIds,
      menuAvailability,
      menuItemBuffetAvailability,
      activeTopCategory,
      activeSubpath,
      orderingChannel,
      tableBuffetId,
      menuItemBuffetPrices,
      staffAssisted,
    ],
  );
  const buffetHiddenItemIds = catalogView.buffetHiddenItemIds;
  // Menu edited / buffet set: cart lines follow the table's prices; narrowing-hidden dishes leave.
  useEffect(() => {
    setCartState((prev) => repriceCartLines(prev, menuItems, buffetHiddenItemIds));
  }, [buffetHiddenItemIds, menuItems, setCartState]);
  const currentTop = catalogView.currentTopId;
  const subCategories = catalogView.subCategories;
  const currentSubpath = catalogView.currentSubpath;
  const currentItems = catalogView.currentItems;
  const visibleItemIds = useMemo(
    () => currentItems.map((item) => item.id),
    [currentItems],
  );
  const navigateToDishCategory = useCallback((topCategoryId: string) => {
    setActiveTopCategory(topCategoryId);
    setActiveSubpath('');
  }, []);
  const { highlightMenuItemId, locateDish } = useGuestMenuDishLocate({
    visibleItemIds,
    onNavigateToCategory: navigateToDishCategory,
  });

  const menuItemCodeById = useMemo(
    () => menuItemCodeLookupFromRows(menuItems),
    [menuItems],
  );

  const guestCanOrder = useMemo(
    () => sessionResolved && guestOrderingEnabled(activeSession) && !individualHold.hold,
    [activeSession, individualHold.hold, sessionResolved],
  );

  const buffetServiceMode = normalizeBuffetServiceMode(restaurant.buffet_service_mode);
  const flavorHintsEnabled = isRestaurantFeatureEnabled(
    restaurant.feature_flags,
    'menu_flavor_hints_enabled',
  );
  const listMotionEnabled = guestListMotionEnabled;
  const limitGuestCount = sessionGuestCountForLimits(recentOrders);
  const staffAssistedOrdering = !!staffAssisted;
  const staffMenuDishSearchEnabled =
    staffAssistedOrdering &&
    isRestaurantFeatureEnabled(restaurant.feature_flags, 'staff_menu_dish_search_enabled');

  /** Write cart qty after gates (list + drawer share this). */
  const commitCartQty = useCallback(
    (item: TablePriced<MenuItem>, nextQty: number) => {
      const prev = cartRef.current;
      const next = upsertCartItemQty(prev, item, nextQty);
      cartRef.current = next;
      setCartState(next);
      bumpCartAddFeedbackKeyIfIncreased(setCartAddFeedbackKey, prev, next);
    },
    [setCartState],
  );

  /**
   * Single qty-change path for list steppers and cart drawer.
   * Staff sushi: confirm on first free→overage cross; toast on further overage +.
   */
  const requestCartQtyChange = useCallback(
    async (menuItemId: string, rawNextQty: number) => {
      if (!catalogReady) return;
      const item = menuItems.find((m) => m.id === menuItemId);
      if (!item || !menuItemVisibleForOrderingChannel(item, orderingChannel)) return;

      const gate = await ensureGuestCanPlaceOrder();
      if (!gate.canPlace) {
        showToast(guestOrderingActionHint(lang, gate.sessionStatus, gate.individualHold), 'info');
        return;
      }

      const current = coerceCartQty(cart.find((c) => c.menuItemId === menuItemId)?.qty);
      let nextQty = Number(rawNextQty);
      if (!Number.isFinite(nextQty) || nextQty <= 0) {
        commitCartQty(item, 0);
        if (cartRef.current.length === 0) setCartOpen(false);
        return;
      }

      // One per-dish cap for guest and staff-assisted (append API rejects above it).
      if (nextQty > APPEND_CART_QTY_MAX) {
        nextQty = APPEND_CART_QTY_MAX;
        if (nextQty <= current) return;
      }

      if (!staffAssistedOrdering) {
        // Guest sushi limits are submit gates (fresh session + server), not list disables.
        commitCartQty(item, nextQty);
        return;
      }

      if (nextQty > current) {
        const decision = classifyStaffQtyIncrease({
          serviceMode: buffetServiceMode,
          item,
          guestCount: limitGuestCount,
          alreadyOrdered: sessionOrderedQtyForMenuItem(recentOrders, item.id),
          fromQty: current,
          toQty: nextQty,
        });
        if (decision.action === 'block_headcount') {
          showToast(messageForSushiLimitError('limited_item_requires_headcount', MENU_PAGE_MESSAGES[lang]), 'info');
          return;
        }
        if (decision.action === 'confirm_first_cross') {
          const messages = MENU_PAGE_MESSAGES[lang];
          setStaffOverageDialog({
            kind: 'first_cross',
            menuItemId: item.id,
            nextQty,
            title: messages.staffOverageConfirmTitle,
            message: formatStaffOverageMessage(messages.staffOverageFirstCrossMessage, {
              name: resolveMenuItemLocalizedName(item, lang),
              qty: decision.overageQtyAdded,
              price: decision.overLimitUnitPrice,
            }),
          });
          return;
        }
        if (decision.action === 'toast_more_overage') {
          showToast(
            formatStaffOverageMessage(MENU_PAGE_MESSAGES[lang].staffOverageMoreToast, {
              name: resolveMenuItemLocalizedName(item, lang),
              qty: decision.overageQtyAdded,
              price: decision.overLimitUnitPrice,
            }),
            'info',
          );
        }
      }

      commitCartQty(item, nextQty);
    },
    [
      buffetServiceMode,
      cart,
      catalogReady,
      commitCartQty,
      ensureGuestCanPlaceOrder,
      lang,
      limitGuestCount,
      menuItems,
      orderingChannel,
      recentOrders,
      staffAssistedOrdering,
    ],
  );

  const bumpCartItem = (item: MenuItem, delta: number) => {
    const current = coerceCartQty(cart.find((c) => c.menuItemId === item.id)?.qty);
    void requestCartQtyChange(item.id, current + delta);
  };

  const treatZeroAsFree = buffetServiceMode === 'sushi';
  const detailItem = useMemo(() => {
    if (!detailMenuItemId) return null;
    const item = menuItems.find((m) => m.id === detailMenuItemId);
    if (!item || !menuItemVisibleForOrderingChannel(item, orderingChannel)) return null;
    return item;
  }, [detailMenuItemId, menuItems, orderingChannel]);
  const detailBrowseItems = useMemo(
    () =>
      resolveDetailBrowseItems({
        detailItemId: detailItem?.id ?? null,
        currentItems: catalogView.currentItems,
        recommendedItems: catalogView.recommendedItems,
        servedItems: catalogView.servedItems,
      }),
    [catalogView.currentItems, catalogView.recommendedItems, catalogView.servedItems, detailItem],
  );
  const detailNeedsConfig = detailItem
    ? dishNeedsOrderConfig({
        choiceBindings: detailItem.choice_bindings,
        toppingBinding: detailItem.topping_binding,
        choiceCatalog,
      })
    : false;
  const detailCartEntry = detailItem
    ? cart.find((c) => c.menuItemId === detailItem.id)
    : undefined;
  const detailCartQty = detailNeedsConfig
    ? 0
    : coerceCartQty(detailCartEntry?.qty);

  const openDishDetail = useCallback((itemId: string) => {
    setDraftChoicePicks({});
    setDraftToppingPicks([]);
    setDraftNote('');
    setDraftNotePresets([]);
    setDraftConfigWarn('');
    setDetailMenuItemId(itemId);
  }, []);

  // 更新备注（手写）— cart drawer uses lineId
  const updateNote = (lineId: string, note: string) => {
    setCartState((prev) =>
      updateCartLineNoteByLineId(prev, lineId, clampAppendCartNote(note)),
    );
  };

  const updateDetailNote = (note: string) => {
    if (!detailItem) return;
    const next = clampAppendCartNote(note);
    if (detailNeedsConfig) {
      setDraftNote(next);
      return;
    }
    const id = detailItem.id;
    setCartState((prev) => {
      const base = prev.some((c) => c.menuItemId === id)
        ? prev
        : upsertCartItemQty(prev, detailItem, 1);
      return base.map((c) =>
        c.menuItemId === id ? { ...c, note: next } : c,
      );
    });
  };

  const toggleNotePreset = (lineId: string, presetId: string) => {
    setCartState((prev) => {
      const line = prev.find((c) => c.lineId === lineId);
      if (!line) return prev;
      return updateCartLineNotePresetsByLineId(
        prev,
        lineId,
        toggleCartNotePresetSelection(
          line.selectedNotePresetIds || [],
          notePresetCatalog,
          presetId,
        ),
      );
    });
  };

  const toggleDetailNotePreset = (presetId: string) => {
    if (!detailItem) return;
    if (detailNeedsConfig) {
      setDraftNotePresets((prev) =>
        toggleCartNotePresetSelection(prev, notePresetCatalog, presetId),
      );
      return;
    }
    const id = detailItem.id;
    setCartState((prev) => {
      const base = prev.some((c) => c.menuItemId === id)
        ? prev
        : upsertCartItemQty(prev, detailItem, 1);
      return base.map((c) =>
        c.menuItemId === id
          ? {
              ...c,
              selectedNotePresetIds: toggleCartNotePresetSelection(
                c.selectedNotePresetIds || [],
                notePresetCatalog,
                presetId,
              ),
            }
          : c,
      );
    });
  };

  const confirmConfiguredDetailAdd = useCallback(async () => {
    if (!detailItem || !detailNeedsConfig) return;
    const gate = await ensureGuestCanPlaceOrder();
    if (!gate.canPlace) {
      showToast(guestOrderingActionHint(lang, gate.sessionStatus, gate.individualHold), 'info');
      return;
    }
    const warn = configuredDishDraftWarn({
      lang,
      choiceBindings: detailItem.choice_bindings,
      choiceCatalog,
      choicePicks: draftChoicePicks,
      toppingBinding: detailItem.topping_binding,
      toppingPicks: draftToppingPicks,
    });
    if (warn) {
      setDraftConfigWarn(warn);
      return;
    }
    const prev = cartRef.current;
    const next = upsertCartLineByConfig(
      prev,
      detailItem,
      {
        choicePicks: draftChoicePicks,
        toppingPicks: draftToppingPicks,
        note: draftNote,
        selectedNotePresetIds: draftNotePresets,
      },
      1,
      menuItems,
    );
    cartRef.current = next;
    setCartState(next);
    bumpCartAddFeedbackKeyIfIncreased(setCartAddFeedbackKey, prev, next);
    setDetailMenuItemId(null);
  }, [
    choiceCatalog,
    detailItem,
    detailNeedsConfig,
    draftChoicePicks,
    draftNote,
    draftNotePresets,
    draftToppingPicks,
    ensureGuestCanPlaceOrder,
    lang,
    menuItems,
    setCartState,
  ]);

  const t = MENU_PAGE_MESSAGES[lang];
  const detailLimitHint = useMemo(() => {
    if (!detailItem) return null;
    const hintParts = sushiLimitHintParts(buffetServiceMode, detailItem);
    if (!hintParts) return null;
    return t.sushiLimitHint
      .replace('{perPerson}', String(hintParts.perPerson))
      .replace('{price}', hintParts.overLimitPrice.toFixed(2));
  }, [buffetServiceMode, detailItem, t.sushiLimitHint]);
  const footer = useMemo(
    () =>
      deriveMenuPageFooter({
        cart,
        recentOrders,
        activeSession,
        sessionResolved,
        staffAssisted,
        restaurantSlug: restaurant.slug,
        tableId,
      }),
    [activeSession, cart, recentOrders, restaurant.slug, sessionResolved, staffAssisted, tableId],
  );
  const pageBottomPaddingClass = customerMenuPageBottomPaddingClass(footer.visible);
  const guestNotice = useMemo(
    () => resolveGuestOrderingNoticeForDisplay(restaurant.guest_ordering_notice, lang),
    [lang, restaurant.guest_ordering_notice],
  );

  const formatCountLabel = useCallback(
    (template: string, count: number) => template.replace('{count}', String(count)),
    [],
  );

  const openCartDrawer = useCallback(() => {
    setOrderedOpen(false);
    setCartOpen(true);
  }, []);

  const openOrderedDrawer = useCallback(() => {
    setCartOpen(false);
    setOrderedOpen(true);
    if (!isDemo) void refreshSessionContext('full');
  }, [isDemo, refreshSessionContext]);

  const closeCartDrawer = useCallback(() => setCartOpen(false), []);
  const closeOrderedDrawer = useCallback(() => setOrderedOpen(false), []);

  const clearSubmitCart = useCallback(() => {
    setCartState([]);
    setCartOpen(false);
  }, [setCartState]);

  const completeGuestSubmit = useCallback(() => {
    completeGuestOrderSubmit({
      clearCart: clearSubmitCart,
      signalSubmitted: () => signalSubmitFeedback(t.orderSuccess),
    });
  }, [clearSubmitCart, signalSubmitFeedback, t.orderSuccess]);

  const completeStaffAssistedSubmit = useCallback(() => {
    if (!staffAssisted) return;
    completeStaffAssistedOrderSubmit({
      returnHref: staffAssisted.returnHref,
      clearCart: clearSubmitCart,
      navigate: (href) => router.push(href),
    });
  }, [clearSubmitCart, router, staffAssisted]);

  const completeStaffOverlaySubmit = useCallback(
    (result: MenuOrderSubmitSuccess, submittedCart: CartItem[]) => {
      onStaffAppendSuccess?.(result, submittedCart);
      completeStaffOverlayOrderSubmit({ clearCart: clearSubmitCart });
      showToast(t.orderSuccess, 'success');
    },
    [clearSubmitCart, onStaffAppendSuccess, t.orderSuccess],
  );

  const resolveLimitItem = useCallback(
    (id: string) => {
      const item = menuItems.find((m) => m.id === id);
      if (!item) return null;
      return {
        per_person_qty_limit: item.per_person_qty_limit,
        over_limit_unit_price: item.over_limit_unit_price,
        price: item.price,
      };
    },
    [menuItems],
  );

  useEffect(() => {
    if (!staffAssisted || staffSubmitMode !== 'navigate') return;
    router.prefetch(staffAssisted.returnHref);
  }, [router, staffAssisted, staffSubmitMode]);

  useEffect(() => {
    onSubmittingChange?.(submitting);
  }, [onSubmittingChange, submitting]);

  const showSubmitFailure = useCallback(
    async (failure: MenuOrderSubmitFailure) => {
      if (failure.kind === 'gate') {
        showToast(
          guestOrderingActionHint(lang, failure.sessionStatus, failure.individualHold),
          'info',
        );
        return;
      }
      const geoFailure = geoFailureFromMenuOrderSubmitFailure(failure);
      if (geoFailure) {
        if (failure.kind === 'append') {
          clearWarmCustomerGeoSnapshot();
        }
        setGeoPromptFailure(geoFailure);
        return;
      }
      if (failure.kind === 'append') {
        if (failure.code === 'individual_called') {
          markIndividualHold();
          showToast(t.individualCalledHint, 'info');
          return;
        }
        if (failure.code === 'guest_order_stopped') {
          setOrderStopNotice({
            stopAt: failure.stopAt ?? '—',
            hoursLabel: failure.hoursLabel ?? '',
          });
          setCartOpen(false);
          return;
        }
        if (failure.code === 'buffet_changed') {
          // Table switched buffet meanwhile: re-read session → catalog + cart reprice.
          await refreshSessionContext('gate');
          showToast(t.buffetChangedRetry, 'info');
          return;
        }
        if (appendFailureNeedsSessionRefresh(failure.code)) {
          await refreshSessionContext('gate');
          showToast(t.billDisabledHint, 'info');
          return;
        }
        if (failure.code === 'buffet_required') showToast(t.buffetRequired, 'info');
        else if (
          failure.code === 'per_person_limit_exceeded' ||
          failure.code === 'limited_item_requires_headcount' ||
          failure.code === 'menu_item_off_time_slot'
        ) {
          showToast(messageForSushiLimitError(failure.code, t), 'info');
        }
        else if (failure.code === 'rate_limited') showToast(t.submitRateLimited, 'error');
        else showToast(t.submitFailed, 'error');
        return;
      }
      showToast(t.submitFailed, 'error');
    },
    [lang, markIndividualHold, refreshSessionContext, t],
  );

  // 提交订单：员工超额先汇总确认，再走 performSubmit（确认前不 arming 请求）
  const performSubmit = async () => {
    if (!catalogReady || cart.length === 0 || isSubmitCooldownActive) return;
    if (submittingRef.current) return;

    if (!staffAssisted && !isDemo) {
      const stop = resolveGuestOrderStop({
        enabled: isRestaurantFeatureEnabled(restaurant.feature_flags, 'guest_order_stop_enabled'),
        config: restaurant.guest_order_stop,
        businessHours: restaurant.business_hours,
        timeZone: restaurant.timezone,
      });
      if (stop.blocked) {
        setOrderStopNotice({ stopAt: stop.stopAt, hoursLabel: stop.hoursLabel });
        setCartOpen(false);
        return;
      }
    }

    if (isDemo) {
      const gate = await ensureGuestCanPlaceOrder();
      if (!gate.canPlace) {
        showToast(guestOrderingActionHint(lang, gate.sessionStatus, gate.individualHold), 'info');
        return;
      }
      if (staffAssisted) {
        if (staffSubmitMode === 'overlay') {
          completeStaffOverlaySubmit(
            {
              flow: 'staff_assisted',
              orderId: 'demo-order',
              batchId: 'demo-batch',
              enqueueToken: 'demo-token',
              clientRequestId: 'demo-client-request',
              idempotentReplay: false,
            },
            cart,
          );
        } else {
          completeStaffAssistedSubmit();
        }
        return;
      }
      restartSubmitCooldown();
      setCartState([]);
      setCartOpen(false);
      setDemoToast(true);
      setTimeout(() => setDemoToast(false), 3500);
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);

    try {
      const cartQtyRows = cart.map((c) => ({
        menuItemId: c.menuItemId,
        qty: coerceCartQty(c.qty),
      }));

      // Guest sushi precheck under submitting spinner — one full refresh only when needed.
      if (!staffAssisted) {
        let sessionOrders = recentOrders;
        const needsOrders = guestCartHasLimitedSushiItems({
          serviceMode: buffetServiceMode,
          cart: cartQtyRows,
          resolveItem: resolveLimitItem,
        });
        if (needsOrders && !isSessionContextFresh()) {
          const fresh = await refreshSessionContext('full');
          sessionOrders = fresh?.recent_orders ?? recentOrders;
        }
        const sushiGate = previewGuestCartSushiGate({
          serviceMode: buffetServiceMode,
          guestCount: sessionGuestCountForLimits(sessionOrders),
          sessionOrders,
          cart: cartQtyRows,
          resolveItem: resolveLimitItem,
        });
        if (!sushiGate.ok) {
          showToast(messageForSushiLimitError(sushiGate.error, t), 'info');
          return;
        }
      }

      const noteContext = { catalog: notePresetCatalog, lang, choiceCatalog };
      const intent = resolveAppendClientRequestId({
        cart,
        noteContext,
        previous: pendingAppendIntentRef.current,
      });
      pendingAppendIntentRef.current = {
        clientRequestId: intent.clientRequestId,
        fingerprint: intent.fingerprint,
      };

      const waiterFlow = !!staffAssisted;
      const result = await executeMenuOrderSubmit({
        flow: waiterFlow ? 'staff_assisted' : 'guest',
        cart,
        noteContext,
        slug: restaurant.slug,
        tableId,
        waiterFlow,
        clientRequestId: intent.clientRequestId,
        guestClientId: individualHold.guestClientId,
        ensureGate: ensureGuestCanPlaceOrder,
        resolveGeo: () =>
          resolveCustomerGeoForOrder({
            restaurant,
            isWaiterFlow: waiterFlow,
            orderingChannel,
            isLocalDevHost: isCustomerGeoLocalDevHost(),
          }),
      });

      if ('kind' in result) {
        await showSubmitFailure(result);
        return;
      }

      pendingAppendIntentRef.current = null;
      if (result.batchId) {
        selfBatchIdsRef.current.add(result.batchId);
        setSelfBatchIds(new Set(selfBatchIdsRef.current));
      }

      scheduleMenuOrderPostSubmitEffects({
        slug: restaurant.slug,
        orderId: result.orderId,
        batchId: result.batchId,
        enqueueToken: result.enqueueToken,
        waiterFlow,
        lang,
        sessionId: result.sessionId,
        clientRequestId: result.clientRequestId,
        refreshSession: () => refreshSessionContext('full'),
      });

      restartSubmitCooldown();

      if (waiterFlow) {
        if (staffSubmitMode === 'overlay') {
          completeStaffOverlaySubmit(result, cart);
        } else {
          completeStaffAssistedSubmit();
        }
      } else {
        completeGuestSubmit();
      }
    } catch (error) {
      if (process.env.NODE_ENV !== 'production') {
        console.error('[MenuPage.submitOrder] failed:', error);
      }
      showToast(t.submitFailed, 'error');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const submitOrder = async () => {
    if (!catalogReady || cart.length === 0 || isSubmitCooldownActive) return;
    if (submittingRef.current) return;

    const cartQtyRows = cart.map((c) => ({
      menuItemId: c.menuItemId,
      qty: coerceCartQty(c.qty),
    }));

    if (staffAssistedOrdering) {
      const preview = previewStaffCartOverage({
        serviceMode: buffetServiceMode,
        guestCount: limitGuestCount,
        sessionOrders: recentOrders,
        cart: cartQtyRows,
        resolveItem: resolveLimitItem,
      });
      if (preview.status === 'blocked') {
        showToast(messageForSushiLimitError(preview.error, t), 'info');
        return;
      }
      if (preview.status === 'overage') {
        setStaffOverageDialog({
          kind: 'submit',
          cartFingerprint: appendCartFingerprint(cart, {
            catalog: notePresetCatalog,
            lang,
            choiceCatalog,
          }),
          title: t.staffOverageSubmitTitle,
          message: formatStaffSubmitOverageMessage(
            preview.lines.map((line) => {
              const item = menuItems.find((m) => m.id === line.menuItemId);
              return {
                name: item ? resolveMenuItemLocalizedName(item, lang) : line.menuItemId,
                qty: line.overageQty,
                price: line.overLimitUnitPrice,
              };
            }),
            t,
          ),
        });
        return;
      }
    }

    await performSubmit();
  };

  const handleStaffOverageConfirm = async () => {
    const dialog = staffOverageDialog;
    if (!dialog) return;
    if (dialog.kind === 'first_cross') {
      const item = menuItems.find((m) => m.id === dialog.menuItemId);
      setStaffOverageDialog(null);
      if (item && menuItemVisibleForOrderingChannel(item, orderingChannel)) {
        commitCartQty(item, dialog.nextQty);
      }
      return;
    }
    const fingerprint = appendCartFingerprint(cart, {
      catalog: notePresetCatalog,
      lang,
      choiceCatalog,
    });
    setStaffOverageDialog(null);
    if (fingerprint !== dialog.cartFingerprint) {
      await submitOrder();
      return;
    }
    await performSubmit();
  };

  const rootClassName = isEmbedded
    ? `${customerMenuDualPaneRootClass} min-h-0 flex-1 ${pageBottomPaddingClass}`
    : `${customerMenuDualPaneRootClass} h-dvh ${customerMenuShellRootClass} ${pageBottomPaddingClass}`;

  return (
    <div className={rootClassName}>
      {/* Demo 模式提示 toast */}
      {demoToast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-2rem)] max-w-sm">
          <div className="bg-brand-card border border-brand-gold/40 rounded-2xl px-5 py-4 shadow-xl text-center">
            <p className="text-brand-gold text-sm font-semibold mb-0.5">{t.demoToastTitle}</p>
            <p className="text-brand-text-muted text-[13px]">{t.demoToastDesc}</p>
          </div>
        </div>
      )}

      {/* Demo 顶部 banner */}
      {isDemo && (
        <div className="bg-brand-gold/10 border-b border-brand-gold/30 px-4 py-2">
          <div className="flex items-center justify-between gap-3">
            <p className="text-brand-gold text-[13px]">{t.demoMode}</p>
            <a
              href="/auth/login"
              className="flex-shrink-0 text-[13px] bg-brand-gold text-brand-on-gold px-3 py-1 rounded-full font-semibold hover:bg-brand-gold-light transition-colors"
            >
              {t.freeSignup}
            </a>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <span className="text-[13px] text-brand-text">{t.demoStep}</span>
            <Link
              href="/demo/kitchen"
              className="text-[13px] rounded-lg border border-brand-border px-2.5 py-1 text-brand-text-muted hover:text-brand-text hover:border-brand-gold/40 transition-colors"
            >
              {t.demoOpenKitchen}
            </Link>
            <Link
              href="/demo/waiter"
              className="text-[13px] rounded-lg border border-brand-border px-2.5 py-1 text-brand-text-muted hover:text-brand-text hover:border-brand-gold/40 transition-colors"
            >
              {t.demoOpenWaiter}
            </Link>
            <Link
              href="/demo"
              className="text-[13px] rounded-lg border border-brand-border px-2.5 py-1 text-brand-text-muted hover:text-brand-text hover:border-brand-gold/40 transition-colors"
            >
              {t.demoBackHub}
            </Link>
          </div>
        </div>
      )}

      <CustomerOrderingHeader
        restaurantName={restaurant.name}
        displayName={displayName}
        tableLabel={t.table}
        takeawayBadgeLabel={orderingChannel === 'takeaway' ? t.takeawayBadge : null}
        staffAssisted={staffAssisted}
        showRestaurantName={staffAssisted != null}
        sticky
        backLink={
          staffAssisted && !isEmbedded
            ? {
                href: staffAssisted.returnHref,
                label: staffAssistedReturnLabel(staffAssisted, lang),
              }
            : null
        }
        leadingActions={
          !isDemo && !isEmbedded && staffAssisted === null ? (
            <>
              {memberEntry ? <MemberEntryLink slug={restaurant.slug} source="menu" /> : null}
              {guestNotice ? (
                <CustomerGuestOrderingNotice restaurantId={restaurant.id} notice={guestNotice} lang={lang} />
              ) : null}
            </>
          ) : null
        }
      />

      {catalogReady && staffMenuDishSearchEnabled ? (
        <CustomerMenuDishSearch
          lang={lang}
          servedItems={catalogView.servedItems}
          topCategoryIdByItemId={catalogView.topCategoryIdByItemId}
          topCategories={catalogView.realTopCategories}
          treatZeroAsFree={treatZeroAsFree}
          copy={{
            dishSearchPlaceholder: t.dishSearchPlaceholder,
            dishSearchClear: t.dishSearchClear,
            dishSearchAria: t.dishSearchAria,
            dishSearchNoResults: t.dishSearchNoResults,
            itemFree: t.itemFree,
          }}
          onLocate={(candidate) => {
            setCartOpen(false);
            setOrderedOpen(false);
            locateDish(candidate);
          }}
        />
      ) : null}

      {!isDemo ? (
        <CustomerMenuTableGuestsChrome guestCount={limitGuestCount} lang={lang} />
      ) : null}

      <IndividualCheckoutNotice
        sessionId={activeSession?.id}
        enabled={!!activeSession && !isDemo && !staffAssisted}
        suppressModal={individualHold.hold}
        onSignals={() => void individualHold.refresh()}
      />

      {!isDemo && sessionResolved && !guestCanOrder ? (
        <CustomerMenuOrderGateBanner
          message={guestOrderingBannerHint(lang, activeSession?.status ?? null, individualHold.hold)}
        />
      ) : null}

      <div className={customerMenuContentHostClass}>
      <CustomerMenuStorefrontScroll
        restaurant={restaurant}
        lang={lang}
        enabled={!isEmbedded && !staffAssisted}
      >
      <CustomerMenuCategoryNav
        scrollMode={customerMenuCategoryScrollModeForStorefront(
          !isEmbedded && !staffAssisted,
          restaurant,
        )}
        topCategories={customerMenuNavTopCategories(
          catalogView,
          (cat) => getMenuCategoryLabel(cat, lang),
          cart,
        )}
        activeTopId={currentTop}
        onSelectTop={(id) => {
          setActiveTopCategory(id);
          setActiveSubpath('');
        }}
        subCategories={subCategories.map((sub) => ({
          id: sub.id,
          label: getMenuCategoryLabel(sub, lang),
        }))}
        activeSubpath={currentSubpath}
        onSelectSubpath={setActiveSubpath}
        subcategoryAllLabel={t.subcategoryAll}
        catalogLeading={
          catalogReady ? (
            <CustomerRecommendedRail
              items={catalogView.recommendedItems}
              lang={lang}
              title={t.recommended}
              treatZeroAsFree={treatZeroAsFree}
              onOpenDetail={(menuItemId) => {
                setCartOpen(false);
                setOrderedOpen(false);
                setDetailMenuItemId(menuItemId);
              }}
            />
          ) : null
        }
      >
        {!catalogReady ? (
          <CustomerMenuCatalogSkeleton />
        ) : currentItems.length === 0 ? (
          <p className="text-center text-brand-text-muted py-12 text-sm">{t.noItems}</p>
        ) : (
          <div className={CUSTOMER_MENU_ITEM_LIST_CLASS}>
            {currentItems.map((item) => {
              const needsConfig = dishNeedsOrderConfig({
                choiceBindings: item.choice_bindings,
                toppingBinding: item.topping_binding,
                choiceCatalog,
              });
              const cartQty = needsConfig
                ? 0
                : coerceCartQty(cart.find((c) => c.menuItemId === item.id)?.qty);
              const hintParts = sushiLimitHintParts(buffetServiceMode, item);
              const limitHint = hintParts
                ? t.sushiLimitHint
                    .replace('{perPerson}', String(hintParts.perPerson))
                    .replace('{price}', hintParts.overLimitPrice.toFixed(2))
                : null;
              return (
                <MenuItemCard
                  key={item.id}
                  item={item}
                  lang={lang}
                  cartQty={cartQty}
                  limitHint={limitHint}
                  treatZeroAsFree={treatZeroAsFree}
                  flavorHintsEnabled={flavorHintsEnabled}
                  listMotionEnabled={listMotionEnabled}
                  locateHighlight={highlightMenuItemId === item.id}
                  onOpenDetail={() => {
                    setCartOpen(false);
                    setOrderedOpen(false);
                    openDishDetail(item.id);
                  }}
                  onIncrement={() => {
                    if (needsConfig) {
                      setCartOpen(false);
                      setOrderedOpen(false);
                      openDishDetail(item.id);
                      return;
                    }
                    bumpCartItem(item, 1);
                  }}
                  onDecrement={() => bumpCartItem(item, -1)}
                />
              );
            })}
          </div>
        )}
      </CustomerMenuCategoryNav>
      </CustomerMenuStorefrontScroll>

      <CustomerMenuPeerFloats
        lines={[]}
        guestClientId={individualHold.guestClientId ?? ''}
        menuItems={menuItems}
        lang={lang}
        enabled={!isDemo && !staffAssisted && Boolean(individualHold.guestClientId)}
        tableId={tableId}
        sessionId={activeSession?.id ?? null}
        roundSnapshotReady
        paidOrdersReady={ordersSnapshotReady}
        recentOrders={recentOrders}
        selfBatchIds={selfBatchIds}
        includeZeroPriceOrderLines
      />
      </div>

      <CustomerMenuFooter
        {...footer}
        cartAddFeedbackKey={cartAddFeedbackKey}
        submitFeedback={submitFeedback}
        labels={{
          viewCart: t.viewCart,
          viewBill: t.viewBillLink,
          viewOrdered: t.viewOrdered,
          placeOrder: t.placeOrder,
          orderedCount: (count) => formatCountLabel(t.orderedCount, count),
          footerTotal: t.footerTotal,
        }}
        onOpenCart={openCartDrawer}
        onOpenOrdered={openOrderedDrawer}
      />

      <CustomerMenuItemDetailSheet
        open={!!detailItem}
        item={detailItem}
        items={detailBrowseItems}
        onSelectItem={openDishDetail}
        lang={lang}
        cartQty={detailCartQty}
        treatZeroAsFree={treatZeroAsFree}
        limitHint={detailLimitHint}
        flavorHintsEnabled={flavorHintsEnabled}
        notePresetCatalog={notePresetCatalog}
        note={detailNeedsConfig ? draftNote : detailCartEntry?.note || ''}
        selectedNotePresetIds={
          detailNeedsConfig
            ? draftNotePresets
            : detailCartEntry?.selectedNotePresetIds || []
        }
        onUpdateNote={updateDetailNote}
        onToggleNotePreset={toggleDetailNotePreset}
        onClose={() => setDetailMenuItemId(null)}
        onIncrement={() => {
          if (detailItem) bumpCartItem(detailItem, 1);
        }}
        onDecrement={() => {
          if (detailItem) bumpCartItem(detailItem, -1);
        }}
        choiceCatalog={choiceCatalog}
        allMenuItems={menuItems}
        choicePicks={draftChoicePicks}
        toppingPicks={draftToppingPicks}
        orderConfigWarn={draftConfigWarn}
        onChoicePick={(groupId, optionId) => {
          setDraftChoicePicks((prev) => ({ ...prev, [groupId]: optionId }));
          setDraftConfigWarn('');
        }}
        onToppingQty={(menuItemId, qty) => {
          setDraftToppingPicks((prev) => {
            const next = prev.filter((p) => p.menuItemId !== menuItemId);
            if (qty > 0) next.push({ menuItemId, qty });
            return next;
          });
          setDraftConfigWarn('');
        }}
        onConfirmConfiguredAdd={() => {
          void confirmConfiguredDetailAdd();
        }}
      />

      <CartDrawer
        open={cartOpen}
        cart={cart}
        menuItems={menuItems}
        menuItemCodeById={menuItemCodeById}
        notePresetCatalog={notePresetCatalog}
        choiceCatalog={choiceCatalog}
        lang={lang}
        onClose={closeCartDrawer}
        onUpdateQty={(lineId, qty) => {
          const prev = cartRef.current;
          const next = setCartLineQtyByLineId(prev, lineId, qty);
          cartRef.current = next;
          setCartState(next);
          if (next.length === 0) setCartOpen(false);
        }}
        onClearCart={clearSubmitCart}
        onUpdateNote={updateNote}
        onToggleNotePreset={toggleNotePreset}
        onSubmit={submitOrder}
        submitting={submitting}
        submitCooldownRemaining={submitCooldownRemaining}
      />

      <ConfirmModal
        open={!!staffOverageDialog}
        onClose={() => setStaffOverageDialog(null)}
        title={staffOverageDialog?.title ?? ''}
        message={staffOverageDialog?.message ?? ''}
        confirmLabel={t.staffOverageConfirm}
        cancelLabel={t.staffOverageCancel}
        onConfirm={handleStaffOverageConfirm}
        confirming={submitting}
      />

      <CustomerGeoPromptModal
        open={!staffAssisted && !isDemo && geoPromptFailure != null}
        failure={geoPromptFailure}
        restaurant={restaurant}
        orderingChannel={orderingChannel}
        onClose={() => setGeoPromptFailure(null)}
        onResolved={() => {
          setGeoPromptFailure(null);
          void performSubmit();
        }}
      />

      <GuestOrderStopNoticeSheet
        open={!!orderStopNotice}
        onClose={() => setOrderStopNotice(null)}
        title={t.orderStopTitle}
        bodyTemplate={t.orderStopBody}
        hoursLabel={orderStopNotice?.hoursLabel ?? ''}
        stopAt={orderStopNotice?.stopAt ?? ''}
        dismissLabel={t.orderStopDismiss}
      />

      <OrderedDrawer
        timeZone={restaurant.timezone}
        open={orderedOpen}
        orders={recentOrders}
        menuItems={menuItems}
        lang={lang}
        sessionResolved={sessionResolved}
        kitchenProgress={kitchenProgress}
        labels={{
          title: formatCountLabel(t.orderedDrawerTitle, footer.submittedCount),
          empty: t.noOrders,
          submittedHint: t.orderedSubmittedHint,
          continueOrdering: t.continueOrdering,
          viewBill: t.viewBillLink,
        }}
        billHref={footer.billHref}
        billEnabled={footer.billEnabled}
        showBillLink={footer.showBillCta}
        onClose={closeOrderedDrawer}
      />

      <CustomerOrderingIntroModal
        open={introVisible}
        lang={lang}
        copy={introCopy}
        onDismiss={dismissIntro}
        welcomeConfig={restaurant.guest_welcome_config}
        welcomeBuffetCards={welcomeBuffetCards}
        restaurantName={restaurant.name}
        restaurantLogoUrl={restaurant.logo_url}
        tableName={displayName}
      />

      <CustomerTableSessionRealtimeLazy
        tableId={tableId}
        enabled={tableSessionRealtimeEnabled}
        onRefresh={refreshOrderedFromRealtime}
      />
    </div>
  );
}
