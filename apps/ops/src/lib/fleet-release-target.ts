import type { FleetReleaseDto } from '@/lib/fleet-upgrades';

/**
 * Sole rule for the version Ops is about to send: what the operator picked, otherwise the newest
 * signed release (`releases` is newest first; unsigned ones cannot be dispatched).
 */
export function resolveTargetReleaseId(
  releases: Pick<FleetReleaseDto, 'releaseId' | 'signed'>[],
  pickedReleaseId: string | null,
): string {
  if (pickedReleaseId && releases.some((r) => r.releaseId === pickedReleaseId)) return pickedReleaseId;
  return releases.find((r) => r.signed)?.releaseId ?? '';
}
