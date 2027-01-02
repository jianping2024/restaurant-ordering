import { NextResponse } from 'next/server';
import { requireCustomerApi } from '@/lib/customers/staff-context';
import { DEPENDENCY_UNAVAILABLE } from '@/lib/dependency-unavailable';
import { parseLoyaltyRules } from '@/lib/loyalty/loyalty-rules';
import { loadLoyaltyAdminConfig, saveLoyaltyRules } from '@/lib/loyalty/loyalty-server';

export const runtime = 'nodejs';

export async function GET(_req: Request, { params }: { params: { slug: string } }) {
  const ctx = await requireCustomerApi(params.slug, 'customers.view', { requireProgram: true });
  if (ctx instanceof NextResponse) return ctx;
  const config = await loadLoyaltyAdminConfig(ctx.admin, ctx.restaurantId);
  if (!config) return NextResponse.json({ error: DEPENDENCY_UNAVAILABLE }, { status: 503 });
  return NextResponse.json(config, { headers: { 'Cache-Control': 'no-store' } });
}

export async function PATCH(req: Request, { params }: { params: { slug: string } }) {
  const ctx = await requireCustomerApi(params.slug, 'coupons.settings', {
    requireProgram: true,
    requireWritable: true,
  });
  if (ctx instanceof NextResponse) return ctx;
  const rules = parseLoyaltyRules(await req.json().catch(() => null));
  if (!rules) return NextResponse.json({ error: 'invalid_loyalty_rule' }, { status: 400 });
  const result = await saveLoyaltyRules(ctx.admin, ctx.restaurantId, rules, ctx.handler);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json(result.data);
}
