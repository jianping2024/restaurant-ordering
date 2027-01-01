import { NextResponse } from 'next/server';
import { loadGuestCoupons } from '@/lib/coupons/coupons-server';
import { requireActiveMemberApi } from '@/lib/customers/member-context';
import { DEPENDENCY_UNAVAILABLE } from '@/lib/dependency-unavailable';

export const runtime = 'nodejs';

/** 「我的优惠券」: the coupons of the card on this phone. */
export async function GET(req: Request, { params }: { params: { slug: string } }) {
  const ctx = await requireActiveMemberApi(req, params.slug);
  if (ctx instanceof NextResponse) return ctx;
  const items = await loadGuestCoupons(ctx.admin, ctx.restaurant.id, ctx.session.customerId);
  if (!items) return NextResponse.json({ error: DEPENDENCY_UNAVAILABLE }, { status: 503 });
  return NextResponse.json({ items }, { headers: { 'Cache-Control': 'no-store' } });
}
