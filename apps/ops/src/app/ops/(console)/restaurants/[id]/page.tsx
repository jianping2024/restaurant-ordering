import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  getFiscalSigningRestaurantStatus,
  loadRestaurantProFeatureGrantKeys,
  normalizeBuffetServiceMode,
  normalizeCountryCode,
  parseProFeatureProduct,
  parseSubscriptionBaseProduct,
  type BuffetServiceMode,
  type ProFeatureProduct,
  type RestaurantCountryCode,
} from '@mesa/shared';
import { loadCustomerProgramEnabled } from '@/lib/customer-program';
import { createAdminClient } from '@/lib/supabase/admin';
import { getPlatformAdmin } from '@/lib/platform-auth';
import { getTenantAppUrl } from '@/lib/tenant-app-url';
import { loadRestaurantInstallContexts } from '@/lib/ops-restaurant-install-context';
import {
  formatDeploymentModeLabel,
  formatOpsPrimaryLabel,
  isOpsRestaurantDeletable,
  resolveOpsLicenseHealth,
} from '@/lib/ops-license-status';
import { RestaurantCustomerProgramPanel } from './RestaurantCustomerProgramPanel';
import { RestaurantDeletePanel } from './RestaurantDeletePanel';
import { RestaurantDetailActions } from './RestaurantDetailActions';
import { RestaurantEditPanel } from './RestaurantEditPanel';
import { RestaurantFiscalPolicyPanel } from './RestaurantFiscalPolicyPanel';
import { RestaurantFiscalSigningPanel } from './RestaurantFiscalSigningPanel';
import { RestaurantProPanel } from './RestaurantProPanel';

type PageProps = { params: Promise<{ id: string }> };

