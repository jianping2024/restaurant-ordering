import { NextResponse } from 'next/server';
import { loadSessionChainOwner } from '@/lib/chain/chain-data';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

export async function GET() {
  const admin = createAdminClient();
  const session = await loadSessionChainOwner(admin);
  if (!session.ok) {
    return NextResponse.json({ error: session.error }, { status: session.status });
  }

  const { data, error } = await admin
    .from('chain_owner_links')
    .select('id, created_at, last_used_at')
    .eq('owner_user_id', session.owner.userId)
    .is('revoked_at', null)
    .order('created_at', { ascending: true });
  if (error) {
    console.error('[chain/links]', error.message);
    return NextResponse.json({ error: 'query_failed' }, { status: 500 });
  }
  return NextResponse.json({
    links: (data ?? []).map((l) => ({ id: l.id, createdAt: l.created_at, lastUsedAt: l.last_used_at })),
  });
}
