'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import type { Order } from '@/types';
import { dashboardSignOutAndRedirect } from '@/lib/auth/sign-out-client';
import { fetchWaiterBoardClient } from '@/lib/staff-board-client';
import { classifyStaffBoardFetchFailure } from '@/lib/staff-board-fetch-failure';
import type { WaiterTableReservationHint } from '@/lib/reservations/reservation-table-assignment';
import type { WaiterBoardData } from '@/lib/staff-board';
import {
  applyWaiterBoardLivePatch,
  resolveWaiterBoardReconcileScope,
  type WaiterBoardFetchScope,
} from '@/lib/waiter-board-live';
import {
  boardSupportsBuffetOpenTable,
  type WaiterBoardOpenTableDefaults,
} from '@/lib/waiter-board-open-table';
import {
  STAFF_BOARD_SIGNAL_DEBOUNCE_MS,
  useRestaurantRealtimeRefresh,
  WAITER_BOARD_REALTIME_TABLES,
} from '@/lib/use-restaurant-realtime-refresh';
import { useRestaurantStaffEntryReconcile } from '@/lib/use-restaurant-staff-entry-reconcile';
import type {
  RestaurantTableGroup,
  RestaurantTableGroupMember,
} from '@/lib/restaurant-table-groups';
import type { TablePartyGroup, TablePartyGroupMember } from '@/lib/table-party-groups';
import {
  activeSessionIdByTableIdFromMeta,
  demoSessionMetaFromOrders,
  type WaiterTableSessionMeta,
} from '@/lib/waiter-board-session';
import {
  buildWaiterBoardTableSummaries,
  type WaiterBoardTableSummary,
} from '@/lib/waiter-board-snapshot';
import type { RestaurantTableRow } from '@/lib/restaurant-tables';
import {
  bootstrapWaiterBoardData,
  clearConfirmedPublishedWaiterTablePageModels,
  mergePublishedModelsIntoWaiterBoard,
  reconcileWaiterBoardWithPublished,
} from '@/lib/waiter-staff-mutation-sync';
import {
  applyWaiterSessionRelocationToBoard,
  type WaiterSessionRelocationBoardInput,
} from '@/lib/waiter-session-relocation-board';
import {
  initialWaiterBoardSurface,
  surfaceAfterRefreshFailure,
  surfaceAfterRefreshSuccess,
  surfaceForRefreshStart,
  type WaiterBoardSurface,
} from '@/lib/waiter-board-surface';

function buildInitialWaiterBoardState(input: {
  initialTableSummaries: WaiterBoardTableSummary[];
  initialCheckoutRequestedTableIds: string[];
  initialSessionMetaByTableId: Record<string, WaiterTableSessionMeta>;
  initialCheckoutRequestedAtByTableId: Record<string, string>;
  initialTables: RestaurantTableRow[];
  initialGroups: RestaurantTableGroup[];
  initialMembers: RestaurantTableGroupMember[];
  initialParties: TablePartyGroup[];
  initialPartyMembers: TablePartyGroupMember[];
  initialOpenTableDefaults?: WaiterBoardOpenTableDefaults | null;
}) {
  const openTableDefaults = input.initialOpenTableDefaults ?? null;
  return bootstrapWaiterBoardData({
    tableSummaries: input.initialTableSummaries,
    checkoutRequestedTableIds: input.initialCheckoutRequestedTableIds,
    sessionMetaByTableId: input.initialSessionMetaByTableId,
    checkoutRequestedAtByTableId: input.initialCheckoutRequestedAtByTableId,
    tables: input.initialTables,
    groups: input.initialGroups,
    members: input.initialMembers,
    parties: input.initialParties,
    partyMembers: input.initialPartyMembers,
    restaurantHasActiveBuffets: boardSupportsBuffetOpenTable(openTableDefaults),
    openTableDefaults,
  });
}

function applyWaiterBoardData(
  board: WaiterBoardData,
  setters: {
    setTableSummaries: (rows: WaiterBoardTableSummary[]) => void;
    setSessionMetaByTableId: (meta: Record<string, WaiterTableSessionMeta>) => void;
    setCheckoutRequestedTableIds: (ids: string[]) => void;
    setCheckoutRequestedAtByTableId: (map: Record<string, string>) => void;
    setTables: (rows: RestaurantTableRow[]) => void;
    setGroups: (rows: RestaurantTableGroup[]) => void;
    setMembers: (rows: RestaurantTableGroupMember[]) => void;
    setParties: (rows: TablePartyGroup[]) => void;
    setPartyMembers: (rows: TablePartyGroupMember[]) => void;
    setOpenTableDefaults: (value: WaiterBoardOpenTableDefaults | null) => void;
    setUpcomingReservationByTableId: (map: Record<string, WaiterTableReservationHint>) => void;
  },
) {
  setters.setTableSummaries(board.tableSummaries);
  setters.setSessionMetaByTableId(board.sessionMetaByTableId);
  setters.setCheckoutRequestedTableIds(board.checkoutRequestedTableIds);
  setters.setCheckoutRequestedAtByTableId(board.checkoutRequestedAtByTableId);
  setters.setTables(board.tables);
  setters.setGroups(board.groups);
  setters.setMembers(board.members);
  setters.setParties(board.parties);
  setters.setPartyMembers(board.partyMembers);
  setters.setOpenTableDefaults(board.openTableDefaults);
  setters.setUpcomingReservationByTableId(board.upcomingReservationByTableId ?? {});
}

