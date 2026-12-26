import { DashboardSettingsShell } from '@/components/dashboard/DashboardSettingsShell';
import { requireDashboardStore } from '@/lib/dashboard-access-cached';
import { toCapabilitiesPayload } from '@/lib/permissions/can';
import {
  computePremiumLockedOpsOnlyKeys,
  loadRestaurantProEntitledKeys,
} from '@/lib/premium/access';
import { getWebAppBuildInfo } from '@mesa/shared/web-app-build';

export const dynamic = 'force-dynamic';

export default async function SettingsLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: { slug: string };
}) {
  const { restaurant, loaded } = await requireDashboardStore(params.slug);
  const capabilities = toCapabilitiesPayload(loaded.capabilities);
  const entitledKeys = await loadRestaurantProEntitledKeys(restaurant.id);
  const lockedOpsOnlyKeys = computePremiumLockedOpsOnlyKeys(restaurant, entitledKeys);
  const { version: webAppVersion } = getWebAppBuildInfo();

  return (
    <DashboardSettingsShell
      capabilities={capabilities}
      lockedOpsOnlyKeys={lockedOpsOnlyKeys}
      webAppVersion={webAppVersion}
    >
      {children}
    </DashboardSettingsShell>
  );
}
