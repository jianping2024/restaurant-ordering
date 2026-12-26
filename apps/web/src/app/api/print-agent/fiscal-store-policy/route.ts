import { NextResponse } from 'next/server';
import { getRestaurantFiscalPolicy } from '@mesa/shared';
import { createAdminClient } from '@/lib/supabase/admin';
import { reconcileRestaurantLicense } from '@/lib/license-materialize';
import { verifyActiveAgentBearer } from '@/lib/print-agent-auth';

export const runtime = 'nodejs';

/** Agent: pull Ops store policy (profile + terminal limits). ONLY store-policy read path. */
export async function GET(req: Request) {
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return NextResponse.json({ error: 'server_misconfigured' }, { status: 503 });
  }

  const ctx = await verifyActiveAgentBearer(req, admin);
  if (!ctx) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  let policy = await getRestaurantFiscalPolicy(admin, ctx.restaurant_id);
  if (!policy) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }

  // On-prem cold start: local fiscal_profile is still empty, so ask the platform via check-in
  // (reconcileRestaurantLicense skips cloud stores and shares recent answers).
  if (!policy.fiscalProfile) {
    try {
      await reconcileRestaurantLicense(admin, ctx.restaurant_id);
      const refreshed = await getRestaurantFiscalPolicy(admin, ctx.restaurant_id);
      if (refreshed) policy = refreshed;
    } catch {
      // Best-effort: keep local policy when platform check-in is unreachable.
    }
  }

  return NextResponse.json({
    fiscal_profile: policy.fiscalProfile,
    max_fiscal_terminals: policy.maxFiscalTerminals,
    terminals_used: policy.terminalsUsed,
  });
}
