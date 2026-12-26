import { NextResponse } from 'next/server';
import { checkReadyHealth } from '@/lib/ops-health';

export const dynamic = 'force-dynamic';

/** Install / upgrade readiness probe (database and login gateway). No auth. */
export async function GET() {
  const result = await checkReadyHealth();
  return NextResponse.json(result.body, {
    status: result.httpStatus,
    headers: { 'Cache-Control': 'no-store' },
  });
}
