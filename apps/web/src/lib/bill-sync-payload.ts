/**
 * Sole Farvoo→fiscal job payload (contract version 2) and the tender / document-type rules around it.
 * All money comes from the saved invoice ticket; nothing is calculated here.
 *
 * Collect / invoice / ledger payment: sole codes CASH | MULTIBANCO | MIXED
 * (see docs/product/collect-payment-receipt-iva.zh.md).
 */
import type {
  CheckoutBillContent,
  CheckoutInvoiceTicket,
  CheckoutInvoiceTicketLine,
} from '@/lib/checkout-invoice-ticket';

/** Sole tender codes for checkout collect + invoices (no CARD/MBWAY/OTHER). */
export type BillSyncPaymentMethod = 'CASH' | 'MULTIBANCO' | 'MIXED';

/** Sole ordered list for collect + invoice payment pickers. */
export const BILL_SYNC_PAYMENT_METHODS: readonly BillSyncPaymentMethod[] = [
  'CASH',
  'MULTIBANCO',
  'MIXED',
] as const;

/** Line methods inside payment_lines (never MIXED as a line method). */
export type BillSyncPaymentLineMethod = 'CASH' | 'MULTIBANCO';

/** Sole payment_lines row shape (ledger / bill_sync / print_jobs). */
export type BillSyncPaymentLine = {
  method: BillSyncPaymentLineMethod;
  amount: string;
};

/** Sole parse/normalize for collect + invoice + ledger. */
export function parseBillSyncPaymentMethod(
  raw: string | null | undefined,
): BillSyncPaymentMethod | null {
  const m = (raw ?? '').trim().toUpperCase();
  return (BILL_SYNC_PAYMENT_METHODS as readonly string[]).includes(m)
    ? (m as BillSyncPaymentMethod)
    : null;
}

export type BillSyncDocumentType = 'FT' | 'FS';

/** CIVA art.40 services threshold (gross IVA-included euro). */
export const BILL_SYNC_FS_GROSS_THRESHOLD = 100;

/**
 * Sole document_type from payment + discounted gross.
 * CASH and gross ≤ 100 → FS; CASH > 100 or MULTIBANCO/MIXED → FT.
 */
export function billSyncDocumentTypeForPayment(
  paymentMethod: string | null | undefined,
  grossTotal?: number | null,
): BillSyncDocumentType {
  const m = (paymentMethod ?? '').trim().toUpperCase();
  if (m !== 'CASH' && m !== '') return 'FT';
  const gross =
    typeof grossTotal === 'number' && Number.isFinite(grossTotal)
      ? Math.round(grossTotal * 100) / 100
      : 0;
  return gross > BILL_SYNC_FS_GROSS_THRESHOLD ? 'FT' : 'FS';
}

const MONEY_RE = /^\d+\.\d{2}$/;

/** Percent points with two decimals, e.g. 13 → "13.00". Never "0.13". */
export function formatBillSyncVatRate(percentPoints: number): string {
  if (!Number.isFinite(percentPoints)) {
    throw new Error('invalid_vat_rate');
  }
  return percentPoints.toFixed(2);
}

export function formatBillSyncMoney(amount: number): string {
  if (!Number.isFinite(amount)) {
    throw new Error('invalid_money');
  }
  return (Math.round(amount * 100) / 100).toFixed(2);
}

export function isValidBillSyncMoneyString(value: string): boolean {
  return MONEY_RE.test(value);
}

/**
 * Sole collect/invoice tender normalize.
 * MIXED requires both sides >0; card=full → MULTIBANCO; builds payment_lines.
 */
