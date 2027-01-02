import { NextResponse } from 'next/server';
import { requireActiveMemberApi } from '@/lib/customers/member-context';
import { DEPENDENCY_UNAVAILABLE } from '@/lib/dependency-unavailable';
import { loadMemberLoyaltyView } from '@/lib/loyalty/loyalty-server';

export const runtime = 'nodejs';

/** Guest member loyalty view: points balance, active reward menu, recent ledger. */
export async function GET(req: Request, { params }: { params: { slug: string } }) {
  const ctx = await requireActiveMemberApi(req, params.slug);
  if (ctx instanceof NextResponse) return ctx;
  const view = await loadMemberLoyaltyView(ctx.admin, ctx.restaurant.id, ctx.session.customerId);
  if (!view) return NextResponse.json({ error: DEPENDENCY_UNAVAILABLE }, { status: 503 });
  return NextResponse.json(view, { headers: { 'Cache-Control': 'no-store' } });
}
