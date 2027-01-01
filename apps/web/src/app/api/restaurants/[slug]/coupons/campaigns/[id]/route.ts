import { NextResponse } from 'next/server';
import { setCouponCampaignEnabled } from '@/lib/coupons/coupons-server';
import { asRecord } from '@/lib/customers/member-rules';
import { requireCustomerApi } from '@/lib/customers/staff-context';
import { isUuid } from '@/lib/print-agent-auth';

export const runtime = 'nodejs';

/** Start / stop a campaign. Coupons already issued are not touched. */
export async function PATCH(
  req: Request,
  { params }: { params: { slug: string; id: string } },
) {
  const ctx = await requireCustomerApi(params.slug, 'coupons.issue', {
    requireWritable: true,
    requireProgram: true,
  });
  if (ctx instanceof NextResponse) return ctx;
  const { enabled } = asRecord(await req.json().catch(() => null));
  if (!isUuid(params.id) || typeof enabled !== 'boolean') {
    return NextResponse.json({ error: 'campaign_not_found' }, { status: 404 });
  }
  const result = await setCouponCampaignEnabled(
    ctx.admin,
    ctx.restaurantId,
    params.id,
    enabled,
    ctx,
  );
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result.data);
}
