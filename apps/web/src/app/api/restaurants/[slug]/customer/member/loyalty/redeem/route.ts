import { NextResponse } from 'next/server';
import { requireActiveMemberApi } from '@/lib/customers/member-context';
import { parseRedeemTierInput } from '@/lib/loyalty/loyalty-rules';
import { redeemLoyaltyTier } from '@/lib/loyalty/loyalty-server';

export const runtime = 'nodejs';

/** Guest actively taps Redeem to convert points into a coupon. */
export async function POST(req: Request, { params }: { params: { slug: string } }) {
  const ctx = await requireActiveMemberApi(req, params.slug);
  if (ctx instanceof NextResponse) return ctx;
  const parsed = parseRedeemTierInput(await req.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const result = await redeemLoyaltyTier(
    ctx.admin,
    ctx.restaurant.id,
    ctx.session.customerId,
    parsed.tierId,
    parsed.requestId,
  );
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, balance: result.balance },
      { status: result.status },
    );
  }
  return NextResponse.json(result.data);
}
