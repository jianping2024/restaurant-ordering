import { NextResponse } from 'next/server';
import { COUPON_VOID_REASON_MAX_LENGTH } from '@/lib/coupons/coupon-rules';
import { voidCoupon } from '@/lib/coupons/coupons-server';
import { asRecord } from '@/lib/customers/member-rules';
import { requireCustomerApi } from '@/lib/customers/staff-context';
import { isUuid } from '@/lib/print-agent-auth';

export const runtime = 'nodejs';

/** Void an unused coupon. */
export async function POST(
  req: Request,
  { params }: { params: { slug: string; id: string } },
) {
  const ctx = await requireCustomerApi(params.slug, 'coupons.void', {
    requireWritable: true,
    requireProgram: true,
  });
  if (ctx instanceof NextResponse) return ctx;
  if (!isUuid(params.id)) return NextResponse.json({ error: 'coupon_not_found' }, { status: 404 });
  const { reason } = asRecord(await req.json().catch(() => null));
  const text = typeof reason === 'string' ? reason.trim().slice(0, COUPON_VOID_REASON_MAX_LENGTH) : '';
  const result = await voidCoupon(ctx.admin, ctx.restaurantId, params.id, text || null, ctx.handler);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true });
}
