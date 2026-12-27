import { isTerminalTaskStatus, type FleetTaskDto } from '@/lib/fleet-upgrades';

export type FleetTaskTimes = Pick<
  FleetTaskDto,
  'kind' | 'status' | 'createdAt' | 'claimedAt' | 'stagedAt' | 'applyingAt' | 'updatedAt'
>;

export type FleetTaskDuration = {
  totalSeconds: number;
  /** In order; the last one is still running while the task is. Empty when the steps were not recorded. */
  steps: { label: string; seconds: number }[];
};

/** Sole source of 耗时: from the click in Ops to the result, or to now. Null when there is nothing to time. */
export function fleetTaskDuration(task: FleetTaskTimes | null, nowMs: number): FleetTaskDuration | null {
  if (!task || task.status === 'cancelled') return null;
  const end = isTerminalTaskStatus(task.status) ? Date.parse(task.updatedAt) : nowMs;
  const between = (from: number, to: number) => Math.max(0, Math.round((to - from) / 1000));
  const created = Date.parse(task.createdAt);

  // Tasks from before the times were recorded: their steps cannot be told apart.
  const recorded = task.kind === 'rollback' || task.status === 'queued' || task.claimedAt !== null;
  const reached = [
    // A rollback downloads nothing: it goes from waiting straight to switching.
    { label: task.kind === 'rollback' ? '等切换' : '等领取', at: task.createdAt },
    { label: '下载', at: task.claimedAt },
    { label: '等切换', at: task.stagedAt },
    { label: '切换', at: task.applyingAt },
  ].flatMap(({ label, at }) => (at ? [{ label, at: Date.parse(at) }] : []));

  return {
    totalSeconds: between(created, end),
    steps: recorded
      ? reached.map(({ label, at }, i) => ({ label, seconds: between(at, reached[i + 1]?.at ?? end) }))
      : [],
  };
}
