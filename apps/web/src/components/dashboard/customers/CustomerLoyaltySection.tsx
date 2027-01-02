'use client';

import { useState } from 'react';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { LoadPlaceholder } from '@/components/dashboard/customers/LoadPlaceholder';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { ModalConfirmActions } from '@/components/ui/ModalConfirmActions';
import { showToast } from '@/components/ui/Toast';
import { customerApi } from '@/lib/customers/client-api';
import { useCustomerData } from '@/lib/customers/use-customer-data';
import { formatCollectedPaymentTime } from '@/lib/format-dashboard-date';
import { getCustomerMessages } from '@/lib/i18n/customer-messages';
import { getLoyaltyMessages, loyaltyErrorText } from '@/lib/i18n/loyalty-messages';
import type { CustomerLoyaltySummary } from '@/lib/loyalty/loyalty-rules';
import { calendarDateInTimezone } from '@/lib/zoned-time';

/** Customer 360 loyalty panel: balance, 30-day earns, ledger, and manual adjustment. */
export function CustomerLoyaltySection({
  customerId,
  active,
  onChanged,
  data: providedData,
  failed: providedFailed,
  onReload,
}: {
  customerId: string;
  active: boolean;
  onChanged: () => Promise<void>;
  /** Optional parent-owned summary to avoid fetching `/loyalty` twice. */
  data?: CustomerLoyaltySummary | null;
  failed?: boolean;
  onReload?: () => Promise<void>;
}) {
  const { api, timeZone, canIssueCoupons } = useDashboardStore();
  const { lang } = useLanguage();
  const t = getLoyaltyMessages(lang);
  const customerT = getCustomerMessages(lang);
  const url = api(`/customers/${customerId}/loyalty`);
  const own = useCustomerData<CustomerLoyaltySummary>(onReload ? null : url);
  const data = onReload ? (providedData ?? null) : own.data;
  const failed = onReload ? Boolean(providedFailed) : own.failed;
  const reload = onReload ?? own.reload;
  const [adjusting, setAdjusting] = useState(false);

  return (
    <section
      className="space-y-3 rounded-xl border border-brand-border bg-brand-card p-4"
      data-testid="customer-loyalty"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-4">
          <h2 className="text-base font-semibold text-brand-text">{t.pointsBalance}</h2>
          {data ? (
            <span className="text-xl font-bold tabular-nums text-brand-gold" data-testid="loyalty-balance">
              {data.balance} {t.pointsUnit}
            </span>
          ) : null}
          {data ? (
            <span className="text-xs text-brand-text-muted">
              {t.earnCount30d}: {data.earn_count_30d}
            </span>
          ) : null}
        </div>
        {canIssueCoupons && active ? (
          <Button type="button" size="sm" variant="outline" onClick={() => setAdjusting(true)}>
            {t.manualAdjust}
          </Button>
        ) : null}
      </div>

      {!data ? (
        <LoadPlaceholder failed={failed} onRetry={reload} />
      ) : data.ledger.length === 0 ? (
        <p className="text-sm text-brand-text-muted">{t.ledgerEmpty}</p>
      ) : (
        <ul className="divide-y divide-brand-border/60 text-sm">
          {data.ledger.map((row) => (
            <li key={row.id} className="flex flex-wrap justify-between gap-2 py-2">
              <span>
                <span
                  className={`mr-2 font-semibold tabular-nums ${
                    row.delta > 0 ? 'text-emerald-600' : 'mesa-text-danger'
                  }`}
                >
                  {row.delta > 0 ? `+${row.delta}` : row.delta}
                </span>
                {t.reasons[row.reason] ?? row.reason}
                {row.note ? <span className="text-brand-text-muted"> · {row.note}</span> : null}
              </span>
              <span className="text-xs text-brand-text-muted">
                {calendarDateInTimezone(new Date(row.created_at), timeZone)}{' '}
                {formatCollectedPaymentTime(lang, row.created_at, timeZone, new Date(row.created_at))}
              </span>
            </li>
          ))}
        </ul>
      )}

      {adjusting ? (
        <AdjustPointsModal
          url={url}
          cancelLabel={customerT.cancel}
          saveLabel={customerT.save}
          onClose={() => setAdjusting(false)}
          onDone={() => {
            setAdjusting(false);
            if (onReload) {
              void onReload();
            } else {
              void reload();
              void onChanged();
            }
          }}
        />
      ) : null}
    </section>
  );
}

function AdjustPointsModal({
  url,
  cancelLabel,
  saveLabel,
  onClose,
  onDone,
}: {
  url: string;
  cancelLabel: string;
  saveLabel: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const { lang } = useLanguage();
  const t = getLoyaltyMessages(lang);
  const [delta, setDelta] = useState('');
  const [note, setNote] = useState('');
  const [requestId] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const num = Number(delta);
    if (!Number.isInteger(num) || num === 0) {
      return showToast(t.errors.invalid_adjust, 'error');
    }
    if (!note.trim()) {
      return showToast(t.errors.note_required, 'error');
    }
    setBusy(true);
    const res = await customerApi(url, {
      method: 'POST',
      body: { delta: num, note: note.trim(), request_id: requestId },
    });
    setBusy(false);
    if (res.ok) {
      showToast(t.adjustDone, 'success');
      onDone();
    } else {
      showToast(loyaltyErrorText(t, res.error), 'error');
    }
  };

  return (
    <Modal
      open
      onClose={() => {
        if (!busy) onClose();
      }}
      title={t.manualAdjust}
      footer={
        <ModalConfirmActions
          cancelLabel={cancelLabel}
          confirmLabel={saveLabel}
          busy={busy}
          onCancel={onClose}
          onConfirm={() => void submit()}
        />
      }
    >
      <div className="space-y-3 text-sm">
        <Input
          label={t.adjustDelta}
          type="number"
          step={1}
          value={delta}
          onChange={(e) => setDelta(e.target.value)}
        />
        <Input label={t.adjustNote} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
    </Modal>
  );
}
