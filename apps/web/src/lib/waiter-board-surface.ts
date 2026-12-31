import type {
  StaffBoardFetchFailureKind,
  StaffBoardLoadFailureReason,
} from '@/lib/staff-board-fetch-failure';
import type { WaiterBoardFetchScope } from '@/lib/waiter-board-live';

/**
 * Single surface representation for waiter board cold/list hydration.
 * Do not pair a separate ready-flag + error + offline boolean — that allows illegal combos.
 */
export type WaiterBoardSurface =
  | { phase: 'loading' }
  | { phase: 'failed'; reason: StaffBoardLoadFailureReason }
  | { phase: 'ready'; staleReason: StaffBoardLoadFailureReason | null };

export function initialWaiterBoardSurface(hasFloorStatic: boolean): WaiterBoardSurface {
  return hasFloorStatic ? { phase: 'ready', staleReason: null } : { phase: 'loading' };
}

/** Cold start / retry: show loading chrome while refresh runs from failed. */
export function surfaceForRefreshStart(surface: WaiterBoardSurface): WaiterBoardSurface {
  return surface.phase === 'failed' ? { phase: 'loading' } : surface;
}

export function surfaceAfterRefreshSuccess(
  scope: WaiterBoardFetchScope,
  current: WaiterBoardSurface,
): WaiterBoardSurface {
  if (scope === 'full') return { phase: 'ready', staleReason: null };
  if (current.phase === 'ready') return { phase: 'ready', staleReason: null };
  return current;
}

/** Ready stays ready with `staleReason` (keeps floor visible); cold path becomes failed. */
export function surfaceAfterRefreshFailure(
  current: WaiterBoardSurface,
  kind: StaffBoardFetchFailureKind,
): WaiterBoardSurface | 'auth-exit' {
  if (kind === 'unauthorized') return 'auth-exit';
  if (current.phase === 'ready') return { phase: 'ready', staleReason: kind };
  return { phase: 'failed', reason: kind };
}
