import { NextRequest, NextResponse } from 'next/server';
import { parseOnlineTakeawaySettingsBody } from '@/lib/online-takeaway/online-takeaway-rules';
import {
  loadOnlineTakeawayStore,
  updateOnlineTakeawayStoreSettings,
} from '@/lib/online-takeaway/online-takeaway-server';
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

  const store = await loadOnlineTakeawayStore(ctx.admin, ctx.restaurantId);
  if (!store) {
    return NextResponse.json({ error: 'store_not_found' }, { status: 404 });
  }

  const parsed = parseOnlineTakeawaySettingsBody(body, store.settings);
  if (!parsed.ok) {
    return NextResponse.json(
      { error: 'invalid_setting', field: parsed.field },
      { status: 422 },
    );
  }

  const saved = await updateOnlineTakeawayStoreSettings(ctx.admin, ctx.restaurantId, parsed.settings);
  return NextResponse.json({ settings: saved });
}
