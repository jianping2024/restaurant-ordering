import { NextResponse } from 'next/server';
import { runChainSync } from '@/lib/chain-sync/run-chain-sync';
import { loadPlatformLicenseConfig } from '@/lib/license-platform-config';
import { createAdminClient } from '@/lib/supabase/admin';
import { verifyCronSecret } from '@/lib/verify-cron-secret';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!process.env.CRON_SECRET) {
    return NextResponse.json({ ok: false, error: 'cron_secret_not_configured' }, { status: 500 });
  }
  if (!verifyCronSecret(req)) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }
  const config = loadPlatformLicenseConfig();
  if (!config) {
    return NextResponse.json({ ok: false, skipped: true, reason: 'no_platform_config' });
  }

  try {
    return NextResponse.json({ ok: true, ...(await runChainSync(createAdminClient(), config)) });
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'unknown';
    console.error('[chain-sync]', detail);
    return NextResponse.json({ ok: false, error: 'chain_sync_failed', detail }, { status: 502 });
  }
}
