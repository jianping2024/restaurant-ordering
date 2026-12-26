import { NextResponse } from 'next/server';
import {
  loadActiveChainOwner,
  loadChainDailyStats,
  loadChainOwnerStores,
} from '@/lib/chain/chain-data';
import { parseChainDateRange, resolveChainDateRange } from '@/lib/chain/chain-date-range';
import { rejectUnlessChainPartner } from '@/lib/chain/chain-partner-auth';
import { buildChainSummary } from '@/lib/chain/chain-summary';
import { isUuid } from '@/lib/print-agent-auth';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

const MAX_RANGE_DAYS = 92;

export async function GET(req: Request, { params }: { params: { id: string } }) {
  const rejected = rejectUnlessChainPartner(req);
  if (rejected) return rejected;

  const search = new URL(req.url).searchParams;
  const now = new Date();
  const range = parseChainDateRange(search, now, { maxDays: MAX_RANGE_DAYS });
  if (!range) return NextResponse.json({ error: 'range_invalid' }, { status: 400 });

  if (!isUuid(params.id)) return NextResponse.json({ error: 'link_not_found' }, { status: 404 });
  const admin = createAdminClient();
  const { data: link, error: linkError } = await admin
    .from('chain_owner_links')
    .update({ last_used_at: now.toISOString() })
    .eq('id', params.id)
    .is('revoked_at', null)
    .select('owner_user_id')
    .maybeSingle();
  if (linkError) {
    console.error('[partner/chain-summary]', linkError.message);
    return NextResponse.json({ error: 'query_failed' }, { status: 500 });
  }
  if (!link) return NextResponse.json({ error: 'link_not_found' }, { status: 404 });

  const owner = await loadActiveChainOwner(admin, link.owner_user_id);
  if (!owner) return NextResponse.json({ error: 'owner_disabled' }, { status: 403 });

  const stores = await loadChainOwnerStores(admin, owner.userId);
  const rows = await loadChainDailyStats(
    admin,
    new Map(stores.map((s) => [s.id, resolveChainDateRange(range, s.timezone, now)])),
  );
  return NextResponse.json(
    buildChainSummary({
      ownerName: owner.displayName,
      stores,
      rows,
      range,
      storeId: search.get('storeId'),
      now,
    }),
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