export function resolveCollectPaymentTender(input: {
  uiMethod: BillSyncPaymentMethod;
  dueAmount: number;
  /** Multibanco slice when uiMethod is MIXED (cash = due − this). */
  multibancoAmount?: number | null;
}):
  | {
      ok: true;
      paymentMethod: BillSyncPaymentMethod;
      payment_lines: BillSyncPaymentLine[];
      cashPortion: number;
      multibancoPortion: number;
    }
  | { ok: false; error: 'mixed_need_both_sides' | 'invalid_amount' } {
  const due = Math.round(input.dueAmount * 100) / 100;
  if (!(due > 0) || !Number.isFinite(due)) return { ok: false, error: 'invalid_amount' };

  if (input.uiMethod === 'CASH') {
    return {
      ok: true,
      paymentMethod: 'CASH',
      payment_lines: [{ method: 'CASH', amount: formatBillSyncMoney(due) }],
      cashPortion: due,
      multibancoPortion: 0,
    };
  }

  if (input.uiMethod === 'MULTIBANCO') {
    return {
      ok: true,
      paymentMethod: 'MULTIBANCO',
      payment_lines: [{ method: 'MULTIBANCO', amount: formatBillSyncMoney(due) }],
      cashPortion: 0,
      multibancoPortion: due,
    };
  }

  const cardRaw = input.multibancoAmount;
  const card =
    typeof cardRaw === 'number' && Number.isFinite(cardRaw)
      ? Math.round(cardRaw * 100) / 100
      : NaN;
  if (!(card > 0) || card > due) return { ok: false, error: 'mixed_need_both_sides' };
  const cash = Math.round((due - card) * 100) / 100;
  // Card = full due → normalize to MULTIBANCO (before cash>0 gate).
  if (card === due || !(cash > 0)) {
    if (card === due) {
      return {
        ok: true,
        paymentMethod: 'MULTIBANCO',
        payment_lines: [{ method: 'MULTIBANCO', amount: formatBillSyncMoney(due) }],
        cashPortion: 0,
        multibancoPortion: due,
      };
    }
    return { ok: false, error: 'mixed_need_both_sides' };
  }
  return {
    ok: true,
    paymentMethod: 'MIXED',
    payment_lines: [
      { method: 'MULTIBANCO', amount: formatBillSyncMoney(card) },
      { method: 'CASH', amount: formatBillSyncMoney(cash) },
    ],
    cashPortion: cash,
    multibancoPortion: card,
  };
}

/** Validate payment_lines for MIXED (fail-closed). */
export function validatePaymentLinesForMethod(
  method: BillSyncPaymentMethod,
  lines: BillSyncPaymentLine[] | null | undefined,
  dueAmount: number,
): string | null {
  const due = Math.round(dueAmount * 100) / 100;
  if (method !== 'MIXED') return null;
  if (!Array.isArray(lines) || lines.length < 2) return 'missing_payment_lines';
  let sum = 0;
  let hasCash = false;
  let hasMb = false;
  for (const line of lines) {
    if (line.method !== 'CASH' && line.method !== 'MULTIBANCO') return 'invalid_payment_lines';
    if (!isValidBillSyncMoneyString(line.amount)) return 'invalid_payment_lines';
    const n = Number(line.amount);
    if (!(n > 0)) return 'invalid_payment_lines';
    sum = Math.round((sum + n) * 100) / 100;
    if (line.method === 'CASH') hasCash = true;
    if (line.method === 'MULTIBANCO') hasMb = true;
  }
  if (!hasCash || !hasMb) return 'invalid_payment_lines';
  if (Math.abs(sum - due) > 0.009) return 'payment_lines_amount_mismatch';
  return null;
}

/** Sole parse for ledger / API payment_lines jsonb. */
export function parseBillSyncPaymentLines(
  raw: unknown,
): BillSyncPaymentLine[] | null {
  if (!Array.isArray(raw)) return null;
  const out: BillSyncPaymentLine[] = [];
  for (const row of raw) {
    if (!row || typeof row !== 'object') return null;
    const method = String((row as { method?: unknown }).method ?? '')
      .trim()
      .toUpperCase();
    const amount = String((row as { amount?: unknown }).amount ?? '').trim();
    if (method !== 'CASH' && method !== 'MULTIBANCO') return null;
    if (!isValidBillSyncMoneyString(amount)) return null;
    out.push({ method, amount });
  }
  return out;
}

/** Cash drawer when pure CASH or MIXED with cash portion > 0. */
export function shouldOpenCashDrawerForTender(
  method: BillSyncPaymentMethod,
  lines: BillSyncPaymentLine[] | null | undefined,
): boolean {
  if (method === 'CASH') return true;
  if (method !== 'MIXED' || !Array.isArray(lines)) return false;
  return lines.some(
    (line) => line.method === 'CASH' && Number(line.amount) > 0,
  );
}

