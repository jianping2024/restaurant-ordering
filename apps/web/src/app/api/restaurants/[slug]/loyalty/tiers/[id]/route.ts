import { NextResponse } from 'next/server';
import { requireCustomerApi } from '@/lib/customers/staff-context';
import { setLoyaltyTierEnabled } from '@/lib/loyalty/loyalty-server';
import { parseTableIdParam as parseUuid } from '@/lib/restaurant-tables';

export const runtime = 'nodejs';

export async function PATCH(req: Request, { params }: { params: { slug: string; id: string } }) {
  const ctx = await requireCustomerApi(params.slug, 'coupons.settings', {
    requireProgram: true,
    requireWritable: true,
  });
  if (ctx instanceof NextResponse) return ctx;
  const tierId = parseUuid(params.id);
  const body = (await req.json().catch(() => null)) as { enabled?: unknown } | null;
  if (!tierId || typeof body?.enabled !== 'boolean') {
    return NextResponse.json({ error: 'invalid_tier' }, { status: 400 });
  }
  const result = await setLoyaltyTierEnabled(
    ctx.admin,
    ctx.restaurantId,
    tierId,
    body.enabled,
    ctx.handler,
  );
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json(result.data);
}