export function useWaiterOrders(
  restaurant: { id: string; slug: string },
  initialTableSummaries: WaiterBoardTableSummary[],
  initialCheckoutRequestedTableIds: string[],
  initialTables: RestaurantTableRow[],
  enabled: boolean,
  initialSessionMetaByTableId: Record<string, WaiterTableSessionMeta> = {},
  initialCheckoutRequestedAtByTableId: Record<string, string> = {},
  initialGroups: RestaurantTableGroup[] = [],
  initialMembers: RestaurantTableGroupMember[] = [],
  demoOrders: Order[] = [],
  skipEntryReconcile = false,
  initialOpenTableDefaults: WaiterBoardOpenTableDefaults | null = null,
  initialParties: TablePartyGroup[] = [],
  initialPartyMembers: TablePartyGroupMember[] = [],
  /** When false, keep board store for mutations but do not Realtime/entry-pull (dormant). */
  liveFreshness = true,
) {
  const initialBoard = buildInitialWaiterBoardState({
    initialTableSummaries,
    initialCheckoutRequestedTableIds,
    initialSessionMetaByTableId,
    initialCheckoutRequestedAtByTableId,
    initialTables,
    initialGroups,
    initialMembers,
    initialParties,
    initialPartyMembers,
    initialOpenTableDefaults,
  });
  const [tableSummaries, setTableSummaries] = useState(initialBoard.tableSummaries);
  const [checkoutRequestedTableIds, setCheckoutRequestedTableIds] = useState<string[]>(
    initialBoard.checkoutRequestedTableIds,
  );
  const [sessionMetaByTableId, setSessionMetaByTableId] = useState<
    Record<string, WaiterTableSessionMeta>
  >(initialBoard.sessionMetaByTableId);
  const [checkoutRequestedAtByTableId, setCheckoutRequestedAtByTableId] = useState<
    Record<string, string>
  >(initialBoard.checkoutRequestedAtByTableId);
  const [tables, setTables] = useState<RestaurantTableRow[]>(initialBoard.tables);
  const [groups, setGroups] = useState<RestaurantTableGroup[]>(initialBoard.groups);
  const [members, setMembers] = useState<RestaurantTableGroupMember[]>(initialBoard.members);
  const [parties, setParties] = useState<TablePartyGroup[]>(initialBoard.parties);
  const [partyMembers, setPartyMembers] = useState<TablePartyGroupMember[]>(
    initialBoard.partyMembers,
  );
  const [openTableDefaults, setOpenTableDefaults] = useState<WaiterBoardOpenTableDefaults | null>(
    initialBoard.openTableDefaults,
  );
  const [upcomingReservationByTableId, setUpcomingReservationByTableId] = useState<
    Record<string, WaiterTableReservationHint>
  >(initialBoard.upcomingReservationByTableId ?? {});
  const [boardSurface, setBoardSurface] = useState<WaiterBoardSurface>(() =>
    initialWaiterBoardSurface(skipEntryReconcile || initialBoard.tables.length > 0),
  );
  const boardSurfaceRef = useRef(boardSurface);
  const supabase = useMemo(() => createClient(), []);
  const refreshInFlightRef = useRef<Promise<WaiterBoardData | null> | null>(null);
  const reloadSeqRef = useRef(0);
  const pendingScopeRef = useRef<WaiterBoardFetchScope | null>(null);
  const boardRef = useRef<WaiterBoardData>(initialBoard);
  const disposedRef = useRef(false);
  const authExitStartedRef = useRef(false);

  useEffect(() => {
    disposedRef.current = false;
    return () => {
      disposedRef.current = true;
    };
  }, []);

  const activeSessionByTableId = useMemo(
    () => activeSessionIdByTableIdFromMeta(sessionMetaByTableId),
    [sessionMetaByTableId],
  );

  const demoTableSummaries = useMemo(() => {
    if (!demoOrders.length || !initialTables.length) return initialTableSummaries;
    const meta = demoSessionMetaFromOrders(demoOrders);
    return buildWaiterBoardTableSummaries(initialTables, demoOrders, meta);
  }, [demoOrders, initialTableSummaries, initialTables]);

  const effectiveTableSummaries = demoOrders.length ? demoTableSummaries : tableSummaries;
  const supportsBuffetOpenTable = boardSupportsBuffetOpenTable(openTableDefaults);

  const boardSetters = useMemo(
    () => ({
      setTableSummaries,
      setSessionMetaByTableId,
      setCheckoutRequestedTableIds,
      setCheckoutRequestedAtByTableId,
      setTables,
      setGroups,
      setMembers,
      setParties,
      setPartyMembers,
      setOpenTableDefaults,
      setUpcomingReservationByTableId,
    }),
    [],
  );

  const currentBoardSnapshot = useCallback(
    (): WaiterBoardData => ({
      sessionMetaByTableId,
      checkoutRequestedTableIds,
      checkoutRequestedAtByTableId,
      tables,
      groups,
      members,
      parties,
      partyMembers,
      tableSummaries,
      restaurantHasActiveBuffets: boardSupportsBuffetOpenTable(openTableDefaults),
      openTableDefaults,
      upcomingReservationByTableId,
    }),
    [
      checkoutRequestedAtByTableId,
      checkoutRequestedTableIds,
      groups,
      members,
      openTableDefaults,
      parties,
      partyMembers,
      sessionMetaByTableId,
      tableSummaries,
      tables,
      upcomingReservationByTableId,
    ],
  );

  boardRef.current = currentBoardSnapshot();

  const canApply = useCallback(() => !disposedRef.current && !authExitStartedRef.current, []);

  const applySurface = useCallback((next: WaiterBoardSurface) => {
    boardSurfaceRef.current = next;
    setBoardSurface(next);
  }, []);

  const refresh = useCallback(
    async (scope: WaiterBoardFetchScope = 'full') => {
      if (!enabled || authExitStartedRef.current) return null;

      // full wins over live when both are queued.
      if (scope === 'full' || pendingScopeRef.current !== 'full') {
        pendingScopeRef.current = scope;
      }
      if (refreshInFlightRef.current) return refreshInFlightRef.current;

      applySurface(surfaceForRefreshStart(boardSurfaceRef.current));

      const running = (async () => {
        let lastBoard: WaiterBoardData | null = null;
        try {
          while (pendingScopeRef.current && !authExitStartedRef.current) {
            const fetchScope = pendingScopeRef.current;
            pendingScopeRef.current = null;
            const seq = ++reloadSeqRef.current;
            try {
              const result = await fetchWaiterBoardClient(restaurant.slug, fetchScope);
              if (seq !== reloadSeqRef.current || !canApply()) continue;

              const nextBoard =
                result.scope === 'live'
                  ? applyWaiterBoardLivePatch(boardRef.current, result.live)
                  : result.board;

              const { board, confirmedTableIds } = reconcileWaiterBoardWithPublished(nextBoard);
              clearConfirmedPublishedWaiterTablePageModels(confirmedTableIds);
              applyWaiterBoardData(board, boardSetters);
              boardRef.current = board;
              applySurface(surfaceAfterRefreshSuccess(fetchScope, boardSurfaceRef.current));
              lastBoard = board;
            } catch (err) {
              if (seq !== reloadSeqRef.current || !canApply()) continue;

              const kind = classifyStaffBoardFetchFailure(err);
              console.error('[waiter-board] refresh failed', kind, err);

              const next = surfaceAfterRefreshFailure(boardSurfaceRef.current, kind);
              if (next === 'auth-exit') {
                pendingScopeRef.current = null;
                authExitStartedRef.current = true;
                void dashboardSignOutAndRedirect();
                return null;
              }
              applySurface(next);
              // End coalesced run; leave any newly queued pending for a later external refresh.
              break;
            }
          }
          return lastBoard;
        } finally {
          refreshInFlightRef.current = null;
        }
      })();

      refreshInFlightRef.current = running;
      return running;
    },
    [applySurface, boardSetters, canApply, enabled, restaurant.slug],
  );

  const applyPartyState = useCallback(
    (next: { parties: TablePartyGroup[]; partyMembers: TablePartyGroupMember[] }) => {
      setParties(next.parties);
      setPartyMembers(next.partyMembers);
    },
    [],
  );

  const applyBoardFromPublished = useCallback(() => {
    applyWaiterBoardData(
      mergePublishedModelsIntoWaiterBoard(currentBoardSnapshot()),
      boardSetters,
    );
  }, [boardSetters, currentBoardSnapshot]);

  const applySessionRelocationPatch = useCallback(
    (input: WaiterSessionRelocationBoardInput) => {
      applyWaiterBoardData(
        applyWaiterSessionRelocationToBoard(currentBoardSnapshot(), input),
        boardSetters,
      );
    },
    [boardSetters, currentBoardSnapshot],
  );

  const refreshLiveSlice = useCallback(() => {
    void refresh('live');
  }, [refresh]);

  const reconcileOnListActive = useCallback(() => {
    void refresh(resolveWaiterBoardReconcileScope(boardSurfaceRef.current.phase === 'ready'));
  }, [refresh]);

  useRestaurantStaffEntryReconcile(
    enabled && liveFreshness,
    reconcileOnListActive,
    undefined,
    !skipEntryReconcile,
  );

  useRestaurantRealtimeRefresh(
    supabase,
    restaurant.id,
    `waiter-${restaurant.id}`,
    enabled && liveFreshness,
    refreshLiveSlice,
    STAFF_BOARD_SIGNAL_DEBOUNCE_MS,
    WAITER_BOARD_REALTIME_TABLES,
  );

  return {
    tableSummaries: effectiveTableSummaries,
    checkoutRequestedTableIds,
    activeSessionByTableId,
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
    applyBoardFromPublished,
    applySessionRelocationPatch,
    supabase,
  };
}
