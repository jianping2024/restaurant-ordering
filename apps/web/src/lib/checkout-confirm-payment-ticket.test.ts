/** Collecting: the server builds the ticket, retries once when the bill moved, never collects without one. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import './next-server.test-helper';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  confirmBillSplitPayment,
  confirmBillSplitRemainingPayments,
} from './checkout-confirm-payment';
import type { CheckoutInvoiceTicket } from './checkout-invoice-ticket';
import type { SplitResult } from '@/types';

const REST = '11111111-1111-4111-8111-111111111111';
const SPLIT = '22222222-2222-4222-8222-222222222222';
const SESSION = '33333333-3333-4333-8333-333333333333';
const A = '44444444-4444-4444-8444-444444444441';
const B = '44444444-4444-4444-8444-444444444442';
const REQUEST = '55555555-5555-4555-8555-555555555555';
const PRIOR_TICKET = '66666666-6666-4666-8666-666666666666';

type Bill = {
  split_mode: 'whole_table' | 'even' | 'by_item';
  total: number;
  result: SplitResult[];
  items: unknown[];
  payments?: unknown[];
  tickets?: unknown[];
};

const dish = (price: number, qty = 1) => ({
  id: 'dish-1', name: 'Dish', name_pt: 'Prato', qty, price, emoji: '', item_code: '001',
});

/** Tables as the server reads them; `bills` moves one step per read of the bill. */
function fakeAdmin(bills: Bill[], rpcAnswers: unknown[]) {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  let reads = 0;
  let bill = bills[0]!;
  const rows = (table: string): unknown[] => {
    if (table === 'bill_splits') {
      bill = bills[Math.min(reads++, bills.length - 1)]!;
      return [{
        id: SPLIT, restaurant_id: REST, session_id: SESSION, split_mode: bill.split_mode,
        persons: [], result: bill.result, total_amount: bill.total, discount_rate: 0,
      }];
    }
    if (table === 'orders') {
      return [{
        id: 'o1', restaurant_id: REST, session_id: SESSION, status: 'confirmed',
        items: bill.items, total_amount: bill.total, created_at: '2026-12-25T12:00:00Z',
      }];
    }
    if (table === 'session_collected_payments') return bill.payments ?? [];
    if (table === 'checkout_invoice_tickets') return bill.tickets ?? [];
    return [];
  };
  const admin = {
    rpc: async (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      return { data: rpcAnswers[Math.min(calls.length, rpcAnswers.length) - 1], error: null };
    },
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      for (const method of ['select', 'eq', 'in', 'order', 'limit', 'not', 'update', 'insert', 'is', 'single']) {
        chain[method] = () => chain;
      }
      chain.maybeSingle = async () => ({ data: rows(table)[0] ?? null, error: null });
      chain.then = (resolve: (value: unknown) => unknown) =>
        Promise.resolve({ data: rows(table), error: null }).then(resolve);
      return chain;
    },
  } as unknown as SupabaseClient;
  const tickets = () => calls.map((call) => call.args.p_invoice_ticket as CheckoutInvoiceTicket | null);
  return { admin, calls, tickets };
}

const collected = {
  ok: true, newly_paid: true, all_paid: true, result: [], final_amount: 20,
  collected_payment_id: 'pay-1', invoice_ticket_id: 'ticket-1', confirmed_party_id: A,
  confirmed_person_index: 0, row_name: 'Total', row_amount: 20,
};
const billChanged = { ok: false, code: 'bill_changed' };
const whole = (total: number, partyId: string | undefined = A): Bill => ({
  split_mode: 'whole_table', total, items: [dish(total)],
  result: [{ name: 'Total', amount: total, ...(partyId ? { party_id: partyId } : {}) } as SplitResult],
});
const pay = (admin: SupabaseClient, amount: number, extra: object = {}) =>
  confirmBillSplitPayment({
    admin, restaurantId: REST, billSplitId: SPLIT, partyId: A, paymentMethod: 'CASH',
    collectedAmount: amount, clientRequestId: REQUEST, ...extra,
  });

