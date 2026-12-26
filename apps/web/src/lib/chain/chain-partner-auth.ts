import { NextResponse } from 'next/server';
import { safeEqualStrings } from '@mesa/shared';

const MIN_SECRET_LENGTH = 32;

/**
 * Gate for `/api/partner/*` (server-to-server, oulin API). Null = authorized.
 * Only the central server sets the secret; cloud and store deployments answer 404.
 */
export function rejectUnlessChainPartner(req: Request): NextResponse | null {
  const secret = process.env.CHAIN_PARTNER_SECRET ?? '';
  if (secret.length < MIN_SECRET_LENGTH) {
    if (secret) console.error('[partner] CHAIN_PARTNER_SECRET is shorter than 32 characters; API disabled');
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }
  if (!safeEqualStrings(req.headers.get('authorization') ?? '', `Bearer ${secret}`)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  return null;
}
