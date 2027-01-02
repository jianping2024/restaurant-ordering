import { restaurantApiPath } from '@/lib/dashboard-store-routes';
import type { RestaurantTableGroup, RestaurantTableGroupMember } from '@/lib/restaurant-table-groups';
import type { RestaurantTableQrRow } from '@/lib/restaurant-tables';

type ApiError = { error: string; message?: string; display_names?: string[] };

type RequestFailure = { ok: false; error: string; message?: string; displayNames?: string[] };

async function parseJson<T>(res: Response): Promise<T & ApiError> {
  return (await res.json().catch(() => ({}))) as T & ApiError;
}

async function request<T>(
  url: string,
  init?: RequestInit,
): Promise<{ ok: true; data: T } | RequestFailure> {
  try {
    const res = await fetch(url, { credentials: 'include', ...init });
    const data = await parseJson<T>(res);
    if (!res.ok) {
      return {
        ok: false,
        error: data.error || 'request_failed',
        message: data.message,
        displayNames: data.display_names,
      };
    }
    return { ok: true, data };
  } catch {
    return { ok: false, error: 'network_error' };
  }
}

export type TableGroupsResponse = {
  groups: RestaurantTableGroup[];
  members: RestaurantTableGroupMember[];
  tables?: RestaurantTableQrRow[];
};

export async function createTableGroupClient(slug: string, input: {
  name: string;
  remarks?: string | null;
  table_ids?: string[];
  is_takeaway?: boolean;
}) {
  return request<TableGroupsResponse>(restaurantApiPath(slug, '/table-groups'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function updateTableGroupClient(slug: string, input: {
  group_id: string;
  name: string;
  remarks?: string | null;
  table_ids?: string[];
  is_takeaway?: boolean;
}) {
  return request<TableGroupsResponse>(restaurantApiPath(slug, '/table-groups'), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function reorderTableGroupsClient(slug: string, orderedIds: string[]) {
  return request<TableGroupsResponse>(restaurantApiPath(slug, '/table-groups'), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'reorder', ordered_ids: orderedIds }),
  });
}

export async function deleteTableGroupClient(slug: string, groupId: string) {
  return request<TableGroupsResponse>(restaurantApiPath(slug, '/table-groups'), {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ group_id: groupId }),
  });
}

export function mapTableGroupApiError(
  failure: RequestFailure,
  labels: {
    duplicateName: string;
    invalidName: string;
    saveFail: string;
    deleteFail: string;
    takeawayGroupExists: string;
    takeawayOpenTables: string;
  },
): string {
  const names = (failure.displayNames ?? []).join(', ');
  switch (failure.error) {
    case 'takeaway_group_has_open_sessions':
      return labels.takeawayOpenTables.replace('{tables}', names);
    case 'takeaway_group_exists':
      return labels.takeawayGroupExists.replace('{name}', names);
    case 'duplicate_group_name':
      return labels.duplicateName;
    case 'invalid_group_name':
      return labels.invalidName;
    case 'delete_failed':
      return labels.deleteFail;
    default:
      return failure.message || labels.saveFail;
  }
}
