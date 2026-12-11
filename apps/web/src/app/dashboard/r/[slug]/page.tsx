import type { AuthorizedRestaurantId } from '@/lib/permissions/authorized-restaurant-id';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import {
  DashboardOverviewPrimaryClient,
  DashboardOverviewSecondaryClient,
} from '@/components/dashboard/DashboardPageClient';
import {
  getDashboardOperationalContext,
  requireDashboardStore,
} from '@/lib/dashboard-access-cached';
import {
  loadDashboardOverviewPrimary,
  loadDashboardOverviewSecondary,
} from '@/lib/dashboard-overview';
import { can } from '@/lib/permissions/can';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

function PrimarySkeleton() {
  return (
    <div className="animate-pulse mb-6 space-y-6" aria-hidden>
      <div className="h-4 w-40 rounded bg-brand-border/60" />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-28 rounded-2xl border border-brand-border bg-brand-card" />
        ))}
      </div>
      <div className="h-20 rounded-2xl border border-brand-border bg-brand-card" />
    </div>
  );
}

function SecondarySkeleton() {
  return (
    <div className="animate-pulse space-y-6" aria-hidden>
      <div className="h-40 rounded-2xl border border-brand-border bg-brand-card" />
      <div className="h-64 rounded-2xl border border-brand-border bg-brand-card" />
    </div>
  );
}

async function OverviewPrimary({
  restaurantId,
  timeZone,
  nowIso,
  includePendingAbnormal,
}: {
  restaurantId: AuthorizedRestaurantId;
  timeZone: string;
  nowIso: string;
  includePendingAbnormal: boolean;
}) {
  const admin = createAdminClient();
  const primary = await loadDashboardOverviewPrimary(admin, restaurantId, timeZone, new Date(nowIso), {
    includePendingAbnormal,
  });
  return <DashboardOverviewPrimaryClient primary={primary} />;
}

async function OverviewSecondary({
  restaurantId,
  timeZone,
  nowIso,
}: {
  restaurantId: AuthorizedRestaurantId;
  timeZone: string;
  nowIso: string;
}) {
  const admin = createAdminClient();
  const secondary = await loadDashboardOverviewSecondary(
    admin,
    restaurantId,
    timeZone,
    new Date(nowIso),
  );
  return <DashboardOverviewSecondaryClient secondary={secondary} />;
}

// 数据概览：首屏 KPI/待办与次屏反馈/热销分路加载；鉴权与 layout 共用请求缓存
export default async function DashboardPage({ params }: { params: { slug: string } }) {
  const store = await requireDashboardStore(params.slug);
  const ctx = await getDashboardOperationalContext('dashboard.overview.view', store.restaurant.id);
  if ('error' in ctx) notFound();

  const includePendingAbnormal = can(store.loaded.capabilities, 'dashboard.abnormal_ops.view');

  const nowIso = new Date().toISOString();

  return (
    <div>
      <Suspense fallback={<PrimarySkeleton />}>
        <OverviewPrimary
          restaurantId={ctx.restaurantId}
          timeZone={ctx.timeZone}
          nowIso={nowIso}
          includePendingAbnormal={includePendingAbnormal}
        />
      </Suspense>
      <Suspense fallback={<SecondarySkeleton />}>
        <OverviewSecondary
          restaurantId={ctx.restaurantId}
          timeZone={ctx.timeZone}
          nowIso={nowIso}
        />
      </Suspense>
    </div>
  );
}
