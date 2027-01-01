import { NextResponse } from 'next/server';
import { requireActiveMemberApi, setMemberCookie } from '@/lib/customers/member-context';
import { reportMemberCardLost } from '@/lib/customers/members-server';

export const runtime = 'nodejs';

type Params = { params: { slug: string } };

/** Phone lost: every card, code and browser of this member stops working, this one included. */
export async function POST(req: Request, { params }: Params) {
  const ctx = await requireActiveMemberApi(req, params.slug);
  if (ctx instanceof NextResponse) return ctx;
  const result = await reportMemberCardLost(ctx.admin, ctx.restaurant.id, ctx.session.customerId);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return setMemberCookie(NextResponse.json({ ok: true }), ctx.restaurant.id, null);
}
