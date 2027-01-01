import { NextResponse } from 'next/server';
import { asRecord, parseBirthday } from '@/lib/customers/member-rules';
import { setMemberBirthday, setMemberDisabled } from '@/lib/customers/members-server';
import { requireCustomerApi } from '@/lib/customers/staff-context';
import { isUuid } from '@/lib/print-agent-auth';
import { calendarDateInTimezone } from '@/lib/zoned-time';

export const runtime = 'nodejs';

type Params = { params: { slug: string; id: string } };

/** One membership change: `{ disabled }` or `{ birthday }`. */
export async function PATCH(req: Request, { params }: Params) {
  const ctx = await requireCustomerApi(params.slug, 'customers.manage', {
    requireWritable: true,
    requireProgram: true,
  });
  if (ctx instanceof NextResponse) return ctx;
  if (!isUuid(params.id)) {
    return NextResponse.json({ error: 'customer_not_found' }, { status: 404 });
  }
  const body = asRecord(await req.json().catch(() => null));
  const birthday = parseBirthday(body.birthday, calendarDateInTimezone(new Date(), ctx.timeZone));
  if (typeof body.disabled !== 'boolean' && !birthday) {
    return NextResponse.json({ error: 'invalid_member_change' }, { status: 400 });
  }
  const args = [ctx.admin, ctx.restaurantId, params.id] as const;
  const result = birthday
    ? await setMemberBirthday(...args, birthday, ctx.handler)
    : await setMemberDisabled(...args, body.disabled === true, ctx.handler);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true });
}
