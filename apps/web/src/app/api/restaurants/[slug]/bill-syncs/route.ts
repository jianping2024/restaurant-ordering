import { NextResponse } from 'next/server';
import { isRestaurantFeatureEnabled } from '@mesa/shared';
import { parseAppendClientRequestId } from '@/lib/append-idempotency';
import { enqueueInvoiceTicketJob, loadIssuedInvoice } from '@/lib/bill-sync-enqueue';
import { authorizeCheckoutConfirmPayment } from '@/lib/checkout-confirm-payment-auth';
import { parsePortugueseNif } from '@/lib/pt-nif';
import { parseOptionalPartyId } from '@/lib/split-party-id';

export const runtime = 'nodejs';

async function authorizeInvoice(slug: string, req: Request) {
  const auth = await authorizeCheckoutConfirmPayment(slug, req, 'checkout.sync_bill');
  if ('error' in auth) return auth;
  if (!isRestaurantFeatureEnabled(auth.featureFlags, 'bill_sync_to_fiscal')) {
    return { error: 'bill_sync_disabled', status: 403 };
  }
  return auth;
}

/**
 * POST /api/restaurants/[slug]/bill-syncs — print the invoice of one ticket (issue, or reprint when
 * it exists). Body: `ticket_id`, `request_id`, optional `customer_nif`, `customer_name`; dishes,
 * amounts and tender are read from the saved ticket.
 */
export async function POST(req: Request, { params }: { params: { slug: string } }) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  const ticketId = parseOptionalPartyId(body.ticket_id);
  if (!ticketId) return NextResponse.json({ error: 'missing_ticket_id' }, { status: 400 });
  const requestId = parseAppendClientRequestId(body.request_id);
  if (!requestId) return NextResponse.json({ error: 'missing_request_id' }, { status: 400 });
  const nifRaw = typeof body.customer_nif === 'string' ? body.customer_nif.trim() : '';
  const customerNif = nifRaw ? parsePortugueseNif(nifRaw) : '';
  if (customerNif == null) return NextResponse.json({ error: 'invalid_nif' }, { status: 400 });

  const auth = await authorizeInvoice(params.slug, req);
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const result = await enqueueInvoiceTicketJob({
    admin: auth.admin,
    restaurantId: auth.restaurantId,
    ticketId,
    requestId,
    customerNif,
    customerName: typeof body.customer_name === 'string' ? body.customer_name.trim() : '',
    createdBy: auth.actor.userId,
  });
  if (!result.ok) {
    const { status, error, message, missing } = result;
    return NextResponse.json({ error, message, missing }, { status });
  }
  return NextResponse.json({ ok: true, job: result.job });
}

/** GET ?ticket_id= — the ticket's invoice if issued, and its latest job. */
export async function GET(req: Request, { params }: { params: { slug: string } }) {
  const ticketId = parseOptionalPartyId(new URL(req.url).searchParams.get('ticket_id'));
  if (!ticketId) return NextResponse.json({ error: 'missing_ticket_id' }, { status: 400 });

  const auth = await authorizeInvoice(params.slug, req);
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { admin, restaurantId } = auth;
  const [issued, latest] = await Promise.all([
    loadIssuedInvoice({ admin, restaurantId, ticketId }),
    admin
      .from('bill_sync_jobs')
      .select('id, status, error_code, error_message, document_id, invoice_no')
      .eq('restaurant_id', restaurantId)
      .eq('ticket_id', ticketId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (latest.error) {
    return NextResponse.json({ error: 'query_failed', message: latest.error.message }, { status: 500 });
  }
  return NextResponse.json({ issued, job: latest.data });
}
