'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import type { Order } from '@/types';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { WaiterBoardOpenTableSheet } from '@/components/waiter/WaiterBoardOpenTableSheet';
import { WaiterBoardTableCard } from '@/components/waiter/WaiterBoardTableCard';
import { WaiterBoardPartyListPage } from '@/components/waiter/WaiterBoardPartyListPage';
import { WaiterBoardPartySections, type WaiterBoardPartySectionHandle } from '@/components/waiter/WaiterBoardPartySections';
import { useWaiterBoardOptional } from '@/components/dashboard/WaiterBoardProvider';
import { StaffSurfaceLoadNotice } from '@/components/dashboard/StaffSurfaceLoadNotice';
import { useWaiterOrders } from '@/components/waiter/useWaiterOrders';
import { useWaiterOpenableBuffetIds } from '@/components/waiter/useWaiterOpenableBuffetIds';
import { WAITER_TEXT } from '@/components/waiter/waiter-messages';
import { Input } from '@/components/ui/Input';
import { showToast } from '@/components/ui/Toast';
import { getMessages } from '@/lib/i18n/messages';
import { resolveWaiterBoardCardAction } from '@/lib/waiter-board-card-action';
import type { FloorBoardCapabilities } from '@/lib/floor-board-capabilities';
import {
  capabilitiesFromKeys,
  fromCapabilitiesPayload,
  type CapabilitiesPayload,
} from '@/lib/permissions/can';
import { floorBoardCapabilitiesFromCaps } from '@/lib/permissions/resolve';
import { buffetHeadcountTokens } from '@/lib/buffet-order';
import {
  buildWaiterBoardStateContext,
  classifyWaiterTableBoardState,
  computeWaiterBoardStats,
  demoSessionMetaFromOrders,
  filterWaiterBoardTableIds,
  filterWaiterBoardTableIdsBySearch,
  isWaiterTableInCheckout,
  sumWaiterBoardDiningHeadcount,
  tableMatchesWaiterBoardSearch,
  type WaiterBoardFilter,
  type WaiterTableSessionMeta,
} from '@/lib/waiter-board-session';
import {
  buildTakeawayTableIdSet,
  buildWaiterBoardSections,
  type RestaurantTableGroup,
  type RestaurantTableGroupMember,
} from '@/lib/restaurant-table-groups';
import { isRestaurantFeatureEnabled } from '@/lib/restaurant-features';
import {
  membersForParty,
  tablePartyMemberTableIds,
  type TablePartyGroup,
  type TablePartyGroupMember,
} from '@/lib/table-party-groups';
import { buildVisibleWaiterBoardPartyLanes } from '@/lib/waiter-board-party-lanes';
import {
  formatWaiterBoardLaneCountLabel,
  waiterBoardLaneHeadcountLabel,
} from '@/lib/waiter-board-lane-meta';
import {
  sortWaiterBoardTableSummaries,
  type WaiterBoardTableSummary,
  waiterBoardSummariesByTableId,
} from '@/lib/waiter-board-snapshot';
import { tableIdsEqual, type RestaurantTableRow } from '@/lib/restaurant-tables';
import type { WaiterBoardOpenTableDefaults } from '@/lib/staff-board';
import type { WaiterTablePageModel } from '@/lib/waiter-table-detail-types';
import { waiterTableHref } from '@/lib/staff-routes';
import { dashboardCheckoutTableHref } from '@/lib/checkout-queue-focus';
import { formatCheckoutPinnedSectionTitle } from '@/lib/waiter-board-permissions';
import {
  floorLaneKey,
  isMissingPartyLaneKey,
  loadWaiterBoardViewPreference,
  parseWaiterBoardLaneKey,
  partyLaneKey,
  resolveWaiterBoardSelectedLaneKey,
  saveWaiterBoardViewPreference,
  type WaiterBoardLaneKey,
} from '@/lib/waiter-board-view-preference';
import {
  WAITER_BOARD_CHECKOUT_PINNED_GRID_CLASS,
  WAITER_BOARD_TABLES_GRID_CLASS,
} from '@/lib/waiter-board-card-layout';
import {
  WAITER_BOARD_KPI_COUNT_CLASS,
  WAITER_BOARD_KPI_GRID_CLASS,
  WAITER_BOARD_KPI_LABEL_CLASS,
  WAITER_BOARD_KPI_RULE_ACTIVE_CLASS,
  WAITER_BOARD_KPI_RULE_CLASS,
  WAITER_BOARD_KPI_SURFACE_CLASS,
  WAITER_BOARD_LANE_CHROME,
  WAITER_BOARD_LANE_FLOOR_TABLIST_CLASS,
  WAITER_BOARD_LANE_STICKY_SCROLL_CLEARANCE,
  WAITER_BOARD_LANE_STICKY_SHELL,
  WAITER_BOARD_LANE_TABLIST_CLASS,
  waiterBoardType,
} from '@/lib/waiter-board-card-theme';
import { waiterUi } from '@/components/waiter/waiter-ui';
import type { FloorBoardRestaurant } from '@/lib/floor-board-restaurant';
import { STAFF_SHELL_CONTENT_CLASS } from '@/lib/staff-shell-layout';

