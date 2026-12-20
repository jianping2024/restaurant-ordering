import { NextRequest, NextResponse } from 'next/server';
import {
  updateOnlineTakeawayOrderStatus,
  type StaffOnlineTakeawayAction,
} from '@/lib/online-takeaway/online-takeaway-server';
import { loadOnlineTakeawayStaffContext } from '@/lib/online-takeaway/staff-context';

const VALID_ACTIONS = new Set<StaffOnlineTakeawayAction>([
  'accept',
  'decline',
  'mark_ready',
  'complete',
]);

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ slug: string; id: string }> },
) {
  const { slug, id } = await context.params;
  const ctx = await loadOnlineTakeawayStaffContext(slug, 'dashboard.online_takeaway.manage', {
    requireWritable: true,
  });
  if ('error' in ctx) {
    return NextResponse.json(
      { error: ctx.error, premiumKey: ctx.premiumKey },
      { status: ctx.status },
    );
  }

  let body: { action?: string; merchantNote?: string | null };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  const action = body.action as StaffOnlineTakeawayAction;
  if (!VALID_ACTIONS.has(action)) {
    return NextResponse.json({ error: 'invalid_action' }, { status: 422 });
  }

  const result = await updateOnlineTakeawayOrderStatus(ctx.admin, {
    restaurantId: ctx.restaurantId,
    orderId: id,
    action,
    merchantNote: body.merchantNote,
    actorUserId: ctx.handler.userId,
    actorName: ctx.handler.displayName,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json({ order: result.order });
}
