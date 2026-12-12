'use client';

import { useMemo, useState } from 'react';
import {
  EMPTY_MENU_CALENDAR_CONFIG,
  resolveSessionMenuAvailabilityContext,
  type MenuAvailabilityContext,
  type MenuCalendarConfig,
  type MenuTimeSlot,
} from '@/lib/menu-time-slot';

/**
 * Guest/staff menu availability context (slot + calendar kind) for this table:
 * fixed by session `opened_at`; browse-only / takeaway → mount time.
 */
export function useSessionMenuAvailabilityContext(
  menuTimeSlots: readonly MenuTimeSlot[],
  sessionOpenedAt: string | null | undefined,
  timeZone: string,
  menuCalendarConfig: MenuCalendarConfig = EMPTY_MENU_CALENDAR_CONFIG,
): MenuAvailabilityContext {
  const [mountedAt] = useState(() => new Date());
  return useMemo(
    () =>
      resolveSessionMenuAvailabilityContext(
        menuTimeSlots,
        sessionOpenedAt,
        mountedAt,
        timeZone,
        menuCalendarConfig,
      ),
    [menuTimeSlots, sessionOpenedAt, mountedAt, timeZone, menuCalendarConfig],
  );
}
