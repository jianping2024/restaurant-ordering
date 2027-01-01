import { NextResponse } from 'next/server';
import { asRecord } from '@/lib/customers/member-rules';
import { verifyMemberPhone } from '@/lib/customers/members-server';
import { requireCustomerApi } from '@/lib/customers/staff-context';
import { isValidE164Phone } from '@/lib/phone-input';
import { isUuid } from '@/lib/print-agent-auth';

export const runtime = 'nodejs';

type Params = { params: { slug: string; id: string } };

/** Phone number checked in person. Without `execute` it only reports the files it would touch. */
export async function POST(req: Request, { params }: Params) {
  const ctx = await requireCustomerApi(params.slug, 'customers.manage', {
    requireWritable: true,
    requireProgram: true,
  });
  if (ctx instanceof NextResponse) return ctx;
  if (!isUuid(params.id)) {
    return NextResponse.json({ error: 'customer_not_found' }, { status: 404 });
  }
  const body = asRecord(await req.json().catch(() => null));
  if (typeof body.phone !== 'string' || !isValidE164Phone(body.phone)) {
    return NextResponse.json({ error: 'invalid_phone' }, { status: 400 });
  }
  const result = await verifyMemberPhone(
    ctx.admin,
    ctx.restaurantId,
    params.id,
    {
      phone: body.phone.trim(),
      execute: body.execute === true,
      releaseOpen: body.release_open === true,
    },
    ctx.handler,
  );
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result.result);
}
