import { NextResponse } from 'next/server';
import {
  asRecord,
  parseMemberEmail,
  parseMemberLocale,
  parseMemberOtp,
} from '@/lib/customers/member-rules';
import { sendMemberCode, verifyMember } from '@/lib/customers/members-server';
import { requireCustomerApi } from '@/lib/customers/staff-context';
import { isUuid } from '@/lib/print-agent-auth';

export const runtime = 'nodejs';

type Params = { params: { slug: string; id: string } };

/**
 * Rebind a member's e-mail after checking them in person. Without `code`: send the code to the
 * new address. With `code` (read out by the member): complete the change.
 */
export async function POST(req: Request, { params }: Params) {
  const ctx = await requireCustomerApi(params.slug, 'customers.email_change', {
    requireWritable: true,
    requireProgram: true,
  });
  if (ctx instanceof NextResponse) return ctx;
  if (!isUuid(params.id)) {
    return NextResponse.json({ error: 'customer_not_found' }, { status: 404 });
  }
  const body = asRecord(await req.json().catch(() => null));
  const email = parseMemberEmail(body.email);
  if (!email) return NextResponse.json({ error: 'invalid_email' }, { status: 400 });
  if (body.code === undefined) {
    const sent = await sendMemberCode(ctx.admin, ctx.restaurantId, {
      email,
      locale: parseMemberLocale(body.locale),
      change: { customerId: params.id, handler: ctx.handler },
    });
    if (!sent.ok) return NextResponse.json({ error: sent.error }, { status: sent.status });
    return NextResponse.json({ ok: true });
  }
  const code = parseMemberOtp(body.code);
  if (!code) return NextResponse.json({ error: 'code_invalid' }, { status: 400 });
  const result = await verifyMember(ctx.admin, ctx.restaurantId, {
    email,
    proof: { code },
    session: null,
    changeCustomerId: params.id,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true });
}
