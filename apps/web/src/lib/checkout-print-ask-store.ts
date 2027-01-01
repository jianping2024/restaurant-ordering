'use client';

import { useSyncExternalStore } from 'react';
import type { CheckoutPrintAsk } from '@/components/dashboard/checkout/CheckoutPrintChoiceDialog';

export type PendingCheckoutPrintAskRecord = {
  restaurantId: string;
  ask: CheckoutPrintAsk;
};

/**
 * Sole post-payment print question store.
 * Survives route/provider remounts (RSC soft refresh, leaving `/checkout`, Fast Refresh)
 * and is scoped by `restaurantId` so an ask from store A can never bleed into store B.
 */
let pendingRecord: PendingCheckoutPrintAskRecord | null = null;
const listeners = new Set<() => void>();

function notifyListeners(): void {
  if (typeof window !== 'undefined') {
    (window as unknown as { __mesaPrintAsk?: CheckoutPrintAsk | null }).__mesaPrintAsk =
      pendingRecord?.ask ?? null;
  }
  listeners.forEach((listener) => listener());
}

export function subscribeCheckoutPrintAsk(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function readPendingCheckoutPrintAskRecord(): PendingCheckoutPrintAskRecord | null {
  return pendingRecord;
}

export function readPendingCheckoutPrintAsk(restaurantId?: string): CheckoutPrintAsk | null {
  if (!pendingRecord) return null;
  if (restaurantId !== undefined && pendingRecord.restaurantId !== restaurantId) return null;
  return pendingRecord.ask;
}

export function writePendingCheckoutPrintAsk(
  restaurantId: string,
  ask: CheckoutPrintAsk | null,
): void {
  pendingRecord = ask ? { restaurantId, ask } : null;
  notifyListeners();
}

/**
 * Conditional clear for async `onDone(forAsk)` callbacks:
 * clears only when the active record is still the exact ask that finished,
 * so a late callback after switching stores cannot wipe the new store's ask.
 */
export function clearPendingCheckoutPrintAskIfMatch(forAsk: CheckoutPrintAsk): void {
  if (!pendingRecord || pendingRecord.ask !== forAsk) return;
  pendingRecord = null;
  notifyListeners();
}

export function clearPendingCheckoutPrintAskForOtherStore(restaurantId: string): void {
  if (!pendingRecord || pendingRecord.restaurantId === restaurantId) return;
  pendingRecord = null;
  notifyListeners();
}

export function usePendingCheckoutPrintAsk(restaurantId: string): CheckoutPrintAsk | null {
  const record = useSyncExternalStore(
    subscribeCheckoutPrintAsk,
    readPendingCheckoutPrintAskRecord,
    () => null,
  );
  if (!record || record.restaurantId !== restaurantId) return null;
  return record.ask;
}
