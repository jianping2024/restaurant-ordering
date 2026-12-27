import { NextResponse } from 'next/server';
import { jsonForLoaderError } from '@/lib/premium/page-gate';
import { requireStoreRestaurantId } from '@/lib/restaurant-api-store';
import { parseReservationSettingsBody } from '@/lib/reservations/reservation-rules';
import { saveReservationSettings } from '@/lib/reservations/reservations-server';
import { loadReservationStaffContext } from '@/lib/reservations/staff-context';
import { calendarDateInTimezone } from '@/lib/zoned-time';

export const runtime = 'nodejs';

/** Slot rules (settings «订座»). Body = every `ReservationSettings` key. */
export async function PUT(req: Request, { params }: { params: { slug: string } }) {
  const storeId = await requireStoreRestaurantId(params.slug);
  if (storeId instanceof NextResponse) return storeId;
  const ctx = await loadReservationStaffContext(storeId, 'settings.reservations.manage', {
    requireWritable: true,
  });
  if ('error' in ctx) return jsonForLoaderError(ctx);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }
  const parsed = parseReservationSettingsBody(body, calendarDateInTimezone(new Date(), ctx.timeZone));
  if (!parsed.ok) {
    return NextResponse.json({ error: 'invalid_reservation_settings', field: parsed.field }, { status: 400 });
  }
  const ok = await saveReservationSettings(ctx.admin, ctx.restaurantId, parsed.settings);
  if (!ok) return NextResponse.json({ error: 'reservation_settings_save_failed' }, { status: 500 });
  return NextResponse.json({ settings: parsed.settings });
}
