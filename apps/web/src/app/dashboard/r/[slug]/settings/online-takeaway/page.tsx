import { headers } from 'next/headers';
import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/permissions/require';
import { requireDashboardStore } from '@/lib/dashboard-access-cached';
import { premiumLoaderCheck } from '@/lib/premium/access';
import {
  buildOnlineTakeawayPublicLink,
  loadOnlineTakeawayStore,
  ONLINE_TAKEAWAY_PREMIUM_KEY,
} from '@/lib/online-takeaway/online-takeaway-server';
import { getPublicWebOrigin } from '@/lib/site-origin';
import { createAdminClient } from '@/lib/supabase/admin';
import { RESTAURANT_TIMEZONE_DEFAULT } from '@/lib/zoned-time';
import { OnlineTakeawaySettingsClient } from '@/components/dashboard/online-takeaway/OnlineTakeawaySettingsClient';

export default async function OnlineTakeawaySettingsPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const store = await requireDashboardStore(slug);
  const auth = await requirePermission('settings.online_takeaway.manage', store.restaurant.id);
  if (auth instanceof NextResponse) return null;

  const premiumBlock = await premiumLoaderCheck(store.restaurant, ONLINE_TAKEAWAY_PREMIUM_KEY);
  if (premiumBlock) {
    return (
      <div className="rounded-2xl border border-brand-border bg-brand-card p-6 text-sm text-brand-text-muted">
        Online Takeaway Pro add-on is not enabled for this store.
      </div>
    );
  }

  const admin = createAdminClient();
  const takeawayStore = await loadOnlineTakeawayStore(admin, store.restaurant.id);
  const publicLink = buildOnlineTakeawayPublicLink(
    getPublicWebOrigin(headers()),
    store.restaurant.slug,
  );

  return (
    <OnlineTakeawaySettingsClient
      slug={store.restaurant.slug}
      publicLink={publicLink}
      initialSettings={takeawayStore?.settings ?? null}
      hours={takeawayStore?.hours ?? { week: {} }}
      timeZone={takeawayStore?.timeZone ?? RESTAURANT_TIMEZONE_DEFAULT}
      initialNowIso={new Date().toISOString()}
    />
  );
}
