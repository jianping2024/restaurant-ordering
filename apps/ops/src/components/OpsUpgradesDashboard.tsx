'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NativeSelect } from '@mesa/ui';
import {
  newestDispatchableReleaseId,
  releaseBlockReason,
  resolveTargetReleaseId,
  rollbackBlockReason,
  upgradeBlockReason,
} from '@/lib/fleet-release-target';
import { fleetTaskDuration } from '@/lib/fleet-task-duration';
import { subscribeFleetUpgradeSignals } from '@/lib/fleet-upgrade-realtime';
import { createClient } from '@/lib/supabase/client';
import {
  UNSTARTED_TASK_STATUSES,
  type FleetReleaseDto,
  type FleetStoreRow,
  type FleetUpgradesOverview,
} from '@/lib/fleet-upgrades';
import { Button } from '@/components/ui/Button';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { OPS_CHECKBOX_CLASS, OPS_FIELD_CLASS, OPS_FIELD_INLINE_CLASS } from '@/components/ui/form-styles';
import { Modal } from '@/components/ui/Modal';
import { showToast } from '@/components/ui/Toast';

type FilterMode = 'all' | 'applying' | 'online' | 'offline' | 'attention';
type TabMode = 'stores' | 'releases' | 'rollouts';
/** What a confirm dialog will send; fixed when it opens so a new release cannot change it. */
type BatchPlan = { stores: FleetStoreRow[]; target: string };
type PendingAction = { store: FleetStoreRow; kind: 'upgrade' | 'rollback'; target: string };

/** Header and filter rows share one control height. */
const TOOLBAR_BUTTON_CLASS = 'h-9 whitespace-nowrap';
/** Switching tabs or filters must not move what is below. */
const PANE_CLASS = 'min-h-[28rem]';

function formatRelative(iso: string | null): string {
  if (!iso) return '从未上报';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '未知';
  const diffSec = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (diffSec < 60) return '刚刚';
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 48) return `${diffHr} 小时前`;
  return `${Math.round(diffHr / 24)} 天前`;
}

function formatElapsed(sec: number): string {
  if (sec >= 3600) return `${Math.floor(sec / 3600)}h ${Math.floor((sec % 3600) / 60)}m`;
  if (sec >= 60) return `${Math.floor(sec / 60)}m ${sec % 60}s`;
  return `${sec}s`;
}

function formatDisk(mb: number | null): string {
  if (mb === null || mb === undefined) return '—';
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return `${mb} MB`;
}

