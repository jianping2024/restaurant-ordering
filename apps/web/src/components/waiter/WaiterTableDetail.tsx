'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { Order, CartItem } from '@/types';
import {
  buffetGuestRuleForDraft,
  currentTableBuffet,
  formatBuffetReceiptQtyLabel,
  resolveBuffetFormAlignState,
  type ResolvedBuffetPriceRow,
} from '@/lib/buffet-order';
import { mergeBuffetPricesPreferLocked } from '@/lib/buffet-locked-prices';
import {
  pickableBuffetOptions,
  useWaiterOpenableBuffetIds,
} from '@/components/waiter/useWaiterOpenableBuffetIds';
import { isTableSessionOpen } from '@/lib/guest-table-ordering';
import { isBuffetPackagesEditorReady } from '@/components/waiter/WaiterBuffetPackagesEditor';
import { ordersForWaiterTableView } from '@/lib/waiter-table-orders';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { UI_LOCALE_BY_LANG, getMessages } from '@/lib/i18n/messages';
import { fiscalInvoiceOutcomeMessage } from '@/lib/fiscal-invoice-outcome-message';
import { WaiterTableDetailHeader } from '@/components/waiter/WaiterTableDetailHeader';
import { StaffSurfaceLoadNotice } from '@/components/dashboard/StaffSurfaceLoadNotice';
import { Modal } from '@/components/ui/Modal';
import { NativeSelect } from '@/components/ui/NativeSelect';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { showToast } from '@/components/ui/Toast';
import {
  applyOrderItemDecrement,
  chargedDishDecrementUnitAmount,
} from '@/lib/order-item-void/decrement-order-item';
import { formatOrderItemNameLabel } from '@/lib/order-list-display';
import { computeOrderTotalsFromItems } from '@/lib/order-item-void/persist-order-items-update';
import { useWaiterTableDetail } from '@/components/waiter/useWaiterTableDetail';
import { useStaffAssistedMenuEntryPrefetch } from '@/components/waiter/useStaffAssistedMenuEntryPrefetch';
import { WaiterStaffOrderingPanel } from '@/components/waiter/WaiterStaffOrderingPanel';
import { useWaiterTableBuffetForm } from '@/components/waiter/useWaiterTableBuffetForm';
import { useWaiterBuffetOpenMutation } from '@/components/waiter/useWaiterBuffetOpenMutation';
import { WAITER_TEXT, mergeRefusedMessage } from '@/components/waiter/waiter-messages';
import { formatWaiterTableDetailHeading, formatWaiterOrderedItemsSessionTotal } from '@/lib/waiter-table-detail-display';
import { formatChargeableShareHint } from '@/lib/format-chargeable-share-hint';
import { buildWaiterTableCard } from '@/components/waiter/waiter-table-card';
import type { FloorBoardCapabilities } from '@/lib/floor-board-capabilities';
import {
  fromCapabilitiesPayload,
  type CapabilitiesPayload,
} from '@/lib/permissions/can';
import { isRestaurantFeatureEnabled } from '@/lib/restaurant-features';
import { KITCHEN_READY_AFTER_MINUTES_DEFAULT } from '@/lib/print-agent-config';
import { isWaiterTableCardOccupied } from '@/lib/waiter-table-occupancy';
import { waiterUi } from '@/components/waiter/waiter-ui';
import { ModalConfirmActions } from '@/components/ui/ModalConfirmActions';
import { postWaiterDecrementOrderItemClient } from '@/lib/waiter-decrement-order-item-client';
import { applyOrderUpdateToWaiterDetail } from '@/lib/waiter-table-detail-apply-order';
import { sessionHasUnsentRoundBasket } from '@/lib/table-order-round/unsent-basket';
import {
  fetchWaiterTableActionTargetsClient,
  fetchWaiterTablePageModelClient,
  postWaiterTableActionClient,
} from '@/lib/staff-board-client';
import {
  clearPublishedWaiterTablePageModel,
  commitAuthoritativeWaiterTablePageModel,
  commitWaiterSessionRelocation,
} from '@/lib/waiter-staff-mutation-sync';
import {
  buildWaiterTableDetailBootFromBoard,
  isAuthoritativeIdleWaiterTableBoot,
} from '@/lib/waiter-table-detail-scope';
import { patchWaiterTableModelAfterStaffAppend, buildOptimisticOrderAfterStaffAppend } from '@/lib/staff-order-append-optimistic-patch';
import type { MenuOrderSubmitSuccess } from '@/lib/menu-order-submit';
import {
  ensureCustomerMenuCatalog,
  peekCustomerMenuCatalogCache,
  type CustomerMenuCatalog,
} from '@/lib/customer-menu-catalog-client-cache';
import { getDemoMenuCatalog } from '@/lib/demo-menu-catalog';
import { buildMenuCatalogBrowseRankByItemId } from '@/lib/menu-catalog-browse-rank';
import { filterWaiterTableActionTargets } from '@/lib/waiter-table-occupancy';
import { useWaiterBoardOptional } from '@/components/dashboard/WaiterBoardProvider';
import { distinctMenuItemIdsFromOrders, menuItemCodeLookupFromRows } from '@/lib/menu-item-code';
import { tableIdsEqual, type RestaurantTableRow } from '@/lib/restaurant-tables';
import {
  partyIdForTable,
  tablePartyMemberTableIds,
} from '@/lib/table-party-groups';
import {
  dashboardCheckoutTableHref,
  waiterBoardHref,
  waiterTableHref,
} from '@/lib/staff-routes';
import type { WaiterTableDetailData } from '@/lib/staff-board';
import type { WaiterTablePageModel } from '@/lib/waiter-table-detail-types';
import { normalizeWaiterTablePageModel } from '@/lib/waiter-table-detail-normalize';
import { useWaiterDetailSessionBusy } from '@/lib/use-waiter-detail-session-busy';
import {
  WaiterCheckoutPendingBanner,
  WaiterTableBuffetPanel,
  WaiterTableOccupiedToolbar,
  WaiterTableOrderedItemsPanel,
} from '@/components/waiter/WaiterTableDetailLayout';
import {
  useStaffSessionPreBillPrint,
} from '@/lib/use-staff-checkout-bill-print';
import { resolveWaiterTableDetailActions } from '@/lib/waiter-table-detail-actions';
import { isCheckoutPending as sessionIsCheckoutPending } from '@/lib/waiter-board-session';
import { buildTakeawayTableIdSet } from '@/lib/restaurant-table-groups';
import { normalizeOrderingChannel } from '@/lib/instore-takeaway';
import { postWaiterOpenTakeawayClient } from '@/lib/waiter-open-takeaway-client';
import {
  WaiterTableBackToBoardFooter,
  WaiterTableDetailContentSkeleton,
  WaiterTableDetailFooterPlaceholder,
  waiterDetailLayout,
} from '@/components/waiter/waiter-table-detail-ui';
import type { FloorBoardRestaurant } from '@/lib/floor-board-restaurant';

/** Stable empty map — avoids buffet-form effect loops when model not yet loaded. */
const EMPTY_BUFFET_PRICES: Record<string, ResolvedBuffetPriceRow | null> = {};

