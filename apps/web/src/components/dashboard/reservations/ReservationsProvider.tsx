'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useDashboardQueueBadges } from '@/components/dashboard/DashboardQueueBadgesProvider';
import {
  ReservationsContext,
  type ReservationsLoadStatus,
} from '@/components/dashboard/reservations/reservations-context';
import { restaurantApiPath } from '@/lib/dashboard-store-routes';
import type { RestaurantBusinessHours } from '@/lib/restaurant-business-hours';
import {
  RESERVATION_DEFAULT_DURATION_MINUTES,
  type AssignableTable,
  type BuffetTimeSlotWindow,
} from '@/lib/reservations/reservation-table-assignment';
import type { ReservationRow } from '@/lib/reservations/reservation-rules';
import { createClient } from '@/lib/supabase/client';

const ReservationsRealtime = dynamic(
  () =>
    import('@/components/dashboard/reservations/ReservationsRealtime').then(
      (m) => m.ReservationsRealtime,
    ),
  { ssr: false },
);

type ListResponse = {
  today?: string;
  online_paused?: boolean;
  reservations?: ReservationRow[];
  tables?: AssignableTable[];
  is_buffet_store?: boolean;
  default_duration_minutes?: number;
  buffet_time_slots?: BuffetTimeSlotWindow[];
  hours?: RestaurantBusinessHours;
  error?: string;
};

type Props = {
  restaurantId: string;
  restaurantSlug: string;
  /** `dashboard.reservations.view` + Pro `online_reservation`. */
  enabled: boolean;
  children: ReactNode;
};

/**
 * Route-scoped reservation detail provider mounted only under `/dashboard/r/[slug]/reservations`.
 * Subscribes only to `reservation_tables`; `reservations` Realtime, badges, banner, and voice alert
 * live in `DashboardQueueBadgesProvider`.
 */
export function ReservationsProvider({ restaurantId, restaurantSlug, enabled, children }: Props) {
  const { reservationsChangeSeq, refreshBadges } = useDashboardQueueBadges();
  const [status, setStatus] = useState<ReservationsLoadStatus>(enabled ? 'loading' : 'ready');
  const [today, setToday] = useState<string | null>(null);
  const [reservations, setReservations] = useState<ReservationRow[]>([]);
  const [tables, setTables] = useState<AssignableTable[]>([]);
  const [isBuffetStore, setIsBuffetStore] = useState(false);
  const [defaultDurationMinutes, setDefaultDurationMinutes] = useState(
    RESERVATION_DEFAULT_DURATION_MINUTES,
  );
  const [buffetTimeSlots, setBuffetTimeSlots] = useState<BuffetTimeSlotWindow[]>([]);
  const [hours, setHours] = useState<RestaurantBusinessHours | null>(null);
  const [onlinePaused, setOnlinePaused] = useState(false);

  const reloadSeqRef = useRef(0);
  const lastSeenChangeSeqRef = useRef(reservationsChangeSeq);
  const supabase = useMemo(() => createClient(), []);

  const reload = useCallback(async () => {
    if (!enabled) return;
    const seq = ++reloadSeqRef.current;
    try {
      const res = await fetch(restaurantApiPath(restaurantSlug, '/reservations'), {
        credentials: 'include',
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => ({}))) as ListResponse;
      if (seq !== reloadSeqRef.current) return;
      if (!res.ok || !Array.isArray(data.reservations)) {
        setStatus((prev) => (prev === 'ready' ? prev : 'failed'));
        return;
      }
      setReservations(data.reservations);
      if (Array.isArray(data.tables)) setTables(data.tables);
      if (typeof data.is_buffet_store === 'boolean') setIsBuffetStore(data.is_buffet_store);
      if (typeof data.default_duration_minutes === 'number') {
        setDefaultDurationMinutes(data.default_duration_minutes);
      }
      if (Array.isArray(data.buffet_time_slots)) setBuffetTimeSlots(data.buffet_time_slots);
      if (data.hours) setHours(data.hours);
      setToday(data.today ?? null);
      setOnlinePaused(data.online_paused === true);
      setStatus('ready');
    } catch {
      if (seq !== reloadSeqRef.current) return;
      setStatus((prev) => (prev === 'ready' ? prev : 'failed'));
    }
  }, [enabled, restaurantSlug]);

  useEffect(() => {
    void reload();
    return () => {
      reloadSeqRef.current += 1;
    };
  }, [reload]);

  useEffect(() => {
    if (reservationsChangeSeq === lastSeenChangeSeqRef.current) return;
    lastSeenChangeSeqRef.current = reservationsChangeSeq;
    void reload();
  }, [reservationsChangeSeq, reload]);

  const applyReservation = useCallback(
    (row: ReservationRow) => {
      setReservations((prev) => prev.map((item) => (item.id === row.id ? row : item)));
      void refreshBadges();
    },
    [refreshBadges],
  );

  const value = useMemo(
    () => ({
      enabled,
      status,
      today,
      reservations,
      tables,
      isBuffetStore,
      defaultDurationMinutes,
      buffetTimeSlots,
      hours,
      newCount: reservations.filter((row) => row.status === 'new').length,
      onlinePaused,
      reload,
      applyReservation,
      setOnlinePaused,
    }),
    [
      enabled,
      status,
      today,
      reservations,
      tables,
      isBuffetStore,
      defaultDurationMinutes,
      buffetTimeSlots,
      hours,
      onlinePaused,
      reload,
      applyReservation,
    ],
  );

  return (
    <ReservationsContext.Provider value={value}>
      {enabled ? (
        <ReservationsRealtime
          supabase={supabase}
          restaurantId={restaurantId}
          enabled={enabled}
          onRefresh={() => {
            void reload();
          }}
        />
      ) : null}
      {children}
    </ReservationsContext.Provider>
  );
}
