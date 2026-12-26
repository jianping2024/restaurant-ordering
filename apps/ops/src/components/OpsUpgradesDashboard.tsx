'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import type {
  FleetReleaseDto,
  FleetStoreRow,
  FleetUpgradesOverview,
} from '@/lib/fleet-upgrades';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { showToast } from '@/components/ui/Toast';

type FilterMode = 'all' | 'applying' | 'online' | 'offline' | 'attention';
type TabMode = 'stores' | 'releases' | 'rollouts';

function formatRelative(iso: string | null): string {
  if (!iso) return '从未上报';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '未知';
  const diffSec = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (diffSec < 60) return `${diffSec} 秒前`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 48) return `${diffHr} 小时前`;
  return `${Math.round(diffHr / 24)} 天前`;
}

function formatElapsed(sec: number | null): string {
  if (sec === null || sec === undefined) return '—';
  if (sec >= 60) return `${Math.floor(sec / 60)}m ${sec % 60}s`;
  return `${sec}s`;
}

function formatDisk(mb: number | null): string {
  if (mb === null || mb === undefined) return '—';
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return `${mb} MB`;
}

function TaskStatusCell({ store }: { store: FleetStoreRow }) {
  const active = store.activeTask;
  if (active?.staleApplying) {
    return (
      <span className="inline-flex items-center gap-1.5 text-rose-400">
        <span className="h-2 w-2 rounded-full bg-rose-500" />
        失联（最后：{active.phase || active.status}）
      </span>
    );
  }
  if (active?.status === 'applying') {
    return (
      <div className="min-w-[130px] space-y-1">
        <div className="flex items-center justify-between gap-2 text-sky-400">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span className="h-2 w-2 rounded-full bg-sky-400 animate-pulse" />
            {active.phase || '升级中'}
          </span>
          <span className="font-mono tabular-nums">{active.progressPct}%</span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
          <div
            className="h-full bg-sky-400 transition-all duration-300"
            style={{ width: `${active.progressPct}%` }}
          />
        </div>
      </div>
    );
  }
  if (active) {
    return (
      <span className="text-amber-300">
        ◐ {active.status === 'staged' ? '已预拉，等打烊' : active.status === 'downloading' ? '下载镜像中' : '排队中'}
        {active.forceApply ? <span className="ml-1 text-orange-300">（立即）</span> : null}
      </span>
    );
  }
  if (store.fiscalGateBlocked) {
    return <span className="text-rose-400">▲ 门禁拦截</span>;
  }
  if (store.latestTask?.status === 'failed') {
    return <span className="text-rose-400">✕ 上次失败</span>;
  }
  if (store.currentReleaseId && store.desiredReleaseId && store.currentReleaseId === store.desiredReleaseId) {
    return <span className="text-emerald-400">● 已是最新</span>;
  }
  if (store.installStatus !== 'claimed') {
    return <span className="text-zinc-500">○ 未认领店机</span>;
  }
  return <span className="text-zinc-400">{store.online ? '● 待命' : '○ 等待上线'}</span>;
}

