import { NextResponse } from 'next/server';
import { requireMemberApi } from '@/lib/customers/member-context';
import { asRecord, parseMemberLinkToken } from '@/lib/customers/member-rules';
import { previewMemberLink } from '@/lib/customers/members-server';
import { DEPENDENCY_UNAVAILABLE } from '@/lib/dependency-unavailable';

export const runtime = 'nodejs';

type Params = { params: { slug: string } };

/** What an e-mail link is for. Changes nothing; POST keeps the token out of URLs and logs. */
export async function POST(req: Request, { params }: Params) {
  const ctx = await requireMemberApi(req, params.slug);
  if (ctx instanceof NextResponse) return ctx;
  const secret = parseMemberLinkToken(asRecord(await req.json().catch(() => null)).token);
  if (!secret) return NextResponse.json({ error: 'link_invalid' }, { status: 404 });
  try {
    const preview = await previewMemberLink(ctx.admin, ctx.restaurant.id, secret);
    if (!preview) return NextResponse.json({ error: 'link_invalid' }, { status: 404 });
    return NextResponse.json(preview);
  } catch {
    return NextResponse.json({ error: DEPENDENCY_UNAVAILABLE }, { status: 503 });
  }
}
