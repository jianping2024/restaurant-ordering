'use client';

import { useState } from 'react';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { getMessages } from '@/lib/i18n/messages';
import type { DashboardNavRestaurant, DashboardShellMode } from '@/lib/dashboard-access';
import { useDashboardQueueBadges } from '@/components/dashboard/DashboardQueueBadgesProvider';
import { useReservationsNewCount } from '@/components/dashboard/reservations/reservations-context';
import { dashboardSignOutAndRedirect } from '@/lib/auth/sign-out-client';
import { DashboardLicenseRenewalHost } from '@/components/dashboard/DashboardLicenseRenewalHost';
import { PersonalSettingsMenu } from '@/components/staff/PersonalSettingsMenu';
import { StaffPersonalTopBar } from '@/components/staff/StaffPersonalTopBar';
import {
  buildDashboardTopNavItems,
  dashboardLogoHref,
} from '@/lib/dashboard-top-nav';
import { restaurantApiPath } from '@/lib/dashboard-store-routes';
import { StoreSwitcher } from '@/components/store-picker/StoreSwitcher';
import type { StoreSwitchData } from '@/lib/store-list-model';
import { dashboardShellRoleLabel } from '@/lib/top-bar-role-label';
import type { CapabilitiesPayload } from '@/lib/permissions/can';

type TopBarPanel = 'none' | 'nav' | 'settings';

type Props = {
  restaurant: DashboardNavRestaurant;
  shellMode: DashboardShellMode;
  roleLabel?: string;
  capabilities: CapabilitiesPayload;
  premiumLockedNavIds?: ReadonlySet<string>;
  storeSwitch?: StoreSwitchData | null;
};

export function DashboardTopBar({
  restaurant,
  shellMode,
  roleLabel,
  capabilities,
  premiumLockedNavIds,
  storeSwitch,
}: Props) {
  const { lang } = useLanguage();
  const navT = getMessages(lang).nav;
  const { checkoutPendingCount: pendingCount } = useDashboardQueueBadges();
  const reservationsNewCount = useReservationsNewCount();
  const navItems = buildDashboardTopNavItems({
    capabilities,
    restaurantSlug: restaurant.slug,
    premiumLockedNavIds,
    multiStoreOverview: storeSwitch != null,
  });
  const [openPanel, setOpenPanel] = useState<TopBarPanel>('none');

  const label = dashboardShellRoleLabel(lang, shellMode, roleLabel);
  const logoHref = dashboardLogoHref(restaurant.slug, capabilities);

  return (
    <DashboardLicenseRenewalHost
      restaurantId={restaurant.id}
      licenseValidUntil={restaurant.license_valid_until}
    >
      {({ trailingStart, licenseMenu }) => (
        <StaffPersonalTopBar
          logoHref={logoHref}
          restaurantName={restaurant.name}
          restaurantNameSlot={
            storeSwitch ? (
              <StoreSwitcher
                restaurantName={restaurant.name}
                currentRestaurantId={restaurant.id}
                stores={storeSwitch.stores}
                userId={storeSwitch.userId}
              />
            ) : undefined
          }
          navItems={navItems}
          navOpen={openPanel === 'nav'}
          onNavOpenChange={(open) => setOpenPanel(open ? 'nav' : 'none')}
          badgeCounts={{ checkout: pendingCount, reservations: reservationsNewCount }}
          prefetch
          onNavigate={() => setOpenPanel('none')}
          trailingStart={trailingStart}
          settingsMenu={
            <PersonalSettingsMenu
              roleLabel={label}
              logoutLabel={navT.logout}
              compact
              licenseMenu={licenseMenu}
              printAgentDevicesUrl={restaurantApiPath(restaurant.slug, '/print-agent/devices')}
              open={openPanel === 'settings'}
              onOpenChange={(open) => setOpenPanel(open ? 'settings' : 'none')}
              onSignOut={() => void dashboardSignOutAndRedirect()}
            />
          }
        />
      )}
    </DashboardLicenseRenewalHost>
  );
}
