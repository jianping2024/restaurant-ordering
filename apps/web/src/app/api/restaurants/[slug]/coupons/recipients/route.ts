import { NextResponse } from 'next/server';
import { searchCouponRecipients } from '@/lib/coupons/coupons-server';
import { CUSTOMER_SEARCH_MAX_LENGTH } from '@/lib/customers/customer-rules';
import { requireCustomerApi } from '@/lib/customers/staff-context';

export const runtime = 'nodejs';

/** Members who can receive a coupon, for the picker in the issue dialog. */
export async function GET(req: Request, { params }: { params: { slug: string } }) {
  const ctx = await requireCustomerApi(params.slug, 'coupons.issue', { requireProgram: true });
  if (ctx instanceof NextResponse) return ctx;
  const q = (new URL(req.url).searchParams.get('q') ?? '').slice(0, CUSTOMER_SEARCH_MAX_LENGTH);
  const items = await searchCouponRecipients(ctx.admin, ctx.restaurantId, q);
  if (!items) return NextResponse.json({ error: 'customers_load_failed' }, { status: 500 });
  return NextResponse.json({ items });
}
