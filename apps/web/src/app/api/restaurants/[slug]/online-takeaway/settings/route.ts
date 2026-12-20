import { NextRequest, NextResponse } from 'next/server';
import { normalizeOnlineTakeawaySettings } from '@/lib/online-takeaway/online-takeaway-rules';
import { updateOnlineTakeawayStoreSettings } from '@/lib/online-takeaway/online-takeaway-server';
import { loadOnlineTakeawayStaffContext } from '@/lib/online-takeaway/staff-context';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const ctx = await loadOnlineTakeawayStaffContext(slug, 'settings.online_takeaway.manage', {
    requireWritable: true,
  });
  if ('error' in ctx) {
    return NextResponse.json(
      { error: ctx.error, premiumKey: ctx.premiumKey },
      { status: ctx.status },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  const normalized = normalizeOnlineTakeawaySettings(body);
  const saved = await updateOnlineTakeawayStoreSettings(ctx.admin, ctx.restaurantId, normalized);
  return NextResponse.json({ settings: saved });
}
