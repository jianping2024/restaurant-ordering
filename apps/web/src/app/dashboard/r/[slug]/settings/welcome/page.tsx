import { redirect } from 'next/navigation';
import { isRestaurantSuspended } from '@mesa/shared';
import { createAdminClient } from '@/lib/supabase/admin';
import { dashboardStoreHref } from '@/lib/dashboard-store-routes';
import { requireDashboardStore } from '@/lib/dashboard-access-cached';
import { requireRestaurantForSettingsPermission } from '@/lib/settings-page-data';
import type { PermissionKey } from '@/lib/permissions/registry';
import { parseRestaurantTimeZone } from '@/lib/zoned-time';
import { normalizeGuestWelcomeConfig } from '@/lib/guest-welcome';
import { loadGuestWelcomeBuffetCards } from '@/lib/guest-welcome-server';
import { GuestWelcomeSettingsManager } from '@/components/dashboard/GuestWelcomeSettingsManager';

export default async function SettingsWelcomePage({
  params,
}: {
  params: { slug: string };
}) {
  const store = await requireDashboardStore(params.slug);
  const permission: PermissionKey = 'settings.profile.manage';
  const restaurant = await requireRestaurantForSettingsPermission(
    permission,
    store.restaurant.id,
    { requireWritable: true },
  );
  if (isRestaurantSuspended(restaurant.suspended_at)) {
    redirect(dashboardStoreHref(params.slug));
  }

  const admin = createAdminClient();
  const { data: row } = await admin
    .from('restaurants')
    .select('name, logo_url, timezone, guest_welcome_config')
    .eq('id', restaurant.id)
    .maybeSingle();

  const initialConfig = normalizeGuestWelcomeConfig(row?.guest_welcome_config);
  const timeZone = parseRestaurantTimeZone(row?.timezone);

  // Load ALL active buffets (pass empty hidden list) so the editor can toggle any buffet on/off live.
  const allBuffetCards = await loadGuestWelcomeBuffetCards(admin, restaurant.id, timeZone, {
    hidden_buffet_ids: [],
  });

  return (
    <GuestWelcomeSettingsManager
      restaurantName={String(row?.name ?? restaurant.name ?? '')}
      restaurantLogoUrl={typeof row?.logo_url === 'string' ? row.logo_url : null}
      initialConfig={initialConfig}
      allBuffetCards={allBuffetCards}
    />
  );
}
