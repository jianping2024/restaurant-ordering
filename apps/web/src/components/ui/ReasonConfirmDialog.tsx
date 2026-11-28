'use client';

import { useEffect, useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { ModalConfirmActions } from '@/components/ui/ModalConfirmActions';
import { NativeSelect } from '@/components/ui/NativeSelect';
import { requiresAbnormalReasonDetail, type AbnormalReasonGroup } from '@/lib/audit/reasons';
import { FORM_CONTROL_PLACEHOLDER_CLASS } from '@/lib/form-control-text';

export type ReasonOption = { value: string; label: string };

export interface ReasonConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  message: string;
  reasonLabel: string;
  /** Shown in the select when empty; defaults to reasonLabel. */
  reasonPlaceholder?: string;
  /** `compact` hides the visible label and uses muted helper text. */
  reasonFieldVariant?: 'labeled' | 'compact';
  detailLabel: string;
  detailPlaceholder: string;
  confirmLabel: string;
  cancelLabel: string;
  reasonRequiredError: string;
  detailRequiredError: string;
  reasons: ReasonOption[];
  reasonGroup?: AbnormalReasonGroup;
  voidItemWasServed?: boolean;
  onConfirm: (reason: string, detail: string) => void | Promise<void>;
  confirming?: boolean;
  externalError?: string | null;
}

export function ReasonConfirmDialog({
  open,
  onClose,
  title,
  message,
  reasonLabel,
  reasonPlaceholder,
  reasonFieldVariant = 'labeled',
  detailLabel,
  detailPlaceholder,
  confirmLabel,
  cancelLabel,
  reasonRequiredError,
  detailRequiredError,
  reasons,
  reasonGroup = 'unpaid_close',
  voidItemWasServed = false,
  onConfirm,
  confirming = false,
  externalError = null,
}: ReasonConfirmDialogProps) {
  const [reason, setReason] = useState('');
  const [detail, setDetail] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const selectPlaceholder = reasonPlaceholder ?? reasonLabel;
  const compactReasonField = reasonFieldVariant === 'compact';

  useEffect(() => {
    if (!open) {
      setReason('');
      setDetail('');
      setLocalError(null);
    }
  }, [open]);

  const needsDetail = reason
    ? requiresAbnormalReasonDetail(reasonGroup, reason, { voidItemWasServed })
    : false;

  const handleConfirm = () => {
    const trimmedReason = reason.trim();
    if (!trimmedReason) {
      setLocalError(reasonRequiredError);
      return;
    }
    if (needsDetail && !detail.trim()) {
      setLocalError(detailRequiredError);
      return;
    }
    setLocalError(null);
    void onConfirm(trimmedReason, detail.trim());
  };

  const displayError = externalError || localError;

  return (
    <Modal open={open} onClose={onClose} title={title} size="sm">
      <div className="space-y-4">
        {message ? (
          <p
            className={
              compactReasonField
                ? 'text-sm text-brand-text-muted leading-relaxed whitespace-pre-wrap'
                : 'text-sm text-brand-text leading-relaxed whitespace-pre-wrap'
            }
          >
            {message}
          </p>
        ) : null}
        <div className={compactReasonField ? 'space-y-1.5' : 'space-y-2'}>
          <label
            className={
              compactReasonField
                ? 'sr-only'
                : 'block text-sm text-brand-text-muted'
            }
            htmlFor="reason-confirm-select"
          >
            {reasonLabel}
          </label>
          <NativeSelect
            id="reason-confirm-select"
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              setLocalError(null);
            }}
            disabled={confirming}
            className="w-full rounded-lg border border-brand-border bg-brand-card pl-3 pr-9 py-2 text-base text-brand-text appearance-none cursor-pointer focus:outline-none focus:border-brand-gold/40 disabled:opacity-50"
            wrapperClassName="w-full"
            chevronSize={14}
            chevronClassName="right-2.5 opacity-70"
          >
            <option value="">{selectPlaceholder}</option>
            {reasons.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </NativeSelect>
        </div>
        {needsDetail ? (
          <div className="space-y-2">
            <label className="block text-sm text-brand-text-muted" htmlFor="reason-confirm-detail">
              {detailLabel}
            </label>
            <textarea
              id="reason-confirm-detail"
              value={detail}
              onChange={(event) => {
                setDetail(event.target.value);
                setLocalError(null);
              }}
              disabled={confirming}
              rows={3}
              placeholder={detailPlaceholder}
              className={`w-full rounded-lg border border-brand-border bg-brand-card px-3 py-2 text-base text-brand-text ${FORM_CONTROL_PLACEHOLDER_CLASS} resize-y`}
            />
          </div>
        ) : null}
        {displayError ? (
          <p className="text-sm text-red-400" role="alert">
            {displayError}
          </p>
        ) : null}
        <ModalConfirmActions
          cancelLabel={cancelLabel}
          confirmLabel={confirmLabel}
          onCancel={onClose}
          onConfirm={handleConfirm}
          busy={confirming}
          confirmVariant="danger"
          divided
        />
      </div>
    </Modal>
  );
}
