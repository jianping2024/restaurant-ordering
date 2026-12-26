import type { FleetReleaseDto } from '@/lib/fleet-upgrades';

type Release = Pick<FleetReleaseDto, 'releaseId' | 'signed' | 'withdrawnAt'>;

/** Sole rule for whether a release may be sent to a store; the text is shown to the operator. */
export function releaseBlockReason(release: Pick<Release, 'signed' | 'withdrawnAt'>): string | null {
  if (release.withdrawnAt) return '该版本已停用';
  if (!release.signed) return '仅允许下发已签名的版本';
  return null;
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
