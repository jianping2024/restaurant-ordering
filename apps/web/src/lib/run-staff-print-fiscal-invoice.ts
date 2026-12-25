/**
 * Sole staff action「打印发票」for one ticket: queue it, wait for the fiscal agent, report the result.
 * Does NOT close the table.
 */
import { mintBrowserUuid } from '@/lib/browser-uuid';
import type { MissingInvoiceField } from '@/lib/bill-sync-enqueue';
import { enqueueStaffInvoice, fetchStaffInvoiceStatus } from '@/lib/staff-bill-sync-client';
import { normalizePortugueseNif } from '@/lib/pt-nif';

export type PrintFiscalInvoiceResult =
  | { ok: true; invoiceNo: string | null }
  | { ok: false; code: string; message?: string; missing?: MissingInvoiceField[] };

export type PrintFiscalInvoiceDeps = {
  enqueue: typeof enqueueStaffInvoice;
  fetchStatus: typeof fetchStaffInvoiceStatus;
  mintRequestId: () => string;
  pause: (ms: number) => Promise<void>;
};

const DEFAULT_DEPS: PrintFiscalInvoiceDeps = {
  enqueue: enqueueStaffInvoice,
  fetchStatus: fetchStaffInvoiceStatus,
  mintRequestId: mintBrowserUuid,
  pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/** About 15 seconds in all; the job stays queued after that. */
const STATUS_READS = 12;

export async function runStaffPrintFiscalInvoice(
  input: {
    restaurantSlug: string;
    ticketId: string;
    customerNif?: string;
    customerName?: string;
  },
  overrides: Partial<PrintFiscalInvoiceDeps> = {},
): Promise<PrintFiscalInvoiceResult> {
  const deps = { ...DEFAULT_DEPS, ...overrides };
  const { restaurantSlug, ticketId } = input;
  const queued = await deps.enqueue({
    restaurantSlug,
    ticketId,
    requestId: deps.mintRequestId(),
    customerNif: normalizePortugueseNif(input.customerNif ?? ''),
    customerName: input.customerName?.trim(),
  });
  if (!queued.ok) {
    return { ok: false, code: queued.error, message: queued.message, missing: queued.missing };
  }

  let { job } = queued;
  let issuedNo: string | null = null;
  for (let i = 0; i < STATUS_READS && job.status !== 'succeeded' && job.status !== 'failed'; i++) {
    await deps.pause(400 + i * 150);
    const status = await deps.fetchStatus({ restaurantSlug, ticketId });
    if (!status.ok) continue;
    issuedNo = status.issued?.invoice_no ?? null;
    if (status.job?.id === job.id) job = status.job;
  }

  if (job.status === 'succeeded') return { ok: true, invoiceNo: job.invoice_no ?? issuedNo };
  if (job.status === 'failed') {
    return {
      ok: false,
      code: job.error_code ?? 'invoice_failed',
      message: job.error_message ?? undefined,
    };
  }
  return { ok: false, code: 'invoice_pending' };
}
