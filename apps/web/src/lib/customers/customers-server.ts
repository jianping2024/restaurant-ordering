import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AnonymizePreview,
  CustomerDetail,
  CustomerListItem,
  CustomerListResult,
  CustomerProgramState,
  ExpiredGuestInfoCounts,
  GuestInfoKind,
} from '@/lib/customers/customer-rules';
import { OPERATION_LOG_ROW_SELECT } from '@/lib/operation-logs/query';
import type { OperationLogRow } from '@/lib/operation-logs/types';
import { can, type Capabilities } from '@/lib/permissions/can';
import type { StaffHandler } from '@/lib/store-staff-context';

const DETAIL_ACTIVITY_LIMIT = 50;
const DETAIL_LOG_LIMIT = 100;

/** Who did it, for the SQL functions that write the change log. */
export function operatorArgs(handler: StaffHandler) {
  return {
    p_operator_id: handler.userId,
    p_operator_name: handler.displayName,
    p_operator_role: handler.role,
  };
}

/** Ops switch `customer_program_enabled`. Throws on read failure. */
export async function isCustomerProgramEnabled(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<boolean> {
  const { data, error } = await admin
    .from('restaurants')
    .select('customer_program_enabled')
    .eq('id', restaurantId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.customer_program_enabled === true;
}

/** Same switch for pages that only add a membership entry (guest menu, checkout): they open even when this read fails. */
export async function showsMemberEntry(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<boolean> {
  try {
    return await isCustomerProgramEnabled(admin, restaurantId);
  } catch (err) {
    console.error('[member] switch read failed:', err instanceof Error ? err.message : err);
    return false;
  }
}

/** Ops switch + whether any customer file still holds personal data. Throws on read failure. */
export async function loadCustomerProgramState(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<CustomerProgramState> {
  const [enabled, files] = await Promise.all([
    isCustomerProgramEnabled(admin, restaurantId),
    admin
      .from('customers')
      .select('id')
      .eq('restaurant_id', restaurantId)
      .neq('status', 'anonymized')
      .limit(1),
  ]);
  if (files.error) throw new Error(files.error.message);
  return {
    enabled,
    hasCustomerFiles: (files.data ?? []).length > 0,
  };
}

/**
 * Top-nav 「客户」 entry: switch on → anyone with `customers.view`; switch off → only who can
 * erase, and only while customer files remain. A read failure hides the entry — it must
 * never take the store shell down.
 */
export async function loadCustomersNavVisible(
  admin: SupabaseClient,
  restaurantId: string,
  capabilities: Capabilities,
): Promise<boolean> {
  if (!can(capabilities, 'customers.view')) return false;
  try {
    const state = await loadCustomerProgramState(admin, restaurantId);
    return state.enabled || (state.hasCustomerFiles && can(capabilities, 'customers.manage'));
  } catch (error) {
    console.error('[customers] nav state read failed', error);
    return false;
  }
}

/** Customer list / search. Erase-only mode (`full: false`) returns identity fields only. */
export async function searchCustomers(
  admin: SupabaseClient,
  restaurantId: string,
  params: { q: string; page: number; pageSize: number; full: boolean },
): Promise<CustomerListResult | null> {
  const { data, error } = await admin.rpc('search_customers', {
    p_restaurant_id: restaurantId,
    p_q: params.q,
    p_limit: params.pageSize,
    p_offset: (params.page - 1) * params.pageSize,
  });
  if (error) return null;
  const rows = (data ?? []) as (Required<CustomerListItem> & { total_count: number })[];
  return {
    total: Number(rows[0]?.total_count ?? 0),
    items: rows.map((row) => {
      const identity = { id: row.id, name: row.name, phone: row.phone, email: row.email };
      if (!params.full) return identity;
      return {
        ...identity,
        enrollment_status: row.enrollment_status,
        tags: row.tags,
        created_at: row.created_at,
        reservation_count: Number(row.reservation_count),
        takeaway_count: Number(row.takeaway_count),
        earn_count_30d: Number(row.earn_count_30d ?? 0),
        last_activity_at: row.last_activity_at,
      };
    }),
  };
}

/** 客户 360. `member_code` is never selected — staff must ask the guest for it. */
export async function loadCustomerDetail(
  admin: SupabaseClient,
  restaurantId: string,
  customerId: string,
): Promise<
  | { ok: true; customer: CustomerDetail; logs: OperationLogRow[] }
  | { ok: false; status: number; error: string }
> {
  const ownedBy = (table: 'reservations' | 'online_takeaway_orders', columns: string, head = false) =>
    admin
      .from(table)
      .select(columns, { count: 'exact', head })
      .eq('restaurant_id', restaurantId)
      .eq('customer_id', customerId);

  const [customer, reservations, reservationCount, takeaways, takeawayCount, logs] =
    await Promise.all([
      admin
        .from('customers')
        .select(
          'id, name, phone, phone_verified_at, email, enrollment_status, status, birthday, acquisition_source, tags, preference_note, created_at',
        )
        .eq('restaurant_id', restaurantId)
        .eq('id', customerId)
        .maybeSingle(),
      ownedBy('reservations', 'id, reservation_date, slot_time, party_size, status')
        .order('reservation_date', { ascending: false })
        .order('slot_time', { ascending: false })
        .limit(DETAIL_ACTIVITY_LIMIT),
      ownedBy('reservations', 'id', true).neq('status', 'declined'),
      ownedBy('online_takeaway_orders', 'id, order_code, created_at, status, total_eur')
        .order('created_at', { ascending: false })
        .limit(DETAIL_ACTIVITY_LIMIT),
      ownedBy('online_takeaway_orders', 'id', true).eq('status', 'completed'),
      admin
        .from('operation_logs')
        .select(OPERATION_LOG_ROW_SELECT)
        .eq('restaurant_id', restaurantId)
        .eq('entity_type', 'customer')
        .eq('entity_id', customerId)
        .order('created_at', { ascending: false })
        .limit(DETAIL_LOG_LIMIT),
    ]);
  const failed = [customer, reservations, reservationCount, takeaways, takeawayCount, logs].some(
    (result) => result.error,
  );
  if (failed) return { ok: false, status: 500, error: 'customer_load_failed' };
  if (!customer.data) return { ok: false, status: 404, error: 'customer_not_found' };
  const row = customer.data as Omit<
    CustomerDetail,
    'phone_has_guest_file' | 'reservation_count' | 'takeaway_count' | 'reservations' | 'takeaways'
  >;
  let phoneHasGuestFile = false;
  if (row.enrollment_status === 'member' && row.phone && !row.phone_verified_at) {
    const guest = await admin
      .from('customers')
      .select('id')
      .eq('restaurant_id', restaurantId)
      .eq('phone', row.phone)
      .eq('enrollment_status', 'guest')
      .neq('status', 'anonymized')
      .limit(1);
    if (guest.error) return { ok: false, status: 500, error: 'customer_load_failed' };
    phoneHasGuestFile = guest.data.length > 0;
  }
  return {
    ok: true,
    customer: {
      ...row,
      phone_has_guest_file: phoneHasGuestFile,
      reservation_count: reservationCount.count ?? 0,
      takeaway_count: takeawayCount.count ?? 0,
      reservations: (reservations.data ?? []) as unknown as CustomerDetail['reservations'],
      takeaways: (takeaways.data ?? []) as unknown as CustomerDetail['takeaways'],
    },
    logs: (logs.data ?? []) as OperationLogRow[],
  };
}

export async function updateCustomerNotes(
  admin: SupabaseClient,
  restaurantId: string,
  customerId: string,
  notes: { tags: string[]; preferenceNote: string | null },
  handler: StaffHandler,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const { data, error } = await admin.rpc('update_customer_staff_notes', {
    p_restaurant_id: restaurantId,
    p_customer_id: customerId,
    p_tags: notes.tags,
    p_preference_note: notes.preferenceNote,
    ...operatorArgs(handler),
  });
  if (error) return { ok: false, status: 500, error: 'customer_update_failed' };
  if (data !== true) return { ok: false, status: 404, error: 'customer_not_found' };
  return { ok: true };
}

/** One-tap anonymize; `execute: false` only reports what blocks it / what else could be cleared. */
export async function anonymizeCustomer(
  admin: SupabaseClient,
  restaurantId: string,
  customerId: string,
  options: { execute: boolean; includeUnlinked: boolean },
  handler: StaffHandler,
): Promise<{ ok: true; result: AnonymizePreview } | { ok: false; status: number; error: string }> {
  const { data, error } = await admin.rpc('anonymize_customer', {
    p_restaurant_id: restaurantId,
    p_customer_id: customerId,
    p_execute: options.execute,
    p_include_unlinked: options.includeUnlinked,
    ...operatorArgs(handler),
  });
  if (error) return { ok: false, status: 500, error: 'customer_anonymize_failed' };
  const result = data as AnonymizePreview | { status: 'not_found' };
  if (result.status === 'not_found') return { ok: false, status: 404, error: 'customer_not_found' };
  return { ok: true, result };
}

/** 「清除客人信息」 on one finished reservation / takeaway order. */
export async function clearGuestInfo(
  admin: SupabaseClient,
  restaurantId: string,
  target: { kind: GuestInfoKind; id: string },
  handler: StaffHandler,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const { data, error } = await admin.rpc('clear_guest_info', {
    p_restaurant_id: restaurantId,
    p_kind: target.kind,
    p_id: target.id,
    ...operatorArgs(handler),
  });
  if (error) return { ok: false, status: 500, error: 'guest_info_clear_failed' };
  const { status } = data as { status: 'cleared' | 'not_found' | 'not_finished' };
  if (status === 'not_found') return { ok: false, status: 404, error: 'guest_info_not_found' };
  if (status === 'not_finished') return { ok: false, status: 409, error: 'guest_info_not_finished' };
  return { ok: true };
}

/** 「清除 90 天前的客人信息」: preview and execution share one SQL filter. */
export async function clearExpiredGuestInfo(
  admin: SupabaseClient,
  restaurantId: string,
  execute: boolean,
  handler: StaffHandler,
): Promise<ExpiredGuestInfoCounts | null> {
  const { data, error } = await admin.rpc('clear_expired_guest_info', {
    p_restaurant_id: restaurantId,
    p_execute: execute,
    ...operatorArgs(handler),
  });
  return error ? null : (data as ExpiredGuestInfoCounts);
}
