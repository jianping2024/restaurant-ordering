import { NextResponse } from 'next/server';
import { parseCouponSettings } from '@/lib/coupons/coupon-rules';
import { loadCouponSettings, saveCouponSettings } from '@/lib/coupons/coupons-server';
import { requireCustomerApi } from '@/lib/customers/staff-context';

export const runtime = 'nodejs';

type Params = { params: { slug: string } };

export async function GET(_req: Request, { params }: Params) {
  const ctx = await requireCustomerApi(params.slug, 'coupons.settings', { requireProgram: true });
  if (ctx instanceof NextResponse) return ctx;
  const settings = await loadCouponSettings(ctx.admin, ctx.restaurantId);
  if (!settings) return NextResponse.json({ error: 'settings_load_failed' }, { status: 500 });
  return NextResponse.json(settings);
}

export async function PATCH(req: Request, { params }: Params) {
  const ctx = await requireCustomerApi(params.slug, 'coupons.settings', {
    requireWritable: true,
    requireProgram: true,
  });
  if (ctx instanceof NextResponse) return ctx;
  const settings = parseCouponSettings(await req.json().catch(() => null));
  if (!settings) return NextResponse.json({ error: 'invalid_coupon_settings' }, { status: 400 });
  if (!(await saveCouponSettings(ctx.admin, ctx.restaurantId, settings, ctx.handler))) {
    return NextResponse.json({ error: 'coupon_action_failed' }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
