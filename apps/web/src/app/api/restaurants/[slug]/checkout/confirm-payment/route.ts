import { NextResponse } from 'next/server';
import { checkoutErrorResponse } from '@/lib/checkout-error-response';
import { parseAppendClientRequestId } from '@/lib/append-idempotency';
import { authorizeCheckoutConfirmPayment } from '@/lib/checkout-confirm-payment-auth';
import {
  confirmBillSplitPayment,
  confirmBillSplitRemainingPayments,
  shouldHoldCheckoutSessionOpen,
} from '@/lib/checkout-confirm-payment';
import {
  parseBillSyncPaymentLines,
  parseBillSyncPaymentMethod,
  validatePaymentLinesForMethod,
} from '@/lib/bill-sync-payload';
import { parseOptionalPartyId } from '@/lib/split-party-id';

export const runtime = 'nodejs';

export async function POST(
  req: Request,
  { params }: { params: { slug: string } },
) {
  const slug = params.slug?.trim();
  if (!slug) {
    return checkoutErrorResponse('missing_slug');
  }

  let body: {
    bill_split_id?: unknown;
    party_id?: unknown;
    collect_remaining?: unknown;
    collected_amount?: unknown;
    payment_method?: unknown;
    payment_lines?: unknown;
    client_request_id?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return checkoutErrorResponse('invalid_json');
  }

  const billSplitId = typeof body.bill_split_id === 'string' ? body.bill_split_id.trim() : '';
  if (!billSplitId) {
    return checkoutErrorResponse('missing_bill_split_id');
  }

  const clientRequestId = parseAppendClientRequestId(body.client_request_id);
  if (!clientRequestId) {
    return checkoutErrorResponse('invalid_client_request_id');
  }

  const collectRemaining = body.collect_remaining === true;
  const partyId = collectRemaining ? '' : parseOptionalPartyId(body.party_id);
  if (!collectRemaining && !partyId) {
    return checkoutErrorResponse('invalid_party_id');
  }

  const collectedAmount =
    typeof body.collected_amount === 'number' && Number.isFinite(body.collected_amount)
      ? body.collected_amount
      : undefined;

  const paymentMethodRaw =
    typeof body.payment_method === 'string' ? body.payment_method.trim() : '';
  if (!paymentMethodRaw) {
    return checkoutErrorResponse('missing_payment_method');
  }
  const paymentMethod = parseBillSyncPaymentMethod(paymentMethodRaw);
  if (!paymentMethod) {
    return checkoutErrorResponse('invalid_payment_method');
  }
  if (collectRemaining && paymentMethod === 'MIXED') {
    return checkoutErrorResponse('invalid_payment_method');
  }

  const paymentLines =
    collectRemaining || body.payment_lines === undefined || body.payment_lines === null
      ? null
      : parseBillSyncPaymentLines(body.payment_lines);
  if (!collectRemaining && body.payment_lines != null && paymentLines === null) {
    return checkoutErrorResponse('invalid_payment_lines');
  }
  const linesErr = collectRemaining
    ? null
    : validatePaymentLinesForMethod(paymentMethod, paymentLines, collectedAmount ?? 0);
  if (linesErr) {
    return NextResponse.json({ error: linesErr }, { status: 400 });
  }

  const auth = await authorizeCheckoutConfirmPayment(slug, req);
  if ('error' in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  if (collectRemaining) {
    const batchResult = await confirmBillSplitRemainingPayments({
      admin: auth.admin,
      restaurantId: auth.restaurantId,
      billSplitId,
      paymentMethod,
      collectedAmount,
      clientRequestId,
      createdByUserId: auth.actor.userId,
      actor: auth.actor,
    });
    if (!batchResult.ok) {
      return NextResponse.json(
        { error: batchResult.code, message: batchResult.message },
        { status: batchResult.status },
      );
    }
    return NextResponse.json({
      ok: true,
      all_paid: batchResult.all_paid,
      result: batchResult.result,
      final_amount: batchResult.final_amount,
      collected_total: batchResult.collected_total,
      collected_count: batchResult.collected_count,
      collected_party_ids: batchResult.collected_party_ids,
      collection: batchResult.collection,
      collections: batchResult.collections,
    });
  }

  const holdSessionOpen = await shouldHoldCheckoutSessionOpen({
    admin: auth.admin,
    restaurantId: auth.restaurantId,
    billSplitId,
    partyId: partyId!,
  });

  const result = await confirmBillSplitPayment({
    admin: auth.admin,
    restaurantId: auth.restaurantId,
    billSplitId,
    partyId: partyId!,
    paymentMethod,
    paymentLines,
    collectedAmount,
    clientRequestId,
    createdByUserId: auth.actor.userId,
    actor: auth.actor,
    holdSessionOpen,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.code, message: result.message },
      { status: result.status },
    );
  }

  return NextResponse.json({
    ok: true,
    all_paid: result.all_paid,
    result: result.result,
    final_amount: result.final_amount,
    collection: result.collection,
  });
}
