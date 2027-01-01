'use client';

import { useState } from 'react';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { showToast } from '@/components/ui/Toast';
import { customerApi } from '@/lib/customers/client-api';
import type { ExpiredGuestInfoCounts, GuestInfoKind } from '@/lib/customers/customer-rules';
import { getCustomerMessages } from '@/lib/i18n/customer-messages';
import { fillTemplate } from '@/lib/i18n/fill-template';

/**
 * 「清除客人信息」 on one finished record. Renders nothing without `customers.manage`;
 * the caller decides visibility per record (`is…GuestInfoClearable`).
 */
export function ClearGuestInfoButton({
  kind,
  id,
  onCleared,
}: {
  kind: GuestInfoKind;
  id: string;
  onCleared: () => void | Promise<void>;
}) {
  const { api, canManageCustomers } = useDashboardStore();
  const { lang } = useLanguage();
  const t = getCustomerMessages(lang);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!canManageCustomers) return null;

  const clear = async () => {
    setBusy(true);
    const result = await customerApi(api('/guest-info/clear'), {
      method: 'POST',
      body: { kind, id },
    });
    setBusy(false);
    setOpen(false);
    if (result.ok) {
      showToast(t.clearOneDone, 'success');
    } else {
      showToast(
        result.error === 'guest_info_not_finished' ? t.clearOneNotFinished : t.actionFailed,
        'error',
      );
    }
    await onCleared();
  };

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="px-2.5 text-brand-text-muted hover:text-brand-text"
        onClick={() => setOpen(true)}
      >
        {t.clearOne}
      </Button>
      <ConfirmModal
        open={open}
        onClose={() => {
          if (!busy) setOpen(false);
        }}
        title={t.clearOne}
        message={t.clearOneConfirm}
        confirmLabel={t.confirmClear}
        cancelLabel={t.cancel}
        variant="danger"
        confirming={busy}
        onConfirm={clear}
      />
    </>
  );
}

/** 「清除 90 天前的客人信息」: counts first, then one confirmed run over the whole store. */
export function ClearExpiredGuestInfoButton({
  onCleared,
}: {
  onCleared: () => void | Promise<void>;
}) {
  const { api, canManageCustomers } = useDashboardStore();
  const { lang } = useLanguage();
  const t = getCustomerMessages(lang);
  const [counts, setCounts] = useState<ExpiredGuestInfoCounts | null>(null);
  const [busy, setBusy] = useState(false);
  if (!canManageCustomers) return null;

  const url = api('/guest-info/expired');
  const nothing = counts && counts.reservations + counts.takeaways + counts.customers === 0;

  const preview = async () => {
    setBusy(true);
    const result = await customerApi<ExpiredGuestInfoCounts>(url);
    setBusy(false);
    if (result.ok) setCounts(result.data);
    else showToast(t.actionFailed, 'error');
  };

  const execute = async () => {
    setBusy(true);
    const result = await customerApi<ExpiredGuestInfoCounts>(url, { method: 'POST' });
    setBusy(false);
    setCounts(null);
    if (!result.ok) {
      showToast(t.actionFailed, 'error');
      return;
    }
    showToast(fillTemplate(t.clearExpiredDone, result.data), 'success');
    await onCleared();
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        loading={busy && !counts}
        onClick={() => void preview()}
      >
        {t.clearExpired}
      </Button>
      <ConfirmModal
        open={counts !== null}
        onClose={() => {
          if (!busy) setCounts(null);
        }}
        title={t.clearExpired}
        message={
          counts && !nothing ? fillTemplate(t.clearExpiredPreview, counts) : t.clearExpiredNothing
        }
        confirmLabel={nothing ? t.close : t.confirmClear}
        cancelLabel={nothing ? undefined : t.cancel}
        variant={nothing ? 'default' : 'danger'}
        confirming={busy}
        onConfirm={nothing ? () => setCounts(null) : execute}
      />
    </>
  );
}
