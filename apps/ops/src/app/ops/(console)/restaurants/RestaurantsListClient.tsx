'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import { NativeSelect } from '@mesa/ui';
import { OpsListPagination } from '@/components/OpsListPagination';
import { Button } from '@/components/ui/Button';
import { OPS_FIELD_INLINE_CLASS } from '@/components/ui/form-styles';
import {
  BUSINESS_STATUS_LABEL,
  formatDeploymentModeLabel,
  formatOpsPrimaryLabel,
  resolveInstallPhase,
  resolveOpsLicenseHealth,
  type InstallPhase,
} from '@/lib/ops-license-status';
import {
  OPS_LIST_DEFAULT_PAGE_SIZE,
  opsListHref,
  opsListPageCount,
  parseOpsListPage,
  parseOpsListPageSize,
  type OpsListPageSize,
} from '@/lib/ops-list-pagination';

type RestaurantRow = {
  id: string;
  name: string;
  slug: string;
  plan: string;
  ownerEmail: string | null;
  createdAt: string;
  suspendedAt: string | null;
  suspensionReason: string | null;
  deploymentMode: string;
  licenseValidUntil: string | null;
  licenseCheckedAt: string | null;
  lastCheckinAt: string | null;
  installPhase: InstallPhase;
  offlineGraceDays: number;
};

type Summary = { restaurantCount: number; suspendedCount: number };

function primaryClass(kind: string, observationOnly?: boolean): string {
  if (kind === 'suspended') {
    return observationOnly
      ? 'rounded bg-ops-accent-bg px-2 py-0.5 text-xs text-ops-accent-soft'
      : 'rounded bg-ops-accent-bg px-2 py-0.5 text-xs text-ops-accent';
  }
  if (kind === 'install') {
    return 'rounded bg-ops-info-bg px-2 py-0.5 text-xs text-ops-info';
  }
  return 'text-ops-subtle';
}

