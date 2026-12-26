import { NextResponse } from 'next/server';
import { hashChainLinkCode } from '@/lib/chain/chain-link-code';
import { rejectUnlessChainPartner } from '@/lib/chain/chain-partner-auth';
import { createAdminClient } from '@/lib/supabase/admin';

/** Errors raised by `claim_chain_owner_link`. */
const CLAIM_ERROR_STATUS: Record<string, number> = {
  code_invalid: 400,
  owner_disabled: 403,
  link_limit: 409,
};

export async function POST(req: Request) {
  const rejected = rejectUnlessChainPartner(req);
  if (rejected) return rejected;

  const body = (await req.json().catch(() => null)) as { code?: unknown } | null;
  const codeHash = hashChainLinkCode(body?.code);
  if (!codeHash) return NextResponse.json({ error: 'code_invalid' }, { status: 400 });

  const { data, error } = await createAdminClient().rpc('claim_chain_owner_link', {
    p_code_hash: codeHash,
  });
  if (error) {
    const status = CLAIM_ERROR_STATUS[error.message];
    if (status) return NextResponse.json({ error: error.message }, { status });
    console.error('[partner/chain-links]', error.message);
    return NextResponse.json({ error: 'claim_failed' }, { status: 500 });
  }
  return NextResponse.json({ linkId: data }, { status: 201 });
}
