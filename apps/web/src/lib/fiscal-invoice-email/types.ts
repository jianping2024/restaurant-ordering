/**
 * Wire contract & strict parser for POST /api/print-agent/invoice-email.
 * Mirrors farvoo-fatura `fiscalsigning/invoice_email.go` verbatim.
 */

export const EMAILABLE_DOCUMENT_TYPES = ['FS', 'FT', 'FR', 'NC', 'ND', 'RG', 'PF'] as const;
export type EmailableDocumentType = (typeof EMAILABLE_DOCUMENT_TYPES)[number];

export const INVOICE_EMAIL_LOCALES = ['pt-PT', 'en', 'zh'] as const;
export type InvoiceEmailLocale = (typeof INVOICE_EMAIL_LOCALES)[number];

export const INVOICE_EMAIL_COPY_LABELS = ['ORIGINAL', 'SECOND_COPY'] as const;
export type InvoiceEmailCopyLabel = (typeof INVOICE_EMAIL_COPY_LABELS)[number];

export type InvoiceEmailStore = {
  nif: string;
  legal_name: string;
  business_name?: string;
  address_detail: string;
  city: string;
  postal_code: string;
  country: string;
  phone?: string;
  email?: string;
};

export type InvoiceEmailCustomer = {
  tax_id: string;
  company_name: string;
  address_detail: string;
  city: string;
  postal_code: string;
  country: string;
};

export type InvoiceEmailDocument = {
  document_id: string;
  document_type: EmailableDocumentType;
  invoice_no: string;
  atcud: string;
  invoice_date: string;
  system_entry_date: string;
  document_status: string;
  status_reason?: string;
  /** Certified-program mention with hash characters; written by the agent, printed as it is. */
  certification_text: string;
  /** "Este documento não serve de fatura" on documents that are not invoices; same origin. */
  nature_notice?: string;
  hash_control: number;
  qr_content: string;
  currency: string;
  net_total: string;
  tax_payable: string;
  gross_total: string;
  original_invoice_no?: string;
  credit_reason?: string;
};

export type InvoiceEmailLine = {
  line_number: number;
  product_code: string;
  description: string;
  quantity: string;
  unit_of_measure: string;
  unit_price_net: string;
  unit_price_gross: string;
  line_net: string;
  line_tax: string;
  /** Menu price of the line; `line_gross` is what was paid after `discount_amount`. */
  line_before_discount: string;
  discount_amount: string;
  line_gross: string;
  vat_rate: string;
  tax_code: string;
  tax_exemption_code?: string;
  tax_exemption_reason?: string;
};

export type InvoiceEmailVATSummary = {
  vat_rate: string;
  tax_code: string;
  taxable_net: string;
  tax_amount: string;
};

export type InvoiceEmailPayment = {
  /** Name to print, not a code. */
  method: string;
  amount: string;
};

export type InvoiceEmailRequest = {
  request_key: string;
  to: string;
  reply_to?: string;
  locale: InvoiceEmailLocale;
  copy_label: InvoiceEmailCopyLabel;
  store: InvoiceEmailStore;
  customer: InvoiceEmailCustomer;
  document: InvoiceEmailDocument;
  lines: InvoiceEmailLine[];
  vat_summary: InvoiceEmailVATSummary[];
  payments: InvoiceEmailPayment[];
};

export type ParseInvoiceEmailResult =
  | { ok: true; data: InvoiceEmailRequest }
  | { ok: false; error: 'invalid_email' | 'doc_type_not_emailable' | 'invalid_payload' };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_LINES = 500;
const MAX_SUMMARY = 30;
const MAX_PAYMENTS = 30;

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function asTrimmed(v: unknown, maxLen: number): string {
  return typeof v === 'string' ? v.trim().slice(0, maxLen) : '';
}

function asOptional(v: unknown, maxLen: number): string | undefined {
  const s = asTrimmed(v, maxLen);
  return s || undefined;
}

function isValidEmail(raw: string): boolean {
  return Boolean(raw && raw.length <= 254 && EMAIL_RE.test(raw));
}

function isEmailableDocType(raw: string): raw is EmailableDocumentType {
  return (EMAILABLE_DOCUMENT_TYPES as readonly string[]).includes(raw);
}

