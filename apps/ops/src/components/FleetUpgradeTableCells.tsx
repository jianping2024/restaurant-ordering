'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { fleetTaskDuration } from '@/lib/fleet-task-duration';
import { formatRelative, formatElapsed } from '@/lib/fleet-upgrade-format';
import {
  UNSTARTED_TASK_STATUSES,
  type FleetStoreRow,
} from '@/lib/fleet-upgrades';
import { Button } from '@/components/ui/Button';

export type PendingUpgradeAction = {
  store: FleetStoreRow;
  kind: 'upgrade' | 'rollback';
  target: string;
};

/** Time the store's task takes, or its last one took. `steps`: the current step, or every step. */
export function TaskElapsed({ store, steps }: { store: FleetStoreRow; steps: 'last' | 'all' }) {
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
      <div className={running ? 'text-ops-info' : undefined}>
        {duration ? formatElapsed(duration.totalSeconds) : '—'}
      </div>
      <div className="mt-0.5 min-h-4 text-ops-subtle">
        {shown.map((step) => `${step.label} ${formatElapsed(step.seconds)}`).join(' · ')}
      </div>
    </div>
  );
}

/** Every state fills the same two lines, so rows keep their height while an upgrade progresses. */
export function TaskStatusCell({ store, newestReleaseId }: { store: FleetStoreRow; newestReleaseId: string | null }) {
  const active = store.activeTask;
  let tone = 'text-ops-muted';
  let label = store.online ? '● 待命' : '○ 等待上线';
  let detail: ReactNode = '—';
  if (active?.staleApplying) {
    tone = 'text-ops-rose';
    label = '✕ 升级中失联';
    detail = '恢复后自动对账';
  } else if (active?.status === 'applying') {
    tone = 'text-ops-info';
    label = '◐ 切换中';
    detail = '收银会短暂中断';
  } else if (active) {
    tone = 'text-ops-accent-soft';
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
    tone = 'text-ops-accent-soft';
    label = '◌ 已暂停升级';
    detail = '回滚后自动暂停';
  } else if (store.latestTask?.status === 'failed') {
    tone = 'text-ops-rose';
    label = '✕ 上次失败';
  } else if (store.installStatus !== 'claimed') {
    label = '○ 未认领店机';
  } else if (newestReleaseId && store.currentReleaseId === newestReleaseId) {
    tone = 'text-ops-success';
    label = '● 已是最新';
  } else if (newestReleaseId && store.online) {
    tone = 'text-ops-text-soft';
    label = '● 可升级';
  }
  return (
    <div className="whitespace-nowrap">
      <div className={`font-medium tabular-nums ${tone}`}>{label}</div>
      <div className="mt-0.5 flex h-4 items-center text-ops-subtle">{detail}</div>
    </div>
  );
}

export function OnlineCell({ store }: { store: FleetStoreRow }) {
  return (
    <div className="whitespace-nowrap">
      <div
        className={`flex items-center gap-1.5 font-medium ${store.online ? 'text-ops-success' : 'text-ops-subtle'}`}
      >
        <span className={`h-2 w-2 rounded-full ${store.online ? 'bg-emerald-400' : 'bg-zinc-500'}`} />
        {store.online ? '在线' : '离线'}
      </div>
      <div className="mt-0.5 tabular-nums text-ops-subtle">{formatRelative(store.lastSeenAt)}</div>
    </div>
  );
}

export function VersionCell({ store }: { store: FleetStoreRow }) {
  // Only a running task will change the version; a target left from an earlier dispatch will not.
  const pending = store.activeTask?.targetReleaseId ?? null;
  return (
    <div className="min-w-0 font-mono">
      <div className="truncate text-ops-text" title={store.currentReleaseId ?? undefined}>
        {store.currentReleaseId || '未上报'}
      </div>
      <div
        className={`mt-0.5 truncate ${pending ? 'text-ops-accent-soft' : 'text-ops-faint'}`}
        title={pending ?? undefined}
      >
        {pending ? `→ ${pending}` : '—'}
      </div>
    </div>
  );
}

export function StoreActions({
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
  onConfirm: (action: PendingUpgradeAction) => void;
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
