'use client';

import dynamic from 'next/dynamic';
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ReservationsContext,
  type ReservationsLoadStatus,
} from '@/components/dashboard/reservations/reservations-context';
import { restaurantApiPath } from '@/lib/dashboard-store-routes';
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
  const [onlinePaused, setOnlinePaused] = useState(false);
  const [arrivalSeq, setArrivalSeq] = useState(0);
  const seenIdsRef = useRef<Set<string> | null>(null);
  const reloadSeqRef = useRef(0);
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
      const rows = data.reservations;
      const seen = seenIdsRef.current;
      if (seen && rows.some((row) => row.status === 'new' && !seen.has(row.id))) {
        setArrivalSeq((n) => n + 1);
      }
      seenIdsRef.current = new Set(rows.map((row) => row.id));
      setReservations(rows);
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
      newCount: reservations.filter((row) => row.status === 'new').length,
      onlinePaused,
      arrivalSeq,
      reload,
      applyReservation,
      setOnlinePaused,
    }),
    [enabled, status, today, reservations, onlinePaused, arrivalSeq, reload, applyReservation],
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
