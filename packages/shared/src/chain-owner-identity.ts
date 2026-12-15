/**
 * Sole identity helper for Central Chain Owner accounts.
 * Separate internal auth email domain guarantees zero Auth collision with staff_identities.
 */

export const CHAIN_OWNER_EMAIL_DOMAIN = 'chain-owner.invalid';

const LOGIN_NAME_RE = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const RESERVED_NAMES = new Set(['admin', 'root', 'ops', 'system', 'support']);

export function normalizeChainOwnerLoginName(raw: string): string {
  return raw.trim().toLowerCase();
}

export function validateChainOwnerLoginName(
  raw: string,
): { ok: true; loginName: string } | { ok: false; error: string } {
  const loginName = normalizeChainOwnerLoginName(raw);
  if (!loginName) return { ok: false, error: 'login_name_required' };
  if (RESERVED_NAMES.has(loginName)) return { ok: false, error: 'login_name_reserved' };
  if (!LOGIN_NAME_RE.test(loginName)) return { ok: false, error: 'login_name_invalid' };
  return { ok: true, loginName };
}

export function buildChainOwnerAuthEmail(loginName: string): string {
  return `${normalizeChainOwnerLoginName(loginName)}@${CHAIN_OWNER_EMAIL_DOMAIN}`;
}
