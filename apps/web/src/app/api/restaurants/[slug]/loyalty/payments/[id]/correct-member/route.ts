import { NextResponse } from 'next/server';
import { requireCustomerApi } from '@/lib/customers/staff-context';
import { parseCorrectPaymentMemberInput } from '@/lib/loyalty/loyalty-rules';
import { correctPaymentMember } from '@/lib/loyalty/loyalty-server';
import { parseTableIdParam as parseUuid } from '@/lib/restaurant-tables';

export const runtime = 'nodejs';

export async function POST(req: Request, { params }: { params: { slug: string; id: string } }) {
  const ctx = await requireCustomerApi(params.slug, 'loyalty.correct', {
    requireProgram: true,
    requireWritable: true,
  });
  if (ctx instanceof NextResponse) return ctx;
  const paymentId = parseUuid(params.id);
  if (!paymentId) return NextResponse.json({ error: 'payment_not_found' }, { status: 404 });
  const parsed = parseCorrectPaymentMemberInput(await req.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const result = await correctPaymentMember(
    ctx.admin,
    ctx.restaurantId,
    paymentId,
    { newCustomerId: parsed.newCustomerId, requestId: parsed.requestId },
    ctx.handler,
  );
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json(result.data);
}
