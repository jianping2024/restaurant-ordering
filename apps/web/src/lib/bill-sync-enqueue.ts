import type { SupabaseClient } from '@supabase/supabase-js';
import { isInvoiceLineIncomplete } from '@/lib/checkout-invoice-ticket';
import { loadInvoiceTicketForIssue } from '@/lib/checkout-invoice-ticket-server';
import { buildInvoiceIssuePayload, buildInvoiceReprintPayload } from '@/lib/bill-sync-payload';

export type InvoiceTicketJob = {
  id: string;
  status: string;
  error_code: string | null;
  error_message: string | null;
  document_id: string | null;
  invoice_no: string | null;
};

/** A dish that cannot be invoiced yet, and which of the two fields it lacks. */
export type MissingInvoiceField = { name: string; item_code: boolean; vat_rate: boolean };

export type EnqueueInvoiceTicketResult =
  | { ok: true; job: InvoiceTicketJob }
  | { ok: false; error: string; status: number; message?: string; missing?: MissingInvoiceField[] };

type TicketScope = { admin: SupabaseClient; restaurantId: string; ticketId: string };

const JOB_SELECT = 'id, status, error_code, error_message, document_id, invoice_no';

/** The ticket's invoice, once the fiscal agent has issued it. */
export async function loadIssuedInvoice(
  scope: TicketScope,
): Promise<{ document_id: string; invoice_no: string | null } | null> {
  const { data, error } = await scope.admin
    .from('bill_sync_jobs')
    .select('document_id, invoice_no')
    .eq('restaurant_id', scope.restaurantId)
    .eq('ticket_id', scope.ticketId)
    .eq('status', 'succeeded')
    .not('document_id', 'is', null)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as { document_id: string; invoice_no: string | null } | null;
}

/**
 * Sole enqueue for fiscal jobs: issue the ticket's invoice, or print it again when it exists.
 * One unfinished job per ticket (unique index), so two devices share the same job.
 */
export async function enqueueInvoiceTicketJob(
  input: TicketScope & {
    requestId: string;
    customerNif: string;
    customerName: string;
    createdBy: string | null;
  },
): Promise<EnqueueInvoiceTicketResult> {
  const { admin, restaurantId, ticketId, requestId } = input;
  const existingJob = () =>
    admin
      .from('bill_sync_jobs')
      .select(JOB_SELECT)
      .eq('restaurant_id', restaurantId)
      .eq('ticket_id', ticketId);

  const { data: sameRequest } = await existingJob().eq('request_id', requestId).maybeSingle();
  if (sameRequest) return { ok: true, job: sameRequest as InvoiceTicketJob };

  const ticket = await loadInvoiceTicketForIssue(input);
  if (!ticket) return { ok: false, error: 'ticket_not_found', status: 404 };

  const issued = await loadIssuedInvoice(input);
  if (!issued) {
    const missing = ticket.lines.filter(isInvoiceLineIncomplete).map((line) => ({
      name: line.name,
      item_code: line.item_code == null,
      vat_rate: line.vat_rate == null,
    }));
    if (missing.length > 0) {
      return { ok: false, error: 'invoice_fields_missing', status: 409, missing };
    }
  }

  const { data: inserted, error } = await admin
    .from('bill_sync_jobs')
    .insert({
      restaurant_id: restaurantId,
      request_id: requestId,
      ticket_id: ticketId,
      source_system: 'farvoo',
      source_sale_id: ticket.bill_split_id,
      table_display_name: ticket.table_display_name,
      payload: issued
        ? buildInvoiceReprintPayload({ requestId, ticket, documentId: issued.document_id })
        : buildInvoiceIssuePayload({
            requestId,
            ticket,
            customerNif: input.customerNif,
            customerName: input.customerName,
          }),
      status: 'pending',
      created_by: input.createdBy,
    })
    .select(JOB_SELECT)
    .single();
  if (inserted) return { ok: true, job: inserted as InvoiceTicketJob };

  if (error?.code === '23505') {
    const { data: unfinished } = await existingJob()
      .in('status', ['pending', 'processing'])
      .maybeSingle();
    if (unfinished) return { ok: true, job: unfinished as InvoiceTicketJob };
  }
  return { ok: false, error: 'insert_failed', status: 500, message: error?.message };
}
