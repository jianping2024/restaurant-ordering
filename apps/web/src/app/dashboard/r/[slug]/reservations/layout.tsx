import type { ReactNode } from 'react';
import { ReservationsProvider } from '@/components/dashboard/reservations/ReservationsProvider';
import { resolveDashboardStore } from '@/lib/dashboard-access-cached';
import { resolveDashboardQueueGates } from '@/lib/dashboard-queue-gates';
import {
  computePremiumLockedNavIds,
  loadRestaurantProEntitledKeys,
} from '@/lib/premium/access';

export default async function ReservationsLayout({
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

  const entitledKeys = await loadRestaurantProEntitledKeys(access.restaurant.id);
  const premiumLockedNavIds = computePremiumLockedNavIds(access.restaurant, entitledKeys);
  const gates = resolveDashboardQueueGates(access.loaded.capabilities, premiumLockedNavIds);

  return (
    <ReservationsProvider
      key={access.restaurant.id}
      restaurantId={access.restaurant.id}
      restaurantSlug={access.restaurant.slug}
      enabled={gates.reservationsEnabled}
    >
      {children}
    </ReservationsProvider>
  );
}
