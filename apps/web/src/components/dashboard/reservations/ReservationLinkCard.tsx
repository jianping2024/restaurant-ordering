'use client';

import { useState } from 'react';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { getReservationMessages } from '@/lib/i18n/reservation-messages';

type Props = {
  /** Public guest reservation URL (`{origin}/reserve?src=google` on-prem or `{origin}/{slug}/reserve?src=google`). */
  link: string;
};

/** Sole copyable public reservation link card shared by 「基本资料」 and 「订座设置」. */
export function ReservationLinkCard({ link }: Props) {
  const { lang } = useLanguage();
  const t = getReservationMessages(lang).settings;
  const [copied, setCopied] = useState(false);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard denied — the link stays selectable */
    }
  };

  return (
    <section className="rounded-2xl border border-brand-border bg-brand-card p-6">
      <h2 className="text-sm font-semibold text-brand-text">{t.link}</h2>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <input
          readOnly
          value={link}
          onFocus={(event) => event.currentTarget.select()}
          aria-label={t.link}
          className="min-w-0 flex-1 rounded-lg border border-brand-border bg-brand-bg px-3 py-2 font-mono text-sm text-brand-text"
        />
        <Button type="button" variant="outline" onClick={() => void copyLink()}>
          {copied ? t.copied : t.copy}
        </Button>
      </div>
      <p className="mt-2 text-[13px] leading-relaxed text-brand-text-muted">{t.linkHint}</p>
    </section>
  );
}
