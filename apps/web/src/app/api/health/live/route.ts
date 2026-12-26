import { NextResponse } from 'next/server';
import { liveHealthBody } from '@mesa/shared/web-app-build';

export const dynamic = 'force-dynamic';

/** Docker / install / upgrade liveness probe. No auth. */
export async function GET() {
  return NextResponse.json(liveHealthBody(), {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  });
}
