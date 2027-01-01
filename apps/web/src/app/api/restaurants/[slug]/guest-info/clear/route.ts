import { NextResponse } from 'next/server';
import { clearGuestInfo } from '@/lib/customers/customers-server';
import { isUuid } from '@/lib/print-agent-auth';
import { jsonForLoaderError } from '@/lib/premium/page-gate';
import { requireStoreRestaurantId } from '@/lib/restaurant-api-store';
import { loadStoreStaffContext } from '@/lib/store-staff-context';

export const runtime = 'nodejs';

/** 「清除客人信息」 on one finished reservation / takeaway order. Every store, Ops switch or not. */
export async function POST(req: Request, { params }: { params: { slug: string } }) {
  const storeId = await requireStoreRestaurantId(params.slug);
  if (storeId instanceof NextResponse) return storeId;
  const ctx = await loadStoreStaffContext(storeId, 'customers.manage');
  if ('error' in ctx) return jsonForLoaderError(ctx);

  const body = (await req.json().catch(() => null)) as { kind?: unknown; id?: unknown } | null;
  const kind = body?.kind;
  const id = body?.id;
  if (
    (kind !== 'reservation' && kind !== 'online_takeaway_order') ||
    typeof id !== 'string' ||
    !isUuid(id)
  ) {
    return NextResponse.json({ error: 'invalid_guest_info_target' }, { status: 400 });
  }
  const result = await clearGuestInfo(ctx.admin, ctx.restaurantId, { kind, id }, ctx.handler);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true });
}
