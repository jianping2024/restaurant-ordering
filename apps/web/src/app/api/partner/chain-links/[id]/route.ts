import { NextResponse } from 'next/server';
import { rejectUnlessChainPartner } from '@/lib/chain/chain-partner-auth';
import { isUuid } from '@/lib/print-agent-auth';
import { createAdminClient } from '@/lib/supabase/admin';

/** Idempotent: revoking an unknown or already revoked link also succeeds. */
export async function DELETE(req: Request, { params }: { params: { id: string } }) {
  const rejected = rejectUnlessChainPartner(req);
  if (rejected) return rejected;

  if (isUuid(params.id)) {
    const { error } = await createAdminClient()
      .from('chain_owner_links')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', params.id)
      .is('revoked_at', null);
    if (error) {
      console.error('[partner/chain-links/revoke]', error.message);
      return NextResponse.json({ error: 'revoke_failed' }, { status: 500 });
    }
  }
  return NextResponse.json({ ok: true });
}
