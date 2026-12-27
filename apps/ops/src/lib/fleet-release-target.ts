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

/** Sole rule for whether a store may be upgraded to a release; the text is shown to the operator. */
export function upgradeBlockReason(current: ReleaseAge | undefined, target: Release): string | null {
  const blocked = releaseBlockReason(target);
  if (blocked) return blocked;
  if (!hasReachedRelease(current, target)) return null;
  return current?.releaseId === target.releaseId ? '门店已是该版本' : '门店的版本比它新，不能升级到旧版本';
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
