import { NextResponse } from 'next/server';
import { isCouponFilter, parseIssueInput } from '@/lib/coupons/coupon-rules';
import { issueCoupons, searchCoupons } from '@/lib/coupons/coupons-server';
import { CUSTOMER_SEARCH_MAX_LENGTH } from '@/lib/customers/customer-rules';
import { requireCustomerApi } from '@/lib/customers/staff-context';
import { parseListPageParams } from '@/lib/paginate-list';
import { isUuid } from '@/lib/print-agent-auth';

export const runtime = 'nodejs';

type Params = { params: { slug: string } };

/** Coupon list: whole store, or one customer (`customer_id`). */
export async function GET(req: Request, { params }: Params) {
  const ctx = await requireCustomerApi(params.slug, 'customers.view', { requireProgram: true });
  if (ctx instanceof NextResponse) return ctx;
  const search = new URL(req.url).searchParams;
  const customerId = search.get('customer_id');
  if (customerId !== null && !isUuid(customerId)) {
    return NextResponse.json({ error: 'customer_not_found' }, { status: 404 });
  }
  const filter = search.get('filter');
  const { page, pageSize } = parseListPageParams(search);
  const result = await searchCoupons(ctx.admin, ctx.restaurantId, {
    customerId,
    q: (search.get('q') ?? '').slice(0, CUSTOMER_SEARCH_MAX_LENGTH),
    filter: isCouponFilter(filter) ? filter : null,
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });
  if (!result) return NextResponse.json({ error: 'coupons_load_failed' }, { status: 500 });
  return NextResponse.json(result);
}

/** Issue coupons, by hand or from a campaign; `execute: false` only previews. */
export async function POST(req: Request, { params }: Params) {
  const ctx = await requireCustomerApi(params.slug, 'coupons.issue', {
    requireWritable: true,
    requireProgram: true,
  });
  if (ctx instanceof NextResponse) return ctx;
  const parsed = parseIssueInput(await req.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const result = await issueCoupons(ctx.admin, ctx.restaurantId, parsed.input, ctx);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result.data);
}
