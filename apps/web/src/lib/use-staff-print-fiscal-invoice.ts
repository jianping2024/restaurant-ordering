'use client';

import { useCallback, useRef, useState } from 'react';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { showToast } from '@/components/ui/Toast';
import { fiscalInvoiceOutcomeMessage } from '@/lib/fiscal-invoice-outcome-message';
import { getMessages } from '@/lib/i18n/messages';
import {
  runStaffPrintFiscalInvoice,
  type PrintFiscalInvoiceResult,
} from '@/lib/run-staff-print-fiscal-invoice';
import { fetchStaffInvoiceStatus } from '@/lib/staff-bill-sync-client';

/** Sole hook for「打印发票」after collecting and from order history: one ticket, one toast. */
export function useStaffPrintFiscalInvoice(restaurantSlug: string) {
  const { lang } = useLanguage();
  const t = getMessages(lang).checkout;
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const runOnce = useCallback(
    async <Result>(action: () => Promise<Result>): Promise<Result | null> => {
      if (busyRef.current) return null;
      busyRef.current = true;
      setBusy(true);
      try {
        return await action();
      } catch {
        showToast(t.printInvoiceFailed, 'error');
        return null;
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [t],
  );

  const showOutcome = useCallback(
    (outcome: PrintFiscalInvoiceResult) =>
      showToast(fiscalInvoiceOutcomeMessage(t, outcome), outcome.ok ? 'success' : 'error'),
    [t],
  );

  const printFiscalInvoice = useCallback(
    (input: { ticketId: string; customerNif?: string; customerName?: string }) =>
      runOnce(async () => showOutcome(await runStaffPrintFiscalInvoice({ restaurantSlug, ...input }))),
    [restaurantSlug, runOnce, showOutcome],
  );

  /** Already issued → prints it again. Resolves true when it is not: ask for the buyer first. */
  const reprintOrNeedsBuyer = useCallback(
    (ticketId: string) =>
      runOnce(async () => {
        const status = await fetchStaffInvoiceStatus({ restaurantSlug, ticketId });
        if (status.ok && !status.issued) return true;
        showOutcome(
          status.ok
            ? await runStaffPrintFiscalInvoice({ restaurantSlug, ticketId })
            : { ok: false, code: status.error, message: status.message },
        );
        return false;
      }),
    [restaurantSlug, runOnce, showOutcome],
  );

  return { busy, printFiscalInvoice, reprintOrNeedsBuyer };
}