interface Props {
  restaurant: FloorBoardRestaurant;
  /** Authoritative boot model — skip mount entry reconcile when true. */
  hasAuthoritativeSeed?: boolean;
  /** Demo only — all configured tables for transfer/merge UI. */
  tables?: RestaurantTableRow[];
  /** Demo only — full demo order set. */
  initialOrders?: Order[];
  /** Optional boot model (demo / published bridge via hook peek). */
  initialModel?: WaiterTablePageModel | null;
  tableId: string;
  /** Demo only — table label before detail state resolves. */
  displayName?: string;
  isDemo?: boolean;
  embeddedInDashboard?: boolean;
  /** Floor board capabilities — drives close/checkout UI and decrement controls. */
  floorCapabilities: FloorBoardCapabilities;
  /** RSC-safe staff capabilities for API permissions. */
  capabilities: CapabilitiesPayload;
}

function WaiterTableDetailInner({
  restaurant,
  hasAuthoritativeSeed = false,
  tables: demoTablesProp = [],
  initialOrders = [],
  initialModel = null,
  tableId,
  displayName = '',
  isDemo = false,
  embeddedInDashboard = false,
  floorCapabilities,
  capabilities: capabilitiesPayload,
}: Props) {
  const router = useRouter();
  const waiterBoard = useWaiterBoardOptional();
  const { lang } = useLanguage();
  const locale = UI_LOCALE_BY_LANG[lang];
  const t = WAITER_TEXT[lang];
  const capabilities = fromCapabilitiesPayload(capabilitiesPayload);
  const boardBoot = useMemo(() => {
    if (!embeddedInDashboard || !waiterBoard) return null;
    return buildWaiterTableDetailBootFromBoard(
      {
        tables: waiterBoard.tables,
        sessionMetaByTableId: waiterBoard.sessionMetaByTableId,
        openTableDefaults: waiterBoard.openTableDefaults,
        partyMembers: waiterBoard.partyMembers,
        checkoutRequestedTableIds: waiterBoard.checkoutRequestedTableIds,
        checkoutRequestedAtByTableId: waiterBoard.checkoutRequestedAtByTableId,
        tableSummaries: waiterBoard.tableSummaries,
      },
      tableId,
    );
  }, [embeddedInDashboard, tableId, waiterBoard]);
  const resolvedInitialModel = initialModel ?? boardBoot;
  // Published seed / idle board boot skip mount pull; occupied boot still reconciles dish lines.
  const skipEntryReconcile =
    hasAuthoritativeSeed || isAuthoritativeIdleWaiterTableBoot(boardBoot);
  const {
    table: selectedTable,
    orders,
    refresh,
    applyModel,
    model,
    sessionMeta,
    checkoutRequested,
    checkoutRequestedAt,
    supabase,
    detailLoaded,
    paintPhase,
    loadFailureReason,
    activeSessionByTableId,
    demoTables,
  } = useWaiterTableDetail(
    restaurant,
    tableId,
    !isDemo,
    isDemo,
    demoTablesProp,
    initialOrders,
    resolvedInitialModel,
    skipEntryReconcile,
    embeddedInDashboard ? waiterBoard?.openTableDefaults ?? null : null,
  );
  const isCheckoutPending = sessionIsCheckoutPending(sessionMeta);

  const [itemCodeByMenuId, setItemCodeByMenuId] = useState<Record<string, string>>({});
  const [menuBrowseRankByItemId, setMenuBrowseRankByItemId] = useState<Map<string, number>>(
    () => {
      const seed = isDemo
        ? getDemoMenuCatalog()
        : peekCustomerMenuCatalogCache(restaurant.id);
      return seed
        ? buildMenuCatalogBrowseRankByItemId(seed.menuCategories, seed.menuItems)
        : new Map();
    },
  );

  useEffect(() => {
    if (isDemo) return;
    const menuItemIds = distinctMenuItemIdsFromOrders(orders);
    if (menuItemIds.length === 0) {
      setItemCodeByMenuId({});
      return;
    }
    let cancelled = false;
    void (async () => {
      const { data: menuRows } = await supabase
        .from('menu_items')
        .select('id, item_code')
        .eq('restaurant_id', restaurant.id)
        .in('id', menuItemIds);
      if (!cancelled) {
        setItemCodeByMenuId(menuItemCodeLookupFromRows(menuRows ?? []));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isDemo, orders, restaurant.id, supabase]);

  useEffect(() => {
    let cancelled = false;
    const applyCatalog = (catalog: CustomerMenuCatalog) => {
      if (cancelled) return;
      setMenuBrowseRankByItemId(
        buildMenuCatalogBrowseRankByItemId(catalog.menuCategories, catalog.menuItems),
      );
    };

    if (isDemo) {
      applyCatalog(getDemoMenuCatalog());
      return () => {
        cancelled = true;
      };
    }

    const cached = peekCustomerMenuCatalogCache(restaurant.id);
    if (cached) applyCatalog(cached);

    void ensureCustomerMenuCatalog({
      restaurantId: restaurant.id,
      slug: restaurant.slug,
    })
      .then(applyCatalog)
      .catch(() => {
        /* keep prior rank / empty map */
      });

    return () => {
      cancelled = true;
    };
  }, [isDemo, restaurant.id, restaurant.slug]);

  const [operationType, setOperationType] = useState<'transfer' | 'merge' | null>(null);
  const [sourceTable, setSourceTable] = useState<string | null>(null);
  const [targetTable, setTargetTable] = useState<string | null>(null);
  const [actionTargets, setActionTargets] = useState<RestaurantTableRow[]>([]);
  const [actionTargetsLoading, setActionTargetsLoading] = useState(false);
  const [mergeHasActiveRoundBasket, setMergeHasActiveRoundBasket] = useState(false);
  const {
    busy: detailSessionBusy,
    kind: detailSessionBusyKind,
    tryBegin: tryBeginDetailSessionBusy,
    end: endDetailSessionBusy,
  } = useWaiterDetailSessionBusy();
  const [demoCloseConfirmTableId, setDemoCloseConfirmTableId] = useState<string | null>(null);
  const [headcountConfirmMode, setHeadcountConfirmMode] = useState<'clear' | 'reduce' | null>(null);
  const [buffetLocalEditActive, setBuffetLocalEditActive] = useState(false);
  const [decrementingKey, setDecrementingKey] = useState<string | null>(null);
  const [pendingChargedDecrement, setPendingChargedDecrement] = useState<{
    orderId: string;
    itemIdx: number;
    itemName: string;
    unitAmount: number;
  } | null>(null);
  const [servingKey, setServingKey] = useState<string | null>(null);
  const [orderingOpen, setOrderingOpen] = useState(false);
  const [cartDraft, setCartDraft] = useState<CartItem[]>([]);
  /**
   * Board→detail click-through guard: occupied chrome boots under the same pointer up.
   * CSS blocks hit-testing until armed; ref ignores late handler delivery.
   */
  const detailActionsArmedRef = useRef(false);
  const [detailActionsArmed, setDetailActionsArmed] = useState(false);
  useEffect(() => {
    detailActionsArmedRef.current = false;
    setDetailActionsArmed(false);
    const timer = window.setTimeout(() => {
      detailActionsArmedRef.current = true;
      setDetailActionsArmed(true);
    }, 600);
    return () => window.clearTimeout(timer);
  }, [tableId]);
  const whenDetailActionsArmed = useCallback((action: () => void) => {
    if (!detailActionsArmedRef.current) return;
    action();
  }, []);
  const activeBuffets = useMemo(
    () => (model?.buffets ?? []).filter((b) => b.is_active),
    [model?.buffets],
  );
  const contextTableId = selectedTable?.id ?? tableId;
  const hasOpenSession = isTableSessionOpen(sessionMeta);
  const {
    openableBuffetIds,
    openablePricesByBuffetId,
    openableMinGuestCountByBuffetId,
    refreshOpenableBuffetIds,
  } = useWaiterOpenableBuffetIds(restaurant.id, restaurant.slug, !isDemo, contextTableId);
  /** 开台确认后套餐固定：只能调人数（server 409 `buffet_switch_locked` is the authority). */
  const currentBuffetId = useMemo(() => currentTableBuffet(orders)?.buffetId ?? null, [orders]);
  const buffetPackageLocked = currentBuffetId != null;
  const buffetOptions = useMemo(
    () =>
      pickableBuffetOptions(
        model?.buffets ?? [],
        isDemo ? activeBuffets.map((b) => b.id) : openableBuffetIds,
        currentBuffetId,
        openableMinGuestCountByBuffetId,
      ),
    [
      activeBuffets,
      currentBuffetId,
      isDemo,
      model?.buffets,
      openableBuffetIds,
      openableMinGuestCountByBuffetId,
    ],
  );
  /**
   * Same openable snapshot as the open sheet; locked open-time unit prices win for
   * the table's current package (headcount adjust / out-of-slot keep).
   */
  const buffetPricesForForm = useMemo(() => {
    if (isDemo) return model?.buffetPricesByBuffetId ?? EMPTY_BUFFET_PRICES;
    return mergeBuffetPricesPreferLocked(openablePricesByBuffetId, orders);
  }, [isDemo, model?.buffetPricesByBuffetId, openablePricesByBuffetId, orders]);
  const buffetFormAlign = useMemo(
    () =>
      resolveBuffetFormAlignState({
        detailLoaded: isDemo || detailLoaded,
        hasOpenSession,
        orders,
        defaultBuffetId: buffetOptions[0]?.id ?? null,
      }),
    [buffetOptions, detailLoaded, hasOpenSession, isDemo, orders],
  );
  const {
    draft: buffetDraft,
    selectBuffet,
    setBuffetGuestCount,
    resetDraftToAligned,
    resolvedByBuffetId,
    priceLoading: buffetPriceLoading,
  } = useWaiterTableBuffetForm({
    tableId: contextTableId,
    sessionId: sessionMeta?.sessionId ?? null,
    alignState: buffetFormAlign,
    activeBuffets: buffetOptions,
    buffetPricesByBuffetId: buffetPricesForForm,
    preserveDraft: buffetLocalEditActive || headcountConfirmMode != null,
  });
  const buffetEditorReady = isBuffetPackagesEditorReady(
    buffetDraft,
    resolvedByBuffetId,
    buffetPriceLoading,
  );

  useEffect(() => {
    setOperationType(null);
    setSourceTable(null);
    setTargetTable(null);
    setActionTargets([]);
    setActionTargetsLoading(false);
    endDetailSessionBusy();
    setDecrementingKey(null);
    setItemCodeByMenuId({});
    setOrderingOpen(false);
    setCartDraft([]);
    setHeadcountConfirmMode(null);
    setBuffetLocalEditActive(false);
  }, [tableId, endDetailSessionBusy]);

  useEffect(() => {
    if (!orderingOpen) return;
    if (isCheckoutPending) {
      setOrderingOpen(false);
    }
  }, [isCheckoutPending, orderingOpen]);

  const applyDetail = useCallback(
    (detail: WaiterTableDetailData) => {
      applyModel({
        detail,
        buffets: model?.buffets ?? [],
        buffetPricesByBuffetId: model?.buffetPricesByBuffetId ?? EMPTY_BUFFET_PRICES,
        inTableParty: model?.inTableParty ?? false,
      });
    },
    [applyModel, model?.buffetPricesByBuffetId, model?.buffets, model?.inTableParty],
  );

  const selectedDisplayName = selectedTable?.display_name || displayName;

  const floorCaps = floorCapabilities;
  const {
    printSessionPreBill,
    isPrintPreBillBusy,
  } = useStaffSessionPreBillPrint(restaurant.slug);

  // Removed menuDecrementOperator - now using capabilities directly

  const serveEnabled = isRestaurantFeatureEnabled(
    restaurant.feature_flags,
    'kitchen_serve_to_table',
  );

  const selectedCard = useMemo(
    () =>
      buildWaiterTableCard(
        tableId,
        selectedDisplayName,
        orders,
        itemCodeByMenuId,
        capabilities,
        {
          serveEnabled,
          readyAfterMinutes:
            restaurant.kitchen_ready_after_minutes ?? KITCHEN_READY_AFTER_MINUTES_DEFAULT,
          nowMs: Date.now(),
          lang,
          kitchenEnabledStationIds: restaurant.kitchen_enabled_station_ids ?? [],
          menuBrowseRankByItemId,
        },
      ),
    [
      orders,
      tableId,
      selectedDisplayName,
      itemCodeByMenuId,
      capabilities,
      serveEnabled,
      restaurant.kitchen_ready_after_minutes,
      restaurant.kitchen_enabled_station_ids,
      lang,
      menuBrowseRankByItemId,
    ],
  );

  /** Queue entry (bill_splits requested) — not table lock (`isCheckoutPending` / billing). */
  const wasCheckoutRequestedRef = useRef(checkoutRequested);
  useEffect(() => {
    if (!wasCheckoutRequestedRef.current && checkoutRequested) {
      showToast(t.checkoutToast.replace('{table}', selectedDisplayName), 'info');
    }
    wasCheckoutRequestedRef.current = checkoutRequested;
  }, [checkoutRequested, selectedDisplayName, t.checkoutToast]);

  const notifyCheckoutLocked = useCallback(() => {
    showToast(t.checkoutLockedHint, 'info');
  }, [t.checkoutLockedHint]);

  const notifyPartyBlocksTransferMerge = useCallback(() => {
    showToast(t.partyBlocksTransferMerge, 'info');
  }, [t.partyBlocksTransferMerge]);

  const inTableParty = useMemo(() => {
    if (isDemo) return false;
    if (waiterBoard) {
      return partyIdForTable(waiterBoard.partyMembers, tableId) != null;
    }
    return model?.inTableParty === true;
  }, [isDemo, model?.inTableParty, tableId, waiterBoard]);

  const consultaFailure = model?.detail.consultaFailure ?? null;
  const currentTableDetail = useCallback(
    (): WaiterTableDetailData => ({
      table: selectedTable,
      orders,
      sessionMeta,
      checkoutRequested,
      checkoutRequestedAt,
      consultaFailure,
    }),
    [checkoutRequested, checkoutRequestedAt, consultaFailure, orders, selectedTable, sessionMeta],
  );

  const demoActiveTableIds = useMemo(() => {
    if (!isDemo) return [] as string[];
    return demoTables
      .filter((table) => {
        const view = ordersForWaiterTableView(table.id, initialOrders, activeSessionByTableId);
        const c = buildWaiterTableCard(table.id, table.display_name, view, itemCodeByMenuId, capabilities, {
          serveEnabled,
          readyAfterMinutes:
            restaurant.kitchen_ready_after_minutes ?? KITCHEN_READY_AFTER_MINUTES_DEFAULT,
          lang,
          menuBrowseRankByItemId,
        });
        return isWaiterTableCardOccupied(c);
      })
      .map((row) => row.id);
  }, [
    activeSessionByTableId,
    demoTables,
    initialOrders,
    isDemo,
    itemCodeByMenuId,
    capabilities,
    serveEnabled,
    lang,
    menuBrowseRankByItemId,
    restaurant.kitchen_ready_after_minutes,
  ]);

  const demoTargetCandidates = useMemo(() => {
    if (!isDemo || !operationType || !sourceTable) return [] as RestaurantTableRow[];
    return operationType === 'transfer'
      ? demoTables.filter(
          (table) =>
            !demoActiveTableIds.includes(table.id) &&
            !tableIdsEqual(table.id, sourceTable),
        )
      : demoTables.filter(
          (table) =>
            demoActiveTableIds.includes(table.id) &&
            !tableIdsEqual(table.id, sourceTable),
        );
  }, [demoActiveTableIds, demoTables, isDemo, operationType, sourceTable]);

  const targetCandidates = isDemo ? demoTargetCandidates : actionTargets;

  const sourceTableLabel =
    (isDemo ? demoTables : actionTargets)
      .find((row) => tableIdsEqual(row.id, sourceTable ?? ''))?.display_name
    ?? selectedTable?.display_name
    ?? sourceTable
    ?? '';

  const routeOptions = useMemo(
    () => ({ isDemo, embeddedInDashboard }),
    [isDemo, embeddedInDashboard],
  );

  useEffect(() => {
    if (isDemo || !detailLoaded) return;
    if (!checkoutRequested) return;
    if (floorCaps.canAssistBillCheckout) {
      router.replace(dashboardCheckoutTableHref(restaurant.slug, tableId));
      return;
    }
    router.replace(waiterBoardHref(restaurant.slug, routeOptions));
  }, [
    checkoutRequested,
    detailLoaded,
    floorCaps.canAssistBillCheckout,
    isDemo,
    restaurant.slug,
    routeOptions,
    router,
    tableId,
  ]);

  const pageShellClass = isDemo ? 'min-h-screen bg-brand-bg p-4' : '';
  const boardHref = waiterBoardHref(restaurant.slug, routeOptions);

  const catalogPrefetch = useMemo(
    () => ({ restaurantId: restaurant.id, slug: restaurant.slug }),
    [restaurant.id, restaurant.slug],
  );

  useStaffAssistedMenuEntryPrefetch(
    catalogPrefetch,
    hasOpenSession && !isCheckoutPending && !isDemo && detailLoaded,
  );

  const handleStaffAppendSuccess = useCallback(
    (
      result: MenuOrderSubmitSuccess,
      submittedCart: CartItem[],
      catalog: CustomerMenuCatalog,
    ) => {
      const appendResult =
        isDemo && result.orderId === 'demo-order' && orders[0]
          ? {
              ...result,
              orderId: orders[0].id,
              sessionId: orders[0].session_id ?? result.sessionId,
            }
          : result;

      const optimisticInput = {
        orders,
        append: appendResult,
        cart: submittedCart,
        menuItems: catalog.menuItems,
        restaurantId: restaurant.id,
        tableId,
        displayName: selectedDisplayName,
      };

      if (model) {
        const next = patchWaiterTableModelAfterStaffAppend(model, optimisticInput);
        applyModel(next);
        commitAuthoritativeWaiterTablePageModel(next);
        return;
      }

      if (!isDemo) return;

      const order = buildOptimisticOrderAfterStaffAppend(optimisticInput);
      applyDetail(applyOrderUpdateToWaiterDetail(currentTableDetail(), order));
    },
    [
      applyDetail,
      applyModel,
      currentTableDetail,
      isDemo,
      model,
      orders,
      restaurant.id,
      selectedDisplayName,
      tableId,
    ],
  );

  const resolveActionTargetsFromBoard = useCallback(
    (type: 'transfer' | 'merge', sourceId: string): RestaurantTableRow[] | null => {
      if (!waiterBoard) return null;
      return filterWaiterTableActionTargets(
        waiterBoard.tables,
        sourceId,
        type,
        waiterBoard.sessionMetaByTableId,
        waiterBoard.checkoutRequestedTableIds,
        tablePartyMemberTableIds(waiterBoard.partyMembers),
      );
    },
    [waiterBoard],
  );

  const openAction = (type: 'transfer' | 'merge', sourceId: string) => {
    if (detailSessionBusy) return;
    if (tableIdsEqual(sourceId, tableId) && isCheckoutPending) {
      notifyCheckoutLocked();
      return;
    }
    if (tableIdsEqual(sourceId, tableId) && inTableParty) {
      notifyPartyBlocksTransferMerge();
      return;
    }
    setOperationType(type);
    setSourceTable(sourceId);
    setTargetTable(null);
    setActionTargets([]);
    setMergeHasActiveRoundBasket(false);
    if (isDemo) return;

    if (type === 'merge') {
      const sourceSessionId =
        waiterBoard?.sessionMetaByTableId?.[sourceId]?.sessionId ??
        (tableIdsEqual(sourceId, tableId) ? sessionMeta?.sessionId : null) ??
        null;
      if (sourceSessionId) {
        void sessionHasUnsentRoundBasket(supabase, sourceSessionId)
          .then(setMergeHasActiveRoundBasket)
          .catch(() => setMergeHasActiveRoundBasket(false));
      }
    }

    const localTargets = resolveActionTargetsFromBoard(type, sourceId);
    if (localTargets) {
      setActionTargets(localTargets);
      return;
    }

    setActionTargetsLoading(true);
    void fetchWaiterTableActionTargetsClient(restaurant.slug, tableId, type)
      .then(setActionTargets)
      .catch(() => {
        showToast(t.actionFailed, 'error');
        setOperationType(null);
        setSourceTable(null);
      })
      .finally(() => setActionTargetsLoading(false));
  };

  const closeAction = () => {
    setOperationType(null);
    setSourceTable(null);
    setTargetTable(null);
    setActionTargets([]);
    setActionTargetsLoading(false);
    setMergeHasActiveRoundBasket(false);
  };

  const goToTableDetail = useCallback(
    (targetTableId: string) => {
      router.replace(waiterTableHref(restaurant.slug, targetTableId, routeOptions));
    },
    [routeOptions, restaurant.slug, router],
  );

  const finishTransferOrMerge = useCallback(
    async (
      sourceTableId: string,
      targetTableId: string,
      operation: 'transfer' | 'merge',
      targetLabel: string,
      targetModel: WaiterTablePageModel,
    ) => {
      const normalized = normalizeWaiterTablePageModel(targetModel);
      commitWaiterSessionRelocation({
        sourceTableId,
        targetModel: normalized,
      });
      if (embeddedInDashboard && waiterBoard) {
        waiterBoard.reconcileBoardAfterSessionRelocation({
          sourceTableId,
          targetModel: normalized,
        });
      }
      const toastText =
        operation === 'transfer'
          ? t.transferDone.replace('{table}', targetLabel)
          : t.mergeDone.replace('{table}', targetLabel);
      closeAction();
      showToast(toastText, 'success');
      goToTableDetail(targetTableId);
    },
    [
      embeddedInDashboard,
      goToTableDetail,
      t.mergeDone,
      t.transferDone,
      waiterBoard,
    ],
  );

  const finishTableClose = useCallback(
    (closedTableId: string) => {
      clearPublishedWaiterTablePageModel(closedTableId);
      void waiterBoard?.refreshBoardAfterStaffMutation([closedTableId]);
      router.replace(boardHref);
    },
    [boardHref, router, waiterBoard],
  );

  const handleActionSubmit = async () => {
    if (!operationType || !sourceTable || !targetTable) return;
    if (isCheckoutPending) {
      notifyCheckoutLocked();
      return;
    }
    if (inTableParty) {
      notifyPartyBlocksTransferMerge();
      return;
    }
    if (tableIdsEqual(sourceTable, targetTable)) {
      showToast(t.sameTableError, 'error');
      return;
    }

    const currentOperation = operationType;
    const fromTable = sourceTable;
    const toTable = targetTable;
    if (!tryBeginDetailSessionBusy('transfer_merge')) return;
    let keepBusy = false;
    try {
      if (!isDemo) {
        const targetLabel =
          targetCandidates.find((row) => tableIdsEqual(row.id, toTable))?.display_name ?? toTable;
        try {
          const { model } = await postWaiterTableActionClient(restaurant.slug, {
            action: currentOperation,
            from_table_id: fromTable,
            to_table_id: toTable,
          });
          await finishTransferOrMerge(fromTable, toTable, currentOperation, targetLabel, model);
          keepBusy = true;
        } catch (err) {
          const apiErr = err as Error & { code?: string };
          if (apiErr.code === 'session_billing') {
            notifyCheckoutLocked();
          } else {
            showToast(mergeRefusedMessage(t, apiErr.code) ?? t.actionFailed, 'error');
          }
        }
        return;
      }

      const { data: authData } = await supabase.auth.getUser();
      const operatorUserId = authData.user?.id ?? null;

      const { data: rpcResult, error } = currentOperation === 'transfer'
        ? await supabase.rpc('transfer_table_session', {
          p_restaurant_id: restaurant.id,
          p_from_table_id: fromTable,
          p_to_table_id: toTable,
          p_operator_user_id: operatorUserId,
        })
        : await supabase.rpc('merge_table_sessions', {
          p_restaurant_id: restaurant.id,
          p_source_table_id: fromTable,
          p_target_table_id: toTable,
          p_operator_user_id: operatorUserId,
        });

      if (error) {
        if ((error.message || '').toLowerCase().includes('active session')) {
          showToast(t.refreshHint, 'error');
        } else {
          showToast(t.actionFailed, 'error');
        }
        return;
      }

      const sessionCheck = await supabase
        .from('table_sessions')
        .select('id, table_id, status')
        .eq('id', rpcResult as string)
        .in('status', ['open', 'billing'])
        .maybeSingle();

      if (sessionCheck.error || !sessionCheck.data || !tableIdsEqual(sessionCheck.data.table_id, toTable)) {
        showToast(t.refreshHint, 'error');
        return;
      }

      const demoTargetLabel =
        targetCandidates.find((row) => tableIdsEqual(row.id, toTable))?.display_name ?? toTable;
      const demoTargetModel = await fetchWaiterTablePageModelClient(restaurant.slug, toTable);
      await finishTransferOrMerge(
        fromTable,
        toTable,
        currentOperation,
        demoTargetLabel,
        demoTargetModel,
      );
      keepBusy = true;
    } catch {
      showToast(t.actionFailed, 'error');
    } finally {
      if (!keepBusy) endDetailSessionBusy();
    }
  };

  const demoCloseConfirmCopy = useMemo(
    () => ({
      title: t.closeTableConfirmTitle,
      message: t.closeTableConfirmMessage,
    }),
    [t],
  );

  const orderedItemsSessionAmount = formatWaiterOrderedItemsSessionTotal(
    lang,
    selectedCard.sessionTotal,
    selectedCard.mealsTotal,
  );
  /** Pre-bill is independent of amount chrome (may show when amounts are hidden). */
  const orderedItemsPreBillPrint = useMemo(() => {
    const sessionId = sessionMeta?.sessionId ?? null;
    if (isDemo || !floorCaps.canPrintSessionPreBill || !sessionId) {
      return null;
    }
    return {
      label: t.printPreBill,
      busy: isPrintPreBillBusy(sessionId) || detailSessionBusyKind === 'pre_bill',
      disabled: detailSessionBusy && detailSessionBusyKind !== 'pre_bill',
      onPrint: () => {
        if (!tryBeginDetailSessionBusy('pre_bill')) return;
        void printSessionPreBill(selectedCard.tableId, sessionId).finally(() => {
          endDetailSessionBusy();
        });
      },
    };
  }, [
    detailSessionBusy,
    detailSessionBusyKind,
    endDetailSessionBusy,
    floorCaps.canPrintSessionPreBill,
    isDemo,
    isPrintPreBillBusy,
    printSessionPreBill,
    selectedCard.tableId,
    sessionMeta?.sessionId,
    t.printPreBill,
    tryBeginDetailSessionBusy,
  ]);

  const closeDemoTable = async (closeTableId: string) => {
    if (!tryBeginDetailSessionBusy('demo_close')) return;
    let keepBusy = false;
    try {
      const { data: session, error: findError } = await supabase
        .from('table_sessions')
        .select('id')
        .eq('restaurant_id', restaurant.id)
        .eq('table_id', closeTableId)
        .in('status', ['open', 'billing'])
        .order('opened_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (findError || !session?.id) {
        showToast(t.closeTableNoSession, 'error');
        return;
      }

      const { error: updError } = await supabase
        .from('table_sessions')
        .update({
          status: 'closed',
          closed_at: new Date().toISOString(),
          closed_reason: 'waiter_closed',
        })
        .eq('id', session.id);

      if (updError) {
        showToast(t.actionFailed, 'error');
        return;
      }

      keepBusy = true;
      finishTableClose(closeTableId);
    } catch {
      showToast(t.actionFailed, 'error');
    } finally {
      if (!keepBusy) endDetailSessionBusy();
    }
  };

  const quickTableClose = isRestaurantFeatureEnabled(
    restaurant.feature_flags,
    'quick_table_close',
  );
  const takeawayOrderingEnabled = isRestaurantFeatureEnabled(
    restaurant.feature_flags,
    'takeaway_ordering',
  );
  const takeawayTableIds = useMemo(
    () =>
      buildTakeawayTableIdSet(
        takeawayOrderingEnabled,
        waiterBoard?.groups ?? [],
        waiterBoard?.members ?? [],
      ),
    [takeawayOrderingEnabled, waiterBoard?.groups, waiterBoard?.members],
  );
  const isTakeawayDesk = takeawayTableIds.has(tableId);
  const sessionIsTakeaway =
    normalizeOrderingChannel(sessionMeta?.orderingChannel) === 'takeaway';
  const takeawayHeadcountLock =
    sessionIsTakeaway || (!hasOpenSession && isTakeawayDesk);
  const detailActions = resolveWaiterTableDetailActions({
    caps: floorCaps,
    isDemo,
    isCheckoutPending,
    hasOpenSession,
    hasActiveBuffets: activeBuffets.length > 0,
    sessionBuffet: buffetPackageLocked ? 'locked' : paintPhase === 'ready' ? 'none' : 'pending',
    quickTableClose,
    takeawayHeadcountLock,
  });

  const [takeawayOpenSubmitting, setTakeawayOpenSubmitting] = useState(false);
  const openTakeawayFromDetail = useCallback(async () => {
    setTakeawayOpenSubmitting(true);
    try {
      const result = await postWaiterOpenTakeawayClient({
        restaurantSlug: restaurant.slug,
        tableId,
      });
      if (!result.ok) {
        if (result.alreadyOpen) {
          await refresh();
          return;
        }
        showToast(t.actionFailed, 'error');
        return;
      }
      await refresh();
    } finally {
      setTakeawayOpenSubmitting(false);
    }
  }, [refresh, restaurant.slug, t.actionFailed, tableId]);

  const {
    submitting: buffetSubmitting,
    submit: submitBuffetOpen,
    scheduleAutosave: scheduleBuffetAutosave,
  } = useWaiterBuffetOpenMutation({
    lang,
    restaurantSlug: restaurant.slug,
    tableId,
    orders,
    draft: buffetDraft,
    hasOpenSession,
    editorReady: buffetEditorReady,
    guestRule: buffetGuestRuleForDraft(buffetDraft, buffetOptions, resolvedByBuffetId),
    onGuestCountRejected: resetDraftToAligned,
    autosave:
      detailActions.buffetPanel === 'shown'
      && hasOpenSession
      && !detailSessionBusy
      && !detailActions.buffetHeadcountLocked,
    onZeroHeadcountHeld: () => setHeadcountConfirmMode('clear'),
    onHeadcountDecrementHeld: () => setHeadcountConfirmMode('reduce'),
    onLocalEditActiveChange: setBuffetLocalEditActive,
    onSuccess: applyModel,
    onStaleConflict: () => {
      void refresh();
      void refreshOpenableBuffetIds();
    },
  });

  const orderLineKey = (orderId: string, itemIdx: number) => `${orderId}:${itemIdx}`;

  const executeDecrementOrderLine = async (
    orderId: string,
    itemIdx: number,
    order: Order,
  ) => {
    if (!tryBeginDetailSessionBusy('order_line')) return;
    const key = orderLineKey(orderId, itemIdx);
    setDecrementingKey(key);
    try {
      if (!isDemo) {
        const { outcome, order: updatedOrder } = await postWaiterDecrementOrderItemClient(
          restaurant.slug,
          orderId,
          {
            item_index: itemIdx,
            updated_at: order.updated_at,
          },
        );
        applyDetail(applyOrderUpdateToWaiterDetail(currentTableDetail(), updatedOrder));
        if (outcome === 'voided') {
          showToast(t.voidedLabel, 'success');
        }
        return;
      }

      const applied = applyOrderItemDecrement(order.items, itemIdx, order.status);
      if (!applied.ok) {
        showToast(t.actionFailed, 'error');
        return;
      }

      const { nextStatus, total_amount } = computeOrderTotalsFromItems(
        applied.nextItems,
        order.status,
      );
      const { error } = await supabase
        .from('orders')
        .update({
          items: applied.nextItems,
          status: nextStatus,
          total_amount,
        })
        .eq('id', orderId)
        .eq('updated_at', order.updated_at);

      if (error) {
        showToast(t.refreshHint, 'error');
        await refresh();
        return;
      }

      await refresh();
      if (applied.outcome === 'voided') {
        showToast(t.voidedLabel, 'success');
      }
    } catch (err) {
      const apiErr = err as Error & { status?: number; code?: string };
      if (apiErr.status === 409 && apiErr.code === 'session_billing') {
        notifyCheckoutLocked();
        return;
      }
      if (apiErr.status === 409 && apiErr.code === 'claimed_by_ticket') {
        showToast(t.claimedByTicket, 'error');
        return;
      }
      if (apiErr.status === 409) {
        showToast(t.refreshHint, 'error');
        await refresh();
        return;
      }
      showToast(t.actionFailed, 'error');
    } finally {
      setDecrementingKey(null);
      endDetailSessionBusy();
    }
  };

  const handleDecrementOrderLine = (orderId: string, itemIdx: number) => {
    if (isCheckoutPending) {
      notifyCheckoutLocked();
      return;
    }
    if (detailSessionBusy) return;
    const order = orders.find((row) => row.id === orderId);
    if (!order) return;
    const item = order.items[itemIdx];
    if (!item) return;

    const chargedUnitAmount = chargedDishDecrementUnitAmount(item, orders);
    if (chargedUnitAmount > 0) {
      setPendingChargedDecrement({
        orderId,
        itemIdx,
        itemName: formatOrderItemNameLabel(item, lang),
        unitAmount: chargedUnitAmount,
      });
      return;
    }

    void executeDecrementOrderLine(orderId, itemIdx, order);
  };

  const handleServeOrderLine = async (orderId: string, itemIdx: number) => {
    if (isCheckoutPending) {
      notifyCheckoutLocked();
      return;
    }
    if (isDemo) {
      showToast(t.actionFailed, 'error');
      return;
    }
    if (!tryBeginDetailSessionBusy('order_line')) return;
    const key = orderLineKey(orderId, itemIdx);
    setServingKey(key);
    try {
      const res = await fetch(
        `/api/restaurants/${encodeURIComponent(restaurant.slug)}/staff/kitchen/serve`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            selections: [{ order_id: orderId, item_index: itemIdx }],
          }),
        },
      );
      if (!res.ok) {
        if (res.status === 409) {
          showToast(t.refreshHint, 'error');
          await refresh();
          return;
        }
        showToast(t.actionFailed, 'error');
        return;
      }
      await refresh();
      showToast(t.serveDone, 'success');
    } catch {
      showToast(t.actionFailed, 'error');
    } finally {
      setServingKey(null);
      endDetailSessionBusy();
    }
  };

  const tableUpdatedLabel = selectedCard.updatedAt
    ? new Date(selectedCard.updatedAt).toLocaleString(locale, {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
    : '-';

  return (
    <div className={pageShellClass}>
      {isDemo && (
        <div className="mb-4 rounded-xl border border-brand-ink/35 bg-brand-ink/10 px-4 py-3">
          <p className="text-[13px] text-brand-text">
            {t.step}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Link
              href="/demo/menu"
              className={waiterUi.navLink}
            >
              {t.openCustomer}
            </Link>
            <Link
              href="/demo/kitchen"
              className={waiterUi.navLink}
            >
              {t.openKitchen}
            </Link>
            <Link
              href="/demo"
              className={waiterUi.navLink}
            >
              {t.backHub}
            </Link>
          </div>
        </div>
      )}

      <WaiterTableDetailHeader
        heading={formatWaiterTableDetailHeading(
          lang,
          selectedCard.displayName || selectedDisplayName || '…',
        )}
        updatedAtLabel={paintPhase === 'cold' ? undefined : tableUpdatedLabel}
      />

      <div className={waiterDetailLayout.pageBodySlot}>
        {paintPhase === 'cold' ? (
          <WaiterTableDetailContentSkeleton label={t.tableDetailLoading} />
        ) : paintPhase === 'failed' ? (
          <StaffSurfaceLoadNotice
            reason={loadFailureReason ?? 'failed'}
            variant="card"
            onRetry={() => {
              void refresh();
            }}
          />
        ) : !selectedTable ? (
          paintPhase === 'ready' ? (
            <div className={`${waiterUi.cardSurface} p-4 text-sm text-brand-text-muted`}>
              {t.noOrdersOnTable}
            </div>
          ) : (
            <WaiterTableDetailContentSkeleton label={t.tableDetailLoading} />
          )
        ) : (
          <div className={`space-y-4${detailActionsArmed ? '' : ' pointer-events-none'}`}>
            {!isDemo && loadFailureReason ? (
              <StaffSurfaceLoadNotice
                reason={loadFailureReason}
                variant="banner"
                onRetry={() => {
                  void refresh();
                }}
              />
            ) : null}
            {isCheckoutPending ? <WaiterCheckoutPendingBanner message={t.checkoutPendingBanner} /> : null}

            {detailActions.buffetPanel === 'pending' ? (
              /* Open session before its package is known: never paint unlocked multi-pick. */
              <WaiterTableDetailContentSkeleton label={t.tableDetailLoading} />
            ) : detailActions.buffetPanel === 'shown' ? (
              <WaiterTableBuffetPanel
                lang={lang}
                buffetOptions={buffetOptions}
                openableLoaded={isDemo || openableBuffetIds != null}
                packageLocked={buffetPackageLocked}
                draft={buffetDraft}
                onSelectBuffet={(buffetId) => {
                  whenDetailActionsArmed(() => {
                    if (
                      detailSessionBusy
                      || detailActions.buffetHeadcountLocked
                      || buffetPackageLocked
                    ) {
                      return;
                    }
                    // Cold open draft only — package select never autosaves.
                    selectBuffet(buffetId);
                  });
                }}
                onSetGuestCount={(which, value) => {
                  whenDetailActionsArmed(() => {
                    if (detailSessionBusy || detailActions.buffetHeadcountLocked) return;
                    setBuffetGuestCount(which, value);
                    scheduleBuffetAutosave();
                  });
                }}
                resolvedByBuffetId={resolvedByBuffetId}
                buffetPriceLoading={buffetPriceLoading}
                sessionBusy={detailSessionBusy}
                headcountLocked={detailActions.buffetHeadcountLocked}
                lockedHint={
                  detailActions.buffetHeadcountLocked
                    ? t.takeawayHeadcountLockedHint
                    : null
                }
                confirmOpen={
                  hasOpenSession
                    ? null
                    : {
                        label: detailActions.buffetHeadcountLocked
                          ? t.takeawayOpenConfirm
                          : t.buffetConfirm,
                        submitting:
                          detailActions.buffetHeadcountLocked
                            ? takeawayOpenSubmitting
                              || detailSessionBusyKind === 'buffet_open'
                            : buffetSubmitting
                              || detailSessionBusyKind === 'buffet_open',
                        onConfirm: () =>
                          whenDetailActionsArmed(() => {
                            if (detailActions.buffetHeadcountLocked) {
                              if (!tryBeginDetailSessionBusy('buffet_open')) return;
                              void openTakeawayFromDetail().finally(() => {
                                endDetailSessionBusy();
                              });
                              return;
                            }
                            if (!tryBeginDetailSessionBusy('buffet_open')) return;
                            void submitBuffetOpen().finally(() => {
                              endDetailSessionBusy();
                            });
                          }),
                      }
                }
              />
            ) : null}

            {detailActions.showOccupiedToolbar ? (
              <WaiterTableOccupiedToolbar
                t={t}
                lang={lang}
                restaurantSlug={restaurant.slug}
                tableId={selectedCard.tableId}
                sessionId={sessionMeta?.sessionId ?? null}
                onContinueOrdering={() => {
                  whenDetailActionsArmed(() => {
                    if (detailSessionBusy) return;
                    // Do not router.refresh() here — RSC remount races the catalog panel and
                    // can leave Continuar pedido stuck on "…" despite a warm client cache.
                    setOrderingOpen(true);
                  });
                }}
                isCheckoutPending={isCheckoutPending}
                inTableParty={inTableParty}
                onCheckoutLocked={notifyCheckoutLocked}
                onTransfer={() => whenDetailActionsArmed(() => openAction('transfer', selectedCard.tableId))}
                onMerge={() => whenDetailActionsArmed(() => openAction('merge', selectedCard.tableId))}
                showTransfer={detailActions.showTransfer}
                showMerge={detailActions.showMerge}
                showCallCheckout={detailActions.showCallCheckout}
                showCheckoutClose={detailActions.showCheckoutClose}
                printBillOnCheckoutClose={floorCaps.canPrintSessionPreBill}
                showForceClose={detailActions.showForceClose}
                isDemo={isDemo}
                sessionBusy={detailSessionBusy}
                sessionBusyKind={detailSessionBusyKind}
                tryBeginSessionBusy={tryBeginDetailSessionBusy}
                endSessionBusy={endDetailSessionBusy}
                onDemoCloseClick={() => {
                  whenDetailActionsArmed(() => {
                    if (detailSessionBusy) return;
                    if (isCheckoutPending) {
                      void closeDemoTable(selectedCard.tableId);
                      return;
                    }
                    setDemoCloseConfirmTableId(selectedCard.tableId);
                  });
                }}
                onTableClosed={() => {
                  finishTableClose(selectedCard.tableId);
                }}
              />
            ) : null}

            {consultaFailure ? (
              <p className="mesa-alert-warning px-4 py-2.5 text-sm" role="alert">
                {t.preBillNotPrinted}{' '}
                {fiscalInvoiceOutcomeMessage(getMessages(lang).checkout, {
                  ok: false,
                  ...consultaFailure,
                })}
              </p>
            ) : null}

            {paintPhase === 'ready' ? (
              <WaiterTableOrderedItemsPanel
                title={t.orderedItems}
                showAmounts={floorCaps.canViewTableDetailAmounts}
                sessionAmount={orderedItemsSessionAmount}
                preBillPrint={orderedItemsPreBillPrint}
                buffetTitle={selectedCard.buffetOrderedTitle}
                lines={selectedCard.orderLines}
                formatChargeableHint={(qty, unitPrice) =>
                  formatChargeableShareHint(lang, qty, unitPrice)
                }
                isCheckoutPending={isCheckoutPending}
                sessionBusy={detailSessionBusy}
                decrementingKey={decrementingKey}
                servingKey={servingKey}
                orderLineKey={orderLineKey}
                onDecrement={(orderId, itemIdx) => void handleDecrementOrderLine(orderId, itemIdx)}
                onServe={(orderId, itemIdx) => void handleServeOrderLine(orderId, itemIdx)}
                serveLabel={t.serveToTable}
              />
            ) : (
              <WaiterTableDetailContentSkeleton label="" density="ordered" />
            )}
          </div>
        )}
      </div>

      <div className={waiterDetailLayout.pageFooterSlot}>
        {paintPhase === 'ready' ? (
          <WaiterTableBackToBoardFooter boardHref={boardHref} label={t.backToBoard} />
        ) : (
          <WaiterTableDetailFooterPlaceholder />
        )}
      </div>

      {paintPhase !== 'cold' ? (
        <>
          <WaiterStaffOrderingPanel
            open={orderingOpen}
            title={t.continueOrdering}
            onClose={() => setOrderingOpen(false)}
            restaurant={restaurant}
            tableId={tableId}
            displayName={selectedDisplayName}
            sessionMeta={sessionMeta}
            orders={orders}
            cartDraft={cartDraft}
            onCartDraftChange={setCartDraft}
            onStaffAppendSuccess={handleStaffAppendSuccess}
            isDemo={isDemo}
            embeddedInDashboard={embeddedInDashboard}
          />

          <Modal
            open={!!operationType}
            onClose={closeAction}
            title={operationType === 'transfer' ? t.transferTitle : t.mergeTitle}
            size="sm"
          >
            <p className="text-[13px] text-brand-text-muted mb-4">
              {operationType === 'transfer' ? t.transferHint : t.mergeHint}
            </p>
            {operationType === 'merge' && mergeHasActiveRoundBasket ? (
              <p className="mb-4 rounded-lg border border-status-danger/40 bg-status-danger/10 px-3 py-2 text-[13px] text-brand-text">
                {t.mergeRoundBasketWarning}
              </p>
            ) : null}
            <div className="space-y-3">
              <div>
                <label className="text-[13px] text-brand-text-muted block mb-1.5">{t.sourceTable}</label>
                <input
                  value={sourceTableLabel}
                  disabled
                  className="w-full rounded-lg bg-brand-bg border border-brand-border px-3 py-2.5 text-base text-brand-text"
                />
              </div>
              <div>
                <label className="text-[13px] text-brand-text-muted block mb-1.5">{t.targetTable}</label>
                <NativeSelect
                  variant="field"
                  className="bg-brand-bg"
                  value={targetTable ?? ''}
                  onChange={(e) => setTargetTable(e.target.value || null)}
                  disabled={actionTargetsLoading}
                >
                  <option value="">
                    {actionTargetsLoading ? t.tableDetailLoading : '--'}
                  </option>
                  {targetCandidates.map((table) => (
                    <option key={table.id} value={table.id}>
                      {t.table} {table.display_name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </div>
            <ModalConfirmActions
              className="mt-5"
              cancelLabel={lang === 'zh' ? '取消' : lang === 'en' ? 'Cancel' : 'Cancelar'}
              confirmLabel={operationType === 'transfer' ? t.confirmTransfer : t.confirmMerge}
              onCancel={closeAction}
              onConfirm={() => void handleActionSubmit()}
              busy={detailSessionBusyKind === 'transfer_merge'}
              confirmDisabled={!sourceTable || !targetTable || detailSessionBusy}
            />
          </Modal>
          <ConfirmModal
            open={pendingChargedDecrement != null}
            onClose={() => {
              if (decrementingKey) return;
              setPendingChargedDecrement(null);
            }}
            title={t.decrementChargedTitle}
            message={
              pendingChargedDecrement
                ? t.decrementChargedMessage
                    .replace('{item}', pendingChargedDecrement.itemName)
                    .replace('{price}', pendingChargedDecrement.unitAmount.toFixed(2))
                : ''
            }
            confirmLabel={t.decrementChargedConfirm}
            cancelLabel={t.closeTableCancel}
            variant="danger"
            confirming={decrementingKey != null}
            onConfirm={async () => {
              if (!pendingChargedDecrement) return;
              const target = pendingChargedDecrement;
              const order = orders.find((row) => row.id === target.orderId);
              if (!order || !order.items[target.itemIdx]) {
                setPendingChargedDecrement(null);
                return;
              }
              try {
                await executeDecrementOrderLine(target.orderId, target.itemIdx, order);
              } finally {
                setPendingChargedDecrement(null);
              }
            }}
          />
          <ConfirmModal
            open={headcountConfirmMode != null}
            onClose={() => {
              if (buffetSubmitting) return;
              setHeadcountConfirmMode(null);
              resetDraftToAligned();
            }}
            title={
              headcountConfirmMode === 'clear'
                ? t.buffetClearHeadcountTitle
                : t.buffetReduceHeadcountTitle
            }
            message={
              headcountConfirmMode === 'clear'
                ? t.buffetClearHeadcountMessage
                : t.buffetReduceHeadcountMessage
                    .replace(
                      '{from}',
                      formatBuffetReceiptQtyLabel(
                        currentTableBuffet(orders)?.adults ?? 0,
                        currentTableBuffet(orders)?.children ?? 0,
                      ) || '0',
                    )
                    .replace(
                      '{to}',
                      formatBuffetReceiptQtyLabel(
                        buffetDraft?.adults ?? 0,
                        buffetDraft?.children ?? 0,
                      ) || '0',
                    )
            }
            confirmLabel={
              headcountConfirmMode === 'clear'
                ? t.buffetClearHeadcountConfirm
                : t.buffetReduceHeadcountConfirm
            }
            cancelLabel={t.buffetClearHeadcountKeep}
            variant="danger"
            confirming={buffetSubmitting}
            onConfirm={async () => {
              const outcome = await submitBuffetOpen();
              setHeadcountConfirmMode(null);
              if (outcome.kind !== 'success') resetDraftToAligned();
            }}
          />
          {isDemo ? (
            <ConfirmModal
              open={demoCloseConfirmTableId != null}
              onClose={() => {
                if (detailSessionBusyKind === 'demo_close') return;
                setDemoCloseConfirmTableId(null);
              }}
              title={demoCloseConfirmCopy.title}
              message={demoCloseConfirmCopy.message}
              confirmLabel={t.closeTableConfirmButton}
              cancelLabel={t.closeTableCancel}
              variant="danger"
              confirming={detailSessionBusyKind === 'demo_close'}
              onConfirm={async () => {
                if (!demoCloseConfirmTableId) return;
                const closeTableId = demoCloseConfirmTableId;
                setDemoCloseConfirmTableId(null);
                await closeDemoTable(closeTableId);
              }}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}

export function WaiterTableDetail(props: Props) {
  return <WaiterTableDetailInner {...props} />;
}