/** Time the store's task takes, or its last one took. `steps`: the current step, or every step. */
function TaskElapsed({ store, steps }: { store: FleetStoreRow; steps: 'last' | 'all' }) {
  const running = store.activeTask !== null;
  // Unknown until mounted: the server's clock would not match the browser's.
  const [nowMs, setNowMs] = useState<number | null>(null);
  useEffect(() => {
    setNowMs(Date.now());
    if (!running) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);
  const duration = nowMs === null ? null : fleetTaskDuration(store.activeTask ?? store.latestTask, nowMs);
  const shown = duration?.steps.slice(steps === 'last' ? -1 : 0) ?? [];
  return (
    <div className="tabular-nums">
      <div className={running ? 'text-sky-400' : undefined}>
        {duration ? formatElapsed(duration.totalSeconds) : '—'}
      </div>
      <div className="mt-0.5 min-h-4 text-zinc-500">
        {shown.map((step) => `${step.label} ${formatElapsed(step.seconds)}`).join(' · ')}
      </div>
    </div>
  );
}

/** Every state fills the same two lines, so rows keep their height while an upgrade progresses. */
function TaskStatusCell({ store, newestReleaseId }: { store: FleetStoreRow; newestReleaseId: string | null }) {
  const active = store.activeTask;
  let tone = 'text-zinc-400';
  let label = store.online ? '● 待命' : '○ 等待上线';
  let detail: React.ReactNode = '—';
  if (active?.staleApplying) {
    tone = 'text-rose-400';
    label = '✕ 升级中失联';
    detail = '恢复后自动对账';
  } else if (active?.status === 'applying') {
    tone = 'text-sky-400';
    label = '◐ 切换中';
    detail = '收银会短暂中断';
  } else if (active) {
    tone = 'text-amber-300';
    label =
      active.status === 'staged'
        ? active.forceApply
          ? '◐ 已下载，即将切换'
          : '◐ 已下载，待切换'
        : active.status === 'downloading'
          ? '◐ 店机下载中'
          : '◐ 等待店机领取';
    detail = active.forceApply ? '不等打烊' : '等打烊';
  } else if (store.upgradesHeld) {
    tone = 'text-amber-300';
    label = '◌ 已暂停升级';
    detail = '回滚后自动暂停';
  } else if (store.latestTask?.status === 'failed') {
    tone = 'text-rose-400';
    label = '✕ 上次失败';
  } else if (store.installStatus !== 'claimed') {
    label = '○ 未认领店机';
  } else if (newestReleaseId && store.currentReleaseId === newestReleaseId) {
    tone = 'text-emerald-400';
    label = '● 已是最新';
  } else if (newestReleaseId && store.online) {
    tone = 'text-zinc-200';
    label = '● 可升级';
  }
  return (
    <div className="whitespace-nowrap">
      <div className={`font-medium tabular-nums ${tone}`}>{label}</div>
      <div className="mt-0.5 flex h-4 items-center text-zinc-500">{detail}</div>
    </div>
  );
}

function OnlineCell({ store }: { store: FleetStoreRow }) {
  return (
    <div className="whitespace-nowrap">
      <div
        className={`flex items-center gap-1.5 font-medium ${store.online ? 'text-emerald-400' : 'text-zinc-500'}`}
      >
        <span className={`h-2 w-2 rounded-full ${store.online ? 'bg-emerald-400' : 'bg-zinc-500'}`} />
        {store.online ? '在线' : '离线'}
      </div>
      <div className="mt-0.5 tabular-nums text-zinc-500">{formatRelative(store.lastSeenAt)}</div>
    </div>
  );
}

function VersionCell({ store }: { store: FleetStoreRow }) {
  // Only a running task will change the version; a target left from an earlier dispatch will not.
  const pending = store.activeTask?.targetReleaseId ?? null;
  return (
    <div className="min-w-0 font-mono">
      <div className="truncate text-zinc-100" title={store.currentReleaseId ?? undefined}>
        {store.currentReleaseId || '未上报'}
      </div>
      <div
        className={`mt-0.5 truncate ${pending ? 'text-amber-300' : 'text-zinc-600'}`}
        title={pending ?? undefined}
      >
        {pending ? `→ ${pending}` : '—'}
      </div>
    </div>
  );
}

function StoreActions({
  store,
  targetReleaseId,
  upgradeBlocked,
  rollbackBlocked,
  busyKey,
  buttonClassName,
  onPromote,
  onCancel,
  onReleaseHold,
  onConfirm,
  onDetail,
}: {
  store: FleetStoreRow;
  targetReleaseId: string;
  /** Why this store cannot be upgraded to the target; null when it can. */
  upgradeBlocked: string | null;
  /** Why it cannot go back to its previous version; null when it can. */
  rollbackBlocked: string | null;
  busyKey: string | null;
  buttonClassName: string;
  onPromote: (store: FleetStoreRow) => void;
  onCancel: (store: FleetStoreRow) => void;
  onReleaseHold: (store: FleetStoreRow) => void;
  onConfirm: (action: PendingAction) => void;
  onDetail: (store: FleetStoreRow) => void;
}) {
  const active = store.activeTask;
  const claimed = store.installStatus === 'claimed';
  const unstarted = UNSTARTED_TASK_STATUSES.some((status) => status === active?.status);
  const rollbackTarget = rollbackBlocked === null ? store.previousReleaseId : null;
  // Wide enough for the longest label, so 升级 / 执行中 / 立即升级 never resize it.
  const primaryClassName = `min-w-[4.5rem] ${buttonClassName}`;
  return (
    <>
      {unstarted && !active?.forceApply ? (
        <Button
          type="button"
          size="xs"
          className={primaryClassName}
          disabled={busyKey !== null}
          onClick={() => onPromote(store)}
        >
          {active?.kind === 'rollback' ? '立即回滚' : '立即升级'}
        </Button>
      ) : store.upgradesHeld && !active ? (
        <Button
          type="button"
          size="xs"
          className={primaryClassName}
          disabled={busyKey !== null}
          onClick={() => onReleaseHold(store)}
        >
          恢复升级
        </Button>
      ) : (
        <Button
          type="button"
          size="xs"
          className={primaryClassName}
          disabled={!claimed || Boolean(active) || upgradeBlocked !== null}
          title={active ? undefined : (upgradeBlocked ?? undefined)}
          onClick={() => onConfirm({ store, kind: 'upgrade', target: targetReleaseId })}
        >
          {active ? '执行中' : '升级'}
        </Button>
      )}
      {unstarted ? (
        <Button
          type="button"
          variant="outline"
          size="xs"
          className={buttonClassName}
          disabled={busyKey !== null}
          onClick={() => onCancel(store)}
        >
          取消
        </Button>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="xs"
          className={buttonClassName}
          disabled={!claimed || Boolean(active) || !rollbackTarget}
          title={active ? undefined : (rollbackBlocked ?? undefined)}
          onClick={() => {
            if (rollbackTarget) onConfirm({ store, kind: 'rollback', target: rollbackTarget });
          }}
        >
          回滚
        </Button>
      )}
      <Button
        type="button"
        variant="outline"
        size="xs"
        className={buttonClassName}
        onClick={() => onDetail(store)}
      >
        详情
      </Button>
    </>
  );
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
  /** Null until the operator picks one; the target then follows the newest dispatchable release. */
  const [pickedReleaseId, setPickedReleaseId] = useState<string | null>(null);
  const newestReleaseId = newestDispatchableReleaseId(overview.releases);
  const targetReleaseId = resolveTargetReleaseId(overview.releases, pickedReleaseId);
  const [detailStoreId, setDetailStoreId] = useState<string | null>(null);
  const detailStore = overview.stores.find((s) => s.restaurantId === detailStoreId) ?? null;
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [batchPlan, setBatchPlan] = useState<BatchPlan | null>(null);
  const [withdrawReleaseId, setWithdrawReleaseId] = useState<string | null>(null);
  const [promoteStore, setPromoteStore] = useState<FleetStoreRow | null>(null);
  const [cancelStore, setCancelStore] = useState<FleetStoreRow | null>(null);
  const [holdStore, setHoldStore] = useState<FleetStoreRow | null>(null);
  const [abortRolloutId, setAbortRolloutId] = useState<string | null>(null);
  /** The one mutation in flight; only its own button spins. */
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [releaseModalOpen, setReleaseModalOpen] = useState(false);
  /** Version of the rollout being created; the dialog is open while set. */
  const [rolloutTarget, setRolloutTarget] = useState<string | null>(null);
  const [rolloutPilotIds, setRolloutPilotIds] = useState<Set<string>>(new Set());
  const [releaseForm, setReleaseForm] = useState({
    releaseId: '',
    webDigest: '',
    migrationsHead: '',
    notes: '',
  });

  /** Why a store cannot be upgraded to the chosen version; null when it can. */
  const storeUpgradeBlock = (store: FleetStoreRow): string | null => {
    const target = overview.releases.find((r) => r.releaseId === targetReleaseId);
    if (!target) return '没有可下发的版本';
    return upgradeBlockReason(
      {
        current: overview.releases.find((r) => r.releaseId === store.currentReleaseId),
        upgradesHeld: store.upgradesHeld,
      },
      target,
    );
  };
  const storeRollbackBlock = (store: FleetStoreRow): string | null =>
    rollbackBlockReason(
      store,
      overview.releases.find((r) => r.releaseId === store.previousReleaseId),
    );

  const refreshSeq = useRef(0);
  const refresh = useCallback(async () => {
    const seq = ++refreshSeq.current;
    try {
      const res = await fetch('/api/ops/upgrades', { credentials: 'include', cache: 'no-store' });
      if (!res.ok) {
        showToast('刷新失败', 'error');
        return;
      }
      const next = (await res.json()) as FleetUpgradesOverview;
      // Heartbeats overlap: a slower, older response must not overwrite a newer one.
      if (seq !== refreshSeq.current) return;
      setOverview(next);
    } catch {
      showToast('网络错误，刷新失败', 'error');
    }
  }, []);

  /** Only a click spins the button; realtime refreshes stay silent. */
  const refreshByHand = async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  };

  useEffect(() => {
    const supabase = createClient();
    if (!supabase) return;
    const unsubscribe = subscribeFleetUpgradeSignals(supabase, {
      onLiveChange: setRealtimeLive,
      onSignal: () => {
        if (debounceRef.current) clearTimeout(debounceRef.current);
        debounceRef.current = setTimeout(() => void refresh(), 300);
      },
    });
    return () => {
      unsubscribe();
      if (debounceRef.current) clearTimeout(debounceRef.current);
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

  const mutate = async (
    key: string,
    path: string,
    method: 'POST' | 'PATCH',
    body: Record<string, unknown>,
    failText: string,
    onOk: () => void,
  ) => {
    setBusyKey(key);
    try {
      const res = await fetch(path, {
        method,
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as { detail?: string; error?: string };
      if (!res.ok) {
        showToast(data.detail || data.error || failText, 'error');
        return;
      }
      onOk();
      await refresh();
    } catch {
      showToast('网络错误，操作未确认', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const upgradeBody = (store: FleetStoreRow, kind: PendingAction['kind'], target: string, forceApply: boolean) => ({
    restaurantId: store.restaurantId,
    kind,
    targetReleaseId: target,
    requestId: crypto.randomUUID(),
    expectedDesiredReleaseId: store.desiredReleaseId,
    forceApply,
  });

  const dispatchAction = ({ store, kind, target }: PendingAction, forceApply = false) =>
    mutate(
      forceApply ? 'dispatch:force' : 'dispatch',
      '/api/ops/upgrades/actions',
      'POST',
      upgradeBody(store, kind, target, forceApply),
      '操作失败',
      () => {
        const verb = `${forceApply ? '立即' : ''}${kind === 'rollback' ? '回滚' : '升级'}${forceApply ? '（不等打烊）' : ''}`;
        showToast(`已下发${verb}：${store.name} → ${target}`, 'success');
        setPendingAction(null);
      },
    );

  const promoteForceApply = async (store: FleetStoreRow) => {
    if (!store.activeTask) return;
    await mutate(
      'promote',
      '/api/ops/upgrades/actions',
      'PATCH',
      { taskId: store.activeTask.id, action: 'promote' },
      '切换失败',
      () => showToast(`已改为不等打烊：${store.name}`, 'success'),
    );
    setPromoteStore(null);
  };

  const cancelTask = async (store: FleetStoreRow) => {
    if (!store.activeTask) return;
    await mutate(
      'cancel',
      '/api/ops/upgrades/actions',
      'PATCH',
      { taskId: store.activeTask.id, action: 'cancel' },
      '取消失败',
      () => showToast(`已取消任务：${store.name}`, 'success'),
    );
    setCancelStore(null);
  };

  const releaseHold = async (store: FleetStoreRow) => {
    await mutate(
      'release-hold',
      '/api/ops/upgrades/stores',
      'PATCH',
      { restaurantId: store.restaurantId, action: 'release_hold' },
      '恢复失败',
      () => showToast(`已恢复升级：${store.name}`, 'success'),
    );
    setHoldStore(null);
  };

  const planBatchUpgrade = () => {
    const stores = overview.stores.filter(
      (s) =>
        selectedIds.has(s.restaurantId) &&
        s.installStatus === 'claimed' &&
        !s.activeTask &&
        storeUpgradeBlock(s) === null,
    );
    if (stores.length === 0) {
      showToast('选中的门店都不需要升级到该版本，或已暂停升级、有任务在进行', 'error');
      return;
    }
    setBatchPlan({ stores, target: targetReleaseId });
  };

  const batchUpgrade = async ({ stores, target }: BatchPlan) => {
    setBusyKey('batch');
    let okCount = 0;
    try {
      for (const s of stores) {
        const res = await fetch('/api/ops/upgrades/actions', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(upgradeBody(s, 'upgrade', target, false)),
        });
        if (res.ok) okCount += 1;
      }
    } catch {
      showToast('网络错误，部分门店可能未下发', 'error');
    }
    showToast(
      `已下发 ${okCount}/${stores.length} 家门店 → ${target}`,
      okCount === stores.length ? 'success' : 'error',
    );
    setBatchPlan(null);
    setSelectedIds(new Set());
    await refresh();
    setBusyKey(null);
  };

  const submitRelease = async (e: React.FormEvent) => {
    e.preventDefault();
    const releaseId = releaseForm.releaseId.trim();
    if (!releaseId) {
      showToast('请填写版本号', 'error');
      return;
    }
    await mutate(
      'release',
      '/api/ops/upgrades/releases',
      'POST',
      {
        releaseId,
        webDigest: releaseForm.webDigest || null,
        migrationsHead: releaseForm.migrationsHead || null,
        notes: releaseForm.notes || null,
        signed: true,
      },
      '登记失败',
      () => {
        showToast(`已登记版本：${releaseId}`, 'success');
        setPickedReleaseId(null);
        setReleaseForm({
          releaseId: '',
          webDigest: '',
          migrationsHead: '',
          notes: '',
        });
        setReleaseModalOpen(false);
      },
    );
  };

  const withdrawRelease = (releaseId: string) =>
    mutate(
      'release:withdraw',
      '/api/ops/upgrades/releases',
      'PATCH',
      { releaseId, action: 'withdraw' },
      '停用失败',
      () => {
        showToast(`已停用版本：${releaseId}`, 'success');
        setWithdrawReleaseId(null);
      },
    );

  const createRollout = (target: string) =>
    mutate(
      'rollout:create',
      '/api/ops/upgrades/rollouts',
      'POST',
      {
        targetReleaseId: target,
        pilotRestaurantIds: Array.from(rolloutPilotIds),
        restRestaurantIds: overview.stores
          .filter((s) => s.installStatus === 'claimed' && !rolloutPilotIds.has(s.restaurantId))
          .map((s) => s.restaurantId),
      },
      '创建发布失败',
      () => {
        showToast(`已启动分批发布 → ${target}`, 'success');
        setRolloutTarget(null);
        setRolloutPilotIds(new Set());
        setTab('rollouts');
      },
    );

  const patchRollout = (rolloutId: string, action: 'pause' | 'resume' | 'abort') =>
    mutate(
      `rollout:${rolloutId}:${action}`,
      '/api/ops/upgrades/rollouts',
      'PATCH',
      { rolloutId, action },
      '操作失败',
      () => {
        showToast(
          action === 'pause' ? '已暂停发布' : action === 'resume' ? '已继续发布' : '已中止发布',
          'success',
        );
        setAbortRolloutId(null);
      },
    );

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
      <div className="flex flex-col gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white">店机升级平台</h1>
          <p className="mt-1 text-sm text-zinc-400">
            独立心跳 ≥{overview.offlineThresholdMinutes} 分钟无上报判离线。平台仅设置期望版本，无远程命令通道。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex h-9 w-20 shrink-0 items-center justify-center gap-1.5 rounded-lg border text-xs ${
              realtimeLive
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-zinc-700 bg-zinc-900 text-zinc-400'
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${realtimeLive ? 'bg-emerald-400' : 'bg-zinc-500'}`} />
            {realtimeLive ? '实时' : '未实时'}
          </span>
          <Button
            type="button"
            variant="outline"
            size="xs"
            className={TOOLBAR_BUTTON_CLASS}
            loading={refreshing}
            onClick={() => void refreshByHand()}
          >
            刷新
          </Button>
          <NativeSelect
            theme="zinc"
            variant="compact"
            value={targetReleaseId}
            onChange={(e) => setPickedReleaseId(e.target.value)}
            aria-label="目标版本"
            wrapperClassName="w-56"
            className="h-9 w-full"
          >
            {targetReleaseId ? null : <option value="">暂无可下发版本</option>}
            {overview.releases.map((r: FleetReleaseDto) => (
              <option key={r.releaseId} value={r.releaseId} disabled={releaseBlockReason(r) !== null}>
                {`${r.releaseId}${r.withdrawnAt ? '（已停用）' : r.signed ? '' : '（未签名）'}`}
              </option>
            ))}
          </NativeSelect>
          <Button
            type="button"
            size="xs"
            className={`${TOOLBAR_BUTTON_CLASS} min-w-[8.5rem] tabular-nums`}
            onClick={planBatchUpgrade}
            disabled={busyKey !== null || selectedIds.size === 0 || !targetReleaseId}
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
            <span className="h-2.5 w-2.5 rounded-full bg-sky-400" />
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
            <span>失败 / 失联</span>
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-rose-400">
            {overview.summary.failed}
          </div>
        </div>
      </section>

      {/* Tabs */}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-zinc-800">
        <div className="flex items-center gap-6 text-sm overflow-x-auto whitespace-nowrap">
          <button
            type="button"
            onClick={() => setTab('stores')}
            className={`border-b-2 pb-2.5 ${
              tab === 'stores'
                ? 'border-amber-400 text-white'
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
                ? 'border-amber-400 text-white'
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
                ? 'border-amber-400 text-white'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            分批发布 ({overview.rollouts.length})
          </button>
        </div>
        <div className="flex shrink-0 items-center gap-2 pb-2">
          <Button
            type="button"
            variant="outline"
            size="xs"
            className={TOOLBAR_BUTTON_CLASS}
            disabled={!targetReleaseId}
            onClick={() => setRolloutTarget(targetReleaseId)}
          >
            创建分批发布
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            className={TOOLBAR_BUTTON_CLASS}
            onClick={() => setReleaseModalOpen(true)}
          >
            + 登记版本
          </Button>
        </div>
      </div>

      {/* Tab 1: Stores */}
      {tab === 'stores' ? (
        <section className={`space-y-4 ${PANE_CLASS}`}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {(
                [
                  ['all', '全部'],
                  ['applying', '升级中'],
                  ['online', '在线'],
                  ['offline', '离线'],
                  ['attention', '待处理'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`h-9 whitespace-nowrap rounded-lg border px-3 ${
                    filter === key
                      ? 'border-amber-400 bg-amber-400/15 text-amber-300'
                      : 'border-zinc-700 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索店名 / slug / 主机…"
              className={`${OPS_FIELD_INLINE_CLASS} h-9 w-full sm:w-56`}
            />
          </div>

          <div className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900">
            {/* Desktop table (lg+) — prevents clipped actions at 768–1023px */}
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full min-w-[980px] table-fixed text-left text-xs">
                {/* Fixed widths: refreshed text must never resize a column. */}
                <colgroup>
                  <col className="w-11" />
                  <col />
                  <col className="w-[88px]" />
                  <col className="w-[172px]" />
                  <col className="w-[136px]" />
                  <col className="w-[116px]" />
                  <col className="w-[96px]" />
                  <col className="w-[208px]" />
                </colgroup>
                <thead className="whitespace-nowrap border-b border-zinc-800 text-sm text-zinc-400">
                  <tr>
                    <th className="px-4 py-3">
                      <input
                        type="checkbox"
                        onChange={(e) => toggleAll(e.target.checked)}
                        aria-label="全选"
                        className={OPS_CHECKBOX_CLASS}
                      />
                    </th>
                    <th className="px-3 py-3 font-medium">门店 / 主机</th>
                    <th className="px-3 py-3 font-medium">在线状态</th>
                    <th className="px-3 py-3 font-medium">当前 / 升级目标</th>
                    <th className="px-3 py-3 font-medium">状态</th>
                    <th className="px-3 py-3 text-right font-medium">耗时</th>
                    <th className="px-3 py-3 text-right font-medium">剩余磁盘</th>
                    <th className="px-3 py-3 text-right font-medium">操作</th>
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
                    filteredStores.map((s) => (
                      <tr key={s.restaurantId} className="h-[68px] hover:bg-zinc-800/40">
                        <td className="px-4">
                          <input
                            type="checkbox"
                            aria-label={`选择 ${s.name}`}
                            disabled={s.installStatus !== 'claimed' || Boolean(s.activeTask)}
                            checked={selectedIds.has(s.restaurantId)}
                            onChange={(e) => toggleOne(s.restaurantId, e.target.checked)}
                            className={OPS_CHECKBOX_CLASS}
                          />
                        </td>
                        <td className="px-3">
                          <div className="truncate font-medium text-white" title={s.name}>
                            {s.name}
                          </div>
                          <div className="mt-0.5 truncate font-mono text-zinc-500" title={s.hostLabel || s.slug}>
                            {s.hostLabel || s.slug}
                          </div>
                        </td>
                        <td className="px-3">
                          <OnlineCell store={s} />
                        </td>
                        <td className="px-3">
                          <VersionCell store={s} />
                        </td>
                        <td className="px-3">
                          <TaskStatusCell store={s} newestReleaseId={newestReleaseId} />
                        </td>
                        <td className="px-3 text-right text-zinc-200">
                          <TaskElapsed store={s} steps="last" />
                        </td>
                        <td className="whitespace-nowrap px-3 text-right tabular-nums text-zinc-200">
                          {formatDisk(s.diskFreeMb)}
                        </td>
                        <td className="px-3">
                          <div className="flex items-center justify-end gap-1.5">
                            <StoreActions
                              store={s}
                              targetReleaseId={targetReleaseId}
                              upgradeBlocked={storeUpgradeBlock(s)}
                              rollbackBlocked={storeRollbackBlock(s)}
                              busyKey={busyKey}
                              buttonClassName="whitespace-nowrap"
                              onPromote={setPromoteStore}
                              onCancel={setCancelStore}
                              onReleaseHold={setHoldStore}
                              onConfirm={setPendingAction}
                              onDetail={(store) => setDetailStoreId(store.restaurantId)}
                            />
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Stacked cards (<lg) for phone and narrow tablet widths */}
            <div className="divide-y divide-zinc-800/80 lg:hidden">
              {filteredStores.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-zinc-500">没有匹配的本地店机</div>
              ) : (
                filteredStores.map((s) => (
                  <div key={s.restaurantId} className="space-y-3 p-4 text-xs">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <input
                          type="checkbox"
                          aria-label={`选择 ${s.name}`}
                          disabled={s.installStatus !== 'claimed' || Boolean(s.activeTask)}
                          checked={selectedIds.has(s.restaurantId)}
                          onChange={(e) => toggleOne(s.restaurantId, e.target.checked)}
                          className={`mt-0.5 ${OPS_CHECKBOX_CLASS}`}
                        />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-white">{s.name}</div>
                          <div className="truncate font-mono text-zinc-500">{s.hostLabel || s.slug}</div>
                        </div>
                      </div>
                      <OnlineCell store={s} />
                    </div>

                    <div className="grid grid-cols-2 gap-3 rounded-lg border border-zinc-800 bg-zinc-950/70 p-2.5">
                      <div className="col-span-2">
                        <VersionCell store={s} />
                      </div>
                      <TaskStatusCell store={s} newestReleaseId={newestReleaseId} />
                      <div className="flex justify-end gap-1.5 text-right text-zinc-200">
                        <span className="text-zinc-500">耗时</span>
                        <TaskElapsed store={s} steps="last" />
                      </div>
                      <div className="col-span-2 tabular-nums text-zinc-500">磁盘 {formatDisk(s.diskFreeMb)}</div>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <StoreActions
                        store={s}
                        targetReleaseId={targetReleaseId}
                        upgradeBlocked={storeUpgradeBlock(s)}
                        rollbackBlocked={storeRollbackBlock(s)}
                        busyKey={busyKey}
                        buttonClassName="min-h-[40px] w-full whitespace-nowrap"
                        onPromote={setPromoteStore}
                        onCancel={setCancelStore}
                        onReleaseHold={setHoldStore}
                        onConfirm={setPendingAction}
                        onDetail={(store) => setDetailStoreId(store.restaurantId)}
                      />
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      ) : tab === 'releases' ? (
        <section className={PANE_CLASS}>
          <div className="overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-900">
            <table className="w-full min-w-[980px] table-fixed text-left text-xs">
              <colgroup>
                <col />
                <col className="w-[100px]" />
                <col className="w-[310px]" />
                <col className="w-[190px]" />
                <col className="w-[96px]" />
              </colgroup>
              <thead className="whitespace-nowrap border-b border-zinc-800 text-sm text-zinc-400">
                <tr>
                  <th className="px-4 py-3 font-medium">版本号</th>
                  <th className="px-4 py-3 font-medium">状态</th>
                  <th className="px-4 py-3 font-medium">数据库进度</th>
                  <th className="px-4 py-3 text-right font-medium">操作</th>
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
                    <tr key={r.releaseId} className="whitespace-nowrap">
                      <td className="px-4 py-3.5">
                        <div className="truncate font-semibold text-white" title={r.releaseId}>
                          {r.releaseId}
                        </div>
                        <div className="mt-0.5 truncate font-mono text-zinc-500" title={r.webDigest ?? undefined}>
                          {r.webDigest || '—'}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <span className={releaseBlockReason(r) ? 'text-rose-400' : 'text-emerald-300'}>
                          {r.withdrawnAt ? '✕ 已停用' : r.signed ? '✓ 已签名' : '✕ 未签名'}
                        </span>
                      </td>
                      <td className="truncate px-4 py-3.5 font-mono text-zinc-300" title={r.migrationsHead ?? undefined}>
                        {r.migrationsHead || '—'}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          disabled={busyKey !== null || r.withdrawnAt !== null}
                          onClick={() => setWithdrawReleaseId(r.releaseId)}
                        >
                          停用
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className={`space-y-4 ${PANE_CLASS}`}>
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
                        loading={busyKey === `rollout:${ro.id}:pause`}
                        disabled={busyKey !== null}
                        onClick={() => void patchRollout(ro.id, 'pause')}
                      >
                        暂停
                      </Button>
                    ) : ro.status === 'paused' ? (
                      <Button
                        type="button"
                        size="xs"
                        loading={busyKey === `rollout:${ro.id}:resume`}
                        disabled={busyKey !== null}
                        onClick={() => void patchRollout(ro.id, 'resume')}
                      >
                        继续
                      </Button>
                    ) : null}
                    {ro.status === 'active' || ro.status === 'paused' ? (
                      <Button
                        type="button"
                        variant="danger-outline"
                        size="xs"
                        disabled={busyKey !== null}
                        onClick={() => setAbortRolloutId(ro.id)}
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
                    const pct = ring.total > 0 ? Math.round((ring.done / ring.total) * 100) : 0;
                    return (
                      <div key={ring.ring} className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-white">{ring.label}</span>
                          <span className="font-mono text-zinc-400">
                            {ring.done}/{ring.total} 完成
                            {ring.failed > 0 ? ` · ${ring.failed} 异常` : ''}
                            {ring.held > 0 ? ` · ${ring.held} 已暂停升级` : ''}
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
        open={rolloutTarget !== null}
        onClose={() => setRolloutTarget(null)}
        title="创建分批发布（Ring 0 → Ring 1）"
        size="md"
      >
        <div className="space-y-4 text-xs">
          <div className="text-zinc-400">
            目标版本：<code className="font-mono text-amber-300">{rolloutTarget}</code>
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
                        className={OPS_CHECKBOX_CLASS}
                      />
                      <span>{s.name}</span>
                      <span className="font-mono text-zinc-500">({s.online ? '在线' : '离线'})</span>
                    </label>
                  ))
              )}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="xs" onClick={() => setRolloutTarget(null)}>
              取消
            </Button>
            <Button
              type="button"
              size="xs"
              loading={busyKey === 'rollout:create'}
              disabled={busyKey !== null || rolloutPilotIds.size === 0}
              onClick={() => {
                if (rolloutTarget) void createRollout(rolloutTarget);
              }}
            >
              启动发布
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
            ? `确认回滚：${pendingAction.store.name}`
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
                ? '用店机上保留的上一版切回去，不下载、不动数据库，订单不会丢。店机通常 30 秒内领取；「等打烊回滚」会等没有开台，「立即回滚」会短暂中断收银。回滚后这家店会暂停升级，直到你点「恢复升级」。'
                : '下发后店机通常 30 秒内自动领取并下载，无需到店操作。「安全升级」会等打烊且无开台后切换；「立即升级」下载完就切换，收银会短暂中断，而且只有开始切换前的几十秒可以取消。'}
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" size="xs" onClick={() => setPendingAction(null)}>
                取消
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                loading={busyKey === 'dispatch'}
                disabled={busyKey !== null}
                onClick={() => void dispatchAction(pendingAction)}
              >
                {pendingAction.kind === 'rollback' ? '等打烊回滚' : '安全升级（等打烊）'}
              </Button>
              <Button
                type="button"
                size="xs"
                loading={busyKey === 'dispatch:force'}
                disabled={busyKey !== null}
                onClick={() => void dispatchAction(pendingAction, true)}
              >
                {pendingAction.kind === 'rollback' ? '立即回滚（不等打烊）' : '立即升级（不等打烊）'}
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>

      <ConfirmModal
        open={batchPlan !== null}
        onClose={() => setBatchPlan(null)}
        title={`确认升级 ${batchPlan?.stores.length ?? 0} 家门店`}
        message={`目标版本：${batchPlan?.target ?? ''}\n门店：${batchPlan?.stores.map((s) => s.name).join('、') ?? ''}\n\n每家店自动下载，等打烊且无开台后再切换。`}
        confirmLabel="下发升级"
        cancelLabel="取消"
        confirming={busyKey === 'batch'}
        onConfirm={async () => {
          if (batchPlan) await batchUpgrade(batchPlan);
        }}
      />

      <ConfirmModal
        open={promoteStore !== null}
        onClose={() => setPromoteStore(null)}
        title={`${promoteStore?.activeTask?.kind === 'rollback' ? '立即回滚' : '立即升级'}：${promoteStore?.name ?? ''}`}
        message={`不等打烊，店机通常 30 秒内就会切换到 ${promoteStore?.activeTask?.targetReleaseId ?? ''}，会短暂中断收银。开始切换后不能取消。`}
        confirmLabel={promoteStore?.activeTask?.kind === 'rollback' ? '立即回滚' : '立即升级'}
        cancelLabel="返回"
        confirming={busyKey === 'promote'}
        onConfirm={async () => {
          if (promoteStore) await promoteForceApply(promoteStore);
        }}
      />

      <ConfirmModal
        open={cancelStore !== null}
        onClose={() => setCancelStore(null)}
        title={`取消任务：${cancelStore?.name ?? ''}`}
        message={`取消切换到 ${cancelStore?.activeTask?.targetReleaseId ?? ''}。${
          cancelStore?.activeTask?.status === 'queued'
            ? ''
            : '\n\n店机已经开始处理这个任务，取消后仍有可能装上。请过几分钟核对门店的当前版本。'
        }`}
        confirmLabel="取消任务"
        cancelLabel="返回"
        variant="danger"
        confirming={busyKey === 'cancel'}
        onConfirm={async () => {
          if (cancelStore) await cancelTask(cancelStore);
        }}
      />

      <ConfirmModal
        open={holdStore !== null}
        onClose={() => setHoldStore(null)}
        title={`恢复升级：${holdStore?.name ?? ''}`}
        message={`这家店回滚到 ${holdStore?.currentReleaseId ?? ''} 后暂停了升级。恢复后可以再次下发，也会参加分批发布。\n\n如果退回前的版本有问题，请先停用它。`}
        confirmLabel="恢复升级"
        cancelLabel="返回"
        confirming={busyKey === 'release-hold'}
        onConfirm={async () => {
          if (holdStore) await releaseHold(holdStore);
        }}
      />

      <ConfirmModal
        open={withdrawReleaseId !== null}
        onClose={() => setWithdrawReleaseId(null)}
        title="停用版本"
        message={`停用 ${withdrawReleaseId ?? ''} 后不能恢复，也不能再升级或回滚到它。还没开始切换的任务和相关分批发布会一起取消；已经装上的门店不受影响。`}
        confirmLabel="停用"
        cancelLabel="取消"
        variant="danger"
        confirming={busyKey === 'release:withdraw'}
        onConfirm={async () => {
          if (withdrawReleaseId) await withdrawRelease(withdrawReleaseId);
        }}
      />

      <ConfirmModal
        open={abortRolloutId !== null}
        onClose={() => setAbortRolloutId(null)}
        title="中止分批发布"
        message="中止后不会再向剩余门店下发，也不能继续这次发布。确认中止？"
        confirmLabel="中止发布"
        cancelLabel="取消"
        variant="danger"
        confirming={abortRolloutId !== null && busyKey === `rollout:${abortRolloutId}:abort`}
        onConfirm={async () => {
          if (abortRolloutId) await patchRollout(abortRolloutId, 'abort');
        }}
      />

      {/* Store Detail Modal */}
      <Modal
        open={Boolean(detailStore)}
        onClose={() => setDetailStoreId(null)}
        title={detailStore?.name}
        size="md"
      >
        {detailStore ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2.5">
              {([
                ['主机', detailStore.hostLabel || detailStore.slug],
                ['在线状态', `${detailStore.online ? '在线' : '离线'}（${formatRelative(detailStore.lastSeenAt)}）`],
                ['当前版本', detailStore.currentReleaseId || '未上报'],
                ['上一版', detailStore.previousReleaseId || '—'],
                ['回滚', storeRollbackBlock(detailStore) ?? '可以回滚'],
                ['上次下发版本', detailStore.desiredReleaseId || '未下发过'],
                [detailStore.activeTask ? '本次耗时' : '上次耗时', <TaskElapsed key="elapsed" store={detailStore} steps="all" />],
                ['剩余磁盘', formatDisk(detailStore.diskFreeMb)],
                ['时钟偏差', detailStore.clockSkewSeconds !== null ? `${detailStore.clockSkewSeconds}s` : '—'],
                ['备份校验', detailStore.backupOk === null ? '—' : detailStore.backupOk ? '通过' : '异常'],
              ] satisfies [string, React.ReactNode][]).map(([k, v]) => (
                <div key={k} className="rounded-lg border border-zinc-800 bg-zinc-950 p-2.5">
                  <div className="text-zinc-500">{k}</div>
                  <div className="mt-0.5 break-all font-medium text-zinc-100">{v}</div>
                </div>
              ))}
            </div>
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
              className={OPS_FIELD_CLASS}
            />
          </label>
          <label className="block space-y-1">
            <span className="text-zinc-400">镜像 Digest</span>
            <input
              value={releaseForm.webDigest}
              onChange={(e) => setReleaseForm((f) => ({ ...f, webDigest: e.target.value }))}
              placeholder="sha256:..."
              className={OPS_FIELD_CLASS}
            />
          </label>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block space-y-1">
              <span className="text-zinc-400">数据库头（migrations_head）</span>
              <input
                value={releaseForm.migrationsHead}
                onChange={(e) => setReleaseForm((f) => ({ ...f, migrationsHead: e.target.value }))}
                placeholder="20261226160000"
                className={OPS_FIELD_CLASS}
              />
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => setReleaseModalOpen(false)}
            >
              取消
            </Button>
            <Button type="submit" size="xs" loading={busyKey === 'release'} disabled={busyKey !== null}>
              保存
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
