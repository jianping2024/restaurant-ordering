import { NextResponse } from 'next/server';
import { staffAuthFromRequest } from '@/lib/staff-api-auth';
import { fetchKitchenBoard, fetchKitchenBoardLive } from '@/lib/staff-board';
import { createAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';

export async function GET(
  req: Request,
  { params }: { params: { slug: string } },
) {
  const slug = params.slug;
  if (!slug) {
    return NextResponse.json({ error: 'missing_slug' }, { status: 400 });
  }

  const ctx = await staffAuthFromRequest(req, slug, 'floor.kitchen_board.view');
  if (!ctx) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return NextResponse.json({ error: 'server_misconfigured' }, { status: 503 });
  }

  const scope = new URL(req.url).searchParams.get('scope') === 'live' ? 'live' : 'full';
  if (scope === 'live') {
    const live = await fetchKitchenBoardLive(admin, ctx.restaurant_id);
    return NextResponse.json(
      {
        scope: 'live' as const,
        orders: live.orders,
        menu_catalog_by_id: live.menu_catalog_by_id,
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  }

  const board = await fetchKitchenBoard(admin, ctx.restaurant_id);

  return NextResponse.json(
    {
      scope: 'full' as const,
      orders: board.orders,
      activeTableIds: board.activeTableIds,
      tables: board.tables,
      kitchen_ready_after_minutes: board.kitchen_ready_after_minutes,
      menu_catalog_by_id: board.menu_catalog_by_id,
    },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
