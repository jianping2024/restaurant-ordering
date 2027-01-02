import type { AuthorizedRestaurantId } from '@/lib/permissions/authorized-restaurant-id';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  isValidTableGroupName,
  normalizeTableGroupName,
  sortTableGroups,
  tableIdsChangingTakeaway,
  TABLE_GROUP_REMARKS_MAX_LEN,
  type RestaurantTableGroup,
  type RestaurantTableGroupMember,
} from '@/lib/restaurant-table-groups';
import {
  parseTableIdParam,
  sortRestaurantTables,
  type RestaurantTable,
  type RestaurantTableQrRow,
} from '@/lib/restaurant-tables';
import {
  nextSortOrder,
  orderedIdsMatchSiblingSet,
  permuteSortOrderAssignments,
} from '@/lib/sort-order';
import { persistAssignedSortOrders, persistZeroBasedSortOrders } from '@/lib/sort-order-persist';
import type { MutationError } from '@/lib/dashboard-api-shared';
import { uniqueViolation } from '@/lib/dashboard-api-shared';

export type TableGroupsPayload = {
  groups: RestaurantTableGroup[];
  members: RestaurantTableGroupMember[];
  tables?: RestaurantTableQrRow[];
};

async function loadActiveRestaurantTableRows(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
): Promise<RestaurantTableQrRow[] | MutationError> {
  const { data, error } = await admin
    .from('restaurant_tables')
    .select('id, restaurant_id, display_name, short_code, sort_order, seat_min, seat_max, deleted_at, created_at')
    .eq('restaurant_id', restaurantId)
    .is('deleted_at', null);

  if (error) {
    return { error: 'tables_query_failed', message: error.message, status: 500 };
  }

  return sortRestaurantTables((data || []) as RestaurantTable[]).map(
    ({ id, display_name, short_code, sort_order, seat_min, seat_max }) => ({
      id,
      display_name,
      short_code,
      sort_order,
      seat_min,
      seat_max,
    }),
  );
}

export async function loadRestaurantTableGroups(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
): Promise<TableGroupsPayload | MutationError> {
  const [{ data: groups, error: groupsError }, { data: members, error: membersError }] =
    await Promise.all([
      admin
        .from('restaurant_table_groups')
        .select('id, restaurant_id, name, remarks, sort_order, created_at, is_takeaway')
        .eq('restaurant_id', restaurantId)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true }),
      admin
        .from('restaurant_table_group_members')
        .select('group_id, table_id, restaurant_id')
        .eq('restaurant_id', restaurantId),
    ]);

  if (groupsError) {
    return { error: 'table_groups_query_failed', message: groupsError.message, status: 500 };
  }
  if (membersError) {
    return { error: 'table_group_members_query_failed', message: membersError.message, status: 500 };
  }

  return {
    groups: sortTableGroups(
      ((groups || []) as RestaurantTableGroup[]).map((g) => ({
        ...g,
        is_takeaway: g.is_takeaway === true,
      })),
    ),
    members: (members || []) as RestaurantTableGroupMember[],
  };
}

/** Open tables may not enter or leave takeaway: their bill keeps the channel stamped at open. */
async function assertNoOpenTableChangesTakeaway(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  current: TableGroupsPayload,
  next: { groupId: string | null; tableIds: string[]; isTakeaway: boolean },
): Promise<MutationError | null> {
  const changingIds = tableIdsChangingTakeaway(current, next);
  if (changingIds.length === 0) return null;
  const { data, error } = await admin
    .from('table_sessions')
    .select('table_id')
    .eq('restaurant_id', restaurantId)
    .in('table_id', changingIds)
    .in('status', ['open', 'billing']);
  if (error) {
    return { error: 'sessions_query_failed', message: error.message, status: 500 };
  }
  const openIds = new Set((data || []).map((row) => row.table_id as string));
  if (openIds.size === 0) return null;

  const tables = await loadActiveRestaurantTableRows(admin, restaurantId);
  if ('error' in tables) return tables;
  return {
    error: 'takeaway_group_has_open_sessions',
    status: 409,
    displayNames: tables.filter((row) => openIds.has(row.id)).map((row) => row.display_name),
  };
}

function otherTakeawayGroupError(
  current: TableGroupsPayload,
  next: { groupId: string | null; isTakeaway: boolean },
): MutationError | null {
  if (!next.isTakeaway) return null;
  const other = current.groups.find((g) => g.is_takeaway && g.id !== next.groupId);
  return other
    ? { error: 'takeaway_group_exists', status: 409, displayNames: [other.name] }
    : null;
}