describe('collecting saves an invoice ticket', () => {
  it('sends the ticket with the payment and returns its id', async () => {
    const { admin, tickets } = fakeAdmin([whole(20)], [collected]);
    const out = await pay(admin, 20);
    assert.equal(out.ok && out.collection?.invoice_ticket_id, 'ticket-1');
    const [ticket] = tickets();
    assert.equal(ticket?.gross_total, '20.00');
    assert.equal(ticket?.party_id, null);
    assert.deepEqual(ticket?.payment_lines, [{ method: 'CASH', amount: '20.00' }]);
  });

  it('stores the tender lines the staff entered for mixed payments', async () => {
    const paymentLines = [
      { method: 'MULTIBANCO' as const, amount: '15.00' },
      { method: 'CASH' as const, amount: '5.00' },
    ];
    const { admin, calls, tickets } = fakeAdmin([whole(20)], [collected]);
    await pay(admin, 20, { paymentMethod: 'MIXED', paymentLines });
    assert.deepEqual(tickets()[0]?.payment_lines, paymentLines);
    assert.deepEqual(calls[0]!.args.p_payment_lines, paymentLines);
  });

  it('a bill row without a seat id is the seat being paid', async () => {
    const { admin, tickets } = fakeAdmin([whole(20, '')], [collected]);
    await pay(admin, 20);
    assert.equal(tickets()[0]?.gross_total, '20.00');
  });

  it('bill changed while collecting: reads it again once and collects', async () => {
    const { admin, tickets } = fakeAdmin([{ ...whole(20), total: 25 }, whole(20)], [billChanged, collected]);
    const out = await pay(admin, 20);
    assert.equal(out.ok, true);
    assert.deepEqual(tickets().map((ticket) => ticket?.gross_total), [undefined, '20.00']);
  });

  it('still changed after the second try: collects nothing and says so', async () => {
    const { admin, calls } = fakeAdmin([whole(20)], [billChanged]);
    const out = await pay(admin, 20);
    assert.equal(calls.length, 2);
    assert.deepEqual(out.ok ? null : [out.code, out.status], ['bill_changed', 409]);
  });

  it('other refusals are not retried', async () => {
    const { admin, calls } = fakeAdmin([whole(20)], [{ ok: false, code: 'already_paid' }]);
    const out = await pay(admin, 20);
    assert.equal(calls.length, 1);
    assert.equal(out.ok ? null : out.code, 'already_paid');
  });

  it('second payment of a seat covers only the dishes added since the first ticket', async () => {
    const { admin, tickets } = fakeAdmin(
      [{
        split_mode: 'whole_table', total: 30, items: [dish(10, 3)],
        result: [{ name: 'Total', amount: 30, party_id: A } as SplitResult],
        payments: [{
          id: 'p1', party_id: A, person_index: 0, person_name: 'Total', amount: 10, gross_amount: 10, coupon_amount: 0,
          created_at: '2026-12-25T12:00:00Z', payment_method: 'CASH', payment_lines: null,
          invoice_ticket_id: PRIOR_TICKET,
        }],
        tickets: [{ id: PRIOR_TICKET, lines: [await firstLine()] }],
      }],
      [collected],
    );
    await pay(admin, 20);
    assert.deepEqual(tickets()[0]?.lines.map((line) => [line.qty, line.line_gross]), [['2', '20.00']]);
  });

  /** The €10 dish as the first collection stored it. */
  async function firstLine() {
    const first = fakeAdmin([{ ...whole(10), items: [dish(10)] }], [collected]);
    await pay(first.admin, 10);
    return first.tickets()[0]!.lines[0]!;
  }
});

describe('collecting every remaining seat at once', () => {
  it('is one ticket for all unpaid seats', async () => {
    const { admin, tickets } = fakeAdmin(
      [{
        split_mode: 'even', total: 20, items: [dish(20)],
        result: [
          { name: '1', amount: 10, party_id: A },
          { name: '2', amount: 10, party_id: B },
        ] as SplitResult[],
      }],
      [{ ok: true, collected_total: 20, collected_count: 2, invoice_ticket_id: 'ticket-9',
        primary_collected_payment_id: 'pay-9', collected_party_ids: [A, B], result: [] }],
    );
    const out = await confirmBillSplitRemainingPayments({
      admin, restaurantId: REST, billSplitId: SPLIT, paymentMethod: 'MULTIBANCO',
      collectedAmount: 20, clientRequestId: REQUEST,
    });
    assert.equal(out.ok && out.collection?.invoice_ticket_id, 'ticket-9');
    assert.equal(tickets()[0]?.party_id, null);
    assert.equal(tickets()[0]?.gross_total, '20.00');
  });
});
