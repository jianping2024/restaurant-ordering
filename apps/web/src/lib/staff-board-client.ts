'use client';

import { compareRestaurantTables, sortRestaurantTables, type RestaurantTableRow } from '@/lib/restaurant-tables';
import type { WaiterBoardData } from '@/lib/staff-board';
import type { WaiterTablePageModel } from '@/lib/waiter-table-detail-types';
import { normalizeWaiterTablePageModel } from '@/lib/waiter-table-detail-normalize';
import {
  type WaiterBoardFetchScope,
  type WaiterBoardLivePatch,
} from '@/lib/waiter-board-live';
import { fetchWithDependencyTimeout } from '@/lib/dependency-unavailable';
import type { Order } from '@/types';
import type { KitchenBoardMenuCatalogById } from '@/lib/kitchen-board-menu-catalog';

export type WaiterBoardClientResult =
  | { status: 'ok'; scope: 'full'; board: WaiterBoardData }
  | { status: 'ok'; scope: 'live'; live: WaiterBoardLivePatch };

/** Read timeout for staff boards/details so a dead tunnel fails clearly instead of hanging ~60-90s. */
export const STAFF_BOARD_READ_TIMEOUT_MS = 10_000;

/** Attach HTTP status so board refresh can classify without parsing Error.message. */
function staffBoardFetchError(
  status: number,
  message = 'staff_board_fetch_failed',
): Error & { status: number } {
  const err = new Error(message) as Error & { status: number };
  err.status = status;
  return err;
}

async function fetchStaffBoard<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetchWithDependencyTimeout(
    url,
    { credentials: 'include', ...init },
    STAFF_BOARD_READ_TIMEOUT_MS,
  );
  if (!res.ok) throw staffBoardFetchError(res.status);
  return res.json() as Promise<T>;
}

function normalizeWaiterBoard(board: WaiterBoardData): WaiterBoardData {
  return {
    sessionMetaByTableId: board.sessionMetaByTableId ?? {},
    checkoutRequestedTableIds: board.checkoutRequestedTableIds || [],
    checkoutRequestedAtByTableId: board.checkoutRequestedAtByTableId ?? {},
    tables: sortRestaurantTables(board.tables || []),
    groups: board.groups || [],
    members: board.members || [],
    parties: board.parties || [],
    partyMembers: board.partyMembers || [],
    tableSummaries: board.tableSummaries || [],
    restaurantHasActiveBuffets: board.restaurantHasActiveBuffets ?? false,
    openTableDefaults: board.openTableDefaults ?? null,
    upcomingReservationByTableId: board.upcomingReservationByTableId ?? {},
  };
}

function normalizeWaiterBoardLivePatch(live: WaiterBoardLivePatch): WaiterBoardLivePatch {
  return {
    sessionMetaByTableId: live.sessionMetaByTableId ?? {},
    checkoutRequestedTableIds: live.checkoutRequestedTableIds || [],
    checkoutRequestedAtByTableId: live.checkoutRequestedAtByTableId ?? {},
    parties: live.parties || [],
    partyMembers: live.partyMembers || [],
    tableSummaries: live.tableSummaries || [],
    upcomingReservationByTableId: live.upcomingReservationByTableId ?? {},
  };
}

/** Waiter board via authenticated staff API — full or live scope. */
export async function fetchWaiterBoardClient(
  slug: string,
  scope: WaiterBoardFetchScope = 'full',
): Promise<WaiterBoardClientResult> {
  const url = new URL(
    `/api/restaurants/${encodeURIComponent(slug)}/staff/waiter/board`,
    window.location.origin,
  );
  if (scope === 'live') url.searchParams.set('scope', 'live');

  const res = await fetchWithDependencyTimeout(
    url.toString(),
    {
      credentials: 'include',
      cache: 'no-store',
    },
    STAFF_BOARD_READ_TIMEOUT_MS,
  );
  if (!res.ok) throw staffBoardFetchError(res.status);
  const data = (await res.json()) as
    | { scope?: 'full'; board?: WaiterBoardData }
    | { scope?: 'live'; live?: WaiterBoardLivePatch };

  if (data.scope === 'live' && data.live) {
    return { status: 'ok', scope: 'live', live: normalizeWaiterBoardLivePatch(data.live) };
  }
  if (data.scope === 'full' && data.board) {
    return { status: 'ok', scope: 'full', board: normalizeWaiterBoard(data.board) };
  }
  throw staffBoardFetchError(res.status, 'staff_board_unexpected_body');
}

/** Single-table waiter page model via authenticated staff API. */
export async function fetchWaiterTablePageModelClient(
  slug: string,
  tableId: string,
  scope: 'full' | 'live' = 'full',
): Promise<WaiterTablePageModel> {
  const url = new URL(
    `/api/restaurants/${encodeURIComponent(slug)}/staff/waiter/tables/${encodeURIComponent(tableId)}`,
    window.location.origin,
  );
  if (scope === 'live') url.searchParams.set('scope', 'live');
  const model = await fetchStaffBoard<WaiterTablePageModel>(url.toString());
  return normalizeWaiterTablePageModel(model);
}

type WaiterBuffetOpenResponse = {
  ok?: boolean;
  model?: WaiterTablePageModel;
  detail?: WaiterTablePageModel['detail'];
  error?: string;
  code?: string;
  /** Machine detail for stable codes (e.g. headcount rule `min=2 total=1`). */
  message?: string;
};

