import type { FleetReleaseDto } from '@/lib/fleet-upgrades';

export type Release = Pick<FleetReleaseDto, 'releaseId' | 'signed' | 'withdrawnAt' | 'createdAt'>;

/** Sole rule for whether a release may be sent to a store; the text is shown to the operator. */
export function releaseBlockReason(release: Pick<Release, 'signed' | 'withdrawnAt'>): string | null {
  if (release.withdrawnAt) return '该版本已停用';
  if (!release.signed) return '仅允许下发已签名的版本';
  return null;
}

type ReleaseAge = Pick<Release, 'releaseId' | 'createdAt'>;

/** Whether a store running `current` (undefined when that version is not registered) needs `target` no more. */
export function hasReachedRelease(current: ReleaseAge | undefined, target: ReleaseAge): boolean {
  if (!current) return false;
  return (
    current.releaseId === target.releaseId ||
    Date.parse(current.createdAt) > Date.parse(target.createdAt)
  );
}

/**
 * Sole rule for whether a store may be upgraded to a release; the text is shown to the operator.
 * `current` is undefined when the version it runs is not registered.
 */
export function upgradeBlockReason(
  store: { current: ReleaseAge | undefined; upgradesHeld: boolean },
  target: Release,
): string | null {
  const blocked = releaseBlockReason(target);
  if (blocked) return blocked;
  if (store.upgradesHeld) return '门店回滚后已暂停升级，先恢复升级';
  const { current } = store;
  if (!hasReachedRelease(current, target)) return null;
  return current?.releaseId === target.releaseId ? '门店已是该版本' : '门店的版本比它新，不能升级到旧版本';
}

/** Codes from the store's `rollback.sh --check`. */
const ROLLBACK_BLOCK_TEXTS: Record<string, string> = {
  no_previous: '店机上没有可以退回的上一版',
  image_missing: '店机上没有上一版的镜像',
  new_migrations: '数据库已更新，上一版不兼容；请发布修复版本',
  db_unreadable: '店机读不到数据库，暂时不能判断',
};

/**
 * Sole rule for whether a store may go back to the version before; the text is shown to the operator.
 * The store itself judges its files and database; `previous` is that version when it is registered.
 */
export function rollbackBlockReason(
  store: { previousReleaseId: string | null; rollbackBlock: string | null },
  previous: Release | undefined,
): string | null {
  if (store.rollbackBlock) return ROLLBACK_BLOCK_TEXTS[store.rollbackBlock] ?? '店机报告暂时不能回滚';
  if (!store.previousReleaseId) return '店机还没上报能否回滚（旧版店机升级后才会上报）';
  if (!previous) return '上一版没有登记';
  return releaseBlockReason(previous);
}

/** What "up to date" means: `releases` is newest first; blocked ones are skipped. */
export function newestDispatchableReleaseId(releases: Release[]): string | null {
  return releases.find((r) => !releaseBlockReason(r))?.releaseId ?? null;
}

/**
 * Sole rule for the version Ops is about to send: what the operator picked, otherwise the newest
 * dispatchable release.
 */
export function resolveTargetReleaseId(
  releases: Release[],
  pickedReleaseId: string | null,
): string {
  const picked = releases.find((r) => r.releaseId === pickedReleaseId);
  if (picked && !releaseBlockReason(picked)) return picked.releaseId;
  return newestDispatchableReleaseId(releases) ?? '';
}