export function OpsUpgradesDashboard({
  initialOverview,
}: {
  initialOverview: FleetUpgradesOverview;
}) {
  const [overview, setOverview] = useState<FleetUpgradesOverview>(initialOverview);
  const [refreshing, setRefreshing] = useState(false);
  const [realtimeLive, setRealtimeLive] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [tab, setTab] = useState<TabMode>('stores');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [query, setQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [targetReleaseId, setTargetReleaseId] = useState<string>(
    initialOverview.releases[0]?.releaseId ?? '',
  );
  const [detailStore, setDetailStore] = useState<FleetStoreRow | null>(null);
  const [pendingAction, setPendingAction] = useState<{
    store: FleetStoreRow;
    kind: 'upgrade' | 'rollback';
    target: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [releaseModalOpen, setReleaseModalOpen] = useState(false);
  const [rolloutModalOpen, setRolloutModalOpen] = useState(false);
  const [rolloutPilotIds, setRolloutPilotIds] = useState<Set<string>>(new Set());
  const [releaseForm, setReleaseForm] = useState({
    releaseId: '',
    webDigest: '',
    migrationsHead: '',
    rollbackCompatibleTo: '',
    printAgentMinVersion: '',
    notes: '',
  });

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch('/api/ops/upgrades', { credentials: 'include', cache: 'no-store' });
      if (!res.ok) {
        showToast('刷新失败', 'error');
        return;
      }
      const next = (await res.json()) as FleetUpgradesOverview;
      setOverview(next);
      if (!targetReleaseId && next.releases[0]?.releaseId) {
        setTargetReleaseId(next.releases[0].releaseId);
      }
    } catch {
      showToast('网络错误，刷新失败', 'error');
    } finally {
      setRefreshing(false);
    }
  }, [targetReleaseId]);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    if (!supabase) {
      setRealtimeLive(false);
      return;
    }
    const channel = supabase
      .channel('ops-fleet-upgrade-signals')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'fleet_upgrade_signals',
          filter: 'id=eq.1',
        },
        () => {
          if (cancelled) return;
          if (debounceRef.current) clearTimeout(debounceRef.current);
          debounceRef.current = setTimeout(() => {
            void refresh();
          }, 300);
        },
      )
      .subscribe((status) => {
        if (!cancelled) setRealtimeLive(status === 'SUBSCRIBED');
      });

    return () => {
      cancelled = true;
      if (debounceRef.current) clearTimeout(debounceRef.current);
      void supabase.removeChannel(channel);
    };
  }, [refresh]);

  const filteredStores = useMemo(() => {
    const q = query.trim().toLowerCase();
    return overview.stores.filter((s) => {
      if (filter === 'applying' && s.activeTask?.status !== 'applying') return false;
      if (filter === 'online' && !s.online) return false;
      if (filter === 'offline' && s.online) return false;
      if (
        filter === 'attention' &&
        !s.fiscalGateBlocked &&
        !s.activeTask &&
        s.latestTask?.status !== 'failed'
      ) {
        return false;
      }
      if (
        q &&
        !s.name.toLowerCase().includes(q) &&
        !s.slug.toLowerCase().includes(q) &&
        !(s.hostLabel || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [overview.stores, filter, query]);

  const dispatchAction = async (
    store: FleetStoreRow,
    kind: 'upgrade' | 'rollback',
    target: string,
    forceApply = false,
  ) => {
    setSubmitting(true);
    try {
      const res = await fetch('/api/ops/upgrades/actions', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          restaurantId: store.restaurantId,
          kind,
          targetReleaseId: target,
          requestId: crypto.randomUUID(),
          expectedDesiredReleaseId: store.desiredReleaseId,
          forceApply,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { detail?: string; error?: string };
      if (!res.ok) {
        showToast(data.detail || data.error || '操作失败', 'error');
        return;
      }
      showToast(
        kind === 'rollback'
          ? `已下发回滚：${store.name} → ${target}`
          : forceApply
            ? `已下发立即升级（不等打烊）：${store.name} → ${target}`
            : `已下发升级：${store.name} → ${target}`,
        'success',
      );
      setPendingAction(null);
      await refresh();
    } catch {
      showToast('网络错误，操作未确认', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const promoteForceApply = async (store: FleetStoreRow) => {
    if (!store.activeTask) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/ops/upgrades/actions', {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId: store.activeTask.id, forceApply: true }),
      });
      const data = (await res.json().catch(() => ({}))) as { detail?: string; error?: string };
      if (!res.ok) {
        showToast(data.detail || data.error || '切换失败', 'error');
        return;
      }
      showToast(`已切换为立即升级（不等打烊）：${store.name}`, 'success');
      await refresh();
    } catch {
      showToast('网络错误，操作未确认', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const batchUpgrade = async () => {
    if (!targetReleaseId) {
      showToast('请先在「签名版本库」登记至少一个版本', 'error');
      return;
    }
    const targets = overview.stores.filter(
      (s) =>
        selectedIds.has(s.restaurantId) &&
        s.installStatus === 'claimed' &&
        !s.activeTask &&
        !s.fiscalGateBlocked,
    );
    if (targets.length === 0) {
      showToast('没有可下发的门店（请勾选已认领、无活跃任务且未拦截的店）', 'error');
      return;
    }
    setSubmitting(true);
    let okCount = 0;
    for (const s of targets) {
      const res = await fetch('/api/ops/upgrades/actions', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          restaurantId: s.restaurantId,
          kind: 'upgrade',
          targetReleaseId,
          requestId: crypto.randomUUID(),
          expectedDesiredReleaseId: s.desiredReleaseId,
        }),
      });
      if (res.ok) okCount += 1;
    }
    setSubmitting(false);
    setSelectedIds(new Set());
    showToast(`已下发 ${okCount}/${targets.length} 家门店 → ${targetReleaseId}`, 'success');
    await refresh();
  };

  const submitRelease = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!releaseForm.releaseId.trim()) {
      showToast('请填写版本号', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/ops/upgrades/releases', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          releaseId: releaseForm.releaseId,
          webDigest: releaseForm.webDigest || null,
          migrationsHead: releaseForm.migrationsHead || null,
          rollbackCompatibleTo: releaseForm.rollbackCompatibleTo || null,
          printAgentMinVersion: releaseForm.printAgentMinVersion || null,
          notes: releaseForm.notes || null,
          signed: true,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { detail?: string; error?: string };
      if (!res.ok) {
        showToast(data.detail || data.error || '登记失败', 'error');
        return;
      }
      showToast(`已登记版本：${releaseForm.releaseId}`, 'success');
      setTargetReleaseId(releaseForm.releaseId.trim());
      setReleaseForm({
        releaseId: '',
        webDigest: '',
        migrationsHead: '',
        rollbackCompatibleTo: '',
        printAgentMinVersion: '',
        notes: '',
      });
      setReleaseModalOpen(false);
      await refresh();
    } finally {
      setSubmitting(false);
    }
  };

  const createRollout = async () => {
    if (!targetReleaseId) {
      showToast('请先登记至少一个签名版本', 'error');
      return;
    }
    const pilotRestaurantIds = Array.from(rolloutPilotIds);
    if (pilotRestaurantIds.length === 0) {
      showToast('请至少选择 1 家 Ring 0 样板店', 'error');
      return;
    }
    const restRestaurantIds = overview.stores
      .filter((s) => s.installStatus === 'claimed' && !rolloutPilotIds.has(s.restaurantId))
      .map((s) => s.restaurantId);
    setSubmitting(true);
    try {
      const res = await fetch('/api/ops/upgrades/rollouts', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetReleaseId, pilotRestaurantIds, restRestaurantIds }),
      });
      const data = (await res.json().catch(() => ({}))) as { detail?: string; error?: string };
      if (!res.ok) {
        showToast(data.detail || data.error || '创建发布失败', 'error');
        return;
      }
      showToast(`已启动分批发布 → ${targetReleaseId}`, 'success');
      setRolloutModalOpen(false);
      setRolloutPilotIds(new Set());
      setTab('rollouts');
      await refresh();
    } finally {
      setSubmitting(false);
    }
  };

  const patchRollout = async (rolloutId: string, action: 'pause' | 'resume' | 'abort') => {
    setSubmitting(true);
    try {
      const res = await fetch('/api/ops/upgrades/rollouts', {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rolloutId, action }),
      });
      if (!res.ok) {
        showToast('操作失败', 'error');
        return;
      }
      showToast(action === 'pause' ? '已暂停发布' : action === 'resume' ? '已继续发布' : '已中止发布', 'success');
      await refresh();
    } finally {
      setSubmitting(false);
    }
  };

  const toggleOne = (id: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const toggleAll = (checked: boolean) => {
    if (!checked) {
      setSelectedIds(new Set());
      return;
    }
    setSelectedIds(
      new Set(
        filteredStores
          .filter((s) => s.installStatus === 'claimed' && !s.activeTask)
          .map((s) => s.restaurantId),
      ),
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-white">店机升级平台</h1>
          <p className="mt-1 text-sm text-zinc-400">
            独立心跳 ≥{overview.offlineThresholdMinutes} 分钟无上报判离线。平台仅设置期望版本，无远程命令通道。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {realtimeLive ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              实时
            </span>
          ) : null}
          <Button type="button" variant="outline" size="xs" onClick={() => void refresh()} disabled={refreshing}>
            {refreshing ? '刷新中…' : '刷新'}
          </Button>
          <select
            value={targetReleaseId}
            onChange={(e) => setTargetReleaseId(e.target.value)}
            className="rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-amber-400 focus:outline-none"
          >
            {overview.releases.length === 0 ? (
              <option value="">暂无已登记版本</option>
            ) : (
              overview.releases.map((r: FleetReleaseDto) => (
                <option key={r.releaseId} value={r.releaseId}>
                  目标版：{r.releaseId}
                </option>
              ))
            )}
          </select>
          <Button
            type="button"
            size="xs"
            onClick={() => void batchUpgrade()}
            disabled={submitting || selectedIds.size === 0 || !targetReleaseId}
          >
            一键升级选中 ({selectedIds.size})
          </Button>
        </div>
      </div>

      {/* 4 KPI cards */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>在线店机</span>
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tabular-nums text-emerald-400">
              {overview.summary.online}
            </span>
            <span className="text-xs text-zinc-500">/ {overview.summary.total} 家</span>
          </div>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>离线店机</span>
            <span className="h-2.5 w-2.5 rounded-full bg-zinc-500" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-zinc-200">
            {overview.summary.offline}
          </div>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>升级中 / 待切换</span>
            <span className="h-2.5 w-2.5 rounded-full bg-sky-400 animate-pulse" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tabular-nums text-sky-400">
              {overview.summary.applying + overview.summary.staged}
            </span>
            <span className="text-xs text-zinc-500">
              {overview.summary.applying} 进行中
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>门禁拦截 / 失败</span>
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-rose-400">
            {overview.summary.blockedOrFailed}
          </div>
        </div>
      </section>

      {/* Tabs */}
      <div className="flex items-center justify-between gap-3 border-b border-zinc-800">
        <div className="flex items-center gap-6 text-sm overflow-x-auto whitespace-nowrap">
          <button
            type="button"
            onClick={() => setTab('stores')}
            className={`border-b-2 pb-2.5 ${
              tab === 'stores'
                ? 'border-amber-400 font-medium text-white'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            店机控制 ({overview.stores.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('releases')}
            className={`border-b-2 pb-2.5 ${
              tab === 'releases'
                ? 'border-amber-400 font-medium text-white'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            签名版本库 ({overview.releases.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('rollouts')}
            className={`border-b-2 pb-2.5 ${
              tab === 'rollouts'
                ? 'border-amber-400 font-medium text-white'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            分批发布 ({overview.rollouts.length})
          </button>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button type="button" variant="outline" size="xs" onClick={() => setRolloutModalOpen(true)}>
            创建分批发布
          </Button>
          <Button type="button" variant="outline" size="xs" onClick={() => setReleaseModalOpen(true)}>
            + 登记版本
          </Button>
        </div>
      </div>

      {/* Tab 1: Stores */}
      {tab === 'stores' ? (
        <section className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {(
                [
                  ['all', '全部'],
                  ['applying', '升级中'],
                  ['online', '在线'],
                  ['offline', '离线'],
                  ['attention', '待处理/拦截'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`rounded-full border px-3 py-1 ${
                    filter === key
                      ? 'border-amber-400 bg-amber-400/15 font-medium text-amber-300'
                      : 'border-zinc-700 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索店名 / slug / 主机…"
              className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none sm:w-56"
            />
          </div>

          <div className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900">
            {/* Desktop table (lg+) — prevents clipped actions at 768–1023px */}
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full min-w-[880px] text-left text-xs">
                <thead className="border-b border-zinc-800 text-zinc-400">
                  <tr>
                    <th className="w-10 px-4 py-3">
                      <input
                        type="checkbox"
                        onChange={(e) => toggleAll(e.target.checked)}
                        aria-label="全选"
                        className="accent-amber-400"
                      />
                    </th>
                    <th className="px-3 py-3 font-medium">门店 / 主机</th>
                    <th className="px-3 py-3 font-medium">在线状态</th>
                    <th className="px-3 py-3 font-medium">当前 / 期望版本</th>
                    <th className="px-3 py-3 font-medium">状态</th>
                    <th className="px-3 py-3 font-medium">耗时</th>
                    <th className="px-3 py-3 font-medium">剩余磁盘 / 发票程序</th>
                    <th className="px-4 py-3 text-right font-medium">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/80">
                  {filteredStores.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-zinc-500">
                        没有匹配的本地店机
                      </td>
                    </tr>
                  ) : (
                    filteredStores.map((s) => {
                      const locked = Boolean(s.activeTask);
                      const canUpgrade =
                        s.installStatus === 'claimed' &&
                        !locked &&
                        !s.fiscalGateBlocked &&
                        Boolean(targetReleaseId);
                      const canRollback =
                        s.installStatus === 'claimed' &&
                        !locked &&
                        s.rollbackCompatible &&
                        Boolean(s.rollbackTargetReleaseId);
                      return (
                        <tr key={s.restaurantId} className="hover:bg-zinc-800/40">
                          <td className="px-4 py-3.5">
                            <input
                              type="checkbox"
                              disabled={s.installStatus !== 'claimed' || locked}
                              checked={selectedIds.has(s.restaurantId)}
                              onChange={(e) => toggleOne(s.restaurantId, e.target.checked)}
                              className="accent-amber-400"
                            />
                          </td>
                          <td className="px-3 py-3.5">
                            <div className="font-medium text-white">{s.name}</div>
                            <div className="font-mono text-zinc-500">{s.hostLabel || s.slug}</div>
                          </td>
                          <td className="px-3 py-3.5">
                            <div
                              className={`flex items-center gap-1.5 font-medium ${
                                s.online ? 'text-emerald-400' : 'text-zinc-500'
                              }`}
                            >
                              <span
                                className={`h-2 w-2 rounded-full ${
                                  s.online ? 'bg-emerald-400' : 'bg-zinc-500'
                                }`}
                              />
                              {s.online ? '在线' : '离线'}
                            </div>
                            <div className="mt-0.5 text-zinc-500">{formatRelative(s.lastSeenAt)}</div>
                          </td>
                          <td className="px-3 py-3.5 font-mono">
                            <div className="text-zinc-100">{s.currentReleaseId || '未上报'}</div>
                            {s.desiredReleaseId && s.desiredReleaseId !== s.currentReleaseId ? (
                              <div className="text-amber-300">→ {s.desiredReleaseId}</div>
                            ) : null}
                          </td>
                          <td className="px-3 py-3.5">
                            <TaskStatusCell store={s} />
                          </td>
                          <td className="px-3 py-3.5 font-mono tabular-nums text-zinc-400">
                            {formatElapsed(s.activeTask?.elapsedSeconds ?? s.lastUpgradeElapsedSeconds)}
                          </td>
                          <td className="px-3 py-3.5">
                            <div className="text-zinc-200">{formatDisk(s.diskFreeMb)}</div>
                            <div className={s.fiscalGateBlocked ? 'text-rose-400' : 'text-zinc-500'}>
                              {s.fiscalAgentMinVersion || '—'}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {s.activeTask &&
                              ['queued', 'downloading', 'staged'].includes(s.activeTask.status) &&
                              !s.activeTask.forceApply ? (
                                <Button
                                  type="button"
                                  size="xs"
                                  disabled={submitting}
                                  onClick={() => void promoteForceApply(s)}
                                >
                                  立即升级
                                </Button>
                              ) : (
                                <Button
                                  type="button"
                                  size="xs"
                                  disabled={!canUpgrade}
                                  onClick={() =>
                                    setPendingAction({
                                      store: s,
                                      kind: 'upgrade',
                                      target: targetReleaseId,
                                    })
                                  }
                                >
                                  {locked ? '执行中' : s.fiscalGateBlocked ? '拦截' : '升级'}
                                </Button>
                              )}
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                disabled={!canRollback}
                                onClick={() => {
                                  if (s.rollbackTargetReleaseId) {
                                    setPendingAction({
                                      store: s,
                                      kind: 'rollback',
                                      target: s.rollbackTargetReleaseId,
                                    });
                                  }
                                }}
                              >
                                回滚
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                onClick={() => setDetailStore(s)}
                              >
                                详情
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Stacked cards (<lg) for phone and narrow tablet widths */}
            <div className="divide-y divide-zinc-800/80 lg:hidden">
              {filteredStores.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-zinc-500">没有匹配的本地店机</div>
              ) : (
                filteredStores.map((s) => {
                  const locked = Boolean(s.activeTask);
                  const canUpgrade =
                    s.installStatus === 'claimed' &&
                    !locked &&
                    !s.fiscalGateBlocked &&
                    Boolean(targetReleaseId);
                  const canRollback =
                    s.installStatus === 'claimed' &&
                    !locked &&
                    s.rollbackCompatible &&
                    Boolean(s.rollbackTargetReleaseId);
                  return (
                    <div key={s.restaurantId} className="space-y-3 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-start gap-2.5">
                          <input
                            type="checkbox"
                            disabled={s.installStatus !== 'claimed' || locked}
                            checked={selectedIds.has(s.restaurantId)}
                            onChange={(e) => toggleOne(s.restaurantId, e.target.checked)}
                            className="mt-1 accent-amber-400"
                          />
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold text-white">{s.name}</div>
                            <div className="truncate font-mono text-xs text-zinc-500">
                              {s.hostLabel || s.slug}
                            </div>
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div
                            className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                              s.online ? 'text-emerald-400' : 'text-zinc-500'
                            }`}
                          >
                            <span
                              className={`h-2 w-2 rounded-full ${
                                s.online ? 'bg-emerald-400' : 'bg-zinc-500'
                              }`}
                            />
                            {s.online ? '在线' : '离线'}
                          </div>
                          <div className="text-xs text-zinc-500">{formatRelative(s.lastSeenAt)}</div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 rounded-lg border border-zinc-800 bg-zinc-950/70 p-2.5 text-xs">
                        <div>
                          <div className="text-zinc-500">版本</div>
                          <div className="mt-0.5 font-mono text-zinc-100">
                            {s.currentReleaseId || '未上报'}
                            {s.desiredReleaseId && s.desiredReleaseId !== s.currentReleaseId ? (
                              <span className="text-amber-300"> → {s.desiredReleaseId}</span>
                            ) : null}
                          </div>
                        </div>
                        <div>
                          <div className="text-zinc-500">耗时 / 磁盘</div>
                          <div className="mt-0.5 font-mono text-zinc-200">
                            {formatElapsed(s.activeTask?.elapsedSeconds ?? s.lastUpgradeElapsedSeconds)} ·{' '}
                            {formatDisk(s.diskFreeMb)}
                          </div>
                        </div>
                        <div className="col-span-2 border-t border-zinc-800/80 pt-1.5">
                          <TaskStatusCell store={s} />
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        {s.activeTask &&
                        ['queued', 'downloading', 'staged'].includes(s.activeTask.status) &&
                        !s.activeTask.forceApply ? (
                          <Button
                            type="button"
                            className="min-h-[40px] w-full"
                            size="xs"
                            disabled={submitting}
                            onClick={() => void promoteForceApply(s)}
                          >
                            立即升级
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            className="min-h-[40px] w-full"
                            size="xs"
                            disabled={!canUpgrade}
                            onClick={() =>
                              setPendingAction({
                                store: s,
                                kind: 'upgrade',
                                target: targetReleaseId,
                              })
                            }
                          >
                            {locked ? '执行中' : s.fiscalGateBlocked ? '拦截' : '升级'}
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-[40px] w-full"
                          size="xs"
                          disabled={!canRollback}
                          onClick={() => {
                            if (s.rollbackTargetReleaseId) {
                              setPendingAction({
                                store: s,
                                kind: 'rollback',
                                target: s.rollbackTargetReleaseId,
                              });
                            }
                          }}
                        >
                          回滚
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-[40px] w-full"
                          size="xs"
                          onClick={() => setDetailStore(s)}
                        >
                          详情
                        </Button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </section>
      ) : tab === 'releases' ? (
        <section className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="border-b border-zinc-800 text-zinc-400">
                <tr>
                  <th className="px-4 py-3 font-medium">版本号</th>
                  <th className="px-4 py-3 font-medium">签名</th>
                  <th className="px-4 py-3 font-medium">数据库进度</th>
                  <th className="px-4 py-3 font-medium">可秒回滚至</th>
                  <th className="px-4 py-3 font-medium">Fiscal Agent 最低版</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/80">
                {overview.releases.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-zinc-500">
                      暂未登记任何签名版本，点击右上角「+ 登记版本」添加
                    </td>
                  </tr>
                ) : (
                  overview.releases.map((r) => (
                    <tr key={r.releaseId}>
                      <td className="px-4 py-3.5">
                        <div className="font-semibold text-white">{r.releaseId}</div>
                        <div className="font-mono text-zinc-500">{r.webDigest || '—'}</div>
                      </td>
                      <td className="px-4 py-3.5">
                        <span className={r.signed ? 'text-emerald-300' : 'text-rose-400'}>
                          {r.signed ? '✓ 已签名' : '✕ 未签名'}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-zinc-300">{r.migrationsHead || '—'}</td>
                      <td className="px-4 py-3.5 font-mono text-zinc-300">
                        {r.rollbackCompatibleTo || '不兼容'}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-zinc-300">
                        {r.printAgentMinVersion || '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className="space-y-4">
          {overview.rollouts.length === 0 ? (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-10 text-center text-xs text-zinc-500">
              暂无分批发布记录，点击右上角「创建分批发布」发起 Ring 0 → Ring 1 灰度放量。
            </div>
          ) : (
            overview.rollouts.map((ro) => (
              <div key={ro.id} className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-900 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-white">
                      分批发布：<span className="font-mono text-amber-300">{ro.targetReleaseId}</span>
                    </div>
                    <div className="mt-0.5 text-xs text-zinc-500">
                      当前环：Ring {ro.currentRing} · {formatRelative(ro.createdAt)}创建
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-xs ${
                        ro.status === 'completed'
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                          : ro.status === 'paused'
                            ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                            : ro.status === 'aborted'
                              ? 'border-zinc-700 bg-zinc-800 text-zinc-400'
                              : 'border-sky-500/30 bg-sky-500/10 text-sky-300'
                      }`}
                    >
                      {ro.status === 'completed'
                        ? '已完成'
                        : ro.status === 'paused'
                          ? '已暂停'
                          : ro.status === 'aborted'
                            ? '已中止'
                            : '进行中'}
                    </span>
                    {ro.status === 'active' ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        disabled={submitting}
                        onClick={() => void patchRollout(ro.id, 'pause')}
                      >
                        暂停
                      </Button>
                    ) : ro.status === 'paused' ? (
                      <Button
                        type="button"
                        size="xs"
                        disabled={submitting}
                        onClick={() => void patchRollout(ro.id, 'resume')}
                      >
                        继续
                      </Button>
                    ) : null}
                    {ro.status === 'active' || ro.status === 'paused' ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        disabled={submitting}
                        onClick={() => void patchRollout(ro.id, 'abort')}
                      >
                        中止
                      </Button>
                    ) : null}
                  </div>
                </div>
                {ro.pauseReason ? (
                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                    {ro.pauseReason}
                  </div>
                ) : null}
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {ro.rings.map((ring) => {
                    const pct = ring.total > 0 ? Math.round((ring.committed / ring.total) * 100) : 0;
                    return (
                      <div key={ring.ring} className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-white">{ring.label}</span>
                          <span className="font-mono text-zinc-400">
                            {ring.committed}/{ring.total} 成功
                            {ring.failed > 0 ? ` · ${ring.failed} 异常` : ''}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                          <div
                            className={`h-full transition-all ${ring.failed > 0 ? 'bg-rose-400' : 'bg-emerald-400'}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </section>
      )}

      {/* Create Rollout Modal */}
      <Modal
        open={rolloutModalOpen}
        onClose={() => setRolloutModalOpen(false)}
        title="创建分批发布（Ring 0 → Ring 1）"
        size="md"
      >
        <div className="space-y-4 text-xs">
          <div className="text-zinc-400">
            目标版本：<code className="font-mono text-amber-300">{targetReleaseId || '请先登记版本'}</code>
          </div>
          <div className="space-y-2">
            <div className="font-medium text-zinc-200">选择 Ring 0 样板店（其余已认领店自动归入 Ring 1）：</div>
            <div className="max-h-56 space-y-1.5 overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-950 p-3">
              {overview.stores.filter((s) => s.installStatus === 'claimed').length === 0 ? (
                <div className="text-zinc-500">暂无已认领的本地店机</div>
              ) : (
                overview.stores
                  .filter((s) => s.installStatus === 'claimed')
                  .map((s) => (
                    <label key={s.restaurantId} className="flex cursor-pointer items-center gap-2 py-1 text-zinc-200">
                      <input
                        type="checkbox"
                        checked={rolloutPilotIds.has(s.restaurantId)}
                        onChange={(e) => {
                          setRolloutPilotIds((prev) => {
                            const next = new Set(prev);
                            if (e.target.checked) next.add(s.restaurantId);
                            else next.delete(s.restaurantId);
                            return next;
                          });
                        }}
                        className="accent-amber-400"
                      />
                      <span>{s.name}</span>
                      <span className="font-mono text-zinc-500">({s.online ? '在线' : '离线'})</span>
                    </label>
                  ))
              )}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="xs" onClick={() => setRolloutModalOpen(false)}>
              取消
            </Button>
            <Button
              type="button"
              size="xs"
              disabled={submitting || !targetReleaseId || rolloutPilotIds.size === 0}
              onClick={() => void createRollout()}
            >
              {submitting ? '创建中…' : '启动发布'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Action Confirm Modal */}
      <Modal
        open={Boolean(pendingAction)}
        onClose={() => setPendingAction(null)}
        title={
          pendingAction?.kind === 'rollback'
            ? `确认秒回滚：${pendingAction.store.name}`
            : `确认升级：${pendingAction?.store.name ?? ''}`
        }
        size="sm"
      >
        {pendingAction ? (
          <div className="space-y-4 text-sm text-zinc-300">
            <p>
              目标版本：<code className="font-mono text-amber-300">{pendingAction.target}</code>
            </p>
            <p className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-xs text-zinc-400">
              {pendingAction.kind === 'rollback'
                ? '目标版本在数据库兼容窗口内：数据库不动，仅切回旧镜像，不丢营业订单。'
                : '下发后写入唯一活跃任务锁，防止重复操作。「安全升级」会等打烊且无开台后切换；「立即升级」会跳过开台检查直接切换（可能短暂中断收银约 10–30 秒）。'}
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" size="xs" onClick={() => setPendingAction(null)}>
                取消
              </Button>
              {pendingAction.kind === 'upgrade' ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={submitting}
                    onClick={() =>
                      void dispatchAction(
                        pendingAction.store,
                        pendingAction.kind,
                        pendingAction.target,
                        false,
                      )
                    }
                  >
                    {submitting ? '提交中…' : '安全升级（等打烊）'}
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    disabled={submitting}
                    onClick={() =>
                      void dispatchAction(
                        pendingAction.store,
                        pendingAction.kind,
                        pendingAction.target,
                        true,
                      )
                    }
                  >
                    {submitting ? '提交中…' : '立即升级（不等打烊）'}
                  </Button>
                </>
              ) : (
                <Button
                  type="button"
                  size="xs"
                  disabled={submitting}
                  onClick={() =>
                    void dispatchAction(
                      pendingAction.store,
                      pendingAction.kind,
                      pendingAction.target,
                      false,
                    )
                  }
                >
                  {submitting ? '提交中…' : '确认回滚'}
                </Button>
              )}
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Store Detail Modal */}
      <Modal
        open={Boolean(detailStore)}
        onClose={() => setDetailStore(null)}
        title={detailStore?.name}
        size="md"
      >
        {detailStore ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2.5">
              {[
                ['在线状态', `${detailStore.online ? '在线' : '离线'}（${formatRelative(detailStore.lastSeenAt)}）`],
                ['当前版本', detailStore.currentReleaseId || '未上报'],
                ['期望版本', detailStore.desiredReleaseId || '未设置'],
                ['上次耗时', formatElapsed(detailStore.lastUpgradeElapsedSeconds)],
                ['剩余磁盘', formatDisk(detailStore.diskFreeMb)],
                ['时钟偏差', detailStore.clockSkewSeconds !== null ? `${detailStore.clockSkewSeconds}s` : '—'],
                ['备份校验', detailStore.backupOk === null ? '—' : detailStore.backupOk ? '通过' : '异常'],
                ['Fiscal Agent', detailStore.fiscalAgentMinVersion || '—'],
              ].map(([k, v]) => (
                <div key={k} className="rounded-lg border border-zinc-800 bg-zinc-950 p-2.5">
                  <div className="text-zinc-500">{k}</div>
                  <div className="mt-0.5 font-medium text-zinc-100">{v}</div>
                </div>
              ))}
            </div>
            {detailStore.fiscalGateReason ? (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-rose-200">
                {detailStore.fiscalGateReason}
              </div>
            ) : null}
            {detailStore.activeTask?.staleApplying ? (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-amber-200">
                L4 保护：店机在 {detailStore.activeTask.phase || 'applying'} 阶段失联，已保持任务锁；恢复心跳后先对账再解锁。
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>

      {/* Register Release Modal */}
      <Modal
        open={releaseModalOpen}
        onClose={() => setReleaseModalOpen(false)}
        title="登记签名版本"
        size="md"
      >
        <form onSubmit={(e) => void submitRelease(e)} className="space-y-3 text-xs">
          <label className="block space-y-1">
            <span className="text-zinc-400">版本号（release_id）*</span>
            <input
              required
              value={releaseForm.releaseId}
              onChange={(e) => setReleaseForm((f) => ({ ...f, releaseId: e.target.value }))}
              placeholder="例如 v2026.12.26"
              className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-zinc-400">镜像 Digest</span>
            <input
              value={releaseForm.webDigest}
              onChange={(e) => setReleaseForm((f) => ({ ...f, webDigest: e.target.value }))}
              placeholder="sha256:..."
              className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100"
            />
          </label>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block space-y-1">
              <span className="text-zinc-400">数据库头（migrations_head）</span>
              <input
                value={releaseForm.migrationsHead}
                onChange={(e) => setReleaseForm((f) => ({ ...f, migrationsHead: e.target.value }))}
                placeholder="20261226160000"
                className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-zinc-400">可秒回滚至</span>
              <input
                value={releaseForm.rollbackCompatibleTo}
                onChange={(e) =>
                  setReleaseForm((f) => ({ ...f, rollbackCompatibleTo: e.target.value }))
                }
                placeholder="例如 v2026.12.25"
                className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100"
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-zinc-400">Fiscal Agent 最低版本</span>
            <input
              value={releaseForm.printAgentMinVersion}
              onChange={(e) =>
                setReleaseForm((f) => ({ ...f, printAgentMinVersion: e.target.value }))
              }
              placeholder="例如 0.5.82"
              className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100"
            />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => setReleaseModalOpen(false)}
            >
              取消
            </Button>
            <Button type="submit" size="xs" disabled={submitting}>
              {submitting ? '保存中…' : '保存'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
