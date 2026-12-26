import { NextResponse } from 'next/server';
import { loadSessionChainOwner } from '@/lib/chain/chain-data';
import { CHAIN_LINK_CODE_TTL_MS, hashChainLinkCode, mintChainLinkCode } from '@/lib/chain/chain-link-code';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

/** Mint a one-time binding code; replaces the owner's previous code. */
export async function POST() {
  const admin = createAdminClient();
  const session = await loadSessionChainOwner(admin);
  if (!session.ok) {
    return NextResponse.json({ error: session.error }, { status: session.status });
  }

  const code = mintChainLinkCode();
  const now = Date.now();
  const expiresAt = new Date(now + CHAIN_LINK_CODE_TTL_MS).toISOString();
  const { error } = await admin.from('chain_owner_link_codes').upsert({
    owner_user_id: session.owner.userId,
    code_hash: hashChainLinkCode(code),
    expires_at: expiresAt,
    created_at: new Date(now).toISOString(),
  });
  if (error) {
    console.error('[chain/link-codes]', error.message);
    return NextResponse.json({ error: 'save_failed' }, { status: 500 });
  }
  return NextResponse.json({ code, expiresAt }, { headers: { 'Cache-Control': 'private, no-store' } });
}