export default async function RestaurantDetailPage({ params }: PageProps) {
  const { id } = await params;
  const platformAdmin = await getPlatformAdmin();
  const isAdmin = platformAdmin?.account.role === 'admin';

  const admin = createAdminClient();
  const { data: row } = await admin
    .from('restaurants')
    .select(
      'id, name, slug, plan, pro_valid_until, created_at, owner_id, owner_email, country_code, buffet_service_mode, address, phone, suspended_at, suspension_reason, deployment_mode, license_valid_until, license_checked_at, license_offline_grace_days',
    )
    .eq('id', id)
    .maybeSingle();

  if (!row) notFound();

  const owner = row.owner_id ? await admin.auth.admin.getUserById(row.owner_id) : null;
  const tenantUrl = getTenantAppUrl();
  const menuUrl = `${tenantUrl}/${row.slug}/menu`;
  const countryCode = (normalizeCountryCode(row.country_code ?? 'PT') ?? 'PT') as RestaurantCountryCode;
  const buffetServiceMode = normalizeBuffetServiceMode(row.buffet_service_mode) as BuffetServiceMode;

  const installById = await loadRestaurantInstallContexts(admin, [row.id]);
  const installCtx = installById.get(row.id)!;
  const health = resolveOpsLicenseHealth({
    deploymentMode: row.deployment_mode,
    suspendedAt: row.suspended_at,
    suspensionReason: row.suspension_reason,
    licenseValidUntil: row.license_valid_until,
    licenseCheckedAt: row.license_checked_at,
    lastCheckinAt: installCtx.lastCheckinAt,
    installPhase: installCtx.installPhase,
    offlineGraceDays: row.license_offline_grace_days,
  });
  const ownerEmail = row.owner_email || owner?.data?.user?.email || null;

  const [featureKeys, { data: productRows }, { data: baseRow }, fiscalSigning, customerProgramEnabled] = await Promise.all([
    loadRestaurantProFeatureGrantKeys(admin, row.id),
    admin
      .from('pro_feature_products')
      .select('feature_key, price_month_eur, price_year_eur, active')
      .order('feature_key'),
    admin
      .from('subscription_base_product')
      .select('price_month_eur, price_year_eur')
      .eq('id', 'default')
      .maybeSingle(),
    getFiscalSigningRestaurantStatus(admin, row.id),
    loadCustomerProgramEnabled(admin, row.id),
  ]);
  const products = (productRows ?? [])
    .map((p) => parseProFeatureProduct(p))
    .filter((p): p is ProFeatureProduct => p != null);
  const base =
    parseSubscriptionBaseProduct(baseRow) ?? { priceMonthEur: 0, priceYearEur: 0 };

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center gap-3 text-sm">
        <span
          className={
            health.primary.kind === 'suspended'
              ? 'text-ops-accent'
              : health.primary.kind === 'install'
                ? 'text-ops-info'
                : 'text-ops-success-text'
          }
        >
          {formatOpsPrimaryLabel(health.primary)}
        </span>
        <span className="text-ops-faint">·</span>
        <span className="text-ops-muted">
          {formatDeploymentModeLabel(row.deployment_mode)}
        </span>
        <span className="text-ops-faint">·</span>
        <span className="text-ops-subtle">
          创建于 {new Date(row.created_at).toLocaleString('zh-CN')}
        </span>
        <Link
          href={`/ops/licenses/${row.id}`}
          className="ml-auto text-ops-accent hover:underline"
        >
          授权管理 →
        </Link>
      </div>

      <RestaurantEditPanel
        restaurantId={row.id}
        readOnly={!isAdmin}
        isOnPrem={row.deployment_mode === 'on_prem'}
        initial={{
          name: row.name,
          slug: row.slug,
          ownerEmail,
          address: row.address,
          phone: row.phone,
          countryCode,
          buffetServiceMode,
        }}
      />

      <RestaurantProPanel
        restaurantId={row.id}
        readOnly={!isAdmin}
        initial={{
          plan: row.plan,
          proValidUntil: row.pro_valid_until,
          featureKeys,
          products,
          base,
        }}
      />

      <RestaurantCustomerProgramPanel
        restaurantId={row.id}
        readOnly={!isAdmin}
        isOnPrem={row.deployment_mode === 'on_prem'}
        initialEnabled={customerProgramEnabled}
      />

      <section className="mt-8 rounded-lg border border-ops-border bg-ops-surface p-5">
        <h2 className="text-lg font-medium">店主账号</h2>
        <p className="mt-1 text-sm text-ops-subtle">
          {row.owner_id
            ? '邮箱可在上方「基本信息」修改；重置密码写入审计日志'
            : '本地部署门店的店主账号在门店本机；邮箱可在上方「基本信息」修改'}
        </p>
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-ops-subtle">店主邮箱</dt>
            <dd>{ownerEmail || '—'}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-ops-subtle">菜单链接</dt>
            <dd>
              <a
                href={menuUrl}
                className="break-all text-ops-accent hover:underline"
                target="_blank"
                rel="noreferrer"
              >
                {menuUrl}
              </a>
            </dd>
          </div>
        </dl>
        {row.owner_id ? (
          <RestaurantDetailActions restaurantId={row.id} embedded />
        ) : (
          <p className="mt-6 rounded-lg border border-ops-border bg-ops-bg/60 px-3 py-2 text-sm text-ops-muted">
            本地部署门店没有云端店主账号，无法在中央后台直接重置密码。如需重置，请在「授权管理」签发新安装码重新认领/重绑。
          </p>
        )}
      </section>

      <RestaurantFiscalPolicyPanel
        restaurantId={row.id}
        readOnly={!isAdmin}
        signingStatus={fiscalSigning.status}
      />

      <RestaurantFiscalSigningPanel restaurantId={row.id} readOnly={!isAdmin} />

      <RestaurantDeletePanel
        restaurantId={row.id}
        slug={row.slug}
        deletable={isOpsRestaurantDeletable(health)}
        readOnly={!isAdmin}
      />
    </div>
  );
}
