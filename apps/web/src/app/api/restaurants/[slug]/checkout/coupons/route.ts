import { NextResponse } from 'next/server';
import { checkoutErrorResponse } from '@/lib/checkout-error-response';
import { parseCouponIds } from '@/lib/coupons/coupon-rules';
import {
  changeCheckoutCoupons,
  parseCouponOwner,
  requireCheckoutCouponApi,
} from '@/lib/coupons/checkout-coupons-server';

export const runtime = 'nodejs';

/** Staff add, swap or remove coupons on a called bill. */
export async function POST(req: Request, { params }: { params: { slug: string } }) {
  const ctx = await requireCheckoutCouponApi(req, params.slug);
  if (ctx instanceof NextResponse) return ctx;
  const addIds = parseCouponIds(ctx.body.add);
  const removeIds = parseCouponIds(ctx.body.remove);
  if (!addIds || !removeIds) return checkoutErrorResponse('invalid_request');
  const result = await changeCheckoutCoupons(ctx, {
    addIds,
    removeIds,
    owner: parseCouponOwner(ctx.body),
    replaceDiscount: ctx.body.replace_discount === true,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true });
}
