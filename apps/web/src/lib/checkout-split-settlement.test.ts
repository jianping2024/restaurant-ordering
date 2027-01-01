import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { discountedObligationAmount } from './checkout-split-math';
import {
  buildSplitSettlementRows,
  isMultiPersonSplitBill,
  isSplitSettlementPending,
  splitSettlementCollectAmount,
} from './checkout-split-settlement';

describe('buildSplitSettlementRows', () => {
  it('marks settled when ledger covers obligation', () => {
    const rows = buildSplitSettlementRows(
      [{ name: '客人 1', amount: 201.27 }],
      [{ id: '1', party_id: null, person_index: 0, person_name: '客人 1', amount: 201.27, gross_amount: 201.27, coupon_amount: 0, created_at: '', payment_method: null, payment_lines: null }],
      0,
      201.27,
    );
    assert.equal(rows[0]?.settlementStatus, 'settled');
    assert.equal(rows[0]?.outstandingAmount, 0);
  });

  it('applies discountRate inside obligation — sole fold for settlement status', () => {
    // Pre-discount 22.45 @ 10% → 20.21; collecting 20.21 must settle (not leave €2.24 partial).
    const rows = buildSplitSettlementRows(
      [{ name: 'J', amount: 22.45 }],
      [{ id: '1', party_id: null, person_index: 0, person_name: 'J', amount: 20.21, gross_amount: 22.45, coupon_amount: 0, created_at: '', payment_method: null, payment_lines: null }],
      10,
      22.45,
    );
    assert.equal(rows[0]?.obligationAmount, 20.21);
    assert.equal(rows[0]?.settlementStatus, 'settled');
    assert.equal(rows[0]?.outstandingAmount, 0);
  });

  it('multi-person discount: last ticket closes the discounted bill exactly', () => {
    const rows = buildSplitSettlementRows(
      [
        { name: 'John', amount: 22.45 },
        { name: 'Tom', amount: 33 },
        { name: 'J', amount: 1.85 },
      ],
      [
        { id: '1', party_id: null, person_index: 0, person_name: 'John', amount: 20.21, gross_amount: 22.45, coupon_amount: 0, created_at: '', payment_method: null, payment_lines: null },
        { id: '2', party_id: null, person_index: 1, person_name: 'Tom', amount: 29.7, gross_amount: 33, coupon_amount: 0, created_at: '', payment_method: null, payment_lines: null },
      ],
      10,
      57.3,
    );
    assert.equal(rows[0]?.settlementStatus, 'settled');
    assert.equal(rows[1]?.settlementStatus, 'settled');
    assert.equal(rows[2]?.obligationAmount, 1.66);
    assert.equal(rows[2]?.outstandingAmount, 1.66);
    assert.equal(rows[2]?.settlementStatus, 'due');
  });

  it('five-way sequential: Marry obligation stays 3.50 while the first four pay', () => {
    const pre = [
      { name: 'John', amount: 19.95 },
      { name: 'Tom', amount: 28.18 },
      { name: 'Jim', amount: 8.4 },
      { name: 'Jimmy', amount: 1.23 },
      { name: 'Marry', amount: 3.89 },
    ];
    const rows = buildSplitSettlementRows(
      pre,
      [
        { id: '1', party_id: null, person_index: 0, person_name: 'John', amount: 17.96, gross_amount: 19.95, coupon_amount: 0, created_at: '', payment_method: null, payment_lines: null },
        { id: '2', party_id: null, person_index: 1, person_name: 'Tom', amount: 25.37, gross_amount: 28.18, coupon_amount: 0, created_at: '', payment_method: null, payment_lines: null },
        { id: '3', party_id: null, person_index: 2, person_name: 'Jim', amount: 7.56, gross_amount: 8.4, coupon_amount: 0, created_at: '', payment_method: null, payment_lines: null },
        { id: '4', party_id: null, person_index: 3, person_name: 'Jimmy', amount: 1.1, gross_amount: 1.23, coupon_amount: 0, created_at: '', payment_method: null, payment_lines: null },
      ],
      10,
      61.65,
    );
    assert.equal(rows[3]?.obligationAmount, 1.1);
    assert.equal(rows[3]?.settlementStatus, 'settled');
    assert.equal(rows[4]?.obligationAmount, 3.5);
    assert.equal(rows[4]?.outstandingAmount, 3.5);
    const collected = 17.96 + 25.37 + 7.56 + 1.1;
    assert.equal(Number((55.49 - collected).toFixed(2)), 3.5);
  });

  it('shows partial when obligation was inflated after resume merge bug', () => {
    const rows = buildSplitSettlementRows(
      [{ name: '客人 1', amount: 301.9 }],
      [{ id: '1', party_id: null, person_index: 0, person_name: '客人 1', amount: 201.27, gross_amount: 201.27, coupon_amount: 0, created_at: '', payment_method: null, payment_lines: null }],
      0,
      301.9,
    );
    assert.equal(rows[0]?.settlementStatus, 'partial');
    assert.equal(rows[0]?.outstandingAmount, 100.63);
  });

  it('keeps three-way even obligations consistent after continuation', () => {
    const rows = buildSplitSettlementRows(
      [
        { name: '客人 1', amount: 201.27 },
        { name: '客人 2', amount: 201.27 },
        { name: '客人 3', amount: 201.26 },
      ],
      [{ id: '1', party_id: null, person_index: 0, person_name: '客人 1', amount: 201.27, gross_amount: 201.27, coupon_amount: 0, created_at: '', payment_method: null, payment_lines: null }],
      0,
      603.8,
    );
    assert.equal(rows[0]?.settlementStatus, 'settled');
    assert.deepEqual(rows.map((row) => row.outstandingAmount), [0, 201.27, 201.26]);
  });

  it('does not treat zero-obligation unpaid row as settled or pending', () => {
    const rows = buildSplitSettlementRows(
      [
        { name: '客人 1', amount: 0 },
        { name: '客人 2', amount: 28.15 },
      ],
      [],
      0,
      28.15,
    );
    assert.equal(rows[0]?.settlementStatus, 'due');
    assert.equal(rows[0]?.outstandingAmount, 0);
    assert.equal(isSplitSettlementPending(rows[0]!), false);
    assert.equal(rows[1]?.settlementStatus, 'due');
    assert.equal(isSplitSettlementPending(rows[1]!), true);
  });
});

