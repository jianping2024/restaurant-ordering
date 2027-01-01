import { NextResponse } from 'next/server';
import { identifyCustomerForStaff } from '@/lib/customers/identify-request';
import { asRecord } from '@/lib/customers/member-rules';
import { requireCustomerApi } from '@/lib/customers/staff-context';

export const runtime = 'nodejs';

/** Scanned card, 6-character code or phone number → customer. POST keeps them out of URLs. */
export async function POST(req: Request, { params }: { params: { slug: string } }) {
  const ctx = await requireCustomerApi(params.slug, 'customers.view', { requireProgram: true });
  if (ctx instanceof NextResponse) return ctx;
  const { input } = asRecord(await req.json().catch(() => null));
  const result = await identifyCustomerForStaff(
    ctx.admin,
    ctx.restaurantId,
    ctx.handler.userId,
    input,
  );
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result.customer);
}
