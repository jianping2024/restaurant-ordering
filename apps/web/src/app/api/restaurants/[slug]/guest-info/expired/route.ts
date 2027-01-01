import { NextResponse } from 'next/server';
import { clearExpiredGuestInfo } from '@/lib/customers/customers-server';
import { jsonForLoaderError } from '@/lib/premium/page-gate';
import { requireStoreRestaurantId } from '@/lib/restaurant-api-store';
import { loadStoreStaffContext } from '@/lib/store-staff-context';

export const runtime = 'nodejs';

async function handle(slug: string, execute: boolean) {
  const storeId = await requireStoreRestaurantId(slug);
  if (storeId instanceof NextResponse) return storeId;
  const ctx = await loadStoreStaffContext(storeId, 'customers.manage');
  if ('error' in ctx) return jsonForLoaderError(ctx);
  const counts = await clearExpiredGuestInfo(ctx.admin, ctx.restaurantId, execute, ctx.handler);
  if (!counts) return NextResponse.json({ error: 'guest_info_clear_failed' }, { status: 500 });
  return NextResponse.json(counts);
}

/** How many reservations / orders / guest files 「清除 90 天前的客人信息」 would clear now. */
export async function GET(_req: Request, { params }: { params: { slug: string } }) {
  return handle(params.slug, false);
}

/** Staff-triggered only — nothing schedules this. */
export async function POST(_req: Request, { params }: { params: { slug: string } }) {
  return handle(params.slug, true);
}
