import { NextResponse } from 'next/server';
import { loadCouponDishes } from '@/lib/coupons/coupons-server';
import { requireCustomerApi } from '@/lib/customers/staff-context';

export const runtime = 'nodejs';

/** Dishes for the picker: issuing needs no menu permission. */
export async function GET(_req: Request, { params }: { params: { slug: string } }) {
  const ctx = await requireCustomerApi(params.slug, 'coupons.issue', { requireProgram: true });
  if (ctx instanceof NextResponse) return ctx;
  const items = await loadCouponDishes(ctx.admin, ctx.restaurantId);
  if (!items) return NextResponse.json({ error: 'dishes_load_failed' }, { status: 500 });
  return NextResponse.json({ items });
}
