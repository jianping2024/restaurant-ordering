import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { BillSplit } from '@/types';
import {
  hasConfirmedPerson,
  isByItemPerTicketCheckoutPlan,
  ledgerPaymentTicketKey,
  omitsSessionResumeOrdering,
  parseSessionCollectedPayments,
  resumeCheckoutBlockReason,
  paymentsForResultSeat,
  totalCollectedAmount,
} from './checkout-session-payments';

function billSplit(overrides: Partial<BillSplit> = {}): BillSplit {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    restaurant_id: '11111111-1111-4111-8111-111111111111',
    order_ids: [],
    split_mode: 'even',
    persons: [],
    result: [],
    total_amount: 0,
    status: 'requested',
    created_at: '2026-05-29T00:00:00.000Z',
    session_id: '44444444-4444-4444-8444-444444444444',
    table_id: '33333333-3333-4333-8333-333333333333',
    display_name: 'A-01',
    ...overrides,
  };
}

describe('ledgerPaymentTicketKey', () => {
  it('prefers party_id over stale person_index', () => {
    const pedroId = '103bcad1-21e0-4314-bfbb-5c2a1667457b';
    const yId = '14654286-19cf-498e-a220-bdad2504152c';
    const key = ledgerPaymentTicketKey(
      {
        party_id: pedroId,
        person_index: 1,
        person_name: 'Pedro',
      },
      [
      { name: 'Pedro', party_id: pedroId },
      { name: 'Y', party_id: yId },
      ],
    );
    assert.equal(key, `p:${pedroId}`);
  });

  it('falls back to person_index when party_id is null', () => {
    const bobId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
    const key = ledgerPaymentTicketKey(
      {
        party_id: null,
        person_index: 1,
        person_name: 'Bob',
      },
      [
      { name: 'Ana', party_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' },
      { name: 'Bob', party_id: bobId },
      ],
    );
    assert.equal(key, `p:${bobId}`);
  });
});

describe('parseSessionCollectedPayments', () => {
  it('maps person_index', () => {
    const rows = parseSessionCollectedPayments([
      {
        id: 'pay-1',
        party_id: null,
        person_index: 1,
        person_name: 'John',
        amount: 26.4,
        gross_amount: 26.4, coupon_amount: 0,
        created_at: '2026-06-27T14:30:00.000Z',
        payment_method: 'MULTIBANCO',
      },
    ]);
    assert.equal(rows[0]?.person_index, 1);
    assert.equal(rows[0]?.payment_method, 'MULTIBANCO');
    assert.equal(rows[0]?.gross_amount, 26.4);
  });
});

describe('hasConfirmedPerson', () => {
  it('ignores vacuous paid flags on zero obligation', () => {
    assert.equal(
      hasConfirmedPerson(
        billSplit({
          result: [
            { name: 'Pessoa 1', amount: 0, paid: true },
            { name: 'Pessoa 2', amount: 14.95, paid: false },
          ],
        }),
      ),
      false,
    );
  });

  it('is true when a positive obligation is marked paid', () => {
    assert.equal(
      hasConfirmedPerson(
        billSplit({ result: [{ name: 'John', amount: 30, paid: true }] }),
      ),
      true,
    );
  });
});

describe('totalCollectedAmount', () => {
  it('sums all ledger rows', () => {
    assert.equal(
      totalCollectedAmount([
        { id: '1', party_id: null, person_index: 0, person_name: 'A', amount: 10, gross_amount: 10, coupon_amount: 0, created_at: '', payment_method: null,
      payment_lines: null },
        { id: '2', party_id: null, person_index: 1, person_name: 'B', amount: 5.5, gross_amount: 5.5, coupon_amount: 0, created_at: '', payment_method: null,
      payment_lines: null },
      ]),
      15.5,
    );
  });
});

describe('billSplit placeholder', () => {
  it('keeps test helper referenced', () => {
    assert.equal(billSplit().display_name, 'A-01');
  });
});

describe('isByItemPerTicketCheckoutPlan', () => {
  it('is true only for by_item (ignores stray call hydrate on other modes)', () => {
    assert.equal(isByItemPerTicketCheckoutPlan(billSplit({ split_mode: 'whole_table' })), false);
    assert.equal(
      isByItemPerTicketCheckoutPlan(
        billSplit({
          split_mode: 'whole_table',
          individual_tickets: [{ ticket_key: 'n:__whole_table__', name: '__whole_table__', state: 'called' }],
        }),
      ),
      false,
    );
    assert.equal(isByItemPerTicketCheckoutPlan(billSplit({ split_mode: 'even' })), false);
    assert.equal(isByItemPerTicketCheckoutPlan(billSplit({ split_mode: 'by_item' })), true);
  });
});

describe('resumeCheckoutBlockReason', () => {
  it('does not treat whole_table call rows as individual_session', () => {
    assert.equal(
      resumeCheckoutBlockReason(
        billSplit({
          split_mode: 'whole_table',
          result: [{ name: '__whole_table__', amount: 10 }],
          individual_tickets: [
            { ticket_key: 'n:__whole_table__', name: '__whole_table__', state: 'called' },
          ],
        }),
        [],
      ),
      null,
    );
  });

  it('blocks session resume for every by_item plan (ticket unlock only)', () => {
    const byItem = billSplit({ split_mode: 'by_item' });
    assert.equal(resumeCheckoutBlockReason(byItem, []), 'individual_session');
    assert.equal(
      resumeCheckoutBlockReason(
        { ...byItem, staff_checkout_requested_at: '2026-10-08T12:00:00.000Z' },
        [],
      ),
      'individual_session',
    );
  });

  it('even: resume only while nobody has paid (frozen after the first collection)', () => {
    const even = billSplit({
      split_mode: 'even',
      result: [
      { name: 'Alice', amount: 10, paid: true },
      { name: 'Bob', amount: 10 },
      ],
    });
    assert.equal(resumeCheckoutBlockReason(even, []), 'even_session');
    const unpaid = billSplit({
      split_mode: 'even',
      result: [
      { name: 'Alice', amount: 10 },
      { name: 'Bob', amount: 10 },
      ],
    });
    assert.equal(resumeCheckoutBlockReason(unpaid, []), null);
    assert.equal(
      resumeCheckoutBlockReason(unpaid, [
        {
          id: 'p1',
          party_id: null,
          person_index: 0,
          person_name: 'Alice',
          amount: 10,
          gross_amount: 10, coupon_amount: 0,
          created_at: '2026-10-10T12:00:00.000Z',
          payment_method: null,
          payment_lines: null,
        },
      ]),
      'even_session',
    );
  });
});

describe('omitsSessionResumeOrdering', () => {
  it('is true only for by_item / even omit reasons', () => {
    assert.equal(omitsSessionResumeOrdering(null), false);
    assert.equal(omitsSessionResumeOrdering('whole_table_paid'), false);
    assert.equal(omitsSessionResumeOrdering('individual_session'), true);
    assert.equal(omitsSessionResumeOrdering('even_session'), true);
  });
});


describe('paymentsForResultSeat', () => {
  const partyA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const partyB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  it('attributes by party_id over index', () => {
    const payments = [
      { id: '1', party_id: partyA, person_index: 9, person_name: 'A', amount: 10, gross_amount: 10, coupon_amount: 0, created_at: '', payment_method: null, payment_lines: null },
      { id: '2', party_id: null, person_index: 1, person_name: 'B', amount: 5, gross_amount: 5, coupon_amount: 0, created_at: '', payment_method: null, payment_lines: null },
    ];
    const rows = [
      { name: 'A', amount: 10, party_id: partyA },
      { name: 'B', amount: 5, party_id: partyB },
    ];
    assert.deepEqual(paymentsForResultSeat(payments, rows, 0), [payments[0]]);
    assert.deepEqual(paymentsForResultSeat(payments, rows, 1), [payments[1]]);
  });
});
