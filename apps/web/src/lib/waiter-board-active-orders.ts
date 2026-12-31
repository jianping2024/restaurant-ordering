import type { SupabaseClient } from '@supabase/supabase-js';
import type { Order } from '@/types';
import { filterOrdersInActiveSessions } from '@/lib/waiter-board-query';
import type { WaiterTableSessionRow } from '@/lib/waiter-table-session-meta';

/** Live-order columns (waiter board + home floor KPIs). */
export const BOARD_ORDER_SELECT =
  'id, restaurant_id, session_id, table_id, display_name, status, items, total_amount, created_at, updated_at';

export type ActiveSessionOrderScope = {
  activeSessionIds: string[];
  activeTableIds: string[];
};

/** Active open/billing sessions → order query scope (empty when floor is all idle). */
export function activeSessionOrderScope(
  sessionRows: readonly WaiterTableSessionRow[],
): ActiveSessionOrderScope | null {
  const activeSessionIds = sessionRows.map((row) => row.id).filter(Boolean);
  const activeTableIds = sessionRows.map((row) => row.table_id).filter(Boolean);
  if (activeSessionIds.length === 0 && activeTableIds.length === 0) {
    return null;
  }
  return { activeSessionIds, activeTableIds };
}

/** PostgREST `.or()` filter: session orders + orphan rows on active tables. */
export function activeSessionOrdersOrFilter(scope: ActiveSessionOrderScope): string {
  const parts: string[] = [];
  if (scope.activeSessionIds.length > 0) {
    parts.push(`session_id.in.(${scope.activeSessionIds.join(',')})`);
  }
  if (scope.activeTableIds.length > 0) {
    parts.push(`and(table_id.in.(${scope.activeTableIds.join(',')}),session_id.is.null)`);
  }
  return parts.join(',');
}

/**
 * Max IDs per PostgREST `.in()` / `.or()` chunk.
 * With both `session_id.in.(...)` and `table_id.in.(...)` in a single `.or()`,
 * 50 sessions ≈ 100 UUIDs ≈ 3.9 KB encoded — safely under Kong/nginx 8 KB URI limit.
 */
export const POSTGREST_IN_CHUNK_SIZE = 50;

/** Split a list into bounded chunks safe for PostgREST URL query strings. */
export function chunkForPostgrestIn<T>(
  items: readonly T[],
  size = POSTGREST_IN_CHUNK_SIZE,
): T[][] {
  if (items.length === 0) return [];
  const step = Math.max(1, size);
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += step) {
    out.push(items.slice(i, i + step));
  }
  return out;
}

/** Run a PostgREST `.in()` query in bounded parallel chunks (≤ 50 unique IDs each). */
export async function fetchInPostgrestChunks<T>(
  ids: readonly string[],
  runChunk: (chunk: string[]) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (unique.length === 0) return { data: [], error: null };
  const results = await Promise.all(
    chunkForPostgrestIn(unique).map((chunk) => runChunk(chunk)),
  );
  const data: T[] = [];
  for (const res of results) {
    if (res.error) return { data: [], error: res.error };
    if (res.data?.length) data.push(...res.data);
  }
  return { data, error: null };
}

/**
 * Board live/full occupancy: orders for active sessions only (not whole-restaurant scan).
 * Uses `load_active_board_orders` RPC (single DB JOIN, zero session/table UUIDs in URL).
 * Includes orphan rows (session_id null) on tables with an open/billing session.
 */
export async function loadOrdersForActiveWaiterBoardSessions(
  admin: SupabaseClient,
  restaurantId: string,
  sessionRows: readonly WaiterTableSessionRow[],
): Promise<Order[]> {
  if (sessionRows.length === 0) return [];

  const { data, error } = await admin.rpc('load_active_board_orders', {
    p_restaurant_id: restaurantId,
    p_include_orphans: true,
  });
  if (error) {
    throw new Error(error.message);
  }
  const rows = Array.isArray(data) ? (data as Order[]) : [];
  return filterOrdersInActiveSessions(rows, [...sessionRows]);
}

/**
 * Kitchen board active orders: uses `load_active_board_orders` RPC (single DB JOIN,
 * `created_at ASC`, excludes orphan rows without a session).
 */
export async function loadOrdersForActiveKitchenBoard(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<Order[]> {
  const { data, error } = await admin.rpc('load_active_board_orders', {
    p_restaurant_id: restaurantId,
    p_include_orphans: false,
  });
  if (error) {
    throw new Error(error.message);
  }
  return Array.isArray(data) ? (data as Order[]) : [];
}