async function validateTableIds(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  tableIds: string[],
): Promise<MutationError | null> {
  if (tableIds.length === 0) return null;
  const { data, error } = await admin
    .from('restaurant_tables')
    .select('id')
    .eq('restaurant_id', restaurantId)
    .is('deleted_at', null)
    .in('id', tableIds);
  if (error) {
    return { error: 'tables_query_failed', message: error.message, status: 500 };
  }
  if ((data || []).length !== tableIds.length) {
    return { error: 'invalid_table_ids', status: 400 };
  }
  return null;
}

async function replaceTableGroupMembersAdmin(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  groupId: string,
  tableIds: string[],
): Promise<MutationError | null> {
  const tableCheck = await validateTableIds(admin, restaurantId, tableIds);
  if (tableCheck) return tableCheck;

  if (tableIds.length > 0) {
    const { error: clearOthersError } = await admin
      .from('restaurant_table_group_members')
      .delete()
      .eq('restaurant_id', restaurantId)
      .in('table_id', tableIds);
    if (clearOthersError) {
      return { error: 'members_update_failed', message: clearOthersError.message, status: 500 };
    }
  }

  const { error: clearGroupError } = await admin
    .from('restaurant_table_group_members')
    .delete()
    .eq('group_id', groupId);
  if (clearGroupError) {
    return { error: 'members_update_failed', message: clearGroupError.message, status: 500 };
  }

  if (tableIds.length === 0) return null;

  const rows = tableIds.map((tableId) => ({
    group_id: groupId,
    table_id: tableId,
    restaurant_id: restaurantId,
  }));
  const { error: insertError } = await admin.from('restaurant_table_group_members').insert(rows);
  if (insertError) {
    return { error: 'members_update_failed', message: insertError.message, status: 500 };
  }
  return null;
}

/**
 * Writes relative floor order for the given tables via restaurant_tables.sort_order.
 * `orderedIds` is the desired order (must be the exact member set when called from
 * reorder_members; create/update pass the saved table_ids list).
 */
async function applyMemberTableOrderAdmin(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  orderedIds: string[],
): Promise<{ tables: RestaurantTableQrRow[] } | MutationError> {
  if (orderedIds.length < 2) {
    const tables = await loadActiveRestaurantTableRows(admin, restaurantId);
    if ('error' in tables) return tables;
    return { tables };
  }

  const { data: tableRows, error: tablesError } = await admin
    .from('restaurant_tables')
    .select('id, restaurant_id, display_name, short_code, sort_order, seat_min, seat_max, deleted_at, created_at')
    .eq('restaurant_id', restaurantId)
    .is('deleted_at', null)
    .in('id', orderedIds);

  if (tablesError) {
    return { error: 'tables_query_failed', message: tablesError.message, status: 500 };
  }

  const siblings = sortRestaurantTables((tableRows || []) as RestaurantTableQrRow[]);
  const assignments = permuteSortOrderAssignments(siblings, orderedIds);
  if (!assignments) {
    return { error: 'reorder_scope_mismatch', status: 400 };
  }

  const allTables = await loadActiveRestaurantTableRows(admin, restaurantId);
  if ('error' in allTables) return allTables;
  const restaurantMax =
    allTables.length === 0 ? -1 : Math.max(...allTables.map((row) => row.sort_order));
  const tempBase = restaurantMax + 1;

  const persisted = await persistAssignedSortOrders(
    admin,
    'restaurant_tables',
    restaurantId,
    assignments,
    tempBase,
  );
  if ('error' in persisted) {
    return { error: persisted.error, message: persisted.message, status: 500 };
  }

  const tables = await loadActiveRestaurantTableRows(admin, restaurantId);
  if ('error' in tables) return tables;
  return { tables };
}

async function loadGroupsPayloadWithTables(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  orderedMemberIds: string[],
): Promise<TableGroupsPayload | MutationError> {
  const orderResult = await applyMemberTableOrderAdmin(admin, restaurantId, orderedMemberIds);
  if ('error' in orderResult) return orderResult;
  const groupsPayload = await loadRestaurantTableGroups(admin, restaurantId);
  if ('error' in groupsPayload) return groupsPayload;
  return { ...groupsPayload, tables: orderResult.tables };
}

