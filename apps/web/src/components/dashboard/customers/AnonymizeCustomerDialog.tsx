'use client';

import { useEffect, useState } from 'react';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { ModalConfirmActions } from '@/components/ui/ModalConfirmActions';
import { Spinner } from '@/components/ui/Spinner';
import { showToast } from '@/components/ui/Toast';
import { customerApi } from '@/lib/customers/client-api';
import type { AnonymizePreview } from '@/lib/customers/customer-rules';
import { getCustomerMessages } from '@/lib/i18n/customer-messages';
import { fillTemplate } from '@/lib/i18n/fill-template';

/** One-tap anonymize: shows what blocks it, or confirms (optionally with unlinked same-phone records). */
export function AnonymizeCustomerDialog({
  customer,
  onClose,
  onAnonymized,
}: {
  customer: { id: string; name: string | null };
  onClose: () => void;
  onAnonymized: () => void;
}) {
  const { api } = useDashboardStore();
  const { lang } = useLanguage();
  const t = getCustomerMessages(lang);
  const url = api(`/customers/${customer.id}/anonymize`);
  const [preview, setPreview] = useState<AnonymizePreview | null>(null);
  const [includeUnlinked, setIncludeUnlinked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const ac = new AbortController();
    void customerApi<AnonymizePreview>(url, { signal: ac.signal }).then((result) => {
      if (ac.signal.aborted) return;
      if (result.ok) setPreview(result.data);
      else setFailed(true);
    });
    return () => ac.abort();
  }, [url]);

  const execute = async () => {
    setBusy(true);
    setFailed(false);
    const result = await customerApi<AnonymizePreview>(url, {
      method: 'POST',
      body: { include_unlinked: includeUnlinked },
    });
    setBusy(false);
    if (!result.ok) {
      setFailed(true);
      return;
    }
    if (result.data.status !== 'anonymized') {
      // A new booking / order arrived since the preview.
      setPreview(result.data);
      return;
    }
    showToast(t.anonymizeDone, 'success');
    onAnonymized();
  };

  const blocked = preview?.status === 'in_progress' ? preview : null;
  const unlinked = preview?.status === 'ready' ? preview.unlinked : [];

  return (
    <Modal
      open
      onClose={() => {
        if (!busy) onClose();
      }}
      title={t.anonymizeTitle}
      dismissOnBackdrop={false}
      footer={
        preview && !blocked ? (
          <ModalConfirmActions
            cancelLabel={t.cancel}
            confirmLabel={t.confirmClear}
            onCancel={onClose}
            onConfirm={() => void execute()}
            busy={busy}
            confirmVariant="danger"
          />
        ) : (
          <div className="flex justify-end">
            <Button type="button" variant="outline" size="action" onClick={onClose}>
              {t.close}
            </Button>
          </div>
        )
      }
    >
      <div className="space-y-3 text-sm leading-relaxed text-brand-text">
        {blocked ? (
          <>
            <p>{t.anonymizeBlocked}</p>
            <ul className="list-disc space-y-1 pl-5" data-testid="anonymize-blocked">
              {blocked.reservations.map((row) => (
                <li key={`${row.date}-${row.time}`}>
                  {fillTemplate(t.anonymizeBlockedReservation, { when: `${row.date} ${row.time}` })}
                </li>
              ))}
              {blocked.takeaways.map((code) => (
                <li key={code}>{fillTemplate(t.anonymizeBlockedTakeaway, { code })}</li>
              ))}
              {blocked.tables.map((table) => (
                <li key={table}>{fillTemplate(t.anonymizeBlockedTable, { table })}</li>
              ))}
            </ul>
          </>
        ) : preview ? (
          <>
            <p>{fillTemplate(t.anonymizeBody, { name: customer.name ?? '—' })}</p>
            {unlinked.length > 0 ? (
              <div className="space-y-2 rounded-lg border border-brand-border p-3">
                <p>{fillTemplate(t.anonymizeUnlinked, { count: unlinked.length })}</p>
                <ul className="max-h-40 list-disc space-y-1 overflow-y-auto pl-5">
                  {unlinked.map((row) => (
                    <li key={row.id}>
                      {row.label} · {row.name ?? '—'}
                    </li>
                  ))}
                </ul>
                <label className="flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    checked={includeUnlinked}
                    onChange={(event) => setIncludeUnlinked(event.target.checked)}
                  />
                  {t.anonymizeIncludeUnlinked}
                </label>
              </div>
            ) : null}
          </>
        ) : failed ? null : (
          <div className="flex justify-center py-6">
            <Spinner className="h-6 w-6" />
          </div>
        )}
        {failed ? (
          <p className="mesa-text-danger" role="alert">
            {t.actionFailed}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
