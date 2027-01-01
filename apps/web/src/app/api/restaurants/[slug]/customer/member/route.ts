import { NextResponse } from 'next/server';
import {
  renewMemberCookie,
  requireActiveMemberApi,
  requireMemberApi,
} from '@/lib/customers/member-context';
import { parseMemberProfile } from '@/lib/customers/member-rules';
import { loadMemberState, updateMemberProfile } from '@/lib/customers/members-server';
import { calendarDateInTimezone } from '@/lib/zoned-time';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { params: { slug: string } };

/** Who this browser is, with the card when it is a member. */
export async function GET(req: Request, { params }: Params) {
  const ctx = await requireMemberApi(req, params.slug);
  if (ctx instanceof NextResponse) return ctx;
  const result = await loadMemberState(ctx.admin, ctx.restaurant.id, ctx.session);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return renewMemberCookie(NextResponse.json(result.state), ctx.restaurant.id, ctx.session);
}

/** The member's own details. */
export async function PATCH(req: Request, { params }: Params) {
  const ctx = await requireActiveMemberApi(req, params.slug);
  if (ctx instanceof NextResponse) return ctx;
  const parsed = parseMemberProfile(
    await req.json().catch(() => null),
    calendarDateInTimezone(new Date(), ctx.restaurant.timezone),
  );
  if (!parsed.ok) {
    return NextResponse.json({ error: 'invalid_member_profile', field: parsed.field }, { status: 400 });
  }
  const result = await updateMemberProfile(
    ctx.admin,
    ctx.restaurant.id,
    ctx.session.customerId,
    parsed.input,
  );
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true });
}
