import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { expireStaleConsultaJobs } from '@/lib/bill-sync-enqueue';
import { verifyActiveAgentBearer } from '@/lib/print-agent-auth';

export const runtime = 'nodejs';

const JOB_SELECT =
  'id, restaurant_id, request_id, source_sale_id, table_display_name, payload, status, created_at';

/** Claimed but never acked: the agent stopped halfway. Safe to hand out again — one ticket, one invoice. */
const CLAIM_TIMEOUT_MS = 2 * 60_000;

/** Agent: claim pending bill-sync jobs (same agentjwt as print pending-jobs). */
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

  try {
    await expireStaleConsultaJobs(admin, ctx.restaurant_id);
  } catch (err) {
    return NextResponse.json({ error: 'query_failed', message: String(err) }, { status: 500 });
  }

  const claimable = `status.eq.pending,and(status.eq.processing,updated_at.lt.${new Date(
    Date.now() - CLAIM_TIMEOUT_MS,
  ).toISOString()})`;
  const { data: rows, error } = await admin
    .from('bill_sync_jobs')
    .select(JOB_SELECT)
    .eq('restaurant_id', ctx.restaurant_id)
    .or(claimable)
    .order('created_at', { ascending: true })
    .limit(25);

  if (error) {
    return NextResponse.json({ error: 'query_failed', message: error.message }, { status: 500 });
  }

  const claimed = [];
  for (const job of rows ?? []) {
    const { data: updated, error: claimErr } = await admin
      .from('bill_sync_jobs')
      .update({
        status: 'processing',
        updated_at: new Date().toISOString(),
      })
      .eq('id', job.id)
      .eq('restaurant_id', ctx.restaurant_id)
      .or(claimable)
      .select(JOB_SELECT)
      .maybeSingle();

    if (claimErr || !updated) continue;
    claimed.push(updated);
  }

  return NextResponse.json({ jobs: claimed });
}
