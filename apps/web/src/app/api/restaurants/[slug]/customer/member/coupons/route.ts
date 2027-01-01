import { NextResponse } from 'next/server';
import { loadMemberCoupons } from '@/lib/coupons/coupons-server';
import { requireActiveMemberApi } from '@/lib/customers/member-context';
import { DEPENDENCY_UNAVAILABLE } from '@/lib/dependency-unavailable';

export const runtime = 'nodejs';

/** The coupons of the card on this phone: 「我的优惠券」 and the choice at checkout. */
export async function GET(req: Request, { params }: { params: { slug: string } }) {
  const ctx = await requireActiveMemberApi(req, params.slug);
  if (ctx instanceof NextResponse) return ctx;
  const coupons = await loadMemberCoupons(
    ctx.admin,
    ctx.restaurant.id,
    ctx.session.customerId,
    null,
  );
  if (!coupons) return NextResponse.json({ error: DEPENDENCY_UNAVAILABLE }, { status: 503 });
  return NextResponse.json(coupons, { headers: { 'Cache-Control': 'no-store' } });
}
