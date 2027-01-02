import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

/** Apple PassKit Web Service: diagnostic error log sink from iOS devices. */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { logs?: unknown };
    if (Array.isArray(body?.logs) && body.logs.length > 0) {
      console.warn('[apple-wallet] device logs:', body.logs.slice(0, 10));
    }
  } catch {
    // Ignore malformed bodies; Apple only expects 200.
  }
  return new NextResponse(null, { status: 200 });
}