function normalizeLocale(raw: unknown): InvoiceEmailLocale {
  const s = asTrimmed(raw, 16);
  if ((INVOICE_EMAIL_LOCALES as readonly string[]).includes(s)) {
    return s as InvoiceEmailLocale;
  }
  return 'pt-PT';
}

function normalizeCopyLabel(raw: unknown): InvoiceEmailCopyLabel {
  return asTrimmed(raw, 24) === 'SECOND_COPY' ? 'SECOND_COPY' : 'ORIGINAL';
}

export function parseInvoiceEmailRequest(raw: unknown): ParseInvoiceEmailResult {
  const b = asRecord(raw);
  if (!b) return { ok: false, error: 'invalid_payload' };

  const to = asTrimmed(b.to, 255).toLowerCase();
  if (!isValidEmail(to)) return { ok: false, error: 'invalid_email' };

  const rawReplyTo = asTrimmed(b.reply_to, 255).toLowerCase();
  const replyTo = rawReplyTo && isValidEmail(rawReplyTo) ? rawReplyTo : undefined;

  const docObj = asRecord(b.document);
  const storeObj = asRecord(b.store);
  const custObj = asRecord(b.customer);
  if (!docObj || !storeObj || !custObj) {
    return { ok: false, error: 'invalid_payload' };
  }

  const docType = asTrimmed(docObj.document_type, 16).toUpperCase();
  if (!isEmailableDocType(docType)) {
    return { ok: false, error: 'doc_type_not_emailable' };
  }

  const documentId = asTrimmed(docObj.document_id, 100);
  const invoiceNo = asTrimmed(docObj.invoice_no, 80);
  const certificationText = asTrimmed(docObj.certification_text, 160);
  if (!documentId || !invoiceNo || !certificationText) {
    return { ok: false, error: 'invalid_payload' };
  }

  const rawLines = Array.isArray(b.lines) ? b.lines : [];
  if (rawLines.length > MAX_LINES) return { ok: false, error: 'invalid_payload' };
  const lines: InvoiceEmailLine[] = [];
  for (let i = 0; i < rawLines.length; i++) {
    const l = asRecord(rawLines[i]);
    if (!l) return { ok: false, error: 'invalid_payload' };
    lines.push({
      line_number:
        typeof l.line_number === 'number' && Number.isFinite(l.line_number)
          ? Math.trunc(l.line_number)
          : i + 1,
      product_code: asTrimmed(l.product_code, 80),
      description: asTrimmed(l.description, 400),
      quantity: asTrimmed(l.quantity, 32) || '1',
      unit_of_measure: asTrimmed(l.unit_of_measure, 24) || 'UN',
      unit_price_net: asTrimmed(l.unit_price_net, 32) || '0.00',
      unit_price_gross: asTrimmed(l.unit_price_gross, 32) || '0.00',
      line_net: asTrimmed(l.line_net, 32) || '0.00',
      line_tax: asTrimmed(l.line_tax, 32) || '0.00',
      line_before_discount:
        asTrimmed(l.line_before_discount, 32) || asTrimmed(l.line_gross, 32) || '0.00',
      discount_amount: asTrimmed(l.discount_amount, 32) || '0.00',
      line_gross: asTrimmed(l.line_gross, 32) || '0.00',
      vat_rate: asTrimmed(l.vat_rate, 16) || '0',
      tax_code: asTrimmed(l.tax_code, 16),
      ...(asOptional(l.tax_exemption_code, 16)
        ? { tax_exemption_code: asOptional(l.tax_exemption_code, 16) }
        : {}),
      ...(asOptional(l.tax_exemption_reason, 240)
        ? { tax_exemption_reason: asOptional(l.tax_exemption_reason, 240) }
        : {}),
    });
  }

  const rawSummary = Array.isArray(b.vat_summary) ? b.vat_summary : [];
  if (rawSummary.length > MAX_SUMMARY) return { ok: false, error: 'invalid_payload' };
  const vatSummary: InvoiceEmailVATSummary[] = [];
  for (const item of rawSummary) {
    const s = asRecord(item);
    if (!s) return { ok: false, error: 'invalid_payload' };
    vatSummary.push({
      vat_rate: asTrimmed(s.vat_rate, 16) || '0',
      tax_code: asTrimmed(s.tax_code, 16),
      taxable_net: asTrimmed(s.taxable_net, 32) || '0.00',
      tax_amount: asTrimmed(s.tax_amount, 32) || '0.00',
    });
  }

  const rawPayments = Array.isArray(b.payments) ? b.payments : [];
  if (rawPayments.length > MAX_PAYMENTS) return { ok: false, error: 'invalid_payload' };
  const payments: InvoiceEmailPayment[] = [];
  for (const item of rawPayments) {
    const p = asRecord(item);
    if (!p) return { ok: false, error: 'invalid_payload' };
    payments.push({
      method: asTrimmed(p.method, 64),
      amount: asTrimmed(p.amount, 32) || '0.00',
    });
  }

  const storeEmailRaw = asTrimmed(storeObj.email, 255).toLowerCase();
  const storeEmail = storeEmailRaw && isValidEmail(storeEmailRaw) ? storeEmailRaw : undefined;

  return {
    ok: true,
    data: {
      request_key: asTrimmed(b.request_key, 128),
      to,
      ...(replyTo ? { reply_to: replyTo } : {}),
      locale: normalizeLocale(b.locale),
      copy_label: normalizeCopyLabel(b.copy_label),
      store: {
        nif: asTrimmed(storeObj.nif, 32),
        legal_name: asTrimmed(storeObj.legal_name, 200),
        ...(asOptional(storeObj.business_name, 200)
          ? { business_name: asOptional(storeObj.business_name, 200) }
          : {}),
        address_detail: asTrimmed(storeObj.address_detail, 240),
        city: asTrimmed(storeObj.city, 120),
        postal_code: asTrimmed(storeObj.postal_code, 40),
        country: asTrimmed(storeObj.country, 8) || 'PT',
        ...(asOptional(storeObj.phone, 40) ? { phone: asOptional(storeObj.phone, 40) } : {}),
        ...(storeEmail ? { email: storeEmail } : {}),
      },
      customer: {
        tax_id: asTrimmed(custObj.tax_id, 40) || '999999990',
        company_name: asTrimmed(custObj.company_name, 200) || 'Consumidor Final',
        address_detail: asTrimmed(custObj.address_detail, 240),
        city: asTrimmed(custObj.city, 120),
        postal_code: asTrimmed(custObj.postal_code, 40),
        country: asTrimmed(custObj.country, 8) || 'PT',
      },
      document: {
        document_id: documentId,
        document_type: docType,
        invoice_no: invoiceNo,
        atcud: asTrimmed(docObj.atcud, 120),
        invoice_date: asTrimmed(docObj.invoice_date, 32),
        system_entry_date: asTrimmed(docObj.system_entry_date, 40),
        document_status: asTrimmed(docObj.document_status, 8) || 'N',
        ...(asOptional(docObj.status_reason, 240)
          ? { status_reason: asOptional(docObj.status_reason, 240) }
          : {}),
        certification_text: certificationText,
        ...(asOptional(docObj.nature_notice, 160)
          ? { nature_notice: asOptional(docObj.nature_notice, 160) }
          : {}),
        hash_control:
          typeof docObj.hash_control === 'number' && Number.isFinite(docObj.hash_control)
            ? Math.trunc(docObj.hash_control)
            : 1,
        qr_content: typeof docObj.qr_content === 'string' ? docObj.qr_content.trim().slice(0, 2000) : '',
        currency: asTrimmed(docObj.currency, 8) || 'EUR',
        net_total: asTrimmed(docObj.net_total, 32) || '0.00',
        tax_payable: asTrimmed(docObj.tax_payable, 32) || '0.00',
        gross_total: asTrimmed(docObj.gross_total, 32) || '0.00',
        ...(asOptional(docObj.original_invoice_no, 80)
          ? { original_invoice_no: asOptional(docObj.original_invoice_no, 80) }
          : {}),
        ...(asOptional(docObj.credit_reason, 240)
          ? { credit_reason: asOptional(docObj.credit_reason, 240) }
          : {}),
      },
      lines,
      vat_summary: vatSummary,
      payments,
    },
  };
}
