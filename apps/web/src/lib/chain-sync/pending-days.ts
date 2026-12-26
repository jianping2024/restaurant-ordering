import type { ChainSyncState } from '@mesa/shared';

/** A bill can commit shortly after its own closing time, so re-read days changed just before a snapshot. */
const COMMIT_MARGIN_MS = 2 * 60_000;

export type BusinessDayChange = { businessDate: string; changedAt: string };

/** Days central lacks, or stored from a snapshot older than the store's last change. Newest first. */
export function pendingChainSyncDays(
  changes: readonly BusinessDayChange[],
  synced: ChainSyncState['days'],
): string[] {
  const sourceAt = new Map(synced.map((day) => [day.businessDate, Date.parse(day.sourceAt)]));
  return changes
    .filter(({ businessDate, changedAt }) => {
      const snapshot = sourceAt.get(businessDate);
      return snapshot === undefined || Date.parse(changedAt) > snapshot - COMMIT_MARGIN_MS;
    })
    .map(({ businessDate }) => businessDate)
    .sort((a, b) => b.localeCompare(a));
}
