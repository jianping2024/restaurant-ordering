import type { SessionCollectedPaymentWithSession } from '@/lib/checkout-session-payments';
import type { BillSplit } from '@/types';

type CheckoutRequestsResponse = {
  requests?: BillSplit[];
  collectedPayments?: SessionCollectedPaymentWithSession[];
  error?: string;
};

export type CheckoutRequestsQueueResult = {
  requests: BillSplit[];
  collectedPayments: SessionCollectedPaymentWithSession[];
};

/** Staff checkout queue + collected payment ledger via authenticated API. */
export async function requestCheckoutRequestsQueue(
  slug: string,
): Promise<CheckoutRequestsQueueResult> {
  const res = await fetch(`/api/restaurants/${encodeURIComponent(slug)}/checkout/requests`, {
    credentials: 'include',
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as CheckoutRequestsResponse;
  if (!res.ok) {
    throw new Error(data.error || 'checkout_requests_fetch_failed');
  }
  return {
    requests: data.requests || [],
    collectedPayments: data.collectedPayments || [],
  };
}
