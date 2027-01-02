import { NextRequest, NextResponse } from 'next/server';
import { isOnlineTakeawayUuid } from '@/lib/online-takeaway/online-takeaway-rules';
import {
  updateOnlineTakeawayOrderStatus,
  type StaffOnlineTakeawayAction,
} from '@/lib/online-takeaway/online-takeaway-server';
import { loadOnlineTakeawayStaffContext } from '@/lib/online-takeaway/staff-context';

const VALID_ACTIONS = new Set<StaffOnlineTakeawayAction>([
  'accept',
  'decline',
  'cancel',
  'mark_ready',
  'complete',
  'collect_payment',
  'reprint_ticket',
  'start_checkout',
]);

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ slug: string; id: string }> },
) {
  const { slug, id } = await context.params;
  if (!isOnlineTakeawayUuid(id)) {
    return NextResponse.json({ error: 'invalid_order_id' }, { status: 400 });
  }
  const ctx = await loadOnlineTakeawayStaffContext(slug, 'dashboard.online_takeaway.manage', {
    requireWritable: true,
  });
  if ('error' in ctx) {
    return NextResponse.json(
      { error: ctx.error, premiumKey: ctx.premiumKey },
      { status: ctx.status },
    );
  }

  let body: {
    action?: string;
    merchantNote?: string | null;
    paymentMethod?: string | null;
    multibancoAmount?: number | null;
  };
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
    paymentMethod: body.paymentMethod,
    multibancoAmount: body.multibancoAmount,
    actorUserId: ctx.handler.userId,
    actorName: ctx.handler.displayName,
    canCheckout: ctx.canCheckout,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json({
    order: result.order,
    ...(result.checkout ? { checkout: result.checkout } : {}),
    ...(result.invoiceTicketId ? { invoiceTicketId: result.invoiceTicketId } : {}),
    ...(result.ticketPrintError ? { ticketPrintError: result.ticketPrintError } : {}),
  });
}
