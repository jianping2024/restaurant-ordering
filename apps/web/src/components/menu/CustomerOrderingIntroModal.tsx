'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/Button';
import { CustomerOrderingIntroSplitPreview } from '@/components/menu/CustomerOrderingIntroSplitPreview';
import { CustomerWelcomeSurface } from '@/components/menu/CustomerWelcomeSurface';
import type { UILanguage } from '@/lib/i18n';
import {
  CUSTOMER_ORDERING_INTRO_SPLIT_STEP_INDEX,
  type CustomerOrderingIntroCopy,
} from '@/lib/i18n/customer-ordering-intro-messages';
import { useBodyScrollLock } from '@/lib/use-body-scroll-lock';
import type {
  GuestWelcomeBuffetCard,
  GuestWelcomeConfig,
  GuestWelcomeLang,
} from '@/lib/guest-welcome';
import { isGuestWelcomeLang } from '@/lib/guest-welcome';

const STEP_ICONS = ['🛒', '📄', '🧾', '🔔'] as const;

type Props = {
  open: boolean;
  lang: UILanguage;
  copy: CustomerOrderingIntroCopy;
  onDismiss: () => void;
  /** Classic guest intro shows split preview on step index 2; sushi round intro does not. */
  showSplitPreview?: boolean;
  /** When enabled, replaces the default 4-step intro modal with the custom restaurant welcome page. */
  welcomeConfig?: GuestWelcomeConfig | null;
  welcomeBuffetCards?: readonly GuestWelcomeBuffetCard[];
  restaurantName?: string;
  restaurantLogoUrl?: string | null;
  tableName?: string;
};

const overlayClassName =
  'fixed inset-0 z-[60] flex min-h-0 items-center justify-center overflow-y-auto px-4 pt-[max(0.5rem,env(safe-area-inset-top,0px))] pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]';

export function CustomerOrderingIntroModal({
  open,
  lang,
  copy,
  onDismiss,
  showSplitPreview = true,
  welcomeConfig,
  welcomeBuffetCards = [],
  restaurantName = '',
  restaurantLogoUrl = null,
  tableName = '',
}: Props) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useBodyScrollLock(open);

  if (!open) return null;

  // Render custom welcome screen inline (no portal/mounted gate) so SSR paints it on frame 0
  // before the ordering menu is ever revealed. Follows the app's unified dark/light theme & language.
  if (welcomeConfig?.enabled) {
    const resolvedWelcomeLang: GuestWelcomeLang = isGuestWelcomeLang(lang) ? lang : 'pt';
    return (
      <div
        className="fixed inset-0 z-[60] flex items-center justify-center bg-brand-bg sm:bg-black/80 sm:p-4 sm:backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        aria-label={restaurantName || copy.title}
      >
        <div className="h-full w-full overflow-hidden bg-brand-bg sm:h-[min(92vh,840px)] sm:max-w-[440px] sm:rounded-3xl sm:border sm:border-brand-border sm:shadow-2xl">
          <CustomerWelcomeSurface
            config={welcomeConfig}
            buffetCards={welcomeBuffetCards}
            restaurantName={restaurantName}
            restaurantLogoUrl={restaurantLogoUrl}
            tableName={tableName}
            lang={resolvedWelcomeLang}
            onStartOrdering={onDismiss}
          />
        </div>
      </div>
    );
  }

  if (!mounted) return null;

  return createPortal(
    <div className={overlayClassName} role="dialog" aria-modal="true" aria-labelledby="customer-ordering-intro-title">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" aria-hidden />
      <div className="relative z-10 mx-auto flex w-full max-w-sm max-h-full flex-col rounded-2xl border border-brand-border bg-brand-card shadow-2xl animate-in fade-in zoom-in-95 duration-200">
        <div className="modal-scroll min-h-0 flex-1 overflow-y-auto p-5 sm:p-6">
          <h2
            id="customer-ordering-intro-title"
            className="font-heading text-center text-xl text-brand-gold sm:text-2xl"
          >
            {copy.title}
          </h2>
          <p className="mt-1 text-center text-sm text-brand-text-muted">{copy.subtitle}</p>

          <ol className="mt-5 space-y-4">
            {copy.steps.map((step, index) => (
              <li key={step.title} className="flex gap-3">
                <span
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-gold/15 text-base"
                  aria-hidden
                >
                  {STEP_ICONS[index] ?? String(index + 1)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-brand-text">
                    {index + 1}. {step.title}
                  </p>
                  <p className="mt-0.5 text-[13px] leading-snug text-brand-text-muted">{step.body}</p>
                  {showSplitPreview && index === CUSTOMER_ORDERING_INTRO_SPLIT_STEP_INDEX ? (
                    <div className="mt-2">
                      <CustomerOrderingIntroSplitPreview lang={lang} />
                    </div>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>

          <Button type="button" variant="gold" size="lg" className="mt-6 w-full" onClick={onDismiss}>
            {copy.cta}
          </Button>
          <p className="mt-3 text-center text-[11px] text-brand-text-muted">{copy.footnote}</p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