type InvoiceJobIdentity = {
  contract_version: 2;
  request_id: string;
  ticket_id: string;
  source_system: 'farvoo';
  source_sale_id: string;
  table_display_name: string;
};

/** What both a paid invoice and a pre-bill say: the dishes, the totals and the meals they are from. */
type BillContentPayload = Pick<
  CheckoutBillContent,
  'gross_before_discount' | 'discount_total' | 'gross_total'
> & {
  lines: Array<Omit<CheckoutInvoiceTicketLine, 'line_key'>>;
  /** The current meal first, then those merged into it; the fiscal agent links pre-bills by it. */
  table_session_ids: string[];
};

/** Issue one invoice for one ticket. */
export type InvoiceIssuePayload = InvoiceJobIdentity &
  BillContentPayload &
  Pick<CheckoutInvoiceTicket, 'payment_method' | 'payment_lines'> & {
    document_type: BillSyncDocumentType;
    customer_nif: string;
    customer_name: string;
  };

/** Sign and print the bill of a meal before payment (consulta de mesa). Never carries a tender. */
export type ConsultaPayload = InvoiceJobIdentity &
  BillContentPayload & { document_type: 'CM' };

/** Print an invoice that already exists. */
export type InvoiceReprintPayload = InvoiceJobIdentity & { reprint_document_id: string };

type InvoiceJobInput = {
  requestId: string;
  ticket: Omit<CheckoutInvoiceTicket, 'party_id' | 'coupons'> & {
    id: string;
    source_sale_id: string;
    table_display_name: string;
  };
};

function invoiceJobIdentity({ requestId, ticket }: InvoiceJobInput): InvoiceJobIdentity {
  return {
    contract_version: 2,
    request_id: requestId,
    ticket_id: ticket.id,
    source_system: 'farvoo',
    source_sale_id: ticket.source_sale_id,
    table_display_name: ticket.table_display_name,
  };
}

function billContentPayload(
  bill: CheckoutBillContent,
  tableSessionIds: string[],
): BillContentPayload {
  return {
    lines: bill.lines.map((line) => ({
      item_code: line.item_code,
      name: line.name,
      vat_rate: line.vat_rate,
      qty: line.qty,
      unit_price_gross: line.unit_price_gross,
      line_before_discount: line.line_before_discount,
      discount_amount: line.discount_amount,
      line_gross: line.line_gross,
    })),
    gross_before_discount: bill.gross_before_discount,
    discount_total: bill.discount_total,
    gross_total: bill.gross_total,
    table_session_ids: tableSessionIds,
  };
}

export function buildInvoiceIssuePayload(
  input: InvoiceJobInput & { customerNif: string; customerName: string; tableSessionIds: string[] },
): InvoiceIssuePayload {
  const { ticket } = input;
  return {
    ...invoiceJobIdentity(input),
    document_type: billSyncDocumentTypeForPayment(ticket.payment_method, Number(ticket.gross_total)),
    customer_nif: input.customerNif,
    customer_name: input.customerName,
    ...billContentPayload(ticket, input.tableSessionIds),
    payment_method: ticket.payment_method,
    payment_lines: ticket.payment_lines,
  };
}

/**
 * One request to print a meal's bill. The request id doubles as ticket_id (a resend prints nothing
 * more); the meal is the source_sale_id, so moving table or changing the split keeps it one bill.
 */
export function buildConsultaPayload(input: {
  requestId: string;
  tableDisplayName: string;
  bill: CheckoutBillContent;
  tableSessionIds: [string, ...string[]];
}): ConsultaPayload {
  return {
    contract_version: 2,
    request_id: input.requestId,
    ticket_id: input.requestId,
    source_system: 'farvoo',
    source_sale_id: input.tableSessionIds[0],
    table_display_name: input.tableDisplayName,
    document_type: 'CM',
    ...billContentPayload(input.bill, input.tableSessionIds),
  };
}

export function buildInvoiceReprintPayload(
  input: InvoiceJobInput & { documentId: string },
): InvoiceReprintPayload {
  return { ...invoiceJobIdentity(input), reprint_document_id: input.documentId };
}
