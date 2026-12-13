'use client';

import { useCallback, useEffect, useState } from 'react';
import type { CustomerOrderingAudience } from '@/lib/customer-ordering-audience';
import {
  hasSeenCustomerOrderingIntro,
  markCustomerOrderingIntroSeen,
  shouldShowCustomerOrderingIntro,
} from '@/lib/customer-ordering-intro-preference';
import type { GuestWelcomeConfig } from '@/lib/guest-welcome';

type Params = {
  restaurantSlug: string;
  audience: CustomerOrderingAudience;
  sessionResolved: boolean;
  welcomeConfig?: GuestWelcomeConfig | null;
};

export function useCustomerOrderingIntro({
  restaurantSlug,
  audience,
  sessionResolved,
  welcomeConfig,
}: Params) {
  const welcomeEnabled = Boolean(welcomeConfig?.enabled);

  // When custom welcome screen is enabled for guests, always show on frame 0 (no cache/skip)
  // until the guest explicitly taps the CTA button to enter the menu.
  const [visible, setVisible] = useState(() => welcomeEnabled && audience === 'guest');

  useEffect(() => {
    if (welcomeEnabled) {
      if (audience !== 'guest') setVisible(false);
      return;
    }

    if (!sessionResolved) return;
    const hasSeenIntro = hasSeenCustomerOrderingIntro(restaurantSlug);

    setVisible(
      shouldShowCustomerOrderingIntro({
        audience,
        sessionResolved,
        hasSeenIntro,
      }),
    );
  }, [audience, restaurantSlug, sessionResolved, welcomeEnabled]);

  const dismiss = useCallback(() => {
    if (!welcomeEnabled) {
      markCustomerOrderingIntroSeen(restaurantSlug);
    }
    setVisible(false);
  }, [restaurantSlug, welcomeEnabled]);

  return { visible, dismiss };
}
