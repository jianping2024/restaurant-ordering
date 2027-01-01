import { NextResponse } from 'next/server';
import { CUSTOMER_SEARCH_MAX_LENGTH } from '@/lib/customers/customer-rules';
import { searchCustomers } from '@/lib/customers/customers-server';
import { requireCustomerApi } from '@/lib/customers/staff-context';
import { parseListPageParams } from '@/lib/paginate-list';
import { can } from '@/lib/permissions/can';

export const runtime = 'nodejs';

/** Customer list / search. Ops switch off: erase-only — `customers.manage`, identity fields only. */
export async function GET(req: Request, { params }: { params: { slug: string } }) {
  const ctx = await requireCustomerApi(params.slug, 'customers.view');
  if (ctx instanceof NextResponse) return ctx;
  const { enabled } = ctx.program;
  if (!enabled && !can(ctx.capabilities, 'customers.manage')) {
    return NextResponse.json({ error: 'customer_program_disabled' }, { status: 403 });
  }

  const search = new URL(req.url).searchParams;
  const result = await searchCustomers(ctx.admin, ctx.restaurantId, {
    q: (search.get('q') ?? '').slice(0, CUSTOMER_SEARCH_MAX_LENGTH),
    ...parseListPageParams(search),
    full: enabled,
  });
  if (!result) return NextResponse.json({ error: 'customers_load_failed' }, { status: 500 });
  return NextResponse.json(result);
}
