import { NextResponse } from 'next/server';
import { loadStaffAuditActor } from '@/lib/audit';
import { menuDecrementAllowedFromCaps } from '@/lib/order-item-decrement/decrement-policy';
import { decrementOrderItemWithAudit } from '@/lib/order-item-void/decrement-order-item.service';
import { waiterBoardAuthFromRequest } from '@/lib/staff-api-auth';
import { can } from '@/lib/permissions/can';
import { createAdminClient } from '@/lib/supabase/admin';
import { sessionIdBlocksWaiterMutation, sessionBillingResponse } from '@/lib/waiter-session-guard';
import type { Order } from '@/types';

export const runtime = 'nodejs';

export async function POST(
  req: Request,
  { params }: { params: { slug: string; orderId: string } },
) {
  const slug = params.slug;
  const orderId = params.orderId;
  if (!slug || !orderId) {
    return NextResponse.json({ error: 'missing_params' }, { status: 400 });
  }

  const ctx = await waiterBoardAuthFromRequest(req, slug);
  if (!ctx) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  // Also check menu decrement permission
  if (!can(ctx.capabilities, 'orders.menu_decrement')) {
    return NextResponse.json({ error: 'insufficient_permissions' }, { status: 403 });
  }

  let body: {
    item_index?: unknown;
    updated_at?: unknown;
    void_reason?: unknown;
    void_reason_detail?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  const itemIndex = Number(body.item_index);
  if (!Number.isInteger(itemIndex) || itemIndex < 0 || typeof body.updated_at !== 'string') {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }

  const voidReason = typeof body.void_reason === 'string' ? body.void_reason : null;
  const voidReasonDetail =
    typeof body.void_reason_detail === 'string' ? body.void_reason_detail : null;

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return NextResponse.json({ error: 'server_misconfigured' }, { status: 503 });
  }

  const { data: existing, error: findErr } = await admin
    .from('orders')
    .select('id, restaurant_id, updated_at, session_id, table_id, display_name, items, status')
    .eq('id', orderId)
    .maybeSingle();

  if (findErr || !existing || existing.restaurant_id !== ctx.restaurant_id) {
    return NextResponse.json({ error: 'order_not_found' }, { status: 404 });
  }

  if (existing.updated_at !== body.updated_at) {
    return NextResponse.json({ error: 'conflict' }, { status: 409 });
  }

  const sessionId = existing.session_id as string | null | undefined;
  if (sessionId && (await sessionIdBlocksWaiterMutation(admin, sessionId))) {
    return sessionBillingResponse();
  }

  const actor = await loadStaffAuditActor(admin, {
    restaurantId: ctx.restaurant_id,
    userId: ctx.user_id,
    role: ctx.role,
    fallbackEmail: ctx.user_email,
  });

  const menuDecrementAllowed = menuDecrementAllowedFromCaps(ctx.capabilities);

  const result = await decrementOrderItemWithAudit({
    admin,
    restaurantId: ctx.restaurant_id,
    actor,
    orderId,
    existing: {
      items: (existing.items || []) as Order['items'],
      updated_at: existing.updated_at as string,
      session_id: existing.session_id as string | null,
      table_id: existing.table_id as string | null,
      display_name: existing.display_name as string | null,
      status: existing.status as Order['status'],
    },
    itemIndex,
    menuDecrementAllowed,
    voidReason,
    voidReasonDetail,
  });

  if (!result.ok) {
    if (result.code === 'menu_decrement_not_allowed') {
      return NextResponse.json({ error: result.code }, { status: 403 });
    }
    if (
      result.code === 'reason_required' ||
      result.code === 'invalid_reason' ||
      result.code === 'reason_detail_required'
    ) {
      return NextResponse.json({ error: result.code }, { status: 400 });
    }
    if (result.code === 'claimed_by_ticket') {
      return NextResponse.json(
        { error: 'claimed_by_ticket', line_keys: result.lineKeys },
        { status: 409 },
      );
    }
    if (result.code === 'conflict') {
      return NextResponse.json({ error: 'conflict' }, { status: 409 });
    }
    return NextResponse.json({ error: result.code }, { status: 400 });
  }

  return NextResponse.json({ ok: true, order: result.order, outcome: result.outcome });
}
