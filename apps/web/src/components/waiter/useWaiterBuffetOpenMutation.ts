'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { showToast } from '@/components/ui/Toast';
import { WAITER_TEXT } from '@/components/waiter/waiter-messages';
import {
  BUFFET_OPEN_ALREADY_OPEN,
  buffetOpenSubmitBlockReason,
  buffetWaiterOpenIntentFromSession,
  postWaiterBuffetOpenAndCommit,
} from '@/lib/waiter-buffet-open-submit';
import {
  toastBuffetGuestCountViolation,
  toastWaiterBuffetOpenFailure,
} from '@/lib/waiter-buffet-open-failure-toast';
import {
  buffetDraftClearsHeadcount,
  buffetDraftReducesHeadcount,
  buffetGuestCountViolation,
  parseBuffetGuestCountViolation,
  type BuffetGuestRule,
  type TableBuffetSelection,
} from '@/lib/buffet-order';
import type { UILanguage } from '@/lib/i18n';
import type { WaiterTablePageModel } from '@/lib/waiter-table-detail-types';
import type { Order } from '@/types';

/** Occupied-table headcount: debounce −/+ taps into one intent=save POST. */
const BUFFET_GUEST_AUTOSAVE_DEBOUNCE_MS = 400;

export type WaiterBuffetOpenMutationResult =
  | { kind: 'success'; model: WaiterTablePageModel }
  | { kind: 'already_open' }
  | { kind: 'blocked' }
  | { kind: 'failed' };

/** explicit = cold open confirm (toasts); silent = occupied autosave (fail toasts only). */
export type WaiterBuffetPersistFeedback = 'explicit' | 'silent';

type Params = {
  lang: UILanguage;
  restaurantSlug: string;
  tableId: string;
  orders: Array<Pick<Order, 'items' | 'status'>>;
  /** The table's one buffet draft; null when no package is picked. */
  draft: TableBuffetSelection | null;
  hasOpenSession: boolean;
  editorReady: boolean;
  /** Draft package's minimum + rule side toggles (`buffetGuestRuleForDraft`). */
  guestRule: BuffetGuestRule | null;
  /** Local or server headcount-rule rejection (after its toast) — e.g. drop the edit. */
  onGuestCountRejected?: () => void;
  /**
   * Occupied table: `scheduleAutosave` (called only from a −/+ tap) persists after debounce.
   * Cold open / board sheet: false — only explicit submit.
   */
  autosave?: boolean;
  /**
   * Autosave held because the edit would clear an occupied table's headcount to 0.
   * Caller confirms (`submit`) or discards the edit.
   */
  onZeroHeadcountHeld?: () => void;
  /**
   * Autosave held because the edit reduces adult or child headcount (still > 0).
   * Caller confirms (`submit`) or discards the edit.
   */
  onHeadcountDecrementHeld?: () => void;
  onSuccess?: (model: WaiterTablePageModel) => void;
  onStaleConflict?: () => void | Promise<void>;
  /** Fires whenever a debounced tap or in-flight save starts or settles. */
  onLocalEditActiveChange?: (active: boolean) => void;
};

/**
 * Sole client persist for POST …/staff/waiter/buffet (confirm open + occupied autosave).
 * Board sheet and table detail both use this hook — no parallel applyBuffetToTable.
 */
