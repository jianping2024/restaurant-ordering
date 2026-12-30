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
 * Sole dashboard reservation read model (one provider in the store layout): the top-nav
 * badge, the «新预订» banner and the 「预订」 page all read this — none subscribes on its own.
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
  /** Bumps when a reload brings a reservation id not seen before (banner highlight). */
  arrivalSeq: number;
  soundEnabled: boolean;
  setSoundEnabled: (enabled: boolean) => void;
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

/** Top bar badge — does not import the realtime-heavy provider module. */
export function useReservationsNewCount(): number {
  const ctx = useContext(ReservationsContext);
  return ctx?.enabled ? ctx.newCount : 0;
}
