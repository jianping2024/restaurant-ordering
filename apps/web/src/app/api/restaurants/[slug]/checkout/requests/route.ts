import { NextResponse } from 'next/server';
import { checkoutErrorResponse } from '@/lib/checkout-error-response';
import { authorizeCheckoutConfirmPayment } from '@/lib/checkout-confirm-payment-auth';
import {
  fetchCheckoutRequestsQueue,
  fetchCollectedPaymentsForSessions,
} from '@/lib/checkout-requests-queue';

export const runtime = 'nodejs';

export async function GET(
  req: Request,
  { params }: { params: { slug: string } },
) {
  const slug = params.slug?.trim();
  if (!slug) {
    return checkoutErrorResponse('missing_slug');
  }

  // Read-only queue + collected ledger requires dashboard.checkout.view
  // (mutations keep the default checkout.confirm_payment gate).
  const auth = await authorizeCheckoutConfirmPayment(slug, req, 'dashboard.checkout.view');
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const requests = await fetchCheckoutRequestsQueue(auth.admin, auth.restaurantId);
    const sessionIds = requests
      .map((row) => row.session_id)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);
    const collectedPayments = await fetchCollectedPaymentsForSessions(
      auth.admin,
      auth.restaurantId,
      sessionIds,
    );
    return NextResponse.json({ requests, collectedPayments });
  } catch {
    return checkoutErrorResponse('fetch_failed');
  }
}
