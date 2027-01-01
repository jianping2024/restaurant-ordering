'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { customerApi } from '@/lib/customers/client-api';
import type { IdentifiedCustomer } from '@/lib/customers/member-rules';
import { customerErrorText, getCustomerMessages } from '@/lib/i18n/customer-messages';

/** One box for a scanner (types the card, then Enter), a typed member code, or a phone number. */
export function CustomerIdentifyBox() {
  const { api, href } = useDashboardStore();
  const { lang } = useLanguage();
  const t = getCustomerMessages(lang);
  const [input, setInput] = useState('');
  const [found, setFound] = useState<IdentifiedCustomer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    const result = await customerApi<IdentifiedCustomer>(api('/customers/identify'), {
      method: 'POST',
      body: { input },
    });
    setBusy(false);
    setInput('');
    setFound(result.ok ? result.data : null);
    setError(result.ok ? null : result.error);
  };

  const methodText = { card: t.identifyCard, code: t.identifyCode, phone: t.identifyPhone };

  return (
    <section
      className="space-y-3 rounded-xl border border-brand-border bg-brand-card p-4"
      data-testid="customer-identify"
    >
      <form className="flex max-w-xl items-end gap-2" onSubmit={(event) => void submit(event)}>
        <div className="min-w-0 flex-1">
          <Input
            label={t.identifyLabel}
            aria-label={t.identifyLabel}
            autoComplete="off"
            maxLength={64}
            placeholder={t.identifyPlaceholder}
            value={input}
            onChange={(event) => setInput(event.target.value)}
          />
        </div>
        <Button type="submit" variant="gold" loading={busy}>
          {t.identifyAction}
        </Button>
      </form>
      {error ? (
        <p role="alert" className="text-sm mesa-text-danger">
          {customerErrorText(t, error)}
        </p>
      ) : null}
      {found ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" data-testid="customer-identified">
          <span className="text-base font-semibold text-brand-text">{found.name}</span>
          <span className="text-brand-text-muted">
            {found.enrollment_status === 'member' ? t.typeMember : t.typeGuest}
          </span>
          {found.status === 'disabled' ? (
            <span className="font-semibold mesa-text-danger">{t.memberIsDisabled}</span>
          ) : (
            <span className="text-brand-text-muted">{methodText[found.method]}</span>
          )}
          <Link
            href={href(`/customers/${found.id}`)}
            className="font-medium text-brand-ink underline-offset-2 hover:underline"
          >
            {t.identifyOpen}
          </Link>
        </div>
      ) : null}
    </section>
  );
}
