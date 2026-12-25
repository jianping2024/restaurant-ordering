/**
 * Collecting money under concurrency, through the real confirmBillSplitPayment and database.
 * Local database only; uses its own throw-away table.
 *
 *   cd apps/web && node --import tsx ../../scripts/phase3-verify-checkout-confirm.mts [slug]
 */
import { randomUUID } from 'node:crypto';
import { verifyOnDisposableBills } from './lib/disposable-bill.mts';
import { confirmBillSplitPayment } from '../apps/web/src/lib/checkout-confirm-payment.ts';

await verifyOnDisposableBills(async ({ admin, restaurantId, openBill, must, check }) => {
  const collect = (billSplitId: string, partyId: string, extra: { restaurantId?: string; amount?: number; requestId?: string } = {}) =>
    confirmBillSplitPayment({
      admin,
      restaurantId: extra.restaurantId ?? restaurantId,
      billSplitId,
      partyId,
      paymentMethod: 'MULTIBANCO', // never opens the cash drawer
      collectedAmount: extra.amount ?? 50,
      clientRequestId: extra.requestId ?? randomUUID(),
    });
  const outcome = (r: Awaited<ReturnType<typeof collect>>) => (r.ok ? 'ok' : `${r.status} ${r.code}`);
  const stored = async (sessionId: string) => {
    const rows = (table: string) => must(table, admin.from(table).select('id').eq('session_id', sessionId));
    const [split, session, payments, tickets] = await Promise.all([
      must('split', admin.from('bill_splits').select('status, result').eq('session_id', sessionId).single()),
      must('session', admin.from('table_sessions').select('status').eq('id', sessionId).single()),
      rows('session_collected_payments'),
      rows('checkout_invoice_tickets'),
    ]);
    return {
      paid: (split!.result as { paid?: boolean }[]).filter((row) => row.paid).length,
      split: split!.status,
      session: session!.status,
      payments: payments!.length,
      tickets: tickets!.length,
    };
  };
  const untouched = { paid: 0, split: 'requested', session: 'billing', payments: 0, tickets: 0 };
  const settled = { paid: 2, split: 'paid', session: 'closed', payments: 2, tickets: 2 };

  const bill = await openBill();
  const [a, b] = bill.partyIds;
  const both = await Promise.all([collect(bill.billSplitId!, a), collect(bill.billSplitId!, b)]);
  check('two people pay at once: both succeed', both.map(outcome), ['ok', 'ok']);
  check('two people pay at once: nothing lost, table closed', await stored(bill.sessionId), settled);
  check('paying again is refused', outcome(await collect(bill.billSplitId!, a)), '409 already_paid');
  check('paying again changes nothing', await stored(bill.sessionId), settled);

  const twice = await openBill();
  const requestId = randomUUID();
  const repeated = await Promise.all([1, 2, 3].map(() => collect(twice.billSplitId!, twice.partyIds[0], { requestId })));
  check('the same request three times: all succeed', repeated.map(outcome), ['ok', 'ok', 'ok']);
  check('the same request three times: one payment, one ticket', await stored(twice.sessionId), {
    paid: 1, split: 'requested', session: 'billing', payments: 1, tickets: 1,
  });

  const refused = await openBill();
  const refusals = [
    await collect(refused.billSplitId!, refused.partyIds[0], { restaurantId: randomUUID() }),
    await collect(refused.billSplitId!, randomUUID()),
    await collect(refused.billSplitId!, refused.partyIds[0], { amount: 49 }),
  ];
  check('another restaurant, unknown person, wrong amount: refused', refusals.map((r) => r.ok), [false, false, false]);
  console.log(`     ${refusals.map(outcome).join(' | ')}`);
  check('refused payments save nothing', await stored(refused.sessionId), untouched);
});
