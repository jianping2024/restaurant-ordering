import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseChainSyncRequest, type ChainSyncDay } from '@mesa/shared';
import type { AnalyticsItemOrder } from '@/lib/analytics/analytics.repository';
import { buildChainTableSession, summarizeTenders } from '@/lib/chain-sync/build-table-session';
import { pendingChainSyncDays } from '@/lib/chain-sync/pending-days';
import type { SessionCollectedPayment } from '@/lib/checkout-session-payments';

const payment = (patch: Partial<SessionCollectedPayment>) =>
  ({ amount: 10, payment_method: null, payment_lines: null, ...patch }) as SessionCollectedPayment;

describe('pendingChainSyncDays', () => {
  it('returns missing days and days changed after the snapshot, newest first', () => {
    const changes = [
      { businessDate: '2026-12-18', changedAt: '2026-12-18T23:00:00Z' },
      { businessDate: '2026-12-19', changedAt: '2026-12-20T00:30:00Z' },
      { businessDate: '2026-12-20', changedAt: '2026-12-20T22:00:00Z' },
    ];
    const synced = [
      { businessDate: '2026-12-18', sourceAt: '2026-12-19T00:00:00+00:00' },
      { businessDate: '2026-12-19', sourceAt: '2026-12-20T00:00:00+00:00' },
    ];
    assert.deepEqual(pendingChainSyncDays(changes, synced), ['2026-12-20', '2026-12-19']);
  });

  it('re-reads a day changed right before its snapshot', () => {
    const changes = [{ businessDate: '2026-12-20', changedAt: '2026-12-20T12:00:00Z' }];
    const at = (sourceAt: string) => [{ businessDate: '2026-12-20', sourceAt }];
    assert.equal(pendingChainSyncDays(changes, at('2026-12-20T12:01:00Z')).length, 1);
    assert.equal(pendingChainSyncDays(changes, at('2026-12-20T12:02:00Z')).length, 0);
  });
});

describe('summarizeTenders', () => {
  it('never reports an unrecorded tender as a card payment', () => {
    assert.deepEqual(summarizeTenders([payment({})]), { paymentMethod: null, paymentBreakdown: [] });
    assert.deepEqual(summarizeTenders([]), { paymentMethod: null, paymentBreakdown: [] });
  });

  it('adds split tenders to single ones', () => {
    const out = summarizeTenders([
      payment({ payment_method: 'CASH', amount: 5 }),
      payment({
        payment_method: 'MIXED',
        amount: 10,
        payment_lines: [
          { method: 'CASH', amount: '4.00' },
          { method: 'MULTIBANCO', amount: '6.00' },
        ],
      }),
    ]);
    assert.equal(out.paymentMethod, 'MIXED');
    assert.deepEqual(out.paymentBreakdown, [
      { method: 'MULTIBANCO', amount: 6 },
      { method: 'CASH', amount: 9 },
    ]);
  });
});

describe('buildChainTableSession', () => {
  const orders = [
    {
      id: 'o1',
      status: 'done',
      total_amount: 13,
      created_at: '2026-12-20T12:00:00Z',
      items: [
        { id: 'd1', name: 'Arroz', name_pt: 'Arroz', name_zh: '炒饭', price: 5, qty: 2 },
        { id: 'd2', name: 'Agua', name_pt: 'Agua', price: 3, qty: 1 },
        { id: 'd3', name: 'Sopa', name_pt: 'Sopa', price: 9, qty: 1, item_status: 'voided' },
      ],
    },
  ] as unknown as AnalyticsItemOrder[];
  const build = (revenue: number, closedUnpaid: boolean) =>
    buildChainTableSession({
      session: { id: 's1', opened_at: '2026-12-20T12:00:00Z', closed_at: '2026-12-20T13:00:00Z' },
      displayName: '5',
      operatorName: null,
      revenue,
      closedUnpaid,
      itemOrders: orders,
      payments: [],
    });

  it('reads order quantities, skips voided dishes and derives the discount', () => {
    const session = build(11.7, false);
    assert.deepEqual(session.items.map((i) => [i.namePt, i.qty, i.amount]), [['Arroz', 2, 10], ['Agua', 1, 3]]);
    assert.equal(session.payableAmount, 11.7);
    assert.equal(session.discountAmount, 1.3);
  });

  it('does not call an unpaid bill a discount', () => {
    assert.equal(build(0, true).discountAmount, 0);
  });
});

describe('parseChainSyncRequest', () => {
  const day: ChainSyncDay = {
    businessDate: '2026-12-20',
    sourceAt: '2026-12-20T12:00:00.000Z',
    stat: null,
    dishes: [],
    tableSessions: [],
    abnormalOperations: [],
    control: { sessionCount: 0, dishQuantity: 0 },
  };

  it('accepts a complete day and an empty "nothing changed" request', () => {
    assert.ok(parseChainSyncRequest({ day, upToDate: false }));
    assert.ok(parseChainSyncRequest({ day: null, upToDate: true }));
  });

  it('rejects the whole day when one row is malformed, and the previous payload format', () => {
    const dish = { menuItemId: 'd1', itemCode: null, namePt: '', nameEn: null, nameZh: null, consumedQuantity: 1, amount: 1 };
    assert.equal(parseChainSyncRequest({ day: { ...day, dishes: [dish] }, upToDate: true }), null);
    assert.equal(parseChainSyncRequest({ dailyStats: [], tableSessions: [] }), null);
    assert.equal(parseChainSyncRequest(null), null);
  });
});
