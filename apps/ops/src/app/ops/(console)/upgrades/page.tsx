import { redirect } from 'next/navigation';
import { getPlatformAdmin } from '@/lib/platform-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { loadFleetUpgradesOverview } from '@/lib/fleet-upgrades';
import { OpsUpgradesDashboard } from '@/components/OpsUpgradesDashboard';

export const dynamic = 'force-dynamic';

export default async function OpsUpgradesPage() {
  const ctx = await getPlatformAdmin();
  if (!ctx) redirect('/ops/login');
  const admin = createAdminClient();
  const initialOverview = await loadFleetUpgradesOverview(admin);

  return <OpsUpgradesDashboard initialOverview={initialOverview} />;
}
