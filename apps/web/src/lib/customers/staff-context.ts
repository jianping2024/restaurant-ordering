import 'server-only';

import { notFound } from 'next/navigation';
import { NextResponse } from 'next/server';
import type { CustomerProgramState } from '@/lib/customers/customer-rules';
import { loadCustomerProgramState } from '@/lib/customers/customers-server';
import { requireDashboardStore } from '@/lib/dashboard-access-cached';
import { can } from '@/lib/permissions/can';
import type { PermissionKey } from '@/lib/permissions/registry';
import { jsonForLoaderError, redirectForLoaderError } from '@/lib/premium/page-gate';
import { requireStoreRestaurantId } from '@/lib/restaurant-api-store';
import { loadStoreStaffContext, type StoreStaffContext } from '@/lib/store-staff-context';

export type CustomerStaffContext = Extract<StoreStaffContext, { admin: unknown }> & {
  program: CustomerProgramState;
};

type CustomerPermission = Extract<
  PermissionKey,
  `customers.${string}` | `coupons.${string}` | `loyalty.${string}`
>;

/**
 * Customer API gate. Returns a ready error response, or the context with the Ops switch state.
 * `requireProgram` refuses while the switch is off (everything except search + erase).
 */
export async function requireCustomerApi(
  slug: string,
  permission: CustomerPermission,
  options?: { requireWritable?: boolean; requireProgram?: boolean },
): Promise<CustomerStaffContext | NextResponse> {
  const storeId = await requireStoreRestaurantId(slug);
  if (storeId instanceof NextResponse) return storeId;
  const ctx = await loadStoreStaffContext(storeId, permission, options);
  if ('error' in ctx) return jsonForLoaderError(ctx);
  let program: CustomerProgramState;
  try {
    program = await loadCustomerProgramState(ctx.admin, ctx.restaurantId);
  } catch {
    return NextResponse.json({ error: 'customer_program_load_failed' }, { status: 500 });
  }
  if (options?.requireProgram && !program.enabled) {
    return NextResponse.json({ error: 'customer_program_disabled' }, { status: 403 });
  }
  return { ...ctx, program };
}

/**
 * Customer page gate. Switch on → `full`; switch off → `erase_only` for `customers.manage`
 * while files remain, otherwise the page does not exist.
 */
export async function requireCustomerPageMode(slug: string): Promise<'full' | 'erase_only'> {
  const store = await requireDashboardStore(slug);
  const ctx = await loadStoreStaffContext(store.restaurant.id, 'customers.view');
  if ('error' in ctx) return redirectForLoaderError(ctx, store.restaurant.slug);
  const program = await loadCustomerProgramState(ctx.admin, ctx.restaurantId);
  if (program.enabled) return 'full';
  if (program.hasCustomerFiles && can(ctx.capabilities, 'customers.manage')) return 'erase_only';
  notFound();
}
