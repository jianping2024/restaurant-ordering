/**
 * Closing a table by hand needs a confirmation, a member of staff and (unpaid) a reason; the nightly
 * close needs none. Runs the real close functions against the database.
 * Local database only; uses its own throw-away tables.
 *
 *   cd apps/web && node --import tsx ../../scripts/phase3-table-session-close-guards.mts [slug]
 */
import { randomUUID } from 'node:crypto';
import { verifyOnDisposableBills, type DisposableBill } from './lib/disposable-bill.mts';
import { closeActiveTableSessionWithOperationalCleanup } from '../apps/web/src/lib/close-active-table-session-with-cleanup.ts';
import { invokeCloseTableSessionManual } from '../apps/web/src/lib/table-session/close-table-session.repository.ts';

await verifyOnDisposableBills(async ({ admin, restaurantId, ownerId, openBill, must, check }) => {
  const close = async (bill: DisposableBill, options: { confirm?: boolean; reason?: string; by?: string } = {}) => {
    const r = await invokeCloseTableSessionManual(admin, {
      restaurantId,
      tableId: bill.tableId,
      operatorUserId: options.by ?? ownerId,
      closedReason: 'owner_forced',
      confirmClose: options.confirm ?? false,
      unpaidReason: options.reason,
    });
    return r.ok ? 'closed' : r.code;
  };
  const stored = async (bill: DisposableBill) => {
    const [session, splits, order] = await Promise.all([
      must('session', admin.from('table_sessions').select('status, closed_reason, closed_by_user_id').eq('id', bill.sessionId).single()),
      must('splits', admin.from('bill_splits').select('status').eq('session_id', bill.sessionId)),
      must('order', admin.from('orders').select('total_amount').eq('id', bill.orderId).single()),
    ]);
    return [
      session!.status, session!.closed_reason, session!.closed_by_user_id,
      splits!.map((s) => s.status), Number(order!.total_amount),
    ];
  };

  const requested = await openBill();
  const open = ['billing', null, null, ['requested'], 100];
  check('without confirmation: refused', await close(requested), 'close_confirm_required');
  check('not a member of staff: refused', await close(requested, { confirm: true, by: randomUUID() }), 'forbidden');
  check('unpaid without a reason: refused', await close(requested, { confirm: true }), 'reason_required');
  check('refused closes change nothing', await stored(requested), open);
  check('confirmed with a reason: closed', await close(requested, { confirm: true, reason: 'customer_left' }), 'closed');
  check('bill cancelled, order kept, closer recorded', await stored(requested), ['closed', 'owner_forced', ownerId, ['cancelled'], 100]);

  const cooking = await openBill({ withSplit: false });
  check('dishes still cooking, without confirmation: refused', await close(cooking), 'close_confirm_required');
  check('dishes still cooking, confirmed: closed', await close(cooking, { confirm: true, reason: 'customer_left' }), 'closed');

  const nightly = await openBill();
  const r = await closeActiveTableSessionWithOperationalCleanup(admin, restaurantId, nightly.tableId, 'auto_nightly');
  check('nightly close needs no confirmation', r.ok, true);
  check('nightly close records nobody', await stored(nightly), ['closed', 'auto_nightly', null, ['cancelled'], 100]);
});