export default function RestaurantsListClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const page = parseOpsListPage(searchParams);
  const pageSize = parseOpsListPageSize(searchParams);
  const q = searchParams.get('q') || '';
  const plan = searchParams.get('plan') || '';
  const ownerEmail = searchParams.get('ownerEmail') || '';

  const [items, setItems] = useState<RestaurantRow[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<Summary>({ restaurantCount: 0, suspendedCount: 0 });
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState(q);
  const [planFilter, setPlanFilter] = useState(plan);
  const [ownerEmailFilter, setOwnerEmailFilter] = useState(ownerEmail);

  const load = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (q) params.set('q', q);
    if (plan) params.set('plan', plan);
    if (ownerEmail) params.set('ownerEmail', ownerEmail);
    const res = await fetch(`/api/ops/restaurants?${params}`, { credentials: 'include' });
    const json = (await res.json()) as {
      items?: RestaurantRow[];
      total?: number;
      pageSize?: number;
      summary?: Summary;
    };
    setItems(json.items || []);
    setTotal(json.total || 0);
    setSummary(json.summary || { restaurantCount: 0, suspendedCount: 0 });
    setLoading(false);
  }, [page, pageSize, q, plan, ownerEmail]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setQuery(q);
    setPlanFilter(plan);
    setOwnerEmailFilter(ownerEmail);
  }, [q, plan, ownerEmail]);

  const onSearch = (e: FormEvent) => {
    e.preventDefault();
    const params = new URLSearchParams();
    if (query.trim()) params.set('q', query.trim());
    if (planFilter) params.set('plan', planFilter);
    if (ownerEmailFilter.trim()) params.set('ownerEmail', ownerEmailFilter.trim());
    if (pageSize !== OPS_LIST_DEFAULT_PAGE_SIZE) params.set('pageSize', String(pageSize));
    const qs = params.toString();
    router.push(qs ? `/ops?${qs}` : '/ops');
  };

  const pageCount = opsListPageCount(total, pageSize);
  const listFilters = { q, plan, ownerEmail, pageSize: String(pageSize) };

  const hrefForPage = (p: number) => opsListHref('/ops', p, listFilters);
  const hrefForPageSize = (size: OpsListPageSize) =>
    opsListHref('/ops', 1, { ...listFilters, pageSize: String(size) });

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">餐厅</h1>
          <p className="mt-1 text-sm text-ops-subtle">创建与管理基本信息、重置店主密码</p>
        </div>
        <Link
          href="/ops/restaurants/new"
          className="rounded bg-amber-500 px-3 py-2 text-sm font-medium text-zinc-950 hover:bg-amber-400"
        >
          创建餐厅 + 店主
        </Link>
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <div className="rounded-lg border border-ops-border bg-ops-surface p-5">
          <p className="text-sm text-ops-subtle">入驻餐厅</p>
          <p className="mt-1 text-3xl font-semibold">{summary.restaurantCount}</p>
        </div>
        <div className="rounded-lg border border-ops-border bg-ops-surface p-5">
          <p className="text-sm text-ops-subtle">{BUSINESS_STATUS_LABEL.suspended}</p>
          <p className="mt-1 text-3xl font-semibold text-ops-accent">{summary.suspendedCount}</p>
        </div>
      </div>

      <form onSubmit={onSearch} className="mt-6 flex flex-wrap gap-2">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索名称或门店标识（slug）"
          className={`${OPS_FIELD_INLINE_CLASS} min-w-[200px] flex-1`}
        />
        <NativeSelect
          theme="zinc"
          variant="compact"
          value={planFilter}
          onChange={(e) => setPlanFilter(e.target.value)}
          aria-label="筛选套餐"
          className="h-[38px] min-w-[120px] px-3 pr-8"
        >
          <option value="">全部套餐</option>
          <option value="basic">基础版（basic）</option>
          <option value="pro">Pro 专业版</option>
        </NativeSelect>
        <input
          value={ownerEmailFilter}
          onChange={(e) => setOwnerEmailFilter(e.target.value)}
          placeholder="店主邮箱"
          type="email"
          className={`${OPS_FIELD_INLINE_CLASS} min-w-[180px]`}
        />
        <Button type="submit" variant="outline">
          筛选
        </Button>
      </form>

      {loading ? (
        <p className="mt-8 text-ops-subtle">加载中…</p>
      ) : (
        <div className="mt-6 overflow-x-auto rounded-lg border border-ops-border">
          <table className="w-full text-left text-sm">
            <thead className="bg-ops-surface text-ops-muted">
              <tr>
                <th className="px-3 py-2">名称</th>
                <th className="px-3 py-2">门店标识</th>
                <th className="px-3 py-2">店主邮箱</th>
                <th className="px-3 py-2">套餐</th>
                <th className="px-3 py-2">状态</th>
                <th className="px-3 py-2">创建时间</th>
              </tr>
            </thead>
            <tbody>
              {items.map((r) => {
                const installPhase =
                  r.installPhase ?? resolveInstallPhase({ claimed: false, pending: false });
                const health = resolveOpsLicenseHealth({
                  deploymentMode: r.deploymentMode,
                  suspendedAt: r.suspendedAt,
                  suspensionReason: r.suspensionReason,
                  licenseValidUntil: r.licenseValidUntil,
                  licenseCheckedAt: r.licenseCheckedAt,
                  lastCheckinAt: r.lastCheckinAt,
                  installPhase,
                  offlineGraceDays: r.offlineGraceDays,
                });
                return (
                  <tr key={r.id} className="border-t border-ops-border hover:bg-ops-surface/60">
                    <td className="px-3 py-2">
                      <span className="mr-1.5 rounded bg-ops-surface-muted px-1.5 py-0.5 text-xs text-ops-muted">
                        {formatDeploymentModeLabel(r.deploymentMode)}
                      </span>
                      <Link href={`/ops/restaurants/${r.id}`} className="text-ops-accent hover:underline">
                        {r.name}
                      </Link>
                    </td>
                    <td className="px-3 py-2 font-mono text-xs text-ops-muted">{r.slug}</td>
                    <td className="px-3 py-2">{r.ownerEmail || '—'}</td>
                    <td className="px-3 py-2">{r.plan}</td>
                    <td className="px-3 py-2">
                      {health.primary.kind === 'suspended' ? (
                        <Link
                          href={`/ops/licenses/${r.id}`}
                          className={primaryClass(health.primary.kind, health.primary.observationOnly)}
                        >
                          {formatOpsPrimaryLabel(health.primary)}
                        </Link>
                      ) : (
                        <span className={primaryClass(health.primary.kind)}>
                          {formatOpsPrimaryLabel(health.primary)}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-ops-muted">
                      {new Date(r.createdAt).toLocaleString('zh-CN')}
                    </td>
                  </tr>
                );
              })}
              {items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-ops-subtle">
                    暂无餐厅
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      )}

      <OpsListPagination
        page={page}
        pageCount={pageCount}
        pageSize={pageSize}
        hrefForPage={hrefForPage}
        hrefForPageSize={hrefForPageSize}
      />
    </div>
  );
}
