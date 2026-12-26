import { NextResponse } from 'next/server';
import { loadSessionChainOwner } from '@/lib/chain/chain-data';
import { isUuid } from '@/lib/print-agent-auth';
import { createAdminClient } from '@/lib/supabase/admin';

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const admin = createAdminClient();
  const session = await loadSessionChainOwner(admin);
  if (!session.ok) {
    return NextResponse.json({ error: session.error }, { status: session.status });
  }
  if (!isUuid(params.id)) return NextResponse.json({ error: 'link_not_found' }, { status: 404 });

  const { data, error } = await admin
    .from('chain_owner_links')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', params.id)
    .eq('owner_user_id', session.owner.userId)
    .is('revoked_at', null)
    .select('id');
  if (error) {
    console.error('[chain/links/revoke]', error.message);
    return NextResponse.json({ error: 'revoke_failed' }, { status: 500 });
  }
  if (!data?.length) return NextResponse.json({ error: 'link_not_found' }, { status: 404 });
  return NextResponse.json({ ok: true });
}
