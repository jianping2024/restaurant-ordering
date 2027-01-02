'use client';

import { useEffect, useState } from 'react';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { ModalConfirmActions } from '@/components/ui/ModalConfirmActions';
import { showToast } from '@/components/ui/Toast';
import type { SessionCollectedPayment } from '@/lib/checkout-session-payments';
import { customerApi } from '@/lib/customers/client-api';
import type { CustomerListItem, CustomerListResult } from '@/lib/customers/customer-rules';
import type { UILanguage } from '@/lib/i18n';
import { getCustomerMessages } from '@/lib/i18n/customer-messages';
import { getLoyaltyMessages, loyaltyErrorText } from '@/lib/i18n/loyalty-messages';

/** Modal to search another active member and call same-day `correct-member`. */
export function CorrectPaymentMemberModal({
  payment,
  lang,
  onClose,
  onDone,
}: {
  payment: SessionCollectedPayment;
  lang: UILanguage;
  onClose: () => void;
  onDone: (member: { id: string; name: string }) => void;
}) {
  const { api } = useDashboardStore();
  const loyaltyT = getLoyaltyMessages(lang);
  const customerT = getCustomerMessages(lang);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CustomerListItem[]>([]);
  const [selected, setSelected] = useState<CustomerListItem | null>(null);
  const [requestId] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      return;
    }
    const ac = new AbortController();
    const timer = window.setTimeout(() => {
      const search = new URLSearchParams({ q: trimmed, page: '1', page_size: '10' });
      void customerApi<CustomerListResult>(api(`/customers?${search}`), { signal: ac.signal }).then(
        (res) => {
          if (ac.signal.aborted || !res.ok) return;
          setResults(
            res.data.items.filter(
              (item) => item.enrollment_status === 'member' && item.id !== payment.customer_id,
            ),
          );
        },
      );
    }, 300);
    return () => {
      window.clearTimeout(timer);
      ac.abort();
    };
  }, [api, payment.customer_id, query]);

  const submit = async () => {
    if (!selected) return;
    setBusy(true);
    const res = await customerApi(api(`/loyalty/payments/${payment.id}/correct-member`), {
      method: 'POST',
      body: { new_customer_id: selected.id, request_id: requestId },
    });
    setBusy(false);
    if (res.ok) {
      showToast(loyaltyT.correctMemberDone, 'success');
      onDone({ id: selected.id, name: selected.name ?? '' });
    } else {
      showToast(loyaltyErrorText(loyaltyT, res.error), 'error');
    }
  };

  return (
    <Modal
      open
      onClose={() => {
        if (!busy) onClose();
      }}
      title={loyaltyT.correctMemberTitle}
      footer={
        <ModalConfirmActions
          cancelLabel={customerT.cancel}
          confirmLabel={customerT.save}
          busy={busy}
          confirmDisabled={!selected}
          onCancel={onClose}
          onConfirm={() => void submit()}
        />
      }
    >
      <div className="space-y-3 text-sm">
        <Input
          label={loyaltyT.correctMemberSearch}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setSelected(null);
          }}
        />
        {results.length > 0 ? (
          <ul className="max-h-48 divide-y divide-brand-border/60 overflow-y-auto rounded-lg border border-brand-border">
            {results.map((item) => {
              const active = selected?.id === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(item)}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors ${
                      active ? 'bg-brand-gold/15 text-brand-gold' : 'hover:bg-brand-bg/60'
                    }`}
                  >
                    <span className="font-medium">{item.name}</span>
                    <span className="text-xs text-brand-text-muted tabular-nums">
                      {item.phone ?? item.email ?? ''}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </Modal>
  );
}
