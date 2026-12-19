import { NextResponse } from 'next/server';
import { jsonForLoaderError } from '@/lib/premium/page-gate';
import { requireStoreRestaurantId } from '@/lib/restaurant-api-store';
import { setReservationOnlinePaused } from '@/lib/reservations/reservations-server';
import { loadReservationStaffContext } from '@/lib/reservations/staff-context';

export const runtime = 'nodejs';

/** Pause / resume the guest reservation link (在线订座). Body `{ paused: boolean }`. */
export async function PUT(req: Request, { params }: { params: { slug: string } }) {
  const storeId = await requireStoreRestaurantId(params.slug);
  if (storeId instanceof NextResponse) return storeId;
  const ctx = await loadReservationStaffContext(storeId, 'dashboard.reservations.online.manage', {
    requireWritable: true,
  });
  if ('error' in ctx) return jsonForLoaderError(ctx);

  let body: { paused?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }
  if (typeof body.paused !== 'boolean') {
    return NextResponse.json({ error: 'invalid_paused' }, { status: 400 });
  }
  const ok = await setReservationOnlinePaused(ctx.admin, ctx.restaurantId, body.paused);
  if (!ok) return NextResponse.json({ error: 'reservation_online_update_failed' }, { status: 500 });
  return NextResponse.json({ online_paused: body.paused });
}
