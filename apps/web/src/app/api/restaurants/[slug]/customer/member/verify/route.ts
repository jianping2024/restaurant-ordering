import { NextResponse } from 'next/server';
import { requireMemberApi, setMemberCookie } from '@/lib/customers/member-context';
import {
  asRecord,
  parseMemberEmail,
  parseMemberJoin,
  parseMemberLinkToken,
  parseMemberOtp,
} from '@/lib/customers/member-rules';
import { verifyMember } from '@/lib/customers/members-server';

export const runtime = 'nodejs';

type Params = { params: { slug: string } };

/** Code typed on the page, or 「确认」 pressed after opening the link → card on this browser. */
export async function POST(req: Request, { params }: Params) {
  const ctx = await requireMemberApi(req, params.slug);
  if (ctx instanceof NextResponse) return ctx;
  const body = asRecord(await req.json().catch(() => null));
  const email = parseMemberEmail(body.email);
  const code = parseMemberOtp(body.code);
  const linkSecret = parseMemberLinkToken(body.token);
  if (!email || (!code && !linkSecret)) {
    return NextResponse.json({ error: 'code_invalid' }, { status: 400 });
  }
  const result = await verifyMember(ctx.admin, ctx.restaurant.id, {
    email,
    proof: linkSecret ? { linkSecret } : { code: code! },
    join: parseMemberJoin(body),
    session: { userAgent: req.headers.get('user-agent') },
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return setMemberCookie(NextResponse.json({ ok: true }), ctx.restaurant.id, result.sessionSecret);
}