export function useWaiterBuffetOpenMutation({
  lang,
  restaurantSlug,
  tableId,
  orders,
  draft,
  hasOpenSession,
  editorReady,
  guestRule,
  onGuestCountRejected,
  autosave = false,
  onZeroHeadcountHeld,
  onHeadcountDecrementHeld,
  onSuccess,
  onStaleConflict,
  onLocalEditActiveChange,
}: Params) {
  const t = WAITER_TEXT[lang];
  const [submitting, setSubmitting] = useState(false);

  const ordersRef = useRef(orders);
  const draftRef = useRef(draft);
  const hasOpenSessionRef = useRef(hasOpenSession);
  const editorReadyRef = useRef(editorReady);
  const guestRuleRef = useRef(guestRule);
  const onGuestCountRejectedRef = useRef(onGuestCountRejected);
  const autosaveRef = useRef(autosave);
  const onZeroHeadcountHeldRef = useRef(onZeroHeadcountHeld);
  const onHeadcountDecrementHeldRef = useRef(onHeadcountDecrementHeld);
  const onSuccessRef = useRef(onSuccess);
  const onStaleConflictRef = useRef(onStaleConflict);
  const onLocalEditActiveChangeRef = useRef(onLocalEditActiveChange);
  const inFlightRef = useRef(false);
  const retriggerRef = useRef(false);

  ordersRef.current = orders;
  draftRef.current = draft;
  hasOpenSessionRef.current = hasOpenSession;
  editorReadyRef.current = editorReady;
  guestRuleRef.current = guestRule;
  onGuestCountRejectedRef.current = onGuestCountRejected;
  autosaveRef.current = autosave;
  onZeroHeadcountHeldRef.current = onZeroHeadcountHeld;
  onHeadcountDecrementHeldRef.current = onHeadcountDecrementHeld;
  onSuccessRef.current = onSuccess;
  onStaleConflictRef.current = onStaleConflict;
  onLocalEditActiveChangeRef.current = onLocalEditActiveChange;

  const autosaveTimerRef = useRef<number | null>(null);
  const syncLocalEditActive = useCallback(() => {
    onLocalEditActiveChangeRef.current?.(
      autosaveTimerRef.current != null || inFlightRef.current,
    );
  }, []);

  const persist = useCallback(
    async (feedback: WaiterBuffetPersistFeedback): Promise<WaiterBuffetOpenMutationResult> => {
      if (inFlightRef.current) {
        retriggerRef.current = true;
        return { kind: 'blocked' };
      }

      inFlightRef.current = true;
      setSubmitting(true);
      syncLocalEditActive();
      let outcome: WaiterBuffetOpenMutationResult = { kind: 'blocked' };

      try {
        do {
          retriggerRef.current = false;
          const blockReason = buffetOpenSubmitBlockReason(
            ordersRef.current,
            draftRef.current,
            editorReadyRef.current,
            hasOpenSessionRef.current,
            guestRuleRef.current,
          );
          if (blockReason?.code === 'editor_not_ready') {
            if (feedback === 'explicit') showToast(t.buffetNoRule, 'error');
            outcome = { kind: 'blocked' };
            break;
          }
          if (blockReason && blockReason.code !== 'unchanged') {
            toastBuffetGuestCountViolation(t, blockReason);
            onGuestCountRejectedRef.current?.();
            outcome = { kind: 'blocked' };
            break;
          }
          const buffet = draftRef.current;
          if (blockReason?.code === 'unchanged' || !buffet) {
            outcome = { kind: 'blocked' };
            break;
          }

          const result = await postWaiterBuffetOpenAndCommit({
            restaurantSlug,
            tableId,
            buffet,
            intent: buffetWaiterOpenIntentFromSession(hasOpenSessionRef.current),
          });

          if (!result.ok) {
            toastWaiterBuffetOpenFailure(t, result);
            if (parseBuffetGuestCountViolation(result.code, result.message)) {
              onGuestCountRejectedRef.current?.();
            }
            if (result.code === BUFFET_OPEN_ALREADY_OPEN) {
              await onStaleConflictRef.current?.();
              outcome = { kind: 'already_open' };
              break;
            }
            if (result.status === 409) {
              await onStaleConflictRef.current?.();
            }
            outcome = { kind: 'failed' };
            break;
          }

          onSuccessRef.current?.(result.model);
          if (feedback === 'explicit') {
            showToast(t.actionSuccess, 'success');
          }
          outcome = { kind: 'success', model: result.model };
        } while (retriggerRef.current);
      } finally {
        inFlightRef.current = false;
        setSubmitting(false);
        syncLocalEditActive();
      }

      return outcome;
    },
    [restaurantSlug, syncLocalEditActive, t, tableId],
  );

  const submit = useCallback(
    () => persist('explicit'),
    [persist],
  );

  const cancelAutosave = useCallback(() => {
    if (autosaveTimerRef.current == null) return;
    window.clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = null;
    syncLocalEditActive();
  }, [syncLocalEditActive]);

  /**
   * Sole autosave trigger — call only from a user −/+ tap. Loads, refreshes and
   * Realtime realigns never save (they can briefly paint a draft that lags orders).
   */
  const scheduleAutosave = useCallback(() => {
    if (!autosaveRef.current) return;
    if (autosaveTimerRef.current != null) {
      window.clearTimeout(autosaveTimerRef.current);
    }
    autosaveTimerRef.current = window.setTimeout(() => {
      autosaveTimerRef.current = null;
      if (!autosaveRef.current) {
        syncLocalEditActive();
        return;
      }
      // Headcount rule first: with a minimum > 0 the「人数改为 0？」hold never shows.
      const draftNow = draftRef.current;
      const violation =
        draftNow && guestRuleRef.current
          ? buffetGuestCountViolation({
              ...guestRuleRef.current,
              adults: draftNow.adults,
              children: draftNow.children,
            })
          : null;
      if (violation) {
        syncLocalEditActive();
        toastBuffetGuestCountViolation(t, violation);
        onGuestCountRejectedRef.current?.();
        return;
      }
      if (
        buffetDraftClearsHeadcount(ordersRef.current, draftRef.current)
      ) {
        syncLocalEditActive();
        onZeroHeadcountHeldRef.current?.();
        return;
      }
      if (
        buffetDraftReducesHeadcount(ordersRef.current, draftRef.current)
      ) {
        syncLocalEditActive();
        onHeadcountDecrementHeldRef.current?.();
        return;
      }
      void persist('silent');
    }, BUFFET_GUEST_AUTOSAVE_DEBOUNCE_MS);
    syncLocalEditActive();
  }, [persist, syncLocalEditActive, t]);

  // A pending tap belongs to this table only; drop it on table switch / unmount / autosave off.
  useEffect(() => cancelAutosave, [cancelAutosave, tableId]);
  useEffect(() => {
    if (!autosave) cancelAutosave();
  }, [autosave, cancelAutosave]);

  return { submitting, submit, scheduleAutosave };
}
