import type { ReactNode } from 'react';
import { OnlineTakeawayProvider } from '@/components/dashboard/online-takeaway/OnlineTakeawayProvider';
import { resolveDashboardStore } from '@/lib/dashboard-access-cached';
import { resolveDashboardQueueGates } from '@/lib/dashboard-queue-gates';
import { can } from '@/lib/permissions/can';
import {
  computePremiumLockedNavIds,
  loadRestaurantProEntitledKeys,
} from '@/lib/premium/access';

export default async function OnlineTakeawayLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: { slug: string };
}) {
  const access = await resolveDashboardStore(params.slug);
  if (access.mode === 'access_error') {
    return <>{children}</>;
  }

  const caps = access.loaded.capabilities;
  const entitledKeys = await loadRestaurantProEntitledKeys(access.restaurant.id);
  const premiumLockedNavIds = computePremiumLockedNavIds(access.restaurant, entitledKeys);
  const gates = resolveDashboardQueueGates(caps, premiumLockedNavIds);

  return (
    <OnlineTakeawayProvider
      key={access.restaurant.id}
      restaurantSlug={access.restaurant.slug}
      enabled={gates.onlineTakeawayEnabled}
      canManage={can(caps, 'dashboard.online_takeaway.manage')}
      canToggleOnline={can(caps, 'dashboard.online_takeaway.online.manage')}
    >
      {children}
    </OnlineTakeawayProvider>
  );
}
