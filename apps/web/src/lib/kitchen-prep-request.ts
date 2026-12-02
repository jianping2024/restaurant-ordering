/**
 * Sole kitchen prep write-path deadline: POST prep (+ follow-up board refresh) must finish
 * or abort so the prep spinner cannot stick forever on weak Android KDS.
 */
export const KITCHEN_PREP_REQUEST_TIMEOUT_MS = 20_000;

/** One AbortSignal covering a single prep attempt (fetch + board reconcile). */
export function kitchenPrepRequestSignal(
  timeoutMs: number = KITCHEN_PREP_REQUEST_TIMEOUT_MS,
): AbortSignal {
  return AbortSignal.timeout(timeoutMs);
}

export function isKitchenPrepRequestTimeout(err: unknown): boolean {
  if (typeof DOMException !== 'undefined' && err instanceof DOMException) {
    return err.name === 'AbortError' || err.name === 'TimeoutError';
  }
  if (err instanceof Error) {
    return err.name === 'AbortError' || err.name === 'TimeoutError';
  }
  return false;
}
