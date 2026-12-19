'use client';

import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { getMessages } from '@/lib/i18n/messages';
import { ProductTopBarBrand, ProductTopBarTrailing } from '@/components/ui/ProductTopBarChrome';
import { ProductTopBarMenu } from '@/components/ui/ProductTopBarMenu';
import type { DashboardNavBadgeCounts } from '@/lib/dashboard-feature-registry';
import type { ProductTopNavItem } from '@/lib/dashboard-top-nav';
import { staffTopBarChrome } from '@/lib/waiter-staff-sticky-chrome';

type Props = {
  logoHref: string;
  restaurantName: string;
  /** Replaces the plain store name in the brand (multi-store switcher). */
  restaurantNameSlot?: ReactNode;
  navItems: ProductTopNavItem[];
  settingsMenu: ReactNode;
  /** Optional chrome before the account menu (e.g. license expiry). */
  trailingStart?: ReactNode;
  navOpen?: boolean;
  onNavOpenChange?: (open: boolean) => void;
  badgeCounts?: Partial<DashboardNavBadgeCounts>;
  prefetch?: boolean;
  onNavigate?: () => void;
};

/** Sticky personal-app top bar — brand | nav (fills middle) | trailing (flush right). */
export function StaffPersonalTopBar({
  logoHref,
  restaurantName,
  restaurantNameSlot,
  navItems,
  settingsMenu,
  trailingStart,
  navOpen: controlledNavOpen,
  onNavOpenChange,
  badgeCounts,
  prefetch,
  onNavigate,
}: Props) {
  const pathname = usePathname();
  const { lang } = useLanguage();
  const navT = getMessages(lang).nav;
  const [uncontrolledNavOpen, setUncontrolledNavOpen] = useState(false);
  const navOpen = controlledNavOpen ?? uncontrolledNavOpen;
  const setNavOpen = onNavOpenChange ?? setUncontrolledNavOpen;

  return (
    <header className={staffTopBarChrome.headerClassName}>
      <div className={staffTopBarChrome.rowClassName}>
        <div className={staffTopBarChrome.brandClassName}>
          <ProductTopBarBrand
            href={logoHref}
            restaurantName={restaurantName}
            nameSlot={restaurantNameSlot}
          />
        </div>

        <div className={staffTopBarChrome.navClassName}>
          <ProductTopBarMenu
            items={navItems}
            pathname={pathname}
            navT={navT}
            badgeCounts={badgeCounts}
            prefetch={prefetch}
            open={navOpen}
            onOpenChange={setNavOpen}
            onNavigate={onNavigate}
          />
        </div>

        <div className={staffTopBarChrome.trailingClassName}>
          <ProductTopBarTrailing>
            {trailingStart}
            {settingsMenu}
          </ProductTopBarTrailing>
        </div>
      </div>
    </header>
  );
}
