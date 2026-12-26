import type { FleetReleaseDto } from '@/lib/fleet-upgrades';

type Release = Pick<FleetReleaseDto, 'releaseId' | 'signed'>;

/** What "up to date" means: `releases` is newest first; unsigned ones cannot be dispatched. */
export function newestSignedReleaseId(releases: Release[]): string | null {
  return releases.find((r) => r.signed)?.releaseId ?? null;
}

/**
 * Sole rule for the version Ops is about to send: what the operator picked, otherwise the newest
 * signed release.
 */
export function resolveTargetReleaseId(
  releases: Release[],
  pickedReleaseId: string | null,
): string {
  if (pickedReleaseId && releases.some((r) => r.releaseId === pickedReleaseId)) return pickedReleaseId;
  return newestSignedReleaseId(releases) ?? '';
}
