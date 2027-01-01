import { NextResponse } from 'next/server';
import { anonymizeCustomer } from '@/lib/customers/customers-server';
import { requireCustomerApi } from '@/lib/customers/staff-context';
import { isUuid } from '@/lib/print-agent-auth';

export const runtime = 'nodejs';

type Params = { params: { slug: string; id: string } };

async function handle(slug: string, id: string, options: { execute: boolean; includeUnlinked: boolean }) {
  // Erasure stays available with the Ops switch off and for suspended stores (GDPR).
  const ctx = await requireCustomerApi(slug, 'customers.manage');
  if (ctx instanceof NextResponse) return ctx;
  if (!isUuid(id)) return NextResponse.json({ error: 'customer_not_found' }, { status: 404 });
  const result = await anonymizeCustomer(ctx.admin, ctx.restaurantId, id, options, ctx.handler);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result.result);
}

/** What blocks it (open bookings / orders), or which same-phone records are not linked. */
export async function GET(_req: Request, { params }: Params) {
  return handle(params.slug, params.id, { execute: false, includeUnlinked: false });
}

export async function POST(req: Request, { params }: Params) {
  const body = (await req.json().catch(() => null)) as { include_unlinked?: unknown } | null;
  return handle(params.slug, params.id, {
    execute: true,
    includeUnlinked: body?.include_unlinked === true,
  });
}
