import { isDependencyFailure } from './dependency-unavailable';

/** Shared by kitchen + waiter board / table detail / kitchen prep failure handling. */
export type StaffBoardFetchFailureKind = 'unauthorized' | 'network' | 'failed';

/** Non-401 subset rendered in staff load notices (never triggers sign-out). */
export type StaffBoardLoadFailureReason = Exclude<StaffBoardFetchFailureKind, 'unauthorized'>;

/**
 * HTTP 401 → session-exit; transport/timeout/502·503·504/`dependency_unavailable` → network;
 * other 4xx/5xx → retryable failed. Accepts a bare status number or an Error/{ status, code }.
 */
export function classifyStaffBoardFetchFailure(err: unknown): StaffBoardFetchFailureKind {
  const status =
    typeof err === 'number'
      ? err
      : typeof err === 'object' && err !== null && 'status' in err
        ? Number((err as { status?: unknown }).status)
        : NaN;
  if (status === 401) return 'unauthorized';
  if (status === 502 || status === 503 || status === 504) return 'network';
  if (isDependencyFailure(err)) return 'network';
  return 'failed';
}