interface Props {
  restaurant: FloorBoardRestaurant;
  /** SSR successfully loaded board — skip mount entry reconcile. */
  hasAuthoritativeSeed?: boolean;
  tables?: RestaurantTableRow[];
  /** Production SSR seed — board read model only. */
  initialTableSummaries?: WaiterBoardTableSummary[];
  /** Demo only — builds board summaries client-side. */
  initialOrders?: Order[];
  initialCheckoutRequestedTableIds?: string[];
  initialSessionMetaByTableId?: Record<string, WaiterTableSessionMeta>;
  initialCheckoutRequestedAtByTableId?: Record<string, string>;
  initialGroups?: RestaurantTableGroup[];
  initialMembers?: RestaurantTableGroupMember[];
  initialParties?: TablePartyGroup[];
  initialPartyMembers?: TablePartyGroupMember[];
  isDemo?: boolean;
  embeddedInDashboard?: boolean;
  /** Required for production board card permissions when embedded. */
  floorCapabilities?: FloorBoardCapabilities;
  /** RSC-safe staff capabilities (optional on demo board). */
  capabilities?: CapabilitiesPayload;
  initialOpenTableDefaults?: WaiterBoardOpenTableDefaults | null;
}

const BOARD_KPI_ITEMS: {
  filter: WaiterBoardFilter;
  countKey: keyof ReturnType<typeof computeWaiterBoardStats>;
  labelKey: 'filterAll' | 'filterCheckout' | 'filterDining' | 'filterIdle';
}[] = [
  { filter: 'all', countKey: 'total', labelKey: 'filterAll' },
  { filter: 'checkout', countKey: 'checkoutPending', labelKey: 'filterCheckout' },
  { filter: 'dining', countKey: 'open', labelKey: 'filterDining' },
  { filter: 'idle', countKey: 'idle', labelKey: 'filterIdle' },
];

function BoardKpiCard({
  active,
  count,
  label,
  filter,
  onClick,
  headcountWings = null,
}: {
  active: boolean;
  count: number;
  label: string;
  filter: WaiterBoardFilter;
  onClick: () => void;
  /** Dining KPI only — A/C from {@link buffetHeadcountTokens}; empty side is zero-width (gap still applies). */
  headcountWings?: { adult: string | null; child: string | null } | null;
}) {
  const countTone =
    active && filter === 'all'
      ? 'text-brand-text'
      : WAITER_BOARD_KPI_COUNT_CLASS[filter];
  const countFace = `${waiterBoardType.kpiCount} ${countTone}`;
  const ariaLabel =
    headcountWings != null
      ? [label, headcountWings.adult, String(count), headcountWings.child]
          .filter(Boolean)
          .join(' ')
      : undefined;

  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={ariaLabel}
      onClick={onClick}
      className={`mesa-stat min-w-0 w-full text-center ${WAITER_BOARD_KPI_SURFACE_CLASS[filter]}`}
      data-active={active ? 'true' : 'false'}
    >
      <div
        className={`${waiterBoardType.kpiLabel} ${
          active ? 'text-brand-ink' : WAITER_BOARD_KPI_LABEL_CLASS[filter]
        }`}
      >
        {label}
      </div>
      {headcountWings != null ? (
        <div className={waiterBoardType.kpiCountRowWithWings}>
          <span className={waiterBoardType.kpiHeadcountWing} aria-hidden={!headcountWings.adult}>
            {headcountWings.adult ?? ''}
          </span>
          <span className={countFace}>{count}</span>
          <span className={waiterBoardType.kpiHeadcountWing} aria-hidden={!headcountWings.child}>
            {headcountWings.child ?? ''}
          </span>
        </div>
      ) : (
        <div className={`${countFace} mt-2`}>{count}</div>
      )}
      <div
        className={`mesa-stat__rule mt-2.5 ${
          active ? WAITER_BOARD_KPI_RULE_ACTIVE_CLASS : WAITER_BOARD_KPI_RULE_CLASS[filter]
        }`}
        aria-hidden
      />
    </button>
  );
}

function BoardLaneTab({
  active,
  label,
  countLabel,
  onClick,
}: {
  active: boolean;
  label: string;
  countLabel: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`${WAITER_BOARD_LANE_CHROME.base} ${
        active ? WAITER_BOARD_LANE_CHROME.active : WAITER_BOARD_LANE_CHROME.idle
      }`}
    >
      <span className={waiterBoardType.laneLabel}>{label}</span>
      <span className={waiterBoardType.laneMeta}>{countLabel}</span>
    </button>
  );
}

