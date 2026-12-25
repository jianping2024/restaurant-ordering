import type { BillSyncPaymentMethod } from '@/lib/bill-sync-payload';
import type { SessionCollectedPayment } from '@/lib/checkout-session-payments';
import { eurosToCents } from '@/lib/money-allocation';

/** One collection = one ticket = at most one invoice. */
export type OrderHistoryInvoiceTicket = {
  id: string;
  /** Seat that shows it: the first one of the collection. */
  personIndex: number | null;
  amount: number;
  paymentMethod: BillSyncPaymentMethod | null;
};

export function invoiceTicketsFromPayments(
  payments: readonly SessionCollectedPayment[],
): OrderHistoryInvoiceTicket[] {
  const tickets = new Map<string, OrderHistoryInvoiceTicket>();
  for (const payment of payments) {
    const id = payment.invoice_ticket_id;
    if (!id) continue;
    const ticket = tickets.get(id);
    if (ticket) {
      ticket.amount = (eurosToCents(ticket.amount) + eurosToCents(payment.amount)) / 100;
      continue;
    }
    tickets.set(id, {
      id,
      personIndex: payment.person_index,
      amount: payment.amount,
      paymentMethod: payment.payment_method,
    });
  }
  return Array.from(tickets.values());
}
