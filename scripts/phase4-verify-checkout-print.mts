/**
 * Receipts after collecting: one job per payment and one final receipt, however often it is asked.
 * Local database only; uses its own throw-away table. Disconnect the print program first: the jobs
 * exist for a moment before they are removed again.
 *
 *   cd apps/web && node --import tsx ../../scripts/phase4-verify-checkout-print.mts [slug]
 */
import { randomUUID } from 'node:crypto';
import { verifyOnDisposableBills } from './lib/disposable-bill.mts';
import { confirmBillSplitPayment } from '../apps/web/src/lib/checkout-confirm-payment.ts';
import { enqueueReceiptPrint } from '../apps/web/src/lib/order-receipt-enqueue.ts';

await verifyOnDisposableBills(async ({ admin, restaurantId, openBill, must, check }) => {
  const bill = await openBill();
  const billSplitId = bill.billSplitId!;
  const jobs = async () => {
    const rows = await must(
      'print_jobs',
      admin.from('print_jobs').select('payload').eq('restaurant_id', restaurantId).eq('payload->>table_id', bill.tableId),
    );
    return rows!.map((row) => (row.payload as { receipt_variant: string }).receipt_variant).sort();
  };

  const paymentIds: string[] = [];
  for (const partyId of bill.partyIds) {
    const paid = await confirmBillSplitPayment({
      admin, restaurantId, billSplitId, partyId,
      paymentMethod: 'MULTIBANCO', collectedAmount: 50, clientRequestId: randomUUID(),
    });
    if (!paid.ok || !paid.collection) throw new Error(`collect: ${JSON.stringify(paid)}`);
    paymentIds.push(paid.collection.id);
  }
  check('collecting alone prints nothing', await jobs(), []);

  const print = (variant: 'split_payment' | 'final', personIndex?: number) =>
    enqueueReceiptPrint({
      admin, restaurantId, billSplitId, variant, personIndex,
      printLocale: 'pt',
      sessionId: bill.sessionId,
      tableId: bill.tableId,
      tableDisplayName: bill.tableName,
      amountPaid: personIndex == null ? 100 : 50,
      paymentMethod: 'MULTIBANCO',
      collectedPaymentId: personIndex == null ? null : paymentIds[personIndex],
      printSource: 'staff_manual',
    });
  const printAll = async () => [await print('split_payment', 0), await print('split_payment', 1), await print('final')];
  const wanted = ['final', 'split_payment', 'split_payment'];

  const first = await printAll();
  check('first time: every receipt is queued', first.map((r) => r.ok && 'job_id' in r && !r.deduped), [true, true, true]);
  check('first time: two payments and one final', await jobs(), wanted);
  const second = await printAll();
  check('asked again: the same jobs come back', second.map((r) => r.ok && 'job_id' in r && r.deduped === true), [true, true, true]);
  check('asked again: no new jobs', await jobs(), wanted);
});
