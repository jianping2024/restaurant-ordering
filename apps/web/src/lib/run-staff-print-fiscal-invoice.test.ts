import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { InvoiceTicketJob } from './bill-sync-enqueue';
import { fiscalInvoiceOutcomeMessage } from './fiscal-invoice-outcome-message';
import { getMessages } from './i18n/messages';
import { runStaffPrintFiscalInvoice } from './run-staff-print-fiscal-invoice';

const job = (over: Partial<InvoiceTicketJob> = {}): InvoiceTicketJob => ({
  id: 'j1', status: 'pending', error_code: null, error_message: null, document_id: null,
  invoice_no: null, ...over,
});
const input = { restaurantSlug: 'r1', ticketId: 't1', customerNif: '501 964 843', customerName: ' ACME ' };

function deps(latest: InvoiceTicketJob, issuedNo: string | null = null) {
  const sent: unknown[] = [];
  return {
    sent,
    mintRequestId: () => 'req-1',
    pause: async () => {},
    enqueue: async (body: unknown) => (sent.push(body), { ok: true as const, job: job() }),
    fetchStatus: async () => ({
      ok: true as const,
      job: latest,
      issued: issuedNo ? { document_id: 'd1', invoice_no: issuedNo } : null,
    }),
  };
}

describe('runStaffPrintFiscalInvoice', () => {
  it('sends only the ticket and the buyer', async () => {
    const d = deps(job({ status: 'succeeded', invoice_no: 'FS 1/1' }));
    assert.deepEqual(await runStaffPrintFiscalInvoice(input, d), { ok: true, invoiceNo: 'FS 1/1' });
    assert.deepEqual(d.sent, [{
      restaurantSlug: 'r1', ticketId: 't1', requestId: 'req-1', customerNif: '501964843', customerName: 'ACME',
    }]);
  });

  it('a reprint shows the number of the invoice it printed', async () => {
    const out = await runStaffPrintFiscalInvoice(input, deps(job({ status: 'succeeded' }), 'FT 1/7'));
    assert.deepEqual(out, { ok: true, invoiceNo: 'FT 1/7' });
  });

  it('another job of the same ticket does not count as this one', async () => {
    const out = await runStaffPrintFiscalInvoice(input, deps(job({ id: 'j0', status: 'succeeded' })));
    assert.deepEqual(out, { ok: false, code: 'invoice_pending' });
  });

  it('agent offline → pending, refused → its reason', async () => {
    assert.deepEqual(await runStaffPrintFiscalInvoice(input, deps(job())), {
      ok: false, code: 'invoice_pending',
    });
    const refused = job({ status: 'failed', error_code: 'item_code_conflict', error_message: 'raw' });
    assert.deepEqual(await runStaffPrintFiscalInvoice(input, deps(refused)), {
      ok: false, code: 'item_code_conflict', message: 'raw',
    });
  });
});

describe('fiscalInvoiceOutcomeMessage', () => {
  const t = getMessages('zh').checkout;
  it('names the dish and what it lacks', () => {
    const text = fiscalInvoiceOutcomeMessage(t, {
      ok: false,
      code: 'invoice_fields_missing',
      missing: [
        { name: 'Bacalhau', item_code: true, vat_rate: true },
        { name: 'Vinho', item_code: false, vat_rate: true },
      ],
    });
    assert.equal(text, '还不能开发票，请先补上：Bacalhau (菜品编号, 税率); Vinho (税率)');
  });
  it('falls back to the agent message, then to the generic one', () => {
    assert.equal(fiscalInvoiceOutcomeMessage(t, { ok: false, code: 'x', message: 'raw' }), 'raw');
    assert.equal(fiscalInvoiceOutcomeMessage(t, { ok: false, code: 'x' }), t.printInvoiceFailed);
  });
});
