import type { getMessages } from '@/lib/i18n/messages';
import type { PrintFiscalInvoiceResult } from '@/lib/run-staff-print-fiscal-invoice';

type CheckoutT = ReturnType<typeof getMessages>['checkout'];

/** Sole toast copy after「打印发票」. */
export function fiscalInvoiceOutcomeMessage(t: CheckoutT, outcome: PrintFiscalInvoiceResult): string {
  if (outcome.ok) return [t.printInvoiceSuccess, outcome.invoiceNo].filter(Boolean).join(' ');
  if (outcome.code === 'bill_sync_disabled' || outcome.code === 'forbidden') {
    return t.printInvoiceDisabled;
  }
  const copy = (t.invoiceErrors as Record<string, string>)[outcome.code];
  if (!copy) return outcome.message || t.printInvoiceFailed;
  const items = (outcome.missing ?? []).map((dish) => {
    const fields = [
      dish.item_code ? t.invoiceFieldItemCode : null,
      dish.vat_rate ? t.invoiceFieldVatRate : null,
    ];
    return `${dish.name} (${fields.filter(Boolean).join(', ')})`;
  });
  return copy.replace('{items}', items.join('; '));
}
