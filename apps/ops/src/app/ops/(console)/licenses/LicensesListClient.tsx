'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { NativeSelect } from '@mesa/ui';
import { OpsListPagination } from '@/components/OpsListPagination';
import { Button } from '@/components/ui/Button';
import { OPS_FIELD_CLASS } from '@/components/ui/form-styles';
import {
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

type LicenseItem = {
  id: string;
  name: string;
  slug: string;
  deploymentMode: string;
  licenseValidUntil: string | null;
  suspendedAt: string | null;
  suspensionReason: string | null;
  ownerEmail: string | null;
  installPhase: InstallPhase;
  licenseCheckedAt: string | null;
  lastCheckinAt: string | null;
  offlineGraceDays: number;
};

function primaryClass(kind: string, observationOnly?: boolean): string {
  if (kind === 'suspended') {
    return observationOnly ? 'text-ops-accent-soft' : 'text-ops-accent';
  }
  if (kind === 'install') return 'text-ops-info';
  return 'text-ops-success-text';
}

function lastOnlineClass(tone: 'ok' | 'warn' | 'danger'): string {
  if (tone === 'danger') return 'text-ops-danger';
  if (tone === 'warn') return 'text-ops-accent';
  return 'text-ops-subtle';
}

export function LicensesListClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const page = parseOpsListPage(searchParams);
  const pageSize = parseOpsListPageSize(searchParams);
  const q = searchParams.get('q') || '';
  const mode = searchParams.get('mode') || '';

  const [items, setItems] = useState<LicenseItem[]>([]);
  const [total, setTotal] = useState(0);
  const [query, setQuery] = useState(q);
  const [modeFilter, setModeFilter] = useState(mode);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      if (q) params.set('q', q);
      if (mode) params.set('mode', mode);
      const res = await fetch(`/api/ops/licenses?${params}`, { credentials: 'include' });
      const json = (await res.json()) as {
        items?: LicenseItem[];
        total?: number;
        pageSize?: number;
        error?: string;
      };
      if (!res.ok) {
        setError(json.error || '加载失败');
        return;
      }
      setItems(json.items || []);
      setTotal(json.total || 0);
    } catch {
      setError('网络错误');
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, q, mode]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setQuery(q);
    setModeFilter(mode);
  }, [q, mode]);

  const applyFilters = () => {
    const params = new URLSearchParams();
    if (query.trim()) params.set('q', query.trim());
    if (modeFilter) params.set('mode', modeFilter);
    if (pageSize !== OPS_LIST_DEFAULT_PAGE_SIZE) params.set('pageSize', String(pageSize));
    router.push(`/ops/licenses?${params}`);
  };

  const pageCount = opsListPageCount(total, pageSize);
  const listFilters = { q, mode, pageSize: String(pageSize) };
  const hrefForPage = (p: number) => opsListHref('/ops/licenses', p, listFilters);
  const hrefForPageSize = (size: OpsListPageSize) =>
    opsListHref('/ops/licenses', 1, { ...listFilters, pageSize: String(size) });

  return (
    <div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm text-ops-muted">
          搜索
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className={`${OPS_FIELD_CLASS} block w-56`}
            placeholder="名称 / slug / 邮箱"
          />
        </label>
        <label className="text-sm text-ops-muted">
          <span className="mb-1 block">模式</span>
          <NativeSelect
            theme="zinc"
            variant="field"
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value)}
            wrapperClassName="w-32"
          >
            <option value="">全部</option>
            <option value="cloud">{formatDeploymentModeLabel('cloud')}</option>
            <option value="on_prem">{formatDeploymentModeLabel('on_prem')}</option>
          </NativeSelect>
        </label>
        <Button type="button" variant="outline" onClick={applyFilters}>
          筛选
        </Button>
        <Button type="button" variant="outline" onClick={() => void load()}>
          刷新
        </Button>
      </div>
      {error ? <p className="mt-4 text-sm text-ops-danger">{error}</p> : null}
      {loading ? <p className="mt-6 text-sm text-ops-subtle">加载中…</p> : null}
      <ul className="mt-6 divide-y divide-ops-border rounded-lg border border-ops-border">
        {items.map((item) => {
          const installPhase =
            item.installPhase ??
            resolveInstallPhase({ claimed: false, pending: false });
          const health = resolveOpsLicenseHealth({
            deploymentMode: item.deploymentMode,
            suspendedAt: item.suspendedAt,
            suspensionReason: item.suspensionReason,
            licenseValidUntil: item.licenseValidUntil,
            licenseCheckedAt: item.licenseCheckedAt,
            lastCheckinAt: item.lastCheckinAt,
            installPhase,
            offlineGraceDays: item.offlineGraceDays,
          });
          return (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div>
                <Link href={`/ops/licenses/${item.id}`} className="font-medium text-ops-accent hover:underline">
                  {item.name}
                </Link>
                <p className="mt-1 font-mono text-xs text-ops-subtle">
                  {item.slug} · {formatDeploymentModeLabel(item.deploymentMode)}
                  {item.ownerEmail ? ` · ${item.ownerEmail}` : ''}
                </p>
              </div>
              <div className="text-right text-sm text-ops-muted">
                <div>
                  截止：
                  {item.licenseValidUntil
                    ? new Date(item.licenseValidUntil).toLocaleString('zh-CN')
                    : '不限期'}
                </div>
                <div
                  className={primaryClass(
                    health.primary.kind,
                    health.primary.kind === 'suspended' ? health.primary.observationOnly : false,
                  )}
                >
                  {formatOpsPrimaryLabel(health.primary)}
                </div>
                {health.lastOnline ? (
                  <div className={`text-xs ${lastOnlineClass(health.lastOnline.tone)}`}>
                    {health.lastOnline.line}
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
        {!loading && items.length === 0 ? (
          <li className="px-4 py-8 text-center text-sm text-ops-subtle">暂无餐厅</li>
        ) : null}
      </ul>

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
