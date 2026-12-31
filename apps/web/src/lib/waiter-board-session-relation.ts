import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  WaiterBoardSessionRelation,
  WaiterTableSessionMeta,
} from '@/lib/waiter-board-session';

export type { WaiterBoardSessionRelation };

type BoardSessionRelationRow = {
  session_id?: string | null;
  relation?: string | null;
};

/**
 * Batch-load which active sessions received merges / transfers via single SQL RPC.
 * Sole board relation read; attach onto session meta (one field).
 */
export async function loadBoardSessionRelationBySessionId(
  admin: SupabaseClient,
  restaurantId: string,
  sessionIds: readonly string[],
): Promise<Map<string, WaiterBoardSessionRelation>> {
  const out = new Map<string, WaiterBoardSessionRelation>();
  const unique = Array.from(new Set(sessionIds.filter(Boolean)));
  if (unique.length === 0) return out;

  const { data, error } = await admin.rpc('load_active_board_session_relations', {
    p_restaurant_id: restaurantId,
  });
  if (error) {
    throw new Error(error.message);
  }
  const allowed = new Set(unique);
  const rows = Array.isArray(data) ? (data as BoardSessionRelationRow[]) : [];
  for (const row of rows) {
    const sid = row.session_id ?? undefined;
    if (!sid || !allowed.has(sid)) continue;
    if (row.relation === 'merged' || row.relation === 'transferred') {
      out.set(sid, row.relation);
    }
  }
  return out;
}

/** Stamp `boardRelation` onto each meta row (mutates values into a new map). */
export function applyBoardSessionRelations(
  sessionMetaByTableId: Record<string, WaiterTableSessionMeta>,
  relationBySessionId: ReadonlyMap<string, WaiterBoardSessionRelation>,
): Record<string, WaiterTableSessionMeta> {
  if (relationBySessionId.size === 0) {
    return sessionMetaByTableId;
  }
  const next: Record<string, WaiterTableSessionMeta> = {};
  for (const [tableId, meta] of Object.entries(sessionMetaByTableId)) {
    const relation = relationBySessionId.get(meta.sessionId) ?? null;
    next[tableId] = relation ? { ...meta, boardRelation: relation } : meta;
  }
  return next;
}

export async function attachBoardSessionRelations(
  admin: SupabaseClient,
  restaurantId: string,
  sessionMetaByTableId: Record<string, WaiterTableSessionMeta>,
): Promise<Record<string, WaiterTableSessionMeta>> {
  const sessionIds = Object.values(sessionMetaByTableId).map((meta) => meta.sessionId);
  const relationBySessionId = await loadBoardSessionRelationBySessionId(
    admin,
    restaurantId,
    sessionIds,
  );
  return applyBoardSessionRelations(sessionMetaByTableId, relationBySessionId);
}
