'use client';

import { useState, type ReactNode } from 'react';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { ModalConfirmActions } from '@/components/ui/ModalConfirmActions';
import type { CustomerApiResult } from '@/lib/customers/client-api';
import { customerErrorText, getCustomerMessages } from '@/lib/i18n/customer-messages';

/** Busy + error of one dialog's request. */
export function useRequest() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async <T,>(request: Promise<CustomerApiResult<T>>): Promise<T | null> => {
    setBusy(true);
    setError(null);
    const result = await request;
    setBusy(false);
    if (result.ok) return result.data;
    setError(result.error);
    return null;
  };
  return { busy, error, run, clearError: () => setError(null) };
}

/** One staff action on customers or coupons: fields, the request's error, confirm. */
export function ActionDialog({
  title,
  confirmLabel,
  danger = false,
  request,
  onClose,
  onConfirm,
  children,
}: {
  title: string;
  /** Null = nothing to confirm (blocked), only close. */
  confirmLabel: string | null;
  danger?: boolean;
  request: { busy: boolean; error: string | null };
  onClose: () => void;
  onConfirm: () => void;
  children: ReactNode;
}) {
  const { lang } = useLanguage();
  const t = getCustomerMessages(lang);
  return (
    <Modal
      open
      onClose={() => {
        if (!request.busy) onClose();
      }}
      title={title}
      dismissOnBackdrop={false}
      footer={
        confirmLabel ? (
          <ModalConfirmActions
            cancelLabel={t.cancel}
            confirmLabel={confirmLabel}
            confirmVariant={danger ? 'danger' : 'gold'}
            busy={request.busy}
            onCancel={onClose}
            onConfirm={onConfirm}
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
        {children}
        {request.error ? (
          <p role="alert" className="mesa-text-danger">
            {customerErrorText(t, request.error)}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
