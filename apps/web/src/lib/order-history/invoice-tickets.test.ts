import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SessionCollectedPayment } from '@/lib/checkout-session-payments';
import { invoiceTicketsFromPayments } from './invoice-tickets';

let n = 0;
const payment = (over: Partial<SessionCollectedPayment>): SessionCollectedPayment => ({
  id: `p${++n}`, party_id: null, person_index: 0, person_name: 'A', amount: 10, gross_amount: 10, coupon_amount: 0,
  created_at: '2026-12-25T12:00:00Z', payment_method: 'CASH', payment_lines: null,
  invoice_ticket_id: null, ...over,
});

describe('invoiceTicketsFromPayments', () => {
  it('several seats collected together are one ticket, shown on its first seat', () => {
    assert.deepEqual(
      invoiceTicketsFromPayments([
        payment({ person_index: 1, amount: 3.33, invoice_ticket_id: 't1', payment_method: 'MULTIBANCO' }),
        payment({ person_index: 2, amount: 3.34, invoice_ticket_id: 't1', payment_method: 'MULTIBANCO' }),
      ]),
      [{ id: 't1', personIndex: 1, amount: 6.67, paymentMethod: 'MULTIBANCO' }],
    );
  });

  it('one seat paying twice has two tickets', () => {
    const tickets = invoiceTicketsFromPayments([
      payment({ invoice_ticket_id: 't1' }),
      payment({ invoice_ticket_id: 't2', amount: 4 }),
    ]);
    assert.deepEqual(tickets.map((ticket) => [ticket.id, ticket.amount]), [['t1', 10], ['t2', 4]]);
  });

  it('payments collected before tickets existed cannot be invoiced', () => {
    assert.deepEqual(invoiceTicketsFromPayments([payment({})]), []);
  });
});
