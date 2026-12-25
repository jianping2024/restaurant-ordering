/** Issuing: everything on the invoice comes from the saved ticket; one ticket → one invoice. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { enqueueInvoiceTicketJob } from './bill-sync-enqueue';

const REST = '11111111-1111-4111-8111-111111111111';
const TICKET = '22222222-2222-4222-8222-222222222222';
const DISH = '33333333-3333-4333-8333-333333333333';

const wireLine = {
  item_code: '006', name: 'Bacalhau', vat_rate: '13.00', qty: '1',
  unit_price_gross: '50.00', line_before_discount: '50.00', discount_amount: '5.00', line_gross: '45.00',
};
const line = { line_key: DISH, ...wireLine };
const ticketRow = (over: object = {}) => ({
  id: TICKET, session_id: 's1', bill_split_id: 'split-1', party_id: null, lines: [line],
  gross_before_discount: 50, discount_total: 5, gross_total: 45, payment_method: 'MULTIBANCO',
  payment_lines: [{ method: 'MULTIBANCO', amount: '45.00' }],
  bill_splits: { display_name: 'A-02' }, ...over,
});

type Tables = Record<string, Array<Record<string, unknown>>>;

/** In-memory tables: select/eq/in/not filter, insert honours "one unfinished job per ticket". */
function fakeAdmin(tables: Tables) {
  const updates: Array<{ table: string; patch: Record<string, unknown> }> = [];
  const admin = {
    from: (table: string) => {
      let rows = [...(tables[table] ?? [])];
      let error: { code: string; message: string } | null = null;
      const chain = {
        select: () => chain,
        order: () => chain,
        limit: () => chain,
        eq: (key: string, value: unknown) => ((rows = rows.filter((r) => !(key in r) || r[key] === value)), chain),
        in: (key: string, values: unknown[]) => ((rows = rows.filter((r) => !(key in r) || values.includes(r[key]))), chain),
        not: (key: string) => ((rows = rows.filter((r) => r[key] != null)), chain),
        update: (patch: Record<string, unknown>) => (updates.push({ table, patch }), chain),
        insert: (row: Record<string, unknown>) => {
          const busy = (tables[table] ?? []).some(
            (r) => r.ticket_id === row.ticket_id && ['pending', 'processing'].includes(String(r.status)),
          );
          if (busy) {
            rows = [];
            error = { code: '23505', message: 'duplicate' };
          } else {
            const saved = { id: `job-${(tables[table] ?? []).length + 1}`, ...row };
            (tables[table] ??= []).push(saved);
            rows = [saved];
          }
          return chain;
        },
        maybeSingle: async () => ({ data: rows[0] ?? null, error }),
        single: async () => ({ data: rows[0] ?? null, error }),
        then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: rows, error }).then(resolve),
      };
      return chain;
    },
  } as unknown as SupabaseClient;
  return { admin, updates, jobs: () => tables.bill_sync_jobs ?? [] };
}

const issue = (admin: SupabaseClient, over: object = {}) =>
  enqueueInvoiceTicketJob({
    admin, restaurantId: REST, ticketId: TICKET, requestId: 'req-1',
    customerNif: '501964843', customerName: 'ACME', createdBy: null, ...over,
  });

describe('enqueueInvoiceTicketJob', () => {
  it('sends exactly the version 2 fields, all money from the ticket', async () => {
    const db = fakeAdmin({ checkout_invoice_tickets: [ticketRow()], bill_sync_jobs: [] });
    assert.equal((await issue(db.admin)).ok, true);
    assert.deepEqual(db.jobs()[0]!.payload, {
      contract_version: 2, request_id: 'req-1', ticket_id: TICKET, source_system: 'farvoo',
      source_sale_id: 'split-1', table_display_name: 'A-02', document_type: 'FT',
      customer_nif: '501964843', customer_name: 'ACME', lines: [wireLine],
      gross_before_discount: '50.00', discount_total: '5.00', gross_total: '45.00',
      payment_method: 'MULTIBANCO', payment_lines: [{ method: 'MULTIBANCO', amount: '45.00' }],
    });
    assert.equal(db.jobs()[0]!.ticket_id, TICKET);
  });

  for (const [gross, expected] of [[100, 'FS'], [100.01, 'FT']] as const) {
    it(`cash €${gross} → ${expected}`, async () => {
      const db = fakeAdmin({
        checkout_invoice_tickets: [ticketRow({ gross_total: gross, payment_method: 'CASH' })],
        bill_sync_jobs: [],
      });
      await issue(db.admin);
      assert.equal((db.jobs()[0]!.payload as { document_type: string }).document_type, expected);
    });
  }

  it('already issued → prints that invoice again, never a second one', async () => {
    const db = fakeAdmin({
      checkout_invoice_tickets: [ticketRow()],
      bill_sync_jobs: [{ id: 'j0', request_id: 'old', ticket_id: TICKET, status: 'succeeded', document_id: 'doc-1' }],
    });
    await issue(db.admin);
    const payload = db.jobs()[1]!.payload as Record<string, unknown>;
    assert.equal(payload.reprint_document_id, 'doc-1');
    assert.equal(payload.lines, undefined);
  });

  it('two devices at once share the one unfinished job', async () => {
    const db = fakeAdmin({
      checkout_invoice_tickets: [ticketRow()],
      bill_sync_jobs: [{ id: 'j0', request_id: 'other', ticket_id: TICKET, status: 'processing' }],
    });
    const out = await issue(db.admin);
    assert.equal(out.ok && out.job.id, 'j0');
    assert.equal(db.jobs().length, 1);
  });

  it('a retry with the same request id returns the same job', async () => {
    const db = fakeAdmin({ checkout_invoice_tickets: [ticketRow()], bill_sync_jobs: [] });
    const first = await issue(db.admin);
    const again = await issue(db.admin);
    assert.equal(first.ok && first.job.id, again.ok && again.job.id);
    assert.equal(db.jobs().length, 1);
  });

  it('refuses an unknown ticket', async () => {
    const out = await issue(fakeAdmin({ checkout_invoice_tickets: [] }).admin);
    assert.deepEqual(out.ok ? null : [out.error, out.status], ['ticket_not_found', 404]);
  });

  const order = (itemCode: string | null) => ({
    id: 'o1', session_id: 's1', status: 'confirmed', total_amount: 50,
    items: [{ id: DISH, name: 'Bacalhau', name_pt: 'Bacalhau', qty: 1, price: 50, emoji: '', item_code: itemCode }],
  });
  const incomplete = ticketRow({ lines: [{ ...line, item_code: null, vat_rate: null }] });

  it('missing code or VAT rate: says which dish, queues nothing', async () => {
    const db = fakeAdmin({
      checkout_invoice_tickets: [incomplete], bill_sync_jobs: [], orders: [order(null)], menu_items: [],
    });
    const out = await issue(db.admin);
    assert.equal(out.ok ? null : out.error, 'invoice_fields_missing');
    assert.deepEqual(out.ok ? null : out.missing, [{ name: 'Bacalhau', item_code: true, vat_rate: true }]);
    assert.equal(db.jobs().length, 0);
  });
});
