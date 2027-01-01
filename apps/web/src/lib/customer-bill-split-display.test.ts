import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildGuestSplitDisplayRows,
  buildCustomerTableSettlementSummary,
  guestByItemPoolFullyCalled,
  guestByItemPoolFullyCalledFromSplit,
  orderCustomerTableSplitRows,
  type CustomerSplitRowDisplay,
} from './customer-bill-split-display';

describe('buildGuestSplitDisplayRows', () => {
  const paid = (amount: number, gross: number) => ({
    id: '1',
    party_id: null,
    person_index: 0,
    person_name: 'Ana',
    amount,
    gross_amount: gross, coupon_amount: 0,
    created_at: '',
    payment_method: null,
  });

  it('a guest who paid with a staff discount is settled, at menu price', () => {
    const rows = buildGuestSplitDisplayRows(
      [
        { name: 'Ana', amount: 30 },
        { name: 'Tom', amount: 70 },
      ],
      [paid(27, 30)],
      100,
    );
    assert.deepEqual(
      rows.map((row) => [row.settlementStatus, row.obligationAmount, row.outstandingAmount]),
      [
        ['settled', 30, 0],
        ['due', 70, 70],
      ],
    );
    assert.deepEqual(buildCustomerTableSettlementSummary(rows, 100), {
      table: 100,
      collected: 30,
      called: 70,
      unclaimed: 0,
    });
  });

  it('ordered more after paying: only the new dishes are outstanding, stale paid flag ignored', () => {
    const [row] = buildGuestSplitDisplayRows(
      [{ name: 'Ana', amount: 27.45, paid: true }],
      [paid(19.95, 19.95)],
      27.45,
    );
    assert.equal(row!.settlementStatus, 'partial');
    assert.equal(row!.outstandingAmount, 7.5);
  });
});

describe('guestByItemPoolFullyCalled', () => {
  it('is true only when the table has money, nothing unclaimed, and called outstanding', () => {
    assert.equal(
      guestByItemPoolFullyCalled({ table: 42, unclaimed: 0, called: 42 }),
      true,
    );
    assert.equal(
      guestByItemPoolFullyCalled({ table: 42, unclaimed: 10, called: 32 }),
      false,
    );
    assert.equal(
      guestByItemPoolFullyCalled({ table: 42, unclaimed: 0, called: 0 }),
      false,
    );
    assert.equal(
      guestByItemPoolFullyCalled({ table: 0, unclaimed: 0, called: 0 }),
      false,
    );
  });

  it('reads from a by-item split + ledger via the sole summary', () => {
    const split = {
      id: 'bs1',
      restaurant_id: 'r1',
      session_id: 's1',
      table_id: 't1',
      display_name: 'A1',
      order_ids: [] as string[],
      status: 'requested' as const,
      split_mode: 'by_item' as const,
      persons: [],
      result: [{ name: '张三', amount: 28, party_id: 'p1' }],
      total_amount: 28,
      created_at: '',
    };
    assert.equal(
      guestByItemPoolFullyCalledFromSplit({
        split,
        collectedPayments: [],
        tableTotal: 28,
      }),
      true,
    );
    assert.equal(
      guestByItemPoolFullyCalledFromSplit({
        split: { ...split, split_mode: 'whole_table' },
        collectedPayments: [],
        tableTotal: 28,
      }),
      false,
    );
    const rows = buildGuestSplitDisplayRows(split.result, [], 28);
    assert.deepEqual(buildCustomerTableSettlementSummary(rows, 28), {
      table: 28,
      collected: 0,
      called: 28,
      unclaimed: 0,
    });
  });
});

describe('orderCustomerTableSplitRows', () => {
  const row = (
    name: string,
    settlementStatus: CustomerSplitRowDisplay['settlementStatus'],
    calledAt?: string,
    mine = false,
  ): CustomerSplitRowDisplay => ({
    name,
    obligationAmount: 1,
    collectedAmount: settlementStatus === 'settled' ? 1 : 0,
    outstandingAmount: settlementStatus === 'settled' ? 0 : 1,
    settlementStatus,
    mine,
    calledAt,
  });

  it('puts my unpaid ticket first, other unpaid next, settled last, newest call first per band', () => {
    const ordered = orderCustomerTableSplitRows([
      row('paid-old', 'settled', '2026-10-12T10:00:00Z'),
      row('other-old', 'due', '2026-10-12T10:05:00Z'),
      row('mine-paid', 'settled', '2026-10-12T10:20:00Z', true),
      row('other-new', 'due', '2026-10-12T10:30:00Z'),
      row('mine', 'due', '2026-10-12T10:10:00Z', true),
      row('paid-new', 'settled', '2026-10-12T10:25:00Z'),
    ]);
    assert.deepEqual(
      ordered.map((r) => r.name),
      ['mine', 'other-new', 'other-old', 'paid-new', 'mine-paid', 'paid-old'],
    );
  });

  it('treats a ticket without a call time as the oldest of its band', () => {
    const ordered = orderCustomerTableSplitRows([
      row('no-time', 'due'),
      row('timed', 'due', '2026-10-12T10:00:00Z'),
    ]);
    assert.deepEqual(ordered.map((r) => r.name), ['timed', 'no-time']);
  });
});
