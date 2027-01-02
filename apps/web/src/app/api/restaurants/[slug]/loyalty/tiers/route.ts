import { NextResponse } from 'next/server';
import { requireCustomerApi } from '@/lib/customers/staff-context';
import { parseLoyaltyTierInput } from '@/lib/loyalty/loyalty-rules';
import { saveLoyaltyTier } from '@/lib/loyalty/loyalty-server';

export const runtime = 'nodejs';

export async function POST(req: Request, { params }: { params: { slug: string } }) {
  const ctx = await requireCustomerApi(params.slug, 'coupons.settings', {
    requireProgram: true,
    requireWritable: true,
  });
  if (ctx instanceof NextResponse) return ctx;
  const parsed = parseLoyaltyTierInput(await req.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const result = await saveLoyaltyTier(ctx.admin, ctx.restaurantId, parsed.input, ctx.handler);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json(result.data);
}