function WaiterBoardInner({
  restaurant,
  hasAuthoritativeSeed = false,
  tables: tablesProp = [],
  initialTableSummaries = [],
  initialOrders = [],
  initialCheckoutRequestedTableIds = [],
  initialSessionMetaByTableId = {},
  initialCheckoutRequestedAtByTableId = {},
  initialGroups = [],
  initialMembers = [],
  initialParties = [],
  initialPartyMembers = [],
  isDemo = false,
  embeddedInDashboard = false,
  floorCapabilities,
  capabilities: capabilitiesPayload,
  initialOpenTableDefaults = null,
}: Props) {
  const { lang } = useLanguage();
  const t = WAITER_TEXT[lang];
  const tableGroupsI18n = getMessages(lang).tableGroups;
  const capabilities = capabilitiesPayload
    ? fromCapabilitiesPayload(capabilitiesPayload)
    : null;
  const floorCaps =
    floorCapabilities ??
    floorBoardCapabilitiesFromCaps(capabilities ?? capabilitiesFromKeys([]));
  const dashboardBoard = useWaiterBoardOptional();
  const standaloneBoard = useWaiterOrders(
    restaurant,
    initialTableSummaries,
    initialCheckoutRequestedTableIds,
    tablesProp,
    !isDemo && !embeddedInDashboard,
    initialSessionMetaByTableId,
    initialCheckoutRequestedAtByTableId,
    initialGroups,
    initialMembers,
    isDemo ? initialOrders : [],
    hasAuthoritativeSeed,
    initialOpenTableDefaults,
    initialParties,
    initialPartyMembers,
  );

  if (embeddedInDashboard && !dashboardBoard) {
    throw new Error('WaiterDisplay embedded mode requires WaiterBoardProvider');
  }

  const {
    tableSummaries,
    checkoutRequestedTableIds,
    sessionMetaByTableId,
    checkoutRequestedAtByTableId,
    tables,
    groups,
    members,
    parties,
    partyMembers,
    openTableDefaults,
    upcomingReservationByTableId,
    supportsBuffetOpenTable,
    boardSurface,
    refresh,
    applyPartyState,
    applySessionRelocationPatch,
    applyBoardFromPublished,
    applyOpenTableToBoard,
    refreshBoardAfterStaffMutation,
  } = embeddedInDashboard
    ? dashboardBoard!
    : {
        ...standaloneBoard,
        applyOpenTableToBoard: undefined,
        refreshBoardAfterStaffMutation: undefined,
      };

  const effectiveSessionMetaByTableId = useMemo(
    () => (isDemo ? demoSessionMetaFromOrders(initialOrders) : sessionMetaByTableId),
    [isDemo, initialOrders, sessionMetaByTableId],
  );
  // Stable SSR/hydration seed — real clock starts after mount (avoids duration text mismatch).
  const [nowMs, setNowMs] = useState(0);
  const [boardFilter, setBoardFilter] = useState<WaiterBoardFilter>('all');
  const [tableSearch, setTableSearch] = useState('');
  const [selectedLaneKey, setSelectedLaneKey] = useState<WaiterBoardLaneKey | null>(null);
  /** Local list surface — not persisted in lane prefs (floor | party only). */
  const [partyListOpen, setPartyListOpen] = useState(false);
  const [viewPrefsHydrated, setViewPrefsHydrated] = useState(false);
  const [partyBusy, setPartyBusy] = useState(false);
  const partyActionsRef = useRef<WaiterBoardPartySectionHandle>(null);
  const [openTableTarget, setOpenTableTarget] = useState<{
    tableId: string;
    displayName: string;
  } | null>(null);

  /** Prefetch「当前可开套餐」so the open sheet often paints complete on first frame. */
  const boardOpenable = useWaiterOpenableBuffetIds(
    restaurant.id,
    restaurant.slug,
    !isDemo && supportsBuffetOpenTable,
    null,
  );

  /** Open-table sheet left the board surface — drop ephemeral find-table query (pref save effect syncs). */
  const handleOpenTableSuccess = useCallback(
    (model: WaiterTablePageModel) => {
      setTableSearch('');
      if (applyOpenTableToBoard) {
        applyOpenTableToBoard(model);
        return;
      }
      applyBoardFromPublished();
    },
    [applyBoardFromPublished, applyOpenTableToBoard],
  );

  const handleOpenTableStaleBoard = useCallback(() => {
    setTableSearch('');
    void refresh();
  }, [refresh]);

  useEffect(() => {
    setViewPrefsHydrated(false);
    const pref = loadWaiterBoardViewPreference(restaurant.id);
    setBoardFilter(pref.filter);
    setTableSearch(pref.search);
    setSelectedLaneKey(pref.laneKey);
    setViewPrefsHydrated(true);
  }, [restaurant.id]);

  useEffect(() => {
    if (!viewPrefsHydrated) return;
    saveWaiterBoardViewPreference(restaurant.id, {
      laneKey: selectedLaneKey,
      filter: boardFilter,
      search: tableSearch,
    });
  }, [restaurant.id, selectedLaneKey, boardFilter, tableSearch, viewPrefsHydrated]);

  useEffect(() => {
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const prevCheckoutIdsRef = useRef<string[] | null>(null);
  useEffect(() => {
    const prev = prevCheckoutIdsRef.current;
    prevCheckoutIdsRef.current = checkoutRequestedTableIds;
    if (prev === null) return;

    const newlyPending = checkoutRequestedTableIds.filter(
      (id) => !prev.some((p) => tableIdsEqual(p, id)),
    );
    for (const id of newlyPending) {
      const label = tables.find((row) => tableIdsEqual(row.id, id))?.display_name ?? id;
      showToast(t.checkoutToast.replace('{table}', label), 'info');
    }
  }, [checkoutRequestedTableIds, tables, t.checkoutToast]);

  const summaryByTableId = useMemo(
    () => waiterBoardSummariesByTableId(tableSummaries),
    [tableSummaries],
  );

  const boardStateContext = useMemo(
    () =>
      buildWaiterBoardStateContext(
        effectiveSessionMetaByTableId,
        checkoutRequestedTableIds,
        tableSummaries,
      ),
    [effectiveSessionMetaByTableId, checkoutRequestedTableIds, tableSummaries],
  );

  const partyMemberIds = useMemo(
    () => tablePartyMemberTableIds(partyMembers),
    [partyMembers],
  );

  const checkoutPinnedCards = useMemo(() => {
    const pendingTables = tables.filter(
      (table) =>
        !partyMemberIds.has(table.id.toLowerCase()) &&
        isWaiterTableInCheckout(table.id, effectiveSessionMetaByTableId, checkoutRequestedTableIds),
    );
    const cards = pendingTables
      .map((table) => summaryByTableId.get(table.id))
      .filter((card): card is WaiterBoardTableSummary => !!card);
    return sortWaiterBoardTableSummaries(
      cards,
      tables,
      checkoutRequestedTableIds,
      effectiveSessionMetaByTableId,
    );
  }, [
    tables,
    summaryByTableId,
    checkoutRequestedTableIds,
    effectiveSessionMetaByTableId,
    partyMemberIds,
  ]);

  const checkoutInPartyCount = useMemo(
    () =>
      tables.filter(
        (table) =>
          partyMemberIds.has(table.id.toLowerCase()) &&
          isWaiterTableInCheckout(
            table.id,
            effectiveSessionMetaByTableId,
            checkoutRequestedTableIds,
          ),
      ).length,
    [
      tables,
      partyMemberIds,
      effectiveSessionMetaByTableId,
      checkoutRequestedTableIds,
    ],
  );

  const checkoutPinnedTableIds = useMemo(
    () => new Set(checkoutPinnedCards.map((card) => card.tableId)),
    [checkoutPinnedCards],
  );

  const takeawayOrderingEnabled = isRestaurantFeatureEnabled(
    restaurant.feature_flags,
    'takeaway_ordering',
  );
  const takeawayTableIds = useMemo(
    () => buildTakeawayTableIdSet(takeawayOrderingEnabled, groups, members),
    [groups, members, takeawayOrderingEnabled],
  );

  const boardSections = useMemo(
    () =>
      buildWaiterBoardSections(groups, members, tables, tableGroupsI18n.ungrouped, {
        pinTakeawayBeforeParty: takeawayOrderingEnabled,
      }),
    [groups, members, tables, tableGroupsI18n.ungrouped, takeawayOrderingEnabled],
  );

  const displayNameByTableId = useMemo(
    () => new Map(tables.map((table) => [table.id, table.display_name])),
    [tables],
  );

  const tableSearchTrimmed = tableSearch.trim();

  const boardStats = useMemo(
    () => computeWaiterBoardStats(tables.map((table) => table.id), boardStateContext),
    [tables, boardStateContext],
  );

  const headcountByTableId = useMemo(
    () =>
      new Map(tableSummaries.map((card) => [card.tableId, card.buffetHeadcount] as const)),
    [tableSummaries],
  );

  const diningKpiHeadcountWings = useMemo(() => {
    if (!floorCaps.canViewDiningHeadcount) return null;
    const sum = sumWaiterBoardDiningHeadcount(
      tables.map((table) => table.id),
      boardStateContext,
      headcountByTableId,
    );
    return buffetHeadcountTokens(sum.adults, sum.children);
  }, [floorCaps.canViewDiningHeadcount, tables, boardStateContext, headcountByTableId]);

  const showLaneHeadcount = floorCaps.canViewDiningHeadcount;

  const laneCountLabelForTables = useCallback(
    (tableIds: readonly string[], tableCount: number) =>
      formatWaiterBoardLaneCountLabel(
        t.sectionTableCount.replace('{n}', String(tableCount)),
        waiterBoardLaneHeadcountLabel(
          tableIds,
          boardStateContext,
          headcountByTableId,
          showLaneHeadcount,
        ),
      ),
    [t.sectionTableCount, boardStateContext, headcountByTableId, showLaneHeadcount],
  );

  const renderTableCard = (card: WaiterBoardTableSummary, pinned = false) => {
    const boardState = classifyWaiterTableBoardState(card.tableId, boardStateContext);
    const detailHref = waiterTableHref(restaurant.slug, card.tableId, {
      isDemo,
      embeddedInDashboard,
    });
    const checkoutHref = dashboardCheckoutTableHref(restaurant.slug, card.tableId);
    const action = resolveWaiterBoardCardAction({
      boardState,
      canOpenCheckoutPendingTables: floorCaps.canOpenCheckoutPendingTables,
      supportsBuffetOpenTable,
      canOpenTableSession: floorCaps.canOpenTableSession,
      detailHref,
      checkoutHref,
    });

    return (
      <WaiterBoardTableCard
        key={pinned ? `pinned-${card.tableId}` : card.tableId}
        card={card}
        boardState={boardState}
        action={action}
        session={effectiveSessionMetaByTableId[card.tableId]}
        checkoutRequestedAt={checkoutRequestedAtByTableId[card.tableId] ?? null}
        nowMs={nowMs}
        lang={lang}
        showAmounts={floorCaps.canViewTableDetailAmounts}
        pinned={pinned}
        upcomingReservation={upcomingReservationByTableId?.[card.tableId] ?? null}
        onOpenTable={() =>
          setOpenTableTarget({ tableId: card.tableId, displayName: card.displayName })
        }
        onDisabledClick={() => showToast(t.buffetNotConfigured, 'info')}
      />
    );
  };

  const renderSectionCards = (tableIds: string[]) => {
    const visibleIds = visibleBoardTableIds(tableIds);
    const cards = visibleIds
      .map((id) => summaryByTableId.get(id))
      .filter((card): card is WaiterBoardTableSummary => !!card);
    const sorted = sortWaiterBoardTableSummaries(
      cards,
      tables,
      checkoutRequestedTableIds,
      effectiveSessionMetaByTableId,
    );
    return sorted.map((card) => renderTableCard(card));
  };

  const visibleCheckoutPinnedCards = useMemo(() => {
    if (!tableSearchTrimmed) return checkoutPinnedCards;
    return checkoutPinnedCards.filter((card) =>
      tableMatchesWaiterBoardSearch(card.displayName, tableSearchTrimmed),
    );
  }, [checkoutPinnedCards, tableSearchTrimmed]);

  const checkoutPinnedCardsVisible = boardFilter === 'all' && visibleCheckoutPinnedCards.length > 0;

  const visibleBoardTableIds = useCallback(
    (tableIds: readonly string[]) => {
      const withoutParty = tableIds.filter((id) => !partyMemberIds.has(id.toLowerCase()));
      const byStatus = filterWaiterBoardTableIds(
        withoutParty,
        boardFilter === 'all' ? 'all' : boardFilter,
        boardStateContext,
      );
      const withoutPinned =
        boardFilter === 'all'
          ? byStatus.filter((id) => !checkoutPinnedTableIds.has(id))
          : byStatus;
      return filterWaiterBoardTableIdsBySearch(
        withoutPinned,
        displayNameByTableId,
        tableSearchTrimmed,
      );
    },
    [
      boardFilter,
      boardStateContext,
      checkoutPinnedTableIds,
      displayNameByTableId,
      partyMemberIds,
      tableSearchTrimmed,
    ],
  );

  const visibleFloorSections = useMemo(() => {
    return boardSections
      .map((section) => ({
        section,
        visibleIds: visibleBoardTableIds(section.tableIds),
      }))
      .filter((row) => row.visibleIds.length > 0);
  }, [boardSections, visibleBoardTableIds]);

  const visiblePartyLanes = useMemo(
    () =>
      buildVisibleWaiterBoardPartyLanes({
        parties,
        partyMembers,
        tables,
        summaryByTableId,
        boardFilter,
        boardStateContext,
        checkoutRequestedTableIds,
        sessionMetaByTableId: effectiveSessionMetaByTableId,
        tableSearchTrimmed,
        tableMatchesSearch: tableMatchesWaiterBoardSearch,
      }),
    [
      parties,
      partyMembers,
      tables,
      summaryByTableId,
      boardFilter,
      boardStateContext,
      checkoutRequestedTableIds,
      effectiveSessionMetaByTableId,
      tableSearchTrimmed,
    ],
  );

  const floorLaneKeys = useMemo(
    () => visibleFloorSections.map((row) => floorLaneKey(row.section.id)),
    [visibleFloorSections],
  );
  const partyLaneKeys = useMemo(
    () => visiblePartyLanes.map((row) => partyLaneKey(row.party.id)),
    [visiblePartyLanes],
  );

  const resolvedLaneKey = useMemo(
    () => resolveWaiterBoardSelectedLaneKey(selectedLaneKey, floorLaneKeys, partyLaneKeys),
    [selectedLaneKey, floorLaneKeys, partyLaneKeys],
  );

  /** Dissolved / filtered-out party: show list immediately (same landing as ‹ 同行组). */
  const selectedPartyLaneMissing = isMissingPartyLaneKey(selectedLaneKey, partyLaneKeys);
  const partyListSurfaceOpen = partyListOpen || selectedPartyLaneMissing;

  const selectedFloorSection = useMemo(() => {
    const parsed = resolvedLaneKey ? parseWaiterBoardLaneKey(resolvedLaneKey) : null;
    if (!parsed || parsed.kind !== 'floor') return null;
    return visibleFloorSections.find((row) => row.section.id === parsed.id) ?? null;
  }, [resolvedLaneKey, visibleFloorSections]);

  const selectedPartyId = useMemo(() => {
    if (selectedPartyLaneMissing) return null;
    const parsed = resolvedLaneKey ? parseWaiterBoardLaneKey(resolvedLaneKey) : null;
    return parsed?.kind === 'party' ? parsed.id : null;
  }, [resolvedLaneKey, selectedPartyLaneMissing]);

  const selectFloorLane = useCallback((key: WaiterBoardLaneKey) => {
    setPartyListOpen(false);
    setSelectedLaneKey(key);
  }, []);

  const openPartyList = useCallback(() => {
    setPartyListOpen(true);
    setSelectedLaneKey((prev) => {
      const parsed = prev ? parseWaiterBoardLaneKey(prev) : null;
      if (parsed?.kind === 'party') {
        return floorLaneKeys[0] ?? null;
      }
      return prev;
    });
  }, [floorLaneKeys]);

  const selectPartyFromList = useCallback((partyId: string) => {
    setPartyListOpen(false);
    setSelectedLaneKey(partyLaneKey(partyId));
  }, []);

  const backToPartyList = useCallback(() => {
    setPartyListOpen(true);
    setSelectedLaneKey(floorLaneKeys[0] ?? null);
  }, [floorLaneKeys]);

  useEffect(() => {
    if (!viewPrefsHydrated) return;
    if (selectedPartyLaneMissing) {
      setPartyListOpen(true);
      setSelectedLaneKey(floorLaneKeys[0] ?? null);
      return;
    }
    if (resolvedLaneKey !== selectedLaneKey) {
      setSelectedLaneKey(resolvedLaneKey);
    }
  }, [
    viewPrefsHydrated,
    selectedPartyLaneMissing,
    floorLaneKeys,
    resolvedLaneKey,
    selectedLaneKey,
  ]);

  const handlePartyCreated = useCallback((partyId: string) => {
    setPartyListOpen(false);
    setSelectedLaneKey(partyLaneKey(partyId));
  }, []);

  const partyAggregateTableIds = useMemo(() => {
    const ids: string[] = [];
    for (const lane of visiblePartyLanes) {
      for (const member of membersForParty(partyMembers, lane.party.id)) {
        ids.push(member.table_id);
      }
    }
    return ids;
  }, [visiblePartyLanes, partyMembers]);

  const partyAggregateTableCount = useMemo(
    () => visiblePartyLanes.reduce((sum, lane) => sum + lane.memberCount, 0),
    [visiblePartyLanes],
  );

  const partyLaneCountLabel = laneCountLabelForTables(
    partyAggregateTableIds,
    partyAggregateTableCount,
  );

  const countLabelForPartyLane = useCallback(
    (lane: (typeof visiblePartyLanes)[number]) => {
      const memberIds = membersForParty(partyMembers, lane.party.id).map((m) => m.table_id);
      return laneCountLabelForTables(memberIds, lane.memberCount);
    },
    [partyMembers, laneCountLabelForTables],
  );

  const showCreatePartyControl = boardFilter === 'all' && !tableSearchTrimmed;
  const showPartyMenuControl =
    showCreatePartyControl || visiblePartyLanes.length > 0;
  const showLaneChrome =
    visibleFloorSections.length > 0 || showPartyMenuControl;
  const partyLaneActive = partyListSurfaceOpen || selectedPartyId != null;
  const showPartyList = partyListSurfaceOpen && selectedPartyId == null;
  const showFloorCards =
    !partyListSurfaceOpen && selectedPartyId == null && selectedFloorSection != null;
  const showCheckoutPinned =
    checkoutPinnedCardsVisible && !partyListSurfaceOpen && selectedPartyId == null;

  const hasVisibleBoardContent = useMemo(() => {
    if (showCheckoutPinned) return true;
    if (visiblePartyLanes.length > 0) return true;
    return visibleFloorSections.length > 0;
  }, [showCheckoutPinned, visiblePartyLanes.length, visibleFloorSections.length]);

  const openTableSheetTable = useMemo(() => {
    if (!openTableTarget) return null;
    return tables.find((row) => tableIdsEqual(row.id, openTableTarget.tableId)) ?? null;
  }, [openTableTarget, tables]);

  if (!isDemo && boardSurface.phase !== 'ready') {
    return (
      <div className={isDemo ? 'min-h-screen bg-brand-bg p-4' : ''}>
        {!embeddedInDashboard ? (
          <h1 className={`${waiterBoardType.pageTitle} mb-6`}>{t.boardTitle}</h1>
        ) : null}
        {boardSurface.phase === 'failed' ? (
          <StaffSurfaceLoadNotice
            reason={boardSurface.reason}
            variant="card"
            onRetry={() => {
              void refresh('full');
            }}
          />
        ) : (
          <>
            <div
              className={`${waiterUi.cardSurface} p-6 animate-pulse`}
              aria-busy="true"
              aria-label={t.boardLoading}
            >
              <div className="h-5 w-48 rounded bg-brand-border/60 mb-4" />
              <div className="h-24 rounded bg-brand-border/40" />
            </div>
            <p className="text-sm text-brand-text-muted mt-3">{t.boardLoading}</p>
          </>
        )}
      </div>
    );
  }

  return (
    <div
      className={[
        isDemo ? `min-h-screen bg-brand-bg py-4 ${STAFF_SHELL_CONTENT_CLASS}` : '',
        showLaneChrome ? WAITER_BOARD_LANE_STICKY_SCROLL_CLEARANCE : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {!isDemo && boardSurface.phase === 'ready' && boardSurface.staleReason ? (
        <StaffSurfaceLoadNotice
          reason={boardSurface.staleReason}
          variant="banner"
          className="mb-3"
          onRetry={() => {
            void refresh('full');
          }}
        />
      ) : null}
      {isDemo && (
        <div className="mb-4 rounded-xl border border-brand-ink/35 bg-brand-ink/10 px-4 py-3">
          <p className="text-[13px] text-brand-text">{t.step}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Link
              href="/demo/menu"
              className="text-[13px] rounded-lg border border-brand-border px-3 py-1.5 text-brand-text-muted hover:text-brand-text hover:border-brand-gold/40 transition-colors"
            >
              {t.openCustomer}
            </Link>
            <Link
              href="/demo/kitchen"
              className="text-[13px] rounded-lg border border-brand-border px-3 py-1.5 text-brand-text-muted hover:text-brand-text hover:border-brand-gold/40 transition-colors"
            >
              {t.openKitchen}
            </Link>
            <Link
              href="/demo"
              className="text-[13px] rounded-lg border border-brand-border px-3 py-1.5 text-brand-text-muted hover:text-brand-text hover:border-brand-gold/40 transition-colors"
            >
              {t.backHub}
            </Link>
          </div>
        </div>
      )}
      <div className="mb-6">
        {!embeddedInDashboard ? (
          <h1 className={waiterBoardType.pageTitle}>{t.boardTitle}</h1>
        ) : null}

        <div className={WAITER_BOARD_KPI_GRID_CLASS} role="group" aria-label={t.boardTitle}>
          {BOARD_KPI_ITEMS.map((item) => (
            <BoardKpiCard
              key={item.filter}
              active={boardFilter === item.filter}
              count={boardStats[item.countKey]}
              label={t[item.labelKey]}
              filter={item.filter}
              headcountWings={item.filter === 'dining' ? diningKpiHeadcountWings : null}
              onClick={() => {
                setBoardFilter(item.filter);
                void refresh();
              }}
            />
          ))}
        </div>

        <div className="mt-5">
          <Input
            type="text"
            role="searchbox"
            value={tableSearch}
            onChange={(e) => setTableSearch(e.target.value)}
            placeholder={t.searchTablesPlaceholder}
            aria-label={t.searchTables}
            clearable
            clearLabel={t.clearSearch}
            className="mesa-board-search px-3 py-2 focus:ring-brand-ink/20"
          />
        </div>
      </div>

      {tableSearchTrimmed && !hasVisibleBoardContent ? (
        <p className="text-sm text-brand-text-muted mb-6">{t.searchTablesEmpty}</p>
      ) : null}

      {showCheckoutPinned ? (
        <section
          className="mb-6 rounded-2xl border-2 border-amber-500/40 bg-amber-500/8 p-4 shadow-sm shadow-amber-900/5"
          aria-label={formatCheckoutPinnedSectionTitle(
            visibleCheckoutPinnedCards.length,
            t.checkoutPinnedTitleWithCount,
          )}
        >
          <div className="mb-3">
            <h2 className="text-sm font-semibold text-amber-950">
              {formatCheckoutPinnedSectionTitle(
                visibleCheckoutPinnedCards.length,
                t.checkoutPinnedTitleWithCount,
              )}
            </h2>
            {checkoutInPartyCount > 0 ? (
              <p className="mt-1 text-xs text-amber-900/80">
                {t.checkoutPinnedAlsoInPartyHint.replace(
                  '{n}',
                  String(checkoutInPartyCount),
                )}
              </p>
            ) : null}
          </div>
          <div className={WAITER_BOARD_CHECKOUT_PINNED_GRID_CLASS}>
            {visibleCheckoutPinnedCards.map((card) => renderTableCard(card, true))}
          </div>
        </section>
      ) : checkoutInPartyCount > 0 && boardFilter === 'all' && !tableSearchTrimmed ? (
        <p className="mb-4 text-xs text-amber-900/80">
          {t.checkoutPinnedAlsoInPartyHint.replace('{n}', String(checkoutInPartyCount))}
        </p>
      ) : null}

      {showLaneChrome ? (
        <div className={WAITER_BOARD_LANE_STICKY_SHELL}>
          <div className={WAITER_BOARD_LANE_TABLIST_CLASS}>
            {visibleFloorSections.length > 0 ? (
              <div
                className={WAITER_BOARD_LANE_FLOOR_TABLIST_CLASS}
                role="tablist"
                aria-label={t.boardTitle}
              >
                {visibleFloorSections.map(({ section, visibleIds }) => {
                  const key = floorLaneKey(section.id);
                  return (
                    <BoardLaneTab
                      key={key}
                      active={!partyLaneActive && resolvedLaneKey === key}
                      label={section.title}
                      countLabel={laneCountLabelForTables(visibleIds, visibleIds.length)}
                      onClick={() => selectFloorLane(key)}
                    />
                  );
                })}
              </div>
            ) : null}
            {showPartyMenuControl ? (
              <BoardLaneTab
                active={partyLaneActive}
                label={t.partyMenu}
                countLabel={partyLaneCountLabel}
                onClick={openPartyList}
              />
            ) : null}
          </div>
        </div>
      ) : null}

      {showPartyList ? (
        <WaiterBoardPartyListPage
          parties={visiblePartyLanes}
          title={t.partyMenu}
          createLabel={t.partyMenuCreate}
          emptyLabel={t.partyListEmpty}
          canCreate={showCreatePartyControl}
          createDisabled={isDemo}
          busy={partyBusy}
          countLabelForLane={countLabelForPartyLane}
          onCreate={() => void partyActionsRef.current?.createParty()}
          onSelectParty={selectPartyFromList}
        />
      ) : null}

      <WaiterBoardPartySections
        ref={partyActionsRef}
        restaurantSlug={restaurant.slug}
        isDemo={isDemo}
        t={t}
        parties={parties}
        partyMembers={partyMembers}
        tables={tables}
        summaryByTableId={summaryByTableId}
        boardFilter={boardFilter}
        boardStateContext={boardStateContext}
        checkoutRequestedTableIds={checkoutRequestedTableIds}
        sessionMetaByTableId={effectiveSessionMetaByTableId}
        tableSearchTrimmed={tableSearchTrimmed}
        tableMatchesSearch={tableMatchesWaiterBoardSearch}
        selectedPartyId={selectedPartyId}
        onBackToList={backToPartyList}
        showHeadcount={showLaneHeadcount}
        headcountByTableId={headcountByTableId}
        onPartyCreated={handlePartyCreated}
        onBusyChange={setPartyBusy}
        onPartyStateChange={applyPartyState}
        onSessionRelocationPatch={applySessionRelocationPatch}
        onRefreshBoard={async (tableIds) => {
          if (refreshBoardAfterStaffMutation) {
            await refreshBoardAfterStaffMutation(tableIds);
            return;
          }
          await refresh();
        }}
        renderTableCard={renderTableCard}
      />

      {showFloorCards && selectedFloorSection ? (
        <section aria-label={selectedFloorSection.section.title}>
          <div className={WAITER_BOARD_TABLES_GRID_CLASS}>
            {renderSectionCards(selectedFloorSection.section.tableIds)}
          </div>
        </section>
      ) : null}

      <WaiterBoardOpenTableSheet
        open={openTableTarget != null}
        onClose={() => setOpenTableTarget(null)}
        onOpenTableSuccess={handleOpenTableSuccess}
        onStaleBoard={handleOpenTableStaleBoard}
        restaurant={restaurant}
        tableId={openTableTarget?.tableId ?? ''}
        displayName={openTableTarget?.displayName ?? ''}
        table={openTableSheetTable}
        openTableDefaults={openTableDefaults}
        lang={lang}
        isTakeawayTable={
          openTableTarget != null && takeawayTableIds.has(openTableTarget.tableId)
        }
        boardOpenable={boardOpenable}
      />
    </div>
  );
}

export function WaiterDisplay(props: Props) {
  return <WaiterBoardInner {...props} />;
}
