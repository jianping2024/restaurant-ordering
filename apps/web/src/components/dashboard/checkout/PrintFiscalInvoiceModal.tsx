'use client';

import { useEffect, useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { ModalConfirmActions } from '@/components/ui/ModalConfirmActions';
import { billSyncDocumentTypeForPayment, type BillSyncPaymentMethod } from '@/lib/bill-sync-payload';
import type { OrderHistoryInvoiceTicket } from '@/lib/order-history/invoice-tickets';
import {
  formatPortugueseNif,
  normalizePortugueseNif,
  validatePortugueseNif,
} from '@/lib/pt-nif';

export type FiscalBuyerFieldLabels = {
  nif: string;
  nifOptional: string;
  nifInvalid: string;
  name: string;
  nameOptional: string;
  documentTypeHint: string;
};

/** Sole NIF + customer name + document-type hint. Payment control stays with the caller. */
export function FiscalBuyerFields(props: {
  nif: string;
  name: string;
  disabled: boolean;
  labels: FiscalBuyerFieldLabels;
  documentType: string;
  onNifChange: (value: string) => void;
  onNameChange: (value: string) => void;
}) {
  const { nif, name, disabled, labels, documentType, onNifChange, onNameChange } = props;
  const nifInvalid = nif.trim().length > 0 && !validatePortugueseNif(nif);
  return (
    <>
      <label className="block text-sm">
        <span className="text-brand-text-muted">
          {labels.nif}{' '}
          <span className="text-xs">({labels.nifOptional})</span>
        </span>
        <input
          value={nif}
          onChange={(e) => onNifChange(formatPortugueseNif(e.target.value))}
          disabled={disabled}
          className={`mt-1 w-full rounded-lg border bg-brand-bg px-3 py-2 text-brand-text font-mono tabular-nums ${
            nifInvalid
              ? 'border-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/40'
              : 'border-brand-border'
          }`}
          inputMode="numeric"
          autoComplete="off"
          aria-invalid={nifInvalid}
        />
        {nifInvalid ? (
          <p className="mt-1.5 text-[12px] text-red-500">{labels.nifInvalid}</p>
        ) : null}
      </label>
      <label className="block text-sm">
        <span className="text-brand-text-muted">
          {labels.name}{' '}
          <span className="text-xs">({labels.nameOptional})</span>
        </span>
        <input
          value={name}
          onChange={(e) => onNameChange(e.target.value)}
          disabled={disabled}
          className="mt-1 w-full rounded-lg border border-brand-border bg-brand-bg px-3 py-2 text-brand-text"
          autoComplete="organization"
        />
      </label>
      <p className="text-xs text-brand-text-muted">
        {labels.documentTypeHint.replace('{type}', documentType)}
      </p>
    </>
  );
}

type Props = {
  /** Null = closed. */
  ticket: OrderHistoryInvoiceTicket | null;
  busy: boolean;
  /** Optional prefill (e.g. online takeaway `guest_nif` / `guest_name`). */
  initialCustomerNif?: string | null;
  initialCustomerName?: string | null;
  labels: FiscalBuyerFieldLabels & { title: string; confirm: string; cancel: string };
  paymentLabels: Record<BillSyncPaymentMethod, string>;
  onClose: () => void;
  onConfirm: (buyer: { customerNif: string; customerName: string }) => void;
};

/** Order history / takeaway: who the invoice is for. Amount and tender are fixed by the ticket. */
export function PrintFiscalInvoiceModal({
  ticket,
  busy,
  initialCustomerNif,
  initialCustomerName,
  labels,
  paymentLabels,
  onClose,
  onConfirm,
}: Props) {
  const [nif, setNif] = useState('');
  const [name, setName] = useState('');

  useEffect(() => {
    setNif(formatPortugueseNif(initialCustomerNif ?? ''));
    setName((initialCustomerName ?? '').trim());
  }, [ticket?.id, initialCustomerNif, initialCustomerName]);

  const nifInvalid = nif.trim().length > 0 && !validatePortugueseNif(nif);

  return (
    <Modal
      open={ticket != null}
      onClose={onClose}
      title={labels.title}
      size="sm"
      dismissOnBackdrop={!busy}
    >
      <div className="space-y-4">
        <p className="flex items-center justify-between text-sm text-brand-text">
          <span>{ticket?.paymentMethod ? paymentLabels[ticket.paymentMethod] : ''}</span>
          <span className="font-semibold tabular-nums">€{(ticket?.amount ?? 0).toFixed(2)}</span>
        </p>
        <FiscalBuyerFields
          nif={nif}
          name={name}
          disabled={busy}
          labels={labels}
          documentType={billSyncDocumentTypeForPayment(ticket?.paymentMethod, ticket?.amount)}
          onNifChange={setNif}
          onNameChange={setName}
        />
        <ModalConfirmActions
          cancelLabel={labels.cancel}
          confirmLabel={labels.confirm}
          onCancel={onClose}
          onConfirm={() => {
            if (nifInvalid) return;
            onConfirm({ customerNif: normalizePortugueseNif(nif), customerName: name.trim() });
          }}
          busy={busy}
          confirmDisabled={nifInvalid}
        />
      </div>
    </Modal>
  );
}
