import { NextResponse } from 'next/server';
import { asRecord, parseIdentifyInput } from '@/lib/customers/member-rules';
import { identifyCustomer } from '@/lib/customers/members-server';
import { requireCustomerApi } from '@/lib/customers/staff-context';
import { checkInMemoryRateLimit } from '@/lib/in-memory-rate-limit';

export const runtime = 'nodejs';

/** Per staff account: enough for a busy till, too few to guess 6-character codes. */
const staffBuckets = new Map<string, { count: number; windowStart: number }>();
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 30;

/** Scanned card, 6-character code or phone number → customer. POST keeps them out of URLs. */
export async function POST(req: Request, { params }: { params: { slug: string } }) {
  const ctx = await requireCustomerApi(params.slug, 'customers.view', { requireProgram: true });
  if (ctx instanceof NextResponse) return ctx;
  const rate = checkInMemoryRateLimit(
    staffBuckets,
    `${ctx.restaurantId}:${ctx.handler.userId}`,
    MAX_PER_WINDOW,
    WINDOW_MS,
  );
  if (!rate.ok) {
    return NextResponse.json(
      { error: 'rate_limited' },
      { status: 429, headers: { 'Retry-After': String(rate.retryAfterSec) } },
    );
  }
  const input = parseIdentifyInput(asRecord(await req.json().catch(() => null)).input);
  if (!input) return NextResponse.json({ error: 'invalid_identify_input' }, { status: 400 });
  const result = await identifyCustomer(ctx.admin, ctx.restaurantId, input);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result.customer);
}
