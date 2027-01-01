import { NextResponse } from 'next/server';
import { requireMemberApi } from '@/lib/customers/member-context';
import { asRecord, parseMemberEmail, parseMemberJoin } from '@/lib/customers/member-rules';
import { sendMemberCode } from '@/lib/customers/members-server';
import { parseReservationSource } from '@/lib/reservations/reservation-rules';

export const runtime = 'nodejs';

type Params = { params: { slug: string } };

/** Send a verification e-mail. The answer never tells whether the address already has a card. */
export async function POST(req: Request, { params }: Params) {
  const ctx = await requireMemberApi(req, params.slug);
  if (ctx instanceof NextResponse) return ctx;
  const body = asRecord(await req.json().catch(() => null));
  const email = parseMemberEmail(body.email);
  if (!email) return NextResponse.json({ error: 'invalid_email' }, { status: 400 });
  const { name, locale } = parseMemberJoin(body);
  const result = await sendMemberCode(ctx.admin, ctx.restaurant.id, {
    email,
    locale,
    name,
    source: parseReservationSource(body.source),
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true });
}
