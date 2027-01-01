'use client';

import { useCallback, useEffect } from 'react';
import { CheckoutPrintAskController } from '@/components/dashboard/checkout/CheckoutPrintAskController';
import type { CheckoutPrintAsk } from '@/components/dashboard/checkout/CheckoutPrintChoiceDialog';
import {
  clearPendingCheckoutPrintAskForOtherStore,
  clearPendingCheckoutPrintAskIfMatch,
  usePendingCheckoutPrintAsk,
} from '@/lib/checkout-print-ask-store';

/**
 * Global post-payment print/auto-invoice host mounted at the store layout level.
 * Stays mounted even if staff navigates away from `/checkout` right after collecting.
 */
export function GlobalCheckoutPrintAskHost({
  restaurantId,
  restaurantSlug,
  enabled,
}: {
  restaurantId: string;
  restaurantSlug: string;
  enabled: boolean;
}) {
  const ask = usePendingCheckoutPrintAsk(restaurantId);

  useEffect(() => {
    clearPendingCheckoutPrintAskForOtherStore(restaurantId);
  }, [restaurantId]);

  const handleDone = useCallback((forAsk: CheckoutPrintAsk) => {
    clearPendingCheckoutPrintAskIfMatch(forAsk);
  }, []);

  if (!enabled) return null;

  return (
    <CheckoutPrintAskController
      ask={ask}
      restaurantSlug={restaurantSlug}
      onDone={handleDone}
    />
  );
}
