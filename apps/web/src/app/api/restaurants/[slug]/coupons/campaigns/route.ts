import { NextResponse } from 'next/server';
import { parseCampaignInput } from '@/lib/coupons/coupon-rules';
import { listCouponCampaigns, saveCouponCampaign } from '@/lib/coupons/coupons-server';
import { requireCustomerApi } from '@/lib/customers/staff-context';

export const runtime = 'nodejs';

type Params = { params: { slug: string } };

export async function GET(_req: Request, { params }: Params) {
  const ctx = await requireCustomerApi(params.slug, 'customers.view', { requireProgram: true });
  if (ctx instanceof NextResponse) return ctx;
  const items = await listCouponCampaigns(ctx.admin, ctx.restaurantId);
  if (!items) return NextResponse.json({ error: 'campaigns_load_failed' }, { status: 500 });
  return NextResponse.json({ items });
}

/** Create or change a theme campaign; the page makes the id, so a repeated save stays one campaign. */
export async function POST(req: Request, { params }: Params) {
  const ctx = await requireCustomerApi(params.slug, 'coupons.issue', {
    requireWritable: true,
    requireProgram: true,
  });
  if (ctx instanceof NextResponse) return ctx;
  const parsed = parseCampaignInput(await req.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const result = await saveCouponCampaign(ctx.admin, ctx.restaurantId, parsed.input, ctx);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result.data);
}
