import { NextRequest, NextResponse } from 'next/server';
import { setOnlineTakeawayPaused } from '@/lib/online-takeaway/online-takeaway-server';
import { loadOnlineTakeawayStaffContext } from '@/lib/online-takeaway/staff-context';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const ctx = await loadOnlineTakeawayStaffContext(slug, 'dashboard.online_takeaway.online.manage', {
    requireWritable: true,
  });
  if ('error' in ctx) {
    return NextResponse.json(
      { error: ctx.error, premiumKey: ctx.premiumKey },
      { status: ctx.status },
    );
  }

  let body: { paused?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  if (typeof body.paused !== 'boolean') {
    return NextResponse.json({ error: 'invalid_paused' }, { status: 422 });
  }

  const paused = await setOnlineTakeawayPaused(ctx.admin, ctx.restaurantId, body.paused);
  return NextResponse.json({ onlinePaused: paused });
}
