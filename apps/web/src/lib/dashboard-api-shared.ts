import type { AuthorizedRestaurantId } from '@/lib/permissions/authorized-restaurant-id';
import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { loadDashboardOperationalContext } from '@/lib/dashboard-operational-load';
import type { PermissionKey } from '@/lib/permissions/registry';
import { requireSettingsRestaurantAuth } from '@/lib/settings-restaurant-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import type { RestaurantTimeZone } from '@/lib/zoned-time';

export type MutationError = {
  error: string;
  message?: string;
  status: number;
  /** Labels of the tables / group that blocked the change, for the user-facing message. */
  displayNames?: string[];
};

export type WritableOperationalContext = {
  admin: SupabaseClient;
  restaurantId: AuthorizedRestaurantId;
  timeZone: RestaurantTimeZone;
};

export function dashboardApiError(result: MutationError) {
  return NextResponse.json(
    { error: result.error, message: result.message, display_names: result.displayNames },
    { status: result.status },
  );
}

export async function readJsonBody(req: Request): Promise<Record<string, unknown> | NextResponse> {
  try {
    return (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }
}

export async function loadWritableOperationalContext(
  permission: PermissionKey,
  restaurantId: string,
): Promise<WritableOperationalContext | NextResponse> {
  const ctx = await loadDashboardOperationalContext(permission, restaurantId, {
    requireWritable: true,
  });
  if ('error' in ctx) {
    return NextResponse.json({ error: ctx.error }, { status: ctx.status });
  }
  return ctx;
}

export async function loadWritableOwnerContext(restaurantId: string): Promise<
  | {
      admin: SupabaseClient;
      restaurantId: AuthorizedRestaurantId;
      restaurant: { id: string; name: string; slug: string };
    }
  | NextResponse
> {
  const auth = await requireSettingsRestaurantAuth('settings.buffet.manage', restaurantId, {
    requireWritable: true,
  });
  if (auth instanceof NextResponse) return auth;

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return NextResponse.json({ error: 'server_misconfigured' }, { status: 503 });
  }

  const { data: restaurant, error } = await admin
    .from('restaurants')
    .select('id, name, slug')
    .eq('id', auth.restaurantId)
    .maybeSingle();

  if (error || !restaurant) {
    return NextResponse.json({ error: 'restaurant_not_found' }, { status: 404 });
  }

  return {
    admin,
    restaurantId: auth.restaurantId,
    restaurant: restaurant as { id: string; name: string; slug: string },
  };
}

function uniqueViolation(error: { code?: string } | null): boolean {
  return error?.code === '23505';
}

export { uniqueViolation };
