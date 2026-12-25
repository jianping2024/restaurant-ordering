'use client';

import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { getReservationMessages } from '@/lib/i18n/reservation-messages';
import {
  RESERVATION_LINK_CHANNELS,
  buildReservationSourceLink,
  type ReservationLinkSource,
} from '@/lib/reservations/reservation-rules';

type Props = {
  /** Public guest reservation base URL (`{origin}/reserve` on-prem or `{origin}/{slug}/reserve`). */
  link: string;
};

/** Sole copyable public reservation link card shared by 「基本资料」 and 「订座设置」. */
export function ReservationLinkCard({ link }: Props) {
  const { lang } = useLanguage();
  const t = getReservationMessages(lang).settings;
  const [expanded, setExpanded] = useState(false);
  const [copiedSource, setCopiedSource] = useState<ReservationLinkSource | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const copyLink = async (source: ReservationLinkSource, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedSource(source);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopiedSource(null), 2000);
    } catch {
      /* clipboard denied — the link stays selectable */
    }
  };

  const summary = RESERVATION_LINK_CHANNELS.map((channel) => channel.label).join(' · ');

  return (
    <section className="rounded-2xl border border-brand-border bg-brand-card">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((current) => !current)}
        className="flex w-full items-center justify-between gap-3 px-6 py-4 text-left transition-colors hover:bg-brand-bg/40 rounded-2xl"
      >
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-brand-text">{t.link}</h2>
          <p className="mt-0.5 truncate text-xs text-brand-text-muted">{summary}</p>
        </div>
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          fill="none"
          className={`h-4 w-4 shrink-0 text-brand-text-muted transition-transform ${expanded ? 'rotate-180' : ''}`}
        >
          <path
            d="M4 6l4 4 4-4"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {expanded ? (
        <div className="border-t border-brand-border px-6 pb-5 pt-4">
          <div className="space-y-2.5">
            {RESERVATION_LINK_CHANNELS.map(({ source, label }) => {
              const url = buildReservationSourceLink(link, source);
              const isCopied = copiedSource === source;
              return (
                <div key={source} className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-2">
                  <span className="text-xs font-medium text-brand-text-muted sm:w-20 sm:shrink-0">
                    {label}
                  </span>
                  <div className="flex min-w-0 flex-1 gap-2">
                    <input
                      readOnly
                      value={url}
                      onFocus={(event) => event.currentTarget.select()}
                      aria-label={`${t.link} (${label})`}
                      className="min-w-0 flex-1 rounded-lg border border-brand-border bg-brand-bg px-3 py-2 font-mono text-sm text-brand-text"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void copyLink(source, url)}
                      className="shrink-0 sm:w-20"
                    >
                      {isCopied ? t.copied : t.copy}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-[13px] leading-relaxed text-brand-text-muted">{t.linkHint}</p>
        </div>
      ) : null}
    </section>
  );
}
