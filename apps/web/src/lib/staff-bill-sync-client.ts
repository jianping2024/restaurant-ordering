import type { InvoiceTicketJob, MissingInvoiceField } from '@/lib/bill-sync-enqueue';

export type StaffInvoiceStatus = {
  issued: { document_id: string; invoice_no: string | null } | null;
  job: InvoiceTicketJob | null;
};

export type StaffInvoiceError = {
  ok: false;
  error: string;
  message?: string;
  missing?: MissingInvoiceField[];
};

function invoicesUrl(restaurantSlug: string): string {
  return `/api/restaurants/${encodeURIComponent(restaurantSlug)}/bill-syncs`;
}

async function readInvoiceResponse<Data extends object>(
  res: Response,
): Promise<({ ok: true } & Data) | StaffInvoiceError> {
  const data = (await res.json().catch(() => ({}))) as Data & Omit<StaffInvoiceError, 'ok'>;
  if (res.ok) return { ...data, ok: true };
  return {
    ok: false,
    error: data.error ?? 'invoice_failed',
    message: data.message,
    missing: data.missing,
  };
}

/** The ticket's invoice (if issued) and its latest job. */
export async function fetchStaffInvoiceStatus(input: {
  restaurantSlug: string;
  ticketId: string;
}): Promise<({ ok: true } & StaffInvoiceStatus) | StaffInvoiceError> {
  const query = new URLSearchParams({ ticket_id: input.ticketId });
  return readInvoiceResponse<StaffInvoiceStatus>(
    await fetch(`${invoicesUrl(input.restaurantSlug)}?${query}`, { credentials: 'include' }),
  );
}

/** Ask for the ticket's invoice on paper; the server decides between issuing and reprinting. */
export async function enqueueStaffInvoice(input: {
  restaurantSlug: string;
  ticketId: string;
  requestId: string;
  customerNif?: string;
  customerName?: string;
}): Promise<{ ok: true; job: InvoiceTicketJob } | StaffInvoiceError> {
  return readInvoiceResponse<{ job: InvoiceTicketJob }>(
    await fetch(invoicesUrl(input.restaurantSlug), {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticket_id: input.ticketId,
        request_id: input.requestId,
        customer_nif: input.customerNif ?? '',
        customer_name: input.customerName ?? '',
      }),
    }),
  );
}
