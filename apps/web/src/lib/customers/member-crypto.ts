import 'server-only';

import { createHash, createHmac, randomBytes, randomInt } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { loadPlatformStoreCustomerKey } from '@mesa/shared/member-platform';
import { MEMBER_OTP_LENGTH } from '@/lib/customers/member-rules';
import { loadPlatformLicenseConfig } from '@/lib/license-platform-config';

/**
 * This store's customer key: sent by central Ops to a claimed store machine, derived in place on
 * the cloud. Null = not available yet; callers refuse, nobody mints a replacement.
 */
export async function loadStoreCustomerKey(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<string | null> {
  return (
    loadPlatformLicenseConfig()?.customerKey ??
    (await loadPlatformStoreCustomerKey(admin, restaurantId))
  );
}

function keyed(key: string, text: string): string {
  return createHmac('sha256', key).update(text).digest('hex');
}

export function sha256Hex(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/** Session cookie / e-mail link secret; the database only gets `sha256Hex` of it. */
export function newMemberSecret(): string {
  return randomBytes(32).toString('base64url');
}

export function newMemberOtp(): string {
  return String(randomInt(0, 10 ** MEMBER_OTP_LENGTH)).padStart(MEMBER_OTP_LENGTH, '0');
}

/** Keyed, because six digits under a plain hash could be read back from a database copy. */
export function memberOtpHash(key: string, email: string, code: string): string {
  return keyed(key, `otp:${email}:${code}`);
}

/** Survives anonymizing, so the same address cannot collect welcome benefits twice. */
export function memberEmailHmac(key: string, restaurantId: string, email: string): string {
  return keyed(key, `${restaurantId}:${email}`);
}

/** QR content of a card: recomputed from the card id, never stored. Uppercase hex types cleanly from any scanner. */
export function memberPassToken(key: string, passId: string): string {
  return keyed(key, `pass:${passId}`).slice(0, 32).toUpperCase();
}

/** PassKit Web Service `authenticationToken` for an Apple Wallet card: recomputed, never stored. */
export function memberAppleAuthToken(key: string, passId: string): string {
  return keyed(key, `apple-auth:${passId}`);
}
