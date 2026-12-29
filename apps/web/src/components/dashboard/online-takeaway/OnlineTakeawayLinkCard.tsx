'use client';

import { useState } from 'react';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { getOnlineTakeawayMessages } from '@/lib/i18n/online-takeaway-messages';

export function OnlineTakeawayLinkCard({ link }: { link: string }) {
  const { lang } = useLanguage();
  const t = getOnlineTakeawayMessages(lang).staff;
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div className="rounded-2xl border border-brand-border bg-brand-card p-5">
      <p className="text-sm font-semibold text-brand-ink">🛵 {t.linkLabel}</p>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <Input
            type="text"
            readOnly
            value={link}
            aria-label={t.linkLabel}
            onFocus={(e) => e.currentTarget.select()}
            className="text-xs"
          />
        </div>
        <Button type="button" variant="outline" onClick={() => void handleCopy()}>
          {copied ? t.copied : t.copyLink}
        </Button>
      </div>
    </div>
  );
}
