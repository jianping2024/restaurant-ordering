import { NextRequest, NextResponse } from 'next/server';
import {
  normalizeOnlineTakeawaySettings,
  onlineTakeawaySettingsToDbJson,
} from '@/lib/online-takeaway/online-takeaway-rules';
import { loadOnlineTakeawayStore } from '@/lib/online-takeaway/online-takeaway-server';
import { loadOnlineTakeawayStaffContext } from '@/lib/online-takeaway/staff-context';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const ctx = await loadOnlineTakeawayStaffContext(slug, 'dashboard.online_takeaway.manage', {
    requireWritable: true,
  });
  if ('error' in ctx) {
    return NextResponse.json(
      { error: ctx.error, premiumKey: ctx.premiumKey },
      { status: ctx.status },
    );
  }

  let body: { packagingFeeEur?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  const fee = Number(body.packagingFeeEur);
  if (!Number.isFinite(fee) || fee < 0 || fee > 50) {
    return NextResponse.json({ error: 'invalid_packaging_fee' }, { status: 422 });
  }

  const store = await loadOnlineTakeawayStore(ctx.admin, ctx.restaurantId);
  if (!store) {
    return NextResponse.json({ error: 'store_not_found' }, { status: 404 });
  }

  const nextSettings = normalizeOnlineTakeawaySettings({
    ...store.settings,
    packagingFeeEur: Number(fee.toFixed(2)),
  });

  const { error } = await ctx.admin
    .from('restaurants')
    .update({ online_takeaway_settings: onlineTakeawaySettingsToDbJson(nextSettings) })
    .eq('id', ctx.restaurantId);

  if (error) {
    return NextResponse.json({ error: 'update_failed' }, { status: 500 });
  }

  return NextResponse.json({ settings: nextSettings });
}
