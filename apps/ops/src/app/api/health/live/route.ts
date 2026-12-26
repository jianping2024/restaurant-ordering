import { NextResponse } from 'next/server';
import { liveHealthBody } from '@mesa/shared/web-app-build';

export const dynamic = 'force-dynamic';

/** Liveness and the build now being served. No auth, no dependency checks. */
export async function GET() {
  return NextResponse.json(liveHealthBody(), { headers: { 'Cache-Control': 'no-store' } });
}
