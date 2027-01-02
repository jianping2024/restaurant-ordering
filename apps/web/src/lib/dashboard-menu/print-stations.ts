import type { AuthorizedRestaurantId } from '@/lib/permissions/authorized-restaurant-id';
import type { SupabaseClient } from '@supabase/supabase-js';
import { persistZeroBasedSortOrders } from '@/lib/sort-order-persist';
import { nextSortOrder, orderedIdsMatchSiblingSet } from '@/lib/sort-order';
import { parseTableIdParam } from '@/lib/restaurant-tables';
import type {
  MenuMutationError,
  PrintStationBodyFields,
} from '@/lib/dashboard-menu/shared';
import type { PrintStation } from '@/types';

export function parsePrintStationBody(
  raw: Record<string, unknown>,
): PrintStationBodyFields | MenuMutationError {
  if (typeof raw.name_pt !== 'string') {
    return { error: 'invalid_station_body', status: 400 };
  }
  if (raw.kitchen_enabled !== undefined && typeof raw.kitchen_enabled !== 'boolean') {
    return { error: 'invalid_kitchen_enabled', status: 400 };
  }
  return {
    name_pt: raw.name_pt,
    name_en: typeof raw.name_en === 'string' ? raw.name_en : null,
    name_zh: typeof raw.name_zh === 'string' ? raw.name_zh : null,
    ...(typeof raw.kitchen_enabled === 'boolean'
      ? { kitchen_enabled: raw.kitchen_enabled }
      : {}),
  };
}


export async function createPrintStation(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  input: {
    name_pt: string;
    name_en?: string | null;
    name_zh?: string | null;
    kitchen_enabled?: boolean;
  },
): Promise<{ station: PrintStation } | MenuMutationError> {
  const namePt = input.name_pt.trim();
  if (!namePt) {
    return { error: 'name_pt_required', status: 400 };
  }

  const { data: rows, error: listError } = await admin
    .from('print_stations')
    .select('sort_order')
    .eq('restaurant_id', restaurantId);
  if (listError) {
    return { error: 'print_stations_query_failed', message: listError.message, status: 500 };
  }

  const { data, error } = await admin
    .from('print_stations')
    .insert({
      restaurant_id: restaurantId,
      name_pt: namePt,
      name_en: input.name_en?.trim() || null,
      name_zh: input.name_zh?.trim() || null,
      sort_order: nextSortOrder(rows ?? []),
      ...(typeof input.kitchen_enabled === 'boolean'
        ? { kitchen_enabled: input.kitchen_enabled }
        : {}),
    })
    .select()
    .single();
  if (error) {
    return { error: 'insert_failed', message: error.message, status: 500 };
  }
  return { station: data as PrintStation };
}

export async function updatePrintStation(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  stationId: string,
  input: {
    name_pt: string;
    name_en?: string | null;
    name_zh?: string | null;
    kitchen_enabled?: boolean;
  },
): Promise<{ station: PrintStation } | MenuMutationError> {
  const id = parseTableIdParam(stationId);
  if (!id) {
    return { error: 'invalid_station_id', status: 400 };
  }
  const namePt = input.name_pt.trim();
  if (!namePt) {
    return { error: 'name_pt_required', status: 400 };
  }

  const { data, error } = await admin
    .from('print_stations')
    .update({
      name_pt: namePt,
      name_en: input.name_en?.trim() || null,
      name_zh: input.name_zh?.trim() || null,
      ...(typeof input.kitchen_enabled === 'boolean'
        ? { kitchen_enabled: input.kitchen_enabled }
        : {}),
    })
    .eq('id', id)
    .eq('restaurant_id', restaurantId)
    .select()
    .single();
  if (error) {
    return { error: 'update_failed', message: error.message, status: 500 };
  }
  if (!data) {
    return { error: 'station_not_found', status: 404 };
  }
  return { station: data as PrintStation };
}

export async function reorderPrintStations(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  orderedIdsRaw: unknown,
): Promise<{ ok: true } | MenuMutationError> {
  if (!Array.isArray(orderedIdsRaw) || orderedIdsRaw.length === 0) {
    return { error: 'invalid_ordered_ids', status: 400 };
  }
  if (orderedIdsRaw.some((id) => typeof id !== 'string')) {
    return { error: 'invalid_ordered_ids', status: 400 };
  }

  const orderedIds: string[] = [];
  for (const raw of orderedIdsRaw as string[]) {
    const id = parseTableIdParam(raw);
    if (!id) {
      return { error: 'invalid_ordered_ids', status: 400 };
    }
    orderedIds.push(id);
  }
  if (new Set(orderedIds).size !== orderedIds.length) {
    return { error: 'invalid_ordered_ids', status: 400 };
  }

  const { data: rows, error: listError } = await admin
    .from('print_stations')
    .select('id, sort_order')
    .eq('restaurant_id', restaurantId);
  if (listError) {
    return { error: 'print_stations_query_failed', message: listError.message, status: 500 };
  }

  const siblingRows = rows ?? [];
  if (!orderedIdsMatchSiblingSet(siblingRows, orderedIds)) {
    return { error: 'reorder_scope_mismatch', status: 400 };
  }

  const scopeMax =
    siblingRows.length === 0 ? -1 : Math.max(...siblingRows.map((row) => row.sort_order));
  const persisted = await persistZeroBasedSortOrders(
    admin,
    'print_stations',
    restaurantId,
    orderedIds,
    scopeMax,
  );
  if ('error' in persisted) {
    return { error: persisted.error, message: persisted.message, status: 500 };
  }

  return { ok: true };
}

export async function deletePrintStation(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  stationId: string,
): Promise<{ ok: true } | MenuMutationError> {
  const id = parseTableIdParam(stationId);
  if (!id) {
    return { error: 'invalid_station_id', status: 400 };
  }

  const { error } = await admin
    .from('print_stations')
    .delete()
    .eq('id', id)
    .eq('restaurant_id', restaurantId);
  if (error) {
    return { error: 'delete_failed', message: error.message, status: 500 };
  }
  return { ok: true };
}

