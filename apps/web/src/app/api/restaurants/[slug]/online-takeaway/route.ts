import { NextResponse } from 'next/server';
import {
  listOnlineTakeawayOrders,
  loadOnlineTakeawayStore,
} from '@/lib/online-takeaway/online-takeaway-server';
import { loadOnlineTakeawayStaffContext } from '@/lib/online-takeaway/staff-context';

export async function GET(
  _req: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const ctx = await loadOnlineTakeawayStaffContext(slug, 'dashboard.online_takeaway.view');
  if ('error' in ctx) {
    return NextResponse.json(
      { error: ctx.error, premiumKey: ctx.premiumKey },
      { status: ctx.status },
    );
  }

  try {
    const [orders, store] = await Promise.all([
      listOnlineTakeawayOrders(ctx.admin, ctx.restaurantId),
      loadOnlineTakeawayStore(ctx.admin, ctx.restaurantId),
    ]);

    return NextResponse.json({
      orders,
      onlinePaused: store?.onlinePaused ?? false,
      settings: store?.settings ?? null,
      canCheckout: ctx.canCheckout,
      canPrintInvoice: ctx.canPrintInvoice,
    });
  } catch {
    return NextResponse.json({ error: 'fetch_failed' }, { status: 500 });
  }
}