/** Open table (buffet); returns refreshed page model when successful. */
export async function postWaiterBuffetOpenClient(
  slug: string,
  body: {
    table_id: string;
    intent: 'open' | 'save';
    buffet: {
      buffet_id: string;
      adult_count: number;
      child_count: number;
    };
  },
): Promise<WaiterTablePageModel> {
  const res = await fetchWithDependencyTimeout(
    `/api/restaurants/${encodeURIComponent(slug)}/staff/waiter/buffet`,
    {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  );
  const data = (await res.json().catch(() => ({}))) as WaiterBuffetOpenResponse;
  if (!res.ok) {
    const err = new Error(data.error || 'buffet_open_failed') as Error & {
      status?: number;
      code?: string;
      detail?: string;
    };
    err.status = res.status;
    err.code = data.code ?? data.error;
    err.detail = data.message;
    throw err;
  }
  if (data.model) return normalizeWaiterTablePageModel(data.model);
  if (data.detail) {
    return normalizeWaiterTablePageModel({
      detail: data.detail,
      buffets: [],
      buffetPricesByBuffetId: {},
      inTableParty: false,
    });
  }
  throw new Error('buffet_open_missing_model');
}

/** Transfer/merge target tables for one source table. */
export async function fetchWaiterTableActionTargetsClient(
  slug: string,
  tableId: string,
  operation: 'transfer' | 'merge',
): Promise<RestaurantTableRow[]> {
  const url = new URL(
    `/api/restaurants/${encodeURIComponent(slug)}/staff/waiter/tables/${encodeURIComponent(tableId)}/action-targets`,
    window.location.origin,
  );
  url.searchParams.set('operation', operation);
  const res = await fetchWithDependencyTimeout(
    url.toString(),
    { credentials: 'include' },
    STAFF_BOARD_READ_TIMEOUT_MS,
  );
  if (!res.ok) throw new Error('staff_table_targets_fetch_failed');
  const data = (await res.json()) as { tables?: RestaurantTableRow[] };
  return sortRestaurantTables(data.tables || []);
}

type WaiterTableActionResponse = {
  ok?: boolean;
  session_id?: string;
  model?: WaiterTablePageModel;
  error?: string;
};

/** Transfer or merge table sessions; returns authoritative target page model. */
export async function postWaiterTableActionClient(
  slug: string,
  body: {
    action: 'transfer' | 'merge';
    from_table_id: string;
    to_table_id: string;
  },
): Promise<{ session_id: string; model: WaiterTablePageModel }> {
  const res = await fetch(
    `/api/restaurants/${encodeURIComponent(slug)}/staff/waiter/tables/action`,
    {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  );
  const data = (await res.json().catch(() => ({}))) as WaiterTableActionResponse;
  if (!res.ok) {
    const err = new Error(data.error || 'staff_table_action_failed') as Error & {
      status?: number;
      code?: string;
    };
    err.status = res.status;
    err.code = data.error;
    throw err;
  }
  if (!data.model || !data.session_id) {
    throw new Error('staff_table_action_missing_model');
  }
  return {
    session_id: data.session_id,
    model: normalizeWaiterTablePageModel(data.model),
  };
}

export type KitchenBoardFetchScope = 'full' | 'live';

type KitchenBoardResponse = {
  scope?: KitchenBoardFetchScope;
  orders?: Order[];
  activeTableIds?: string[];
  tables?: RestaurantTableRow[];
  kitchen_ready_after_minutes?: number;
  menu_catalog_by_id?: KitchenBoardMenuCatalogById;
};

/** Kitchen active board via authenticated staff API (`scope=live` skips floor tables and store config). */
export async function fetchKitchenBoardClient(
  slug: string,
  init?: { signal?: AbortSignal; scope?: KitchenBoardFetchScope },
) {
  const scope: KitchenBoardFetchScope = init?.scope === 'live' ? 'live' : 'full';
  const qs = scope === 'live' ? '?scope=live' : '';
  const board = await fetchStaffBoard<KitchenBoardResponse>(
    `/api/restaurants/${encodeURIComponent(slug)}/staff/kitchen/board${qs}`,
    init?.signal ? { signal: init.signal } : undefined,
  );
  const tables = sortRestaurantTables(board.tables || []);
  const tableById = new Map(tables.map((t) => [t.id, t]));
  const activeTableIds = [...(board.activeTableIds || [])].sort((a, b) => {
    const ta = tableById.get(a);
    const tb = tableById.get(b);
    if (ta && tb) return compareRestaurantTables(ta, tb);
    return a.localeCompare(b);
  });
  return {
    scope: board.scope === 'live' ? ('live' as const) : ('full' as const),
    orders: board.orders || [],
    activeTableIds,
    tableById,
    kitchen_ready_after_minutes:
      typeof board.kitchen_ready_after_minutes === 'number'
        ? board.kitchen_ready_after_minutes
        : undefined,
    menu_catalog_by_id:
      (board.menu_catalog_by_id && typeof board.menu_catalog_by_id === 'object'
        ? board.menu_catalog_by_id
        : {}) as KitchenBoardMenuCatalogById,
  };
}
