import type {
  EmailableDocumentType,
  InvoiceEmailCopyLabel,
  InvoiceEmailLocale,
  InvoiceEmailRequest,
} from './types';

export const DOC_TYPE_LABEL_PT: Record<EmailableDocumentType, string> = {
  FS: 'Fatura Simplificada',
  FT: 'Fatura',
  FR: 'Fatura-Recibo',
  NC: 'Nota de Crédito',
  ND: 'Nota de Débito',
  RG: 'Recibo',
  PF: 'Fatura Pró-Forma',
};

const DOC_TYPE_LABEL_EN: Record<EmailableDocumentType, string> = {
  FS: 'Simplified Invoice',
  FT: 'Invoice',
  FR: 'Invoice-Receipt',
  NC: 'Credit Note',
  ND: 'Debit Note',
  RG: 'Receipt',
  PF: 'Pro-Forma Invoice',
};

const DOC_TYPE_LABEL_ZH: Record<EmailableDocumentType, string> = {
  FS: '简化发票',
  FT: '发票',
  FR: '发票收据',
  NC: '贷项通知单',
  ND: '借项通知单',
  RG: '收据',
  PF: '形式发票',
};

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function buildInvoicePdfFileName(
  invoiceNo: string,
  copyLabel: InvoiceEmailCopyLabel,
): string {
  const safeBase = invoiceNo
    .trim()
    .replace(/[\s/\\]+/g, '_')
    .replace(/[^A-Za-z0-9._-]/g, '')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 120) || 'fatura';
  const suffix = copyLabel === 'SECOND_COPY' ? '_2via' : '';
  return `${safeBase}${suffix}.pdf`;
}

function currencyPrefix(currency: string): string {
  return currency.toUpperCase() === 'EUR' ? '€' : `${currency.toUpperCase()} `;
}

export function buildInvoiceEmailCopy(
  payload: InvoiceEmailRequest,
  fallbackStoreName: string,
): { subject: string; text: string; html: string } {
  const storeName =
    payload.store.business_name || payload.store.legal_name || fallbackStoreName || 'Restaurante';
  const doc = payload.document;
  const amount = `${currencyPrefix(doc.currency)}${doc.gross_total}`;
  const isSecondCopy = payload.copy_label === 'SECOND_COPY';
  const isVoided = doc.document_status.toUpperCase() === 'A';
  const locale: InvoiceEmailLocale = payload.locale;

  const typeLabel =
    locale === 'en'
      ? DOC_TYPE_LABEL_EN[doc.document_type]
      : locale === 'zh'
        ? DOC_TYPE_LABEL_ZH[doc.document_type]
        : DOC_TYPE_LABEL_PT[doc.document_type];

  const copyTag = isSecondCopy ? (locale === 'zh' ? ' (补发)' : ' (2.ª via)') : '';
  const subject = `${typeLabel} ${doc.invoice_no}${copyTag} - ${storeName}`;

  const rows: Array<[string, string]> =
    locale === 'en'
      ? [
          ['Document', `${typeLabel} ${doc.invoice_no}`],
          ['Date', doc.invoice_date],
          ['Total', amount],
          ...(doc.atcud ? [['ATCUD', doc.atcud] as [string, string]] : []),
          ['Merchant', storeName],
        ]
      : locale === 'zh'
        ? [
            ['单据', `${typeLabel} ${doc.invoice_no}`],
            ['日期', doc.invoice_date],
            ['金额', amount],
            ...(doc.atcud ? [['ATCUD', doc.atcud] as [string, string]] : []),
            ['商家', storeName],
          ]
        : [
            ['Documento', `${typeLabel} ${doc.invoice_no}`],
            ['Data', doc.invoice_date],
            ['Total', amount],
            ...(doc.atcud ? [['ATCUD', doc.atcud] as [string, string]] : []),
            ['Estabelecimento', storeName],
          ];

  const greeting = locale === 'en' ? 'Hello,' : locale === 'zh' ? '您好，' : 'Olá,';
  const intro =
    locale === 'en'
      ? 'Please find attached your invoice in PDF format.'
      : locale === 'zh'
        ? '附件为您的电子发票 PDF 文件，请查收。'
        : 'Segue em anexo o seu documento em formato PDF.';
  const notice =
    doc.document_type === 'PF'
      ? locale === 'en'
        ? 'Note: This pro-forma document is not a valid tax invoice.'
        : locale === 'zh'
          ? '提示：此单据为形式发票（Pró-Forma），非正式税务发票。'
          : 'Nota: Este documento não serve de fatura.'
      : isVoided
        ? locale === 'en'
          ? 'Note: This document has been voided (ANULADO).'
          : locale === 'zh'
            ? '提示：此单据已作废（ANULADO）。'
            : 'Nota: Este documento encontra-se ANULADO.'
        : '';
  const footer =
    locale === 'en'
      ? 'Sent automatically via OULIN.'
      : locale === 'zh'
        ? '此邮件由 OULIN 系统自动发送。'
        : 'Enviado automaticamente através da OULIN.';

  const textLines = [greeting, '', intro];
  if (notice) textLines.push(notice);
  textLines.push('', ...rows.map(([k, v]) => `- ${k}: ${v}`), '', footer);

  const htmlRows = rows
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 12px 6px 0;color:#6b7280;white-space:nowrap;vertical-align:top;">${escapeHtml(k)}</td><td style="padding:6px 0;color:#111827;font-weight:500;">${escapeHtml(v)}</td></tr>`,
    )
    .join('');

  const htmlNotice = notice
    ? `<p style="margin:0 0 12px;padding:8px 12px;background:#fef3c7;border:1px solid #f59e0b;border-radius:6px;color:#92400e;font-size:13px;">${escapeHtml(notice)}</p>`
    : '';

  const html = `<!doctype html>
<html lang="${escapeHtml(locale)}">
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#111827;line-height:1.55;margin:0;padding:24px;background:#f7f7f8;">
  <div style="max-width:580px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:10px;padding:24px;">
    <h2 style="margin:0 0 12px;font-size:18px;color:#111827;">${escapeHtml(typeLabel)} ${escapeHtml(doc.invoice_no)}${escapeHtml(copyTag)}</h2>
    <p style="margin:0 0 12px;">${escapeHtml(intro)}</p>
    ${htmlNotice}
    <table style="width:100%;border-collapse:collapse;font-size:14px;border-top:1px solid #e5e7eb;border-bottom:1px solid #e5e7eb;margin:16px 0;">
      ${htmlRows}
    </table>
    <p style="margin:12px 0 0;font-size:12px;color:#6b7280;">${escapeHtml(footer)}</p>
  </div>
</body>
</html>`;

  return { subject, text: textLines.join('\n'), html };
}
