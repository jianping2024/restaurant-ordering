import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import { parseIdentifyInput, type IdentifiedCustomer } from '@/lib/customers/member-rules';
import { identifyCustomer } from '@/lib/customers/members-server';
import { checkInMemoryRateLimit } from '@/lib/in-memory-rate-limit';

/** Per staff account: enough for a busy till, too few to guess 6-character codes. */
const staffBuckets = new Map<string, { count: number; windowStart: number }>();
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 30;

/** Scanned card, 6-character code or phone number typed by staff → customer. */
export async function identifyCustomerForStaff(
  admin: SupabaseClient,
  restaurantId: string,
  staffUserId: string,
  raw: unknown,
): Promise<
  { ok: true; customer: IdentifiedCustomer } | { ok: false; status: number; error: string }
> {
  const rate = checkInMemoryRateLimit(
    staffBuckets,
    `${restaurantId}:${staffUserId}`,
    MAX_PER_WINDOW,
    WINDOW_MS,
  );
  if (!rate.ok) return { ok: false, status: 429, error: 'rate_limited' };
  const input = parseIdentifyInput(raw);
  if (!input) return { ok: false, status: 400, error: 'invalid_identify_input' };
  return identifyCustomer(admin, restaurantId, input);
}
