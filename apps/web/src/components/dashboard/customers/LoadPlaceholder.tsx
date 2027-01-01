'use client';

import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { getCustomerMessages } from '@/lib/i18n/customer-messages';

/** Shown until the first answer of a customer / coupon page: spinner, or error with retry. */
export function LoadPlaceholder({ failed, onRetry }: { failed: boolean; onRetry: () => Promise<void> }) {
  const { lang } = useLanguage();
  const t = getCustomerMessages(lang);
  if (!failed) return <Spinner className="h-6 w-6" />;
  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="mesa-text-danger">{t.loadFailed}</span>
      <Button type="button" variant="outline" size="sm" onClick={() => void onRetry()}>
        {t.retry}
      </Button>
    </div>
  );
}
