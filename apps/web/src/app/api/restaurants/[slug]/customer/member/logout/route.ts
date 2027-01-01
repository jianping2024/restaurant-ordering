import { NextResponse } from 'next/server';
import { requireMemberApi, setMemberCookie } from '@/lib/customers/member-context';
import { endMemberSession } from '@/lib/customers/members-server';

export const runtime = 'nodejs';

type Params = { params: { slug: string } };

/** Forget the card on this browser; the card itself stays valid. */
export async function POST(req: Request, { params }: Params) {
  const ctx = await requireMemberApi(req, params.slug);
  if (ctx instanceof NextResponse) return ctx;
  if (ctx.session && !(await endMemberSession(ctx.admin, ctx.session.id))) {
    return NextResponse.json({ error: 'member_update_failed' }, { status: 500 });
  }
  return setMemberCookie(NextResponse.json({ ok: true }), ctx.restaurant.id, null);
}