describe('seat dues: discount belongs to the dishes, not to whoever claimed first', () => {
  const party = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const seat = (n: number, amount: number) => ({ name: 'Ana', party_id: party(n), amount });
  const paid = (n: number, gross: number, amount: number) => ({
    id: `p${n}-${gross}`, party_id: party(n), person_index: null, person_name: 'Ana', amount,
    gross_amount: gross, coupon_amount: 0, created_at: '', payment_method: null, payment_lines: null,
  });
  const due = (rows: ReturnType<typeof buildSplitSettlementRows>) =>
    rows.map((row) => row.outstandingAmount);

  it('unclaimed dishes keep their own discounted money', () => {
    assert.deepEqual(due(buildSplitSettlementRows([seat(1, 30)], [], 10, 100)), [27]);
  });

  it('a settled guest never owes again when another guest orders more', () => {
    const before = [seat(1, 10.05), seat(2, 10.05), seat(3, 10.05)];
    const [a, b] = due(buildSplitSettlementRows(before, [], 10, 30.15));
    const payments = [paid(1, 10.05, a!), paid(2, 10.05, b!)];
    for (let cents = 1; cents <= 300; cents += 1) {
      const more = (1005 + cents) / 100;
      const total = (3015 + cents) / 100;
      const rows = buildSplitSettlementRows([before[0]!, before[1]!, seat(3, more)], payments, 10, total);
      assert.deepEqual(due(rows).slice(0, 2), [0, 0]);
      assert.equal(
        Math.round((a! + b! + due(rows)[2]!) * 100),
        Math.round(discountedObligationAmount(total, 10) * 100),
      );
    }
  });

  it('more than ten guests: leftover cents follow the bill order, not text order', () => {
    const rows = Array.from({ length: 12 }, (_, i) => seat(i + 1, 1.25));
    assert.deepEqual(
      due(buildSplitSettlementRows(rows, [], 10, 15)),
      [1.13, 1.13, 1.13, 1.13, 1.13, 1.13, 1.12, 1.12, 1.12, 1.12, 1.12, 1.12],
    );
  });
});

describe('splitSettlementCollectAmount', () => {
  it('returns outstanding for partial rows', () => {
    const row = buildSplitSettlementRows(
      [{ name: 'Ana', amount: 27.45 }],
      [{ id: '1', party_id: null, person_index: 0, person_name: 'Ana', amount: 19.95, gross_amount: 19.95, coupon_amount: 0, created_at: '', payment_method: null, payment_lines: null }],
      0,
      27.45,
    )[0]!;
    assert.equal(splitSettlementCollectAmount(row), 7.5);
  });
});

describe('isMultiPersonSplitBill', () => {
  it('is true when result has more than one row', () => {
    assert.equal(
      isMultiPersonSplitBill({
        result: [
          { name: 'jack', amount: 40 },
          { name: 'tom', amount: 20 },
        ],
      }),
      true,
    );
  });

  it('is false for whole-table single row', () => {
    assert.equal(isMultiPersonSplitBill({ result: [{ name: 'Total', amount: 60 }] }), false);
  });
});
