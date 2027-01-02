import { fetchInPostgrestChunks } from '@/lib/waiter-board-active-orders';
import type { SupabaseClient } from '@supabase/supabase-js';
import { groupCollectedPaymentsBySession } from '@/lib/checkout-settlement';
import {
  parseSessionCollectedPaymentsWithSession,
  SESSION_COLLECTED_PAYMENT_SELECT,
  type SessionCollectedPayment,
} from '@/lib/checkout-session-payments';

type CollectedPaymentRaw = NonNullable<
  Parameters<typeof parseSessionCollectedPaymentsWithSession>[0]
>[number];

/** Ledger rows for closed sessions, grouped by session_id. */
export async function loadSessionCollectedPaymentsForOrderHistory(
  admin: SupabaseClient,
  restaurantId: string,
  sessionIds: string[],
): Promise<Map<string, SessionCollectedPayment[]>> {
  const uniqueSessionIds = Array.from(new Set(sessionIds.filter(Boolean)));
  if (uniqueSessionIds.length === 0) return new Map();

  const { data, error } = await fetchInPostgrestChunks<CollectedPaymentRaw>(
    uniqueSessionIds,
    (chunk) =>
      admin
        .from('session_collected_payments')
        .select(SESSION_COLLECTED_PAYMENT_SELECT)
        .eq('restaurant_id', restaurantId)
        .in('session_id', chunk)
        .order('created_at', { ascending: true }),
  );

  if (error || !data.length) return new Map();

  data.sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
  const payments = parseSessionCollectedPaymentsWithSession(data);
  const customerIds = Array.from(
    new Set(payments.map((p) => p.customer_id).filter((id): id is string => Boolean(id))),
  );
  if (customerIds.length > 0) {
    const { data: customerRows } = await fetchInPostgrestChunks<{
      id: string;
      name: string | null;
      status: string | null;
    }>(customerIds, (chunk) =>
      admin
        .from('customers')
        .select('id, name, status')
        .eq('restaurant_id', restaurantId)
        .in('id', chunk),
    );
    const nameById = new Map<string, string>();
    for (const row of customerRows) {
      if (row.status !== 'anonymized' && row.name) nameById.set(row.id, row.name);
    }
    for (const payment of payments) {
      if (payment.customer_id) payment.customer_name = nameById.get(payment.customer_id) ?? null;
    }
  }
  return groupCollectedPaymentsBySession(payments);
}
