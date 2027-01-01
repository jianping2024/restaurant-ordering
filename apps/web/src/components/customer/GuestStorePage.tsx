'use client';

import type { ReactNode } from 'react';
import { CustomerStorefrontBand } from '@/components/menu/CustomerStorefrontBand';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { AppearanceChromeGroup } from '@/components/ui/AppearanceChromeGroup';
import {
  buildCustomerStorefrontBandModel,
  type CustomerStorefrontRestaurantFields,
} from '@/lib/customer-storefront-model';

/** One card of a guest store page (booking, membership). */
export const GUEST_PAGE_SECTION_CLASS =
  'mx-3 mt-3.5 rounded-2xl border border-brand-border/70 bg-brand-card p-4 shadow-sm';

/** Frame of the guest pages outside the menu: storefront band, language / theme, then cards. */
export function GuestStorePage({
  restaurant,
  children,
}: {
  restaurant: CustomerStorefrontRestaurantFields;
  children: ReactNode;
}) {
  const { lang } = useLanguage();
  return (
    <main className="mx-auto min-h-dvh w-full max-w-[30rem] bg-brand-bg pb-4">
      <div className="relative">
        <CustomerStorefrontBand model={buildCustomerStorefrontBandModel(restaurant)} lang={lang} />
        <div className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[2]">
          <AppearanceChromeGroup />
        </div>
      </div>
      {children}
    </main>
  );
}
