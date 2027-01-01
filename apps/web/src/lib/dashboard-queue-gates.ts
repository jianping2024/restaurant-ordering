import { can, type Capabilities } from '@/lib/permissions/can';

export type DashboardQueueGates = {
  checkoutEnabled: boolean;
  reservationsEnabled: boolean;
  onlineTakeawayEnabled: boolean;
};

/**
 * Sole enablement gate for dashboard queue badges, banners, and route detail providers.
 * Shared by store layout, detail route layouts, and `GET .../staff/dashboard-badges`.
 */
export function resolveDashboardQueueGates(
  caps: Capabilities,
  premiumLockedNavIds: ReadonlySet<string>,
): DashboardQueueGates {
  return {
    checkoutEnabled: can(caps, 'dashboard.checkout.view'),
    reservationsEnabled:
      can(caps, 'dashboard.reservations.view') && !premiumLockedNavIds.has('reservations'),
    onlineTakeawayEnabled:
      can(caps, 'dashboard.online_takeaway.view') && !premiumLockedNavIds.has('onlineTakeaway'),
  };
}
