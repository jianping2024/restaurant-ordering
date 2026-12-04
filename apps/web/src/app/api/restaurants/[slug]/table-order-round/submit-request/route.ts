import { NextResponse } from 'next/server';
import { verifyGuestOrderGeoGate } from '@/lib/order-submit-gate';
import { armTableOrderRoundDeadlineFinalize } from '@/lib/table-order-round/deadline-finalize-runtime';
import { submitRequest } from '@/lib/table-order-round/service';
import {
  loadTableOrderRoundContext,
  roundSnapshotJson,
} from '@/lib/table-order-round/request-context';
import {
  evaluateGuestOrderStopForRestaurant,
  guestOrderStopBlockResponse,
} from '@/lib/guest-order-stop-server';

export const runtime = 'nodejs';

export async function POST(req: Request, { params }: { params: { slug: string } }) {
  let body: {
    table_id?: unknown;
    guest_client_id?: unknown;
    latitude?: unknown;
    longitude?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  const loaded = await loadTableOrderRoundContext({
    slug: params.slug,
    tableIdRaw: body.table_id,
    guestClientIdRaw: body.guest_client_id,
    requireGuestClient: true,
  });
  if (!loaded.ok) return loaded.response;
  const { ctx } = loaded;

  const gate = verifyGuestOrderGeoGate({
    req,
    restaurant: ctx.restaurant,
    orderingChannel: ctx.writeContext.session.ordering_channel,
    body,
  });
  if (!gate.ok) {
    return NextResponse.json({ error: gate.error }, { status: gate.status });
  }

  if (ctx.writeContext.session.ordering_channel !== 'takeaway') {
    const stop = await evaluateGuestOrderStopForRestaurant(
      ctx.admin,
      ctx.restaurant.restaurantId,
    );
    if (stop.blocked) {
      return NextResponse.json(guestOrderStopBlockResponse(stop), { status: 403 });
    }
  }

  const result = await submitRequest({
    admin: ctx.admin,
    restaurantId: ctx.restaurant.restaurantId,
    sessionId: ctx.writeContext.session.id as string,
    guestClientId: ctx.guestClientId!,
    settings: ctx.settings,
    liveGuestCount: ctx.liveGuestCount,
    sessionOrders: ctx.writeContext.sessionOrders,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  const round = result.data.snapshot.round;
  if (
    round &&
    round.status === 'pending_confirm' &&
    typeof round.submit_deadline_at === 'string' &&
    round.submit_deadline_at
  ) {
    armTableOrderRoundDeadlineFinalize({
      restaurantId: ctx.restaurant.restaurantId,
      sessionId: ctx.writeContext.session.id as string,
      submitDeadlineAt: round.submit_deadline_at,
    });
  }

  return NextResponse.json(roundSnapshotJson(result.data.snapshot));
}
