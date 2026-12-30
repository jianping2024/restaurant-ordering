import { NextResponse } from 'next/server';
import { jsonForLoaderError } from '@/lib/premium/page-gate';
import { requireStoreRestaurantId } from '@/lib/restaurant-api-store';
import { assignReservationTables } from '@/lib/reservations/reservations-server';
import { loadReservationStaffContext } from '@/lib/reservations/staff-context';

export const runtime = 'nodejs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Assign, replace, or clear dining tables (and optional duration override) for a reservation. */
export async function PUT(req: Request, { params }: { params: { slug: string; id: string } }) {
  const storeId = await requireStoreRestaurantId(params.slug);
  if (storeId instanceof NextResponse) return storeId;
  const ctx = await loadReservationStaffContext(storeId, 'dashboard.reservations.view', {
    requireWritable: true,
  });
  if ('error' in ctx) return jsonForLoaderError(ctx);

  const reservationId = params.id;
  if (!UUID_RE.test(reservationId)) {
    return NextResponse.json({ error: 'reservation_not_found' }, { status: 404 });
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }
  const body = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const rawTableIds = body.table_ids;
  if (!Array.isArray(rawTableIds) || !rawTableIds.every((id) => typeof id === 'string' && UUID_RE.test(id))) {
    return NextResponse.json({ error: 'invalid_table_ids' }, { status: 400 });
  }

  const updateDuration = Object.prototype.hasOwnProperty.call(body, 'duration_minutes');
  let durationMinutes: number | null = null;
  if (updateDuration && body.duration_minutes !== null) {
    if (
      typeof body.duration_minutes !== 'number' ||
      !Number.isInteger(body.duration_minutes) ||
      body.duration_minutes < 15 ||
      body.duration_minutes > 720
    ) {
      return NextResponse.json({ error: 'invalid_duration' }, { status: 400 });
    }
    durationMinutes = body.duration_minutes;
  }

  const result = await assignReservationTables(
    ctx.admin,
    ctx.restaurantId,
    reservationId,
    {
      tableIds: (rawTableIds as string[]).map((id) => id.toLowerCase()),
      durationMinutes,
      updateDuration,
    },
    ctx.handler.userId,
  );

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, ...(result.conflicts ? { conflicts: result.conflicts } : {}) },
      { status: result.status },
    );
  }
  return NextResponse.json({ reservation: result.reservation });
}
