import { NextResponse } from 'next/server';
import { requireCustomerApi } from '@/lib/customers/staff-context';
import { DEPENDENCY_UNAVAILABLE } from '@/lib/dependency-unavailable';
import { parseManualPointsAdjust } from '@/lib/loyalty/loyalty-rules';
import { adjustLoyaltyPoints, loadCustomerLoyaltySummary } from '@/lib/loyalty/loyalty-server';
import { parseTableIdParam as parseUuid } from '@/lib/restaurant-tables';

export const runtime = 'nodejs';

export async function GET(_req: Request, { params }: { params: { slug: string; id: string } }) {
  const ctx = await requireCustomerApi(params.slug, 'customers.view', { requireProgram: true });
  if (ctx instanceof NextResponse) return ctx;
  const customerId = parseUuid(params.id);
  if (!customerId) return NextResponse.json({ error: 'customer_not_found' }, { status: 404 });
  const summary = await loadCustomerLoyaltySummary(ctx.admin, ctx.restaurantId, customerId);
  if (!summary) return NextResponse.json({ error: DEPENDENCY_UNAVAILABLE }, { status: 503 });
  return NextResponse.json(summary, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: Request, { params }: { params: { slug: string; id: string } }) {
  const ctx = await requireCustomerApi(params.slug, 'coupons.issue', {
    requireProgram: true,
    requireWritable: true,
  });
  if (ctx instanceof NextResponse) return ctx;
  const customerId = parseUuid(params.id);
  if (!customerId) return NextResponse.json({ error: 'customer_not_found' }, { status: 404 });
  const parsed = parseManualPointsAdjust(await req.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const result = await adjustLoyaltyPoints(
    ctx.admin,
    ctx.restaurantId,
    customerId,
    { delta: parsed.delta, note: parsed.note, requestId: parsed.requestId },
    { handler: ctx.handler, capabilities: ctx.capabilities },
  );
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, limit: result.limit, balance: result.balance },
      { status: result.status },
    );
  }
  return NextResponse.json(result.data);
}
