import { createHash, randomInt } from 'crypto';

/** No 0/O/1/I/L: the boss reads this off one screen and types it on another. */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const CODE_LENGTH = 8;

export const CHAIN_LINK_CODE_TTL_MS = 10 * 60_000;

export function mintChainLinkCode(): string {
  return Array.from({ length: CODE_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
}

/** Hash of the normalized code, or null when it cannot be a code. Spaces, dashes and case are ignored. */
export function hashChainLinkCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.replace(/[\s-]/g, '').toUpperCase();
  if (code.length !== CODE_LENGTH || Array.from(code).some((c) => !ALPHABET.includes(c))) return null;
  return createHash('sha256').update(code).digest('hex');
}
