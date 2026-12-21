import { NextResponse } from 'next/server';
import { getRestaurantFiscalPolicy } from '@mesa/shared';
import { createAdminClient } from '@/lib/supabase/admin';
import { reconcileRestaurantLicense } from '@/lib/license-materialize';
import { verifyActiveAgentBearer } from '@/lib/print-agent-auth';

export const runtime = 'nodejs';

/** Per-restaurant cooldown so unentitled/offline stores do not hammer platform check-in. */
const POLICY_RECONCILE_COOLDOWN_MS = 30_000;
const lastReconcileAttemptByRestaurant = new Map<string, number>();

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

  // On-prem cold start: if local fiscal_profile is still empty, pull once via existing check-in
  // (reconcileRestaurantLicense skips cloud stores; cooldown prevents hammering central Ops).
  if (!policy.fiscalProfile) {
    const now = Date.now();
    const lastAttempt = lastReconcileAttemptByRestaurant.get(ctx.restaurant_id) ?? 0;
    if (now - lastAttempt >= POLICY_RECONCILE_COOLDOWN_MS) {
      lastReconcileAttemptByRestaurant.set(ctx.restaurant_id, now);
      try {
        await reconcileRestaurantLicense(admin, ctx.restaurant_id);
        const refreshed = await getRestaurantFiscalPolicy(admin, ctx.restaurant_id);
        if (refreshed) policy = refreshed;
      } catch {
        // Best-effort: keep local policy when platform check-in is unreachable.
      }
    }
  }

  return NextResponse.json({
    fiscal_profile: policy.fiscalProfile,
    max_fiscal_terminals: policy.maxFiscalTerminals,
    terminals_used: policy.terminalsUsed,
  });
}