function parseGroupFields(input: {
  name: string;
  remarks?: string | null;
  table_ids?: string[];
  is_takeaway?: boolean;
}):
  | { name: string; remarks: string | null; tableIds: string[]; isTakeaway: boolean }
  | MutationError {
  const name = normalizeTableGroupName(input.name);
  if (!isValidTableGroupName(name)) {
    return { error: 'invalid_group_name', status: 400 };
  }
  const remarks = input.remarks?.trim().slice(0, TABLE_GROUP_REMARKS_MAX_LEN) || null;
  const tableIds = (input.table_ids || [])
    .map((id) => parseTableIdParam(id))
    .filter((id): id is string => !!id);
  if (input.table_ids && tableIds.length !== input.table_ids.length) {
    return { error: 'invalid_table_ids', status: 400 };
  }
  return {
    name,
    remarks,
    tableIds,
    isTakeaway: input.is_takeaway === true,
  };
}

export async function createTableGroup(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  input: { name: string; remarks?: string | null; table_ids?: string[]; is_takeaway?: boolean },
): Promise<{ payload: TableGroupsPayload } | MutationError> {
  const fields = parseGroupFields(input);
  if ('error' in fields) return fields;

  const existing = await loadRestaurantTableGroups(admin, restaurantId);
  if ('error' in existing) return existing;

  const next = { groupId: null, tableIds: fields.tableIds, isTakeaway: fields.isTakeaway };
  const blocked =
    otherTakeawayGroupError(existing, next) ??
    (await assertNoOpenTableChangesTakeaway(admin, restaurantId, existing, next));
  if (blocked) return blocked;

  const nextOrder = nextSortOrder(existing.groups);

  const { data, error } = await admin
    .from('restaurant_table_groups')
    .insert({
      restaurant_id: restaurantId,
      name: fields.name,
      remarks: fields.remarks,
      sort_order: nextOrder,
      is_takeaway: fields.isTakeaway,
    })
    .select('id, restaurant_id, name, remarks, sort_order, created_at, is_takeaway')
    .single();

  if (error) {
    const isDupTakeaway =
      uniqueViolation(error) && String(error.message || '').includes('takeaway');
    return {
      error: isDupTakeaway
        ? 'takeaway_group_exists'
        : uniqueViolation(error)
          ? 'duplicate_group_name'
          : 'insert_failed',
      message: error.message,
      status: uniqueViolation(error) ? 409 : 500,
    };
  }

  const memberError = await replaceTableGroupMembersAdmin(
    admin,
    restaurantId,
    data.id,
    fields.tableIds,
  );
  if (memberError) {
    await admin.from('restaurant_table_groups').delete().eq('id', data.id);
    return memberError;
  }

  const payload = await loadGroupsPayloadWithTables(admin, restaurantId, fields.tableIds);
  if ('error' in payload) return payload;
  return { payload };
}

export async function updateTableGroup(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  groupId: string,
  input: { name: string; remarks?: string | null; table_ids?: string[]; is_takeaway?: boolean },
): Promise<{ payload: TableGroupsPayload } | MutationError> {
  const id = parseTableIdParam(groupId);
  if (!id) return { error: 'invalid_group_id', status: 400 };

  const fields = parseGroupFields(input);
  if ('error' in fields) return fields;

  const existing = await loadRestaurantTableGroups(admin, restaurantId);
  if ('error' in existing) return existing;
  if (!existing.groups.some((g) => g.id === id)) {
    return { error: 'group_not_found', status: 404 };
  }

  const next = { groupId: id, tableIds: fields.tableIds, isTakeaway: fields.isTakeaway };
  const blocked =
    otherTakeawayGroupError(existing, next) ??
    (await assertNoOpenTableChangesTakeaway(admin, restaurantId, existing, next));
  if (blocked) return blocked;

  const { error } = await admin
    .from('restaurant_table_groups')
    .update({
      name: fields.name,
      remarks: fields.remarks,
      is_takeaway: fields.isTakeaway,
    })
    .eq('id', id)
    .eq('restaurant_id', restaurantId);

  if (error) {
    const isDupTakeaway =
      uniqueViolation(error) && String(error.message || '').includes('takeaway');
    return {
      error: isDupTakeaway
        ? 'takeaway_group_exists'
        : uniqueViolation(error)
          ? 'duplicate_group_name'
          : 'update_failed',
      message: error.message,
      status: uniqueViolation(error) ? 409 : 500,
    };
  }

  const memberError = await replaceTableGroupMembersAdmin(
    admin,
    restaurantId,
    id,
    fields.tableIds,
  );
  if (memberError) return memberError;

  const payload = await loadGroupsPayloadWithTables(admin, restaurantId, fields.tableIds);
  if ('error' in payload) return payload;
  return { payload };
}

