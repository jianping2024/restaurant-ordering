import { NextResponse } from 'next/server';
import { parseCustomerNotesBody } from '@/lib/customers/customer-rules';
import { loadCustomerDetail, updateCustomerNotes } from '@/lib/customers/customers-server';
import { requireCustomerApi } from '@/lib/customers/staff-context';
import { loadCustomerLoyaltySummary } from '@/lib/loyalty/loyalty-server';
import { isUuid } from '@/lib/print-agent-auth';

export const runtime = 'nodejs';

type Params = { params: { slug: string; id: string } };

/** 客户 360. */
export async function GET(_req: Request, { params }: Params) {
  const ctx = await requireCustomerApi(params.slug, 'customers.view', { requireProgram: true });
  if (ctx instanceof NextResponse) return ctx;
  if (!isUuid(params.id)) {
    return NextResponse.json({ error: 'customer_not_found' }, { status: 404 });
  }
  const result = await loadCustomerDetail(ctx.admin, ctx.restaurantId, params.id);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  const loyalty =
    result.customer.enrollment_status === 'member'
      ? await loadCustomerLoyaltySummary(ctx.admin, ctx.restaurantId, params.id)
      : null;
  return NextResponse.json({ customer: result.customer, logs: result.logs, loyalty });
}

/** Front-of-house tags + preference note. */
export async function PATCH(req: Request, { params }: Params) {
  const ctx = await requireCustomerApi(params.slug, 'customers.manage', {
    requireWritable: true,
    requireProgram: true,
  });
  if (ctx instanceof NextResponse) return ctx;
  if (!isUuid(params.id)) {
    return NextResponse.json({ error: 'customer_not_found' }, { status: 404 });
  }
  const notes = parseCustomerNotesBody(await req.json().catch(() => null));
  if (!notes) return NextResponse.json({ error: 'invalid_customer_notes' }, { status: 400 });
  const result = await updateCustomerNotes(
    ctx.admin,
    ctx.restaurantId,
    params.id,
    notes,
    ctx.handler,
  );
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true });
}
