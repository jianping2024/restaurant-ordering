'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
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
import {
  loadReservationSoundEnabled,
  playReservationAlertSound,
  saveReservationSoundEnabled,
  unlockReservationAlertSound,
} from '@/lib/reservations/reservation-alert-sound';
import type { ReservationRow } from '@/lib/reservations/reservation-rules';
import { createClient } from '@/lib/supabase/client';
import { useRestaurantStaffEntryReconcile } from '@/lib/use-restaurant-staff-entry-reconcile';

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
 * Store-layout provider: Realtime on `reservations` is only a doorbell → one GET of the list;
 * entry / visibility / focus reconcile catches up after a hidden tab. No interval polling.
 */
export function ReservationsProvider({ restaurantId, restaurantSlug, enabled, children }: Props) {
  const [status, setStatus] = useState<ReservationsLoadStatus>('loading');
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
  const [arrivalSeq, setArrivalSeq] = useState(0);
  const [soundEnabled, setSoundEnabledState] = useState(true);
  const seenIdsRef = useRef<Set<string> | null>(null);
  const lastPlayedArrivalRef = useRef(0);
  const reloadSeqRef = useRef(0);
  const supabase = useMemo(() => createClient(), []);

  useEffect(() => {
    setSoundEnabledState(loadReservationSoundEnabled());
  }, []);

  const setSoundEnabled = useCallback((next: boolean) => {
    setSoundEnabledState(next);
    saveReservationSoundEnabled(next);
    if (next) unlockReservationAlertSound();
  }, []);

  useEffect(() => {
    if (!enabled || !soundEnabled) return;
    const unlock = () => {
      unlockReservationAlertSound();
    };
    window.addEventListener('pointerdown', unlock, { capture: true, passive: true, once: true });
    window.addEventListener('keydown', unlock, { capture: true, passive: true, once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock, { capture: true });
      window.removeEventListener('keydown', unlock, { capture: true });
    };
  }, [enabled, soundEnabled]);

  useEffect(() => {
    if (!enabled || !soundEnabled || arrivalSeq === 0) return;
    if (arrivalSeq === lastPlayedArrivalRef.current) return;
    lastPlayedArrivalRef.current = arrivalSeq;
    playReservationAlertSound();
  }, [arrivalSeq, enabled, soundEnabled]);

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
      const rows = data.reservations;
      const seen = seenIdsRef.current;
      if (seen && rows.some((row) => row.status === 'new' && !seen.has(row.id))) {
        setArrivalSeq((n) => n + 1);
      }
      seenIdsRef.current = new Set(rows.map((row) => row.id));
      setReservations(rows);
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

  useRestaurantStaffEntryReconcile(enabled, reload);

  const applyReservation = useCallback((row: ReservationRow) => {
    setReservations((prev) => prev.map((item) => (item.id === row.id ? row : item)));
  }, []);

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
      arrivalSeq,
      soundEnabled,
      setSoundEnabled,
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
      arrivalSeq,
      soundEnabled,
      setSoundEnabled,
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