export async function reorderTableGroups(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  orderedIdsRaw: unknown,
): Promise<{ payload: TableGroupsPayload } | MutationError> {
  if (!Array.isArray(orderedIdsRaw) || orderedIdsRaw.length === 0) {
    return { error: 'invalid_ordered_ids', status: 400 };
  }
  if (orderedIdsRaw.some((id) => typeof id !== 'string')) {
    return { error: 'invalid_ordered_ids', status: 400 };
  }

  const orderedIds: string[] = [];
  for (const raw of orderedIdsRaw as string[]) {
    const id = parseTableIdParam(raw);
    if (!id) return { error: 'invalid_ordered_ids', status: 400 };
    orderedIds.push(id);
  }
  if (new Set(orderedIds).size !== orderedIds.length) {
    return { error: 'invalid_ordered_ids', status: 400 };
  }

  const existing = await loadRestaurantTableGroups(admin, restaurantId);
  if ('error' in existing) return existing;

  if (!orderedIdsMatchSiblingSet(existing.groups, orderedIds)) {
    return { error: 'reorder_scope_mismatch', status: 400 };
  }

  const scopeMax =
    existing.groups.length === 0
      ? -1
      : Math.max(...existing.groups.map((row) => row.sort_order));
  const persisted = await persistZeroBasedSortOrders(
    admin,
    'restaurant_table_groups',
    restaurantId,
    orderedIds,
    scopeMax,
  );
  if ('error' in persisted) {
    return { error: persisted.error, message: persisted.message, status: 500 };
  }

  const payload = await loadRestaurantTableGroups(admin, restaurantId);
  if ('error' in payload) return payload;
  return { payload };
}

export async function reorderTableGroupMembers(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  groupIdRaw: unknown,
  orderedIdsRaw: unknown,
): Promise<{ payload: TableGroupsPayload } | MutationError> {
  if (typeof groupIdRaw !== 'string') {
    return { error: 'invalid_group_id', status: 400 };
  }
  const gid = parseTableIdParam(groupIdRaw);
  if (!gid) return { error: 'invalid_group_id', status: 400 };

  if (!Array.isArray(orderedIdsRaw) || orderedIdsRaw.length === 0) {
    return { error: 'invalid_ordered_ids', status: 400 };
  }
  if (orderedIdsRaw.some((id) => typeof id !== 'string')) {
    return { error: 'invalid_ordered_ids', status: 400 };
  }

  const orderedIds: string[] = [];
  for (const raw of orderedIdsRaw as string[]) {
    const id = parseTableIdParam(raw);
    if (!id) return { error: 'invalid_ordered_ids', status: 400 };
    orderedIds.push(id);
  }
  if (new Set(orderedIds).size !== orderedIds.length) {
    return { error: 'invalid_ordered_ids', status: 400 };
  }

  const existing = await loadRestaurantTableGroups(admin, restaurantId);
  if ('error' in existing) return existing;

  if (!existing.groups.some((group) => group.id === gid)) {
    return { error: 'group_not_found', status: 404 };
  }

  const memberTableIds = existing.members
    .filter((member) => member.group_id === gid)
    .map((member) => member.table_id);
  if (memberTableIds.length === 0) {
    return { error: 'reorder_scope_mismatch', status: 400 };
  }
  if (!orderedIdsMatchSiblingSet(
    memberTableIds.map((id) => ({ id })),
    orderedIds,
  )) {
    return { error: 'reorder_scope_mismatch', status: 400 };
  }

  const payload = await loadGroupsPayloadWithTables(admin, restaurantId, orderedIds);
  if ('error' in payload) return payload;
  return { payload };
}

export async function deleteTableGroup(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  groupId: string,
): Promise<{ payload: TableGroupsPayload } | MutationError> {
  const id = parseTableIdParam(groupId);
  if (!id) return { error: 'invalid_group_id', status: 400 };

  const existing = await loadRestaurantTableGroups(admin, restaurantId);
  if ('error' in existing) return existing;
  if (!existing.groups.some((g) => g.id === id)) {
    return { error: 'group_not_found', status: 404 };
  }
  const blocked = await assertNoOpenTableChangesTakeaway(admin, restaurantId, existing, {
    groupId: id,
    tableIds: [],
    isTakeaway: false,
  });
  if (blocked) return blocked;

  const { error } = await admin
    .from('restaurant_table_groups')
    .delete()
    .eq('id', id)
    .eq('restaurant_id', restaurantId);
  if (error) {
    return { error: 'delete_failed', message: error.message, status: 500 };
  }

  const payload = await loadRestaurantTableGroups(admin, restaurantId);
  if ('error' in payload) return payload;
  return { payload };
}
