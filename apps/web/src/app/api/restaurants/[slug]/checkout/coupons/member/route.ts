import { NextResponse } from 'next/server';
import { checkoutErrorResponse } from '@/lib/checkout-error-response';
import {
  parseCouponOwner,
  requireCheckoutCouponApi,
  resolveCouponOwner,
} from '@/lib/coupons/checkout-coupons-server';
import { loadMemberCoupons } from '@/lib/coupons/coupons-server';

export const runtime = 'nodejs';

/** The member who shows a card or code at the till, and the coupons they can use now. */
export async function POST(req: Request, { params }: { params: { slug: string } }) {
  const ctx = await requireCheckoutCouponApi(req, params.slug);
  if (ctx instanceof NextResponse) return ctx;
  const owner = parseCouponOwner(ctx.body);
  if (!owner) return checkoutErrorResponse('coupon_requires_card_or_code');
  const found = await resolveCouponOwner(ctx, owner);
  if (!found.ok) return NextResponse.json({ error: found.error }, { status: found.status });
  const coupons = await loadMemberCoupons(
    ctx.admin,
    ctx.restaurantId,
    found.customer.id,
    'usable',
  );
  if (!coupons) return checkoutErrorResponse('fetch_failed');
  return NextResponse.json({ customer: found.customer, ...coupons });
}
