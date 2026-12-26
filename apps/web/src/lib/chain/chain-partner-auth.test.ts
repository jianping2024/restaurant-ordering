import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { rejectUnlessChainPartner } from '@/lib/chain/chain-partner-auth';

const SECRET = 's'.repeat(32);
const status = (authorization?: string) =>
  rejectUnlessChainPartner(
    new Request('http://localhost/api/partner/chain-links', {
      headers: authorization ? { authorization } : {},
    }),
  )?.status ?? 200;

describe('rejectUnlessChainPartner', () => {
  afterEach(() => {
    delete process.env.CHAIN_PARTNER_SECRET;
  });

  it('hides the API when the secret is missing or too short', () => {
    assert.equal(status('Bearer '), 404);
    process.env.CHAIN_PARTNER_SECRET = 'short';
    assert.equal(status('Bearer short'), 404);
  });

  it('accepts only the exact secret', () => {
    process.env.CHAIN_PARTNER_SECRET = SECRET;
    assert.equal(status(), 401);
    assert.equal(status(`Bearer ${SECRET}x`), 401);
    assert.equal(status(`Bearer ${SECRET}`), 200);
  });
});
