import { NextResponse } from 'next/server';
import { parseChainSyncRequest, type ChainSyncState } from '@mesa/shared';
import { authenticateOnPremInstallation } from '@/lib/license-control';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

type Admin = ReturnType<typeof createAdminClient>;

const PAGE_SIZE = 1000;

/** Auth = Bearer check-in credential (sole store identity, same as /api/platform/license/check-in). */
function authenticate(admin: Admin, req: Request) {
  const header = req.headers.get('authorization') || '';
  const bearer = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
  return authenticateOnPremInstallation(admin, bearer);
}

async function loadSyncedDays(admin: Admin, restaurantId: string): Promise<ChainSyncState['days']> {
  const days: ChainSyncState['days'] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await admin
      .from('chain_synced_days')
      .select('business_date, source_at')
      .eq('restaurant_id', restaurantId)
      .order('business_date')
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    for (const row of data) {
      days.push({ businessDate: row.business_date, sourceAt: row.source_at });
    }
    if (data.length < PAGE_SIZE) return days;
  }
}

/** Which store the credential belongs to, and which of its days central already holds. */
export async function GET(req: Request) {
  const admin = createAdminClient();
  const auth = await authenticate(admin, req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error, detail: auth.detail }, { status: auth.status });
  }
  try {
    const state: ChainSyncState = {
      restaurantId: auth.restaurantId,
      days: await loadSyncedDays(admin, auth.restaurantId),
    };
    return NextResponse.json(state);
  } catch (err) {
    console.error('[chain/sync] state', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'load_state_failed' }, { status: 500 });
  }
}

/** Replace one complete store day atomically (`replace_chain_synced_day` also reconciles it). */
export async function POST(req: Request) {
  const admin = createAdminClient();
  const auth = await authenticate(admin, req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error, detail: auth.detail }, { status: auth.status });
  }

  const request = parseChainSyncRequest(await req.json().catch(() => null));
  if (!request) {
    return NextResponse.json({ error: 'invalid_payload' }, { status: 400 });
  }

  if (request.day) {
    const { error } = await admin.rpc('replace_chain_synced_day', {
      p_restaurant_id: auth.restaurantId,
      p_day: request.day,
    });
    if (error) {
      const conflict = error.message === 'day_mismatch' || error.message === 'day_outdated';
      console.error('[chain/sync]', auth.restaurantId, error.message, error.details);
      return NextResponse.json(
        { error: conflict ? error.message : 'replace_day_failed', detail: error.details },
        { status: conflict ? 409 : 500 },
      );
    }
  }

  const nowIso = new Date().toISOString();
  const { error: syncedAtError } = await admin
    .from('restaurant_installations')
    .update({ last_checkin_at: nowIso, ...(request.upToDate ? { last_chain_sync_at: nowIso } : {}) })
    .eq('id', auth.installationId);
  if (syncedAtError) {
    return NextResponse.json({ error: 'update_sync_time_failed' }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
