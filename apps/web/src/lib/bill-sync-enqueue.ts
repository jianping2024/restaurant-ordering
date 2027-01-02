import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  isInvoiceLineIncomplete,
  type CheckoutInvoiceTicketLine,
} from '@/lib/checkout-invoice-ticket';
import {
  buildSessionConsultaBill,
  loadInvoiceTicketForIssue,
} from '@/lib/checkout-invoice-ticket-server';
import {
  buildConsultaPayload,
  buildInvoiceIssuePayload,
  buildInvoiceReprintPayload,
  type ConsultaPayload,
} from '@/lib/bill-sync-payload';
import { printJobMaxAgeCutoffDate, printJobMaxAgeCutoffIso } from '@/lib/print-job-max-age';
import { loadMealSessionIds } from '@/lib/table-session/meal-session-ids';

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

function missingInvoiceFields(
  lines: ReadonlyArray<Pick<CheckoutInvoiceTicketLine, 'name' | 'item_code' | 'vat_rate'>>,
): MissingInvoiceField[] {
  return lines.filter(isInvoiceLineIncomplete).map((line) => ({
    name: line.name,
    item_code: line.item_code == null,
    vat_rate: line.vat_rate == null,
  }));
}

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
 * Sole enqueue for invoices: issue the ticket's invoice, or print it again when it exists.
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
    const missing = missingInvoiceFields(ticket.lines);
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
      source_sale_id: ticket.source_sale_id,
      table_display_name: ticket.table_display_name,
      payload: issued
        ? buildInvoiceReprintPayload({ requestId, ticket, documentId: issued.document_id })
        : buildInvoiceIssuePayload({
            requestId,
            ticket,
            customerNif: input.customerNif,
            customerName: input.customerName,
            tableSessionIds: ticket.session_id
              ? await loadMealSessionIds(admin, restaurantId, ticket.session_id)
              : [],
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

/** Pre-bills nobody picked up in time come out failed, not late. Invoices never expire. */
export async function expireStaleConsultaJobs(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<void> {
  const { error } = await admin
    .from('bill_sync_jobs')
    .update({
      status: 'failed',
      error_code: 'consulta_expired',
      updated_at: new Date().toISOString(),
    })
    .eq('restaurant_id', restaurantId)
    .eq('status', 'pending')
    .not('consulta_session_id', 'is', null)
    .lt('created_at', printJobMaxAgeCutoffIso());
  if (error) throw new Error(error.message);
}

type LatestConsultaJob = {
  status: string;
  created_at: string;
  error_code: string | null;
  error_message: string | null;
  payload: ConsultaPayload;
};

/** The meal's last pre-bill job; one nobody will print any more counts as expired already. */
async function loadLatestConsultaJob(
  admin: SupabaseClient,
  restaurantId: string,
  sessionId: string,
): Promise<LatestConsultaJob | null> {
  const { data, error } = await admin
    .from('bill_sync_jobs')
    .select('status, created_at, error_code, error_message, payload')
    .eq('restaurant_id', restaurantId)
    .eq('consulta_session_id', sessionId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const job = data as LatestConsultaJob | null;
  const expired =
    job?.status === 'pending' &&
    Date.parse(job.created_at) < printJobMaxAgeCutoffDate().getTime();
  return expired ? { ...job, status: 'failed', error_code: 'consulta_expired' } : job;
}

export type ConsultaFailure = {
  code: string;
  message?: string;
  missing?: MissingInvoiceField[];
};

/** Why the meal's last pre-bill did not come out; null when it did, or is on its way. */
export async function loadConsultaFailure(
  admin: SupabaseClient,
  restaurantId: string,
  sessionId: string,
): Promise<ConsultaFailure | null> {
  const job = await loadLatestConsultaJob(admin, restaurantId, sessionId);
  if (job?.status !== 'failed') return null;
  const missing = missingInvoiceFields(job.payload.lines);
  return {
    code: job.error_code ?? 'invoice_failed',
    ...(job.error_message ? { message: job.error_message } : {}),
    ...(missing.length > 0 ? { missing } : {}),
  };
}

const consultaContent = ({ lines, gross_total }: ConsultaPayload) => ({ lines, gross_total });

/**
 * Sole enqueue for pre-bills (consulta de mesa). The fiscal agent decides between a new document and
 * printing the last one again. A bill it could not sign is stored as a failed job, so staff see why.
 */
export async function enqueueConsultaJob(input: {
  admin: SupabaseClient;
  restaurantId: string;
  sessionId: string;
  tableDisplayName: string;
  /** Guests calling again for the bill they already have get no second sheet. */
  skipUnchanged: boolean;
}): Promise<
  | { ok: true; job_id: string }
  | { ok: true; skipped: true }
  | { ok: false; status: number; code: string; message?: string }
> {
  const { admin, restaurantId, sessionId } = input;
  const built = await buildSessionConsultaBill({ admin, restaurantId, sessionId });
  if (!built.ok) return { ok: false, status: 409, code: built.error };

  const requestId = randomUUID();
  const payload = buildConsultaPayload({
    requestId,
    tableDisplayName: input.tableDisplayName,
    bill: built.bill,
    tableSessionIds: await loadMealSessionIds(admin, restaurantId, sessionId),
  });
  if (input.skipUnchanged) {
    const last = await loadLatestConsultaJob(admin, restaurantId, sessionId);
    if (
      last &&
      last.status !== 'failed' &&
      isDeepStrictEqual(consultaContent(last.payload), consultaContent(payload))
    ) {
      return { ok: true, skipped: true };
    }
  }

  const incomplete = missingInvoiceFields(payload.lines).length > 0;
  const now = new Date().toISOString();
  const job = {
    request_id: requestId,
    table_display_name: input.tableDisplayName,
    payload,
    status: incomplete ? 'failed' : 'pending',
    error_code: incomplete ? 'invoice_fields_missing' : null,
    created_at: now,
    updated_at: now,
  };
  const replaceWaiting = () =>
    admin
      .from('bill_sync_jobs')
      .update(job)
      .eq('restaurant_id', restaurantId)
      .eq('consulta_session_id', sessionId)
      .eq('status', 'pending')
      .select('id')
      .maybeSingle();

  let saved = await replaceWaiting();
  if (!saved.data && !saved.error) {
    saved = await admin
      .from('bill_sync_jobs')
      .insert({
        ...job,
        restaurant_id: restaurantId,
        source_system: 'farvoo',
        source_sale_id: sessionId,
        consulta_session_id: sessionId,
      })
      .select('id')
      .single();
    // Another device put its request in first: ours, read later, takes its place.
    if (saved.error?.code === '23505') saved = await replaceWaiting();
  }
  if (!saved.data) {
    return { ok: false, status: 500, code: 'insert_failed', message: saved.error?.message };
  }
  return incomplete
    ? { ok: false, status: 409, code: 'invoice_fields_missing' }
    : { ok: true, job_id: saved.data.id as string };
}
