'use client';

import { useState, type MouseEvent, type ReactNode } from 'react';
import { Modal } from '@/components/ui/Modal';
import { LANDING_PRIMARY_WHATSAPP } from '@/lib/landing/contact';
import { useLandingCopy } from '@/lib/landing/use-landing-copy';
import { isWeChatInAppBrowser } from '@/lib/landing/wechat-in-app';

type LandingWhatsAppLinkProps = {
  href: string;
  children: ReactNode;
  className?: string;
  /** Number shown / copied in the WeChat guide; defaults to primary sales line. */
  phoneDisplay?: string;
};

/**
 * Sole landing/sales WhatsApp control.
 * Normal browser → wa.me; WeChat in-app → guide (copy number + open in system browser).
 */
export function LandingWhatsAppLink({
  href,
  children,
  className = '',
  phoneDisplay = LANDING_PRIMARY_WHATSAPP.display,
}: LandingWhatsAppLinkProps) {
  const guide = useLandingCopy().contact;
  const [guideOpen, setGuideOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!isWeChatInAppBrowser()) return;
    event.preventDefault();
    setCopied(false);
    setGuideOpen(true);
  };

  const copyNumber = async () => {
    try {
      await navigator.clipboard.writeText(phoneDisplay);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={className}
        onClick={onClick}
      >
        {children}
      </a>
      <Modal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        title={guide.whatsappInWeChatTitle}
        size="sm"
        footer={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={copyNumber}
              className="inline-flex flex-1 items-center justify-center rounded-xl border border-brand-border px-4 py-2.5 text-[14px] font-medium text-brand-text transition-colors hover:border-brand-gold/40"
            >
              {copied ? guide.whatsappInWeChatCopied : guide.whatsappInWeChatCopy}
            </button>
            <button
              type="button"
              onClick={() => setGuideOpen(false)}
              className="inline-flex flex-1 items-center justify-center rounded-xl bg-brand-gold px-4 py-2.5 text-[14px] font-semibold text-brand-on-gold transition-colors hover:bg-brand-gold-light"
            >
              {guide.whatsappInWeChatClose}
            </button>
          </div>
        }
      >
        <p className="text-[15px] leading-relaxed text-brand-text-muted">{guide.whatsappInWeChatBody}</p>
        <p className="mt-4 text-center font-heading text-xl font-bold text-brand-text">{phoneDisplay}</p>
      </Modal>
    </>
  );
}
