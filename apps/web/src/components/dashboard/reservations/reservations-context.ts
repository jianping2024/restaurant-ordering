'use client';

import { createContext, useContext } from 'react';
import type { RestaurantBusinessHours } from '@/lib/restaurant-business-hours';
import type {
  AssignableTable,
  BuffetTimeSlotWindow,
} from '@/lib/reservations/reservation-table-assignment';
import type { ReservationRow } from '@/lib/reservations/reservation-rules';

export type ReservationsLoadStatus = 'loading' | 'ready' | 'failed';

/**
 * Route-scoped reservation detail model mounted only under `/dashboard/r/[slug]/reservations`.
 * Nav badge, banner, arrival voice alert, and `reservations` Realtime live in `DashboardQueueBadgesProvider`.
 */
type ReservationsContextValue = {
  enabled: boolean;
  status: ReservationsLoadStatus;
  /** Store-local today (list starts here). */
  today: string | null;
  reservations: ReservationRow[];
  /** Assignable dining tables (takeaway & soft-deleted excluded). */
  tables: AssignableTable[];
  isBuffetStore: boolean;
  defaultDurationMinutes: number;
  buffetTimeSlots: BuffetTimeSlotWindow[];
  hours: RestaurantBusinessHours | null;
  /** Upcoming requests still `new`. */
  newCount: number;
  onlinePaused: boolean;
  reload: () => Promise<void>;
  /** Apply a row returned by a staff PATCH/PUT without waiting for the Realtime doorbell. */
  applyReservation: (row: ReservationRow) => void;
  setOnlinePaused: (paused: boolean) => void;
};

export const ReservationsContext = createContext<ReservationsContextValue | null>(null);

export function useReservations(): ReservationsContextValue {
  const ctx = useContext(ReservationsContext);
  if (!ctx) throw new Error('useReservations must be used within ReservationsProvider');
  return ctx;
}
