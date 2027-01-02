import { NextResponse } from 'next/server';
import { issueCustomerApplePass } from '@/lib/customers/apple-wallet-server';
import { requireActiveMemberApi } from '@/lib/customers/member-context';

export const runtime = 'nodejs';

function resolveOrigin(req: Request): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/$/, '');
  if (configured && /^https?:\/\//i.test(configured)) return configured;
  const proto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() || 'https';
  const host = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim() || req.headers.get('host') || '';
  if (host) return `${proto}://${host}`;
  return new URL(req.url).origin;
}

/** Download the signed Apple Wallet (.pkpass) card for the current active member session. */
export async function GET(
  req: Request,
  context: { params: { slug: string } },
) {
  const ctx = await requireActiveMemberApi(req, context.params.slug);
  if (ctx instanceof NextResponse) return ctx;

  const issued = await issueCustomerApplePass(ctx.admin, {
    restaurantId: ctx.restaurant.id,
    customerId: ctx.session.customerId,
    slug: ctx.restaurant.slug,
    baseUrl: resolveOrigin(req),
  });
  if (!issued.ok) {
    return NextResponse.json({ error: issued.error }, { status: issued.status });
  }

  return new NextResponse(new Uint8Array(issued.buffer), {
    status: 200,
    headers: {
      'content-type': 'application/vnd.apple.pkpass',
      'content-disposition': `attachment; filename="member-card-${issued.serialNumber.slice(0, 8)}.pkpass"`,
      'cache-control': 'no-store',
    },
  });
}
