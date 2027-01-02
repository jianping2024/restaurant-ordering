'use client';

import Link from 'next/link';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { usePathname } from 'next/navigation';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { useLanguage } from '@/components/providers/LanguageProvider';
import {
  createEmptyBadgeArrivalState,
  evaluateBadgeChannelArrival,
  type DashboardQueueBadgesResponse,
} from '@/lib/dashboard-queue-badges';
import { dashboardStoreHref, restaurantApiPath } from '@/lib/dashboard-store-routes';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getOnlineTakeawayMessages } from '@/lib/i18n/online-takeaway-messages';
import {
  loadTakeawaySoundEnabled,
  playTakeawayAlertSound,
  saveTakeawaySoundEnabled,
  unlockTakeawayAlertSound,
} from '@/lib/online-takeaway/online-takeaway-alert-sound';
import {
  loadReservationSoundEnabled,
  playReservationAlertSound,
  saveReservationSoundEnabled,
  unlockReservationAlertSound,
} from '@/lib/reservations/reservation-alert-sound';
import { createClient } from '@/lib/supabase/client';
import { useDebouncedPostgresRealtimeRefresh } from '@/lib/use-restaurant-realtime-refresh';
import {
  useRestaurantStaffEntryReconcile,
  type StaffEntryReconcileReason,
} from '@/lib/use-restaurant-staff-entry-reconcile';

const ATTENTION_REFRESH_COOLDOWN_MS = 5000;

export type DashboardQueueBadgesContextValue = {
  checkoutPendingCount: number;
  checkoutChangeSeq: number;
  reservationsEnabled: boolean;
  reservationsNewCount: number;
  reservationsArrivalSeq: number;
  reservationsChangeSeq: number;
  reservationsSoundEnabled: boolean;
  setReservationsSoundEnabled: (enabled: boolean) => void;
  onlineTakeawayPendingCount: number;
  onlineTakeawayChangeSeq: number;
  onlineTakeawaySoundEnabled: boolean;
  setOnlineTakeawaySoundEnabled: (enabled: boolean) => void;
  refreshBadges: () => Promise<void>;
};

const DashboardQueueBadgesContext =
  createContext<DashboardQueueBadgesContextValue | null>(null);

export function useDashboardQueueBadges(): DashboardQueueBadgesContextValue {
  const ctx = useContext(DashboardQueueBadgesContext);
  if (!ctx) {
    throw new Error('useDashboardQueueBadges must be used within DashboardQueueBadgesProvider');
  }
  return ctx;
}

type Props = {
  restaurantId: string;
  restaurantSlug: string;
  checkoutEnabled: boolean;
  reservationsEnabled: boolean;
  onlineTakeawayEnabled: boolean;
  children: ReactNode;
};

/**
 * Sole store-layout queue badge, banner, voice-alert, and Realtime layer
 * for checkout (`bill_splits`), reservations (`reservations`), and online takeaway
 * (`online_takeaway_orders`).
 */
export function DashboardQueueBadgesProvider({
  restaurantId,
  restaurantSlug,
  checkoutEnabled,
  reservationsEnabled,
  onlineTakeawayEnabled,
  children,
}: Props) {
  const enabled = checkoutEnabled || reservationsEnabled || onlineTakeawayEnabled;
  const [checkoutPendingCount, setCheckoutPendingCount] = useState(0);
  const [checkoutChangeSeq, setCheckoutChangeSeq] = useState(0);
  const [reservationsNewCount, setReservationsNewCount] = useState(0);
  const [reservationsArrivalSeq, setReservationsArrivalSeq] = useState(0);
  const [reservationsChangeSeq, setReservationsChangeSeq] = useState(0);
  const [reservationsSoundEnabled, setReservationsSoundEnabledState] = useState(true);
  const [onlineTakeawayPendingCount, setOnlineTakeawayPendingCount] = useState(0);
  const [onlineTakeawayChangeSeq, setOnlineTakeawayChangeSeq] = useState(0);
  const [onlineTakeawaySoundEnabled, setOnlineTakeawaySoundEnabledState] = useState(true);

  const reservationsSoundRef = useRef(true);
  const takeawaySoundRef = useRef(true);
  const requestSeqRef = useRef(0);
  const lastSuccessAtRef = useRef(0);
  const lastCheckoutCountRef = useRef<number | null>(null);
  const pendingForceNotifyRef = useRef<Set<'checkout' | 'reservations' | 'takeaway'>>(new Set());
  const reservationsArrivalRef = useRef(createEmptyBadgeArrivalState());
  const takeawayArrivalRef = useRef(createEmptyBadgeArrivalState());

  const checkoutEnabledRef = useRef(checkoutEnabled);
  checkoutEnabledRef.current = checkoutEnabled;
  const reservationsEnabledRef = useRef(reservationsEnabled);
  reservationsEnabledRef.current = reservationsEnabled;
  const onlineTakeawayEnabledRef = useRef(onlineTakeawayEnabled);
  onlineTakeawayEnabledRef.current = onlineTakeawayEnabled;

  // Reset per-store state and invalidate any in-flight badge request on store switch / unmount.
  useEffect(() => {
    requestSeqRef.current += 1;
    lastSuccessAtRef.current = 0;
    lastCheckoutCountRef.current = null;
    pendingForceNotifyRef.current.clear();
    reservationsArrivalRef.current = createEmptyBadgeArrivalState();
    takeawayArrivalRef.current = createEmptyBadgeArrivalState();
    setCheckoutPendingCount(0);
    setCheckoutChangeSeq(0);
    setReservationsNewCount(0);
    setReservationsArrivalSeq(0);
    setReservationsChangeSeq(0);
    setOnlineTakeawayPendingCount(0);
    setOnlineTakeawayChangeSeq(0);
    return () => {
      requestSeqRef.current += 1;
    };
  }, [restaurantId]);

  useEffect(() => {
    const initialReservation = loadReservationSoundEnabled();
    setReservationsSoundEnabledState(initialReservation);
    reservationsSoundRef.current = initialReservation;

    const initialTakeaway = loadTakeawaySoundEnabled();
    setOnlineTakeawaySoundEnabledState(initialTakeaway);
    takeawaySoundRef.current = initialTakeaway;
  }, []);

  const setReservationsSoundEnabled = useCallback((next: boolean) => {
    setReservationsSoundEnabledState(next);
    reservationsSoundRef.current = next;
    saveReservationSoundEnabled(next);
    if (next) unlockReservationAlertSound();
  }, []);

  const setOnlineTakeawaySoundEnabled = useCallback((next: boolean) => {
    setOnlineTakeawaySoundEnabledState(next);
    takeawaySoundRef.current = next;
    saveTakeawaySoundEnabled(next);
    if (next) unlockTakeawayAlertSound();
  }, []);

  useEffect(() => {
    const unlockReservation = reservationsEnabled && reservationsSoundEnabled;
    const unlockTakeaway = onlineTakeawayEnabled && onlineTakeawaySoundEnabled;
    if (!unlockReservation && !unlockTakeaway) return;
    const unlock = () => {
      if (unlockReservation) unlockReservationAlertSound();
      if (unlockTakeaway) unlockTakeawayAlertSound();
    };
    window.addEventListener('pointerdown', unlock, { capture: true, passive: true, once: true });
    window.addEventListener('keydown', unlock, { capture: true, passive: true, once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock, { capture: true });
      window.removeEventListener('keydown', unlock, { capture: true });
    };
  }, [
    onlineTakeawayEnabled,
    onlineTakeawaySoundEnabled,
    reservationsEnabled,
    reservationsSoundEnabled,
  ]);

  const fetchBadges = useCallback(
    async (options?: {
      reason?: StaffEntryReconcileReason;
      forceNotify?: 'checkout' | 'reservations' | 'takeaway';
    }) => {
      if (!enabled) return;
      const reason = options?.reason;
      if (options?.forceNotify) {
        pendingForceNotifyRef.current.add(options.forceNotify);
      }
      if (
        (reason === 'focus' || reason === 'visibility') &&
        lastSuccessAtRef.current > 0 &&
        Date.now() - lastSuccessAtRef.current < ATTENTION_REFRESH_COOLDOWN_MS
      ) {
        return;
      }

      const seq = ++requestSeqRef.current;
      try {
        const res = await fetch(restaurantApiPath(restaurantSlug, '/staff/dashboard-badges'), {
          credentials: 'include',
          cache: 'no-store',
        });
        if (!res.ok) return;
        const data = (await res.json()) as DashboardQueueBadgesResponse;
        if (seq !== requestSeqRef.current) return;

        lastSuccessAtRef.current = Date.now();
        const forced = pendingForceNotifyRef.current;
        const forceCheckout = forced.delete('checkout');
        const forceReservations = forced.delete('reservations');
        const forceTakeaway = forced.delete('takeaway');

        if (checkoutEnabledRef.current && typeof data.checkoutPendingCount === 'number') {
          const prevCount = lastCheckoutCountRef.current;
          lastCheckoutCountRef.current = data.checkoutPendingCount;
          setCheckoutPendingCount(data.checkoutPendingCount);
          if (
            (prevCount !== null && prevCount !== data.checkoutPendingCount) ||
            reason === 'online' ||
            forceCheckout
          ) {
            setCheckoutChangeSeq((prev) => prev + 1);
          }
        }

        if (reservationsEnabledRef.current && Array.isArray(data.reservationNew)) {
          const { hasNewArrival, listChanged } = evaluateBadgeChannelArrival(
            reservationsArrivalRef.current,
            data.reservationNew,
            data.serverNow,
          );
          setReservationsNewCount(data.reservationNew.length);
          if (hasNewArrival) {
            setReservationsArrivalSeq((prev) => prev + 1);
            // Play directly at arrival time so unmuting later never replays old arrivals.
            if (reservationsSoundRef.current) {
              playReservationAlertSound();
            }
          }
          if (listChanged || reason === 'online' || forceReservations) {
            setReservationsChangeSeq((prev) => prev + 1);
          }
        }

        if (onlineTakeawayEnabledRef.current && Array.isArray(data.onlineTakeawayPending)) {
          const { hasNewArrival, listChanged } = evaluateBadgeChannelArrival(
            takeawayArrivalRef.current,
            data.onlineTakeawayPending,
            data.serverNow,
          );
          setOnlineTakeawayPendingCount(data.onlineTakeawayPending.length);
          if (hasNewArrival && takeawaySoundRef.current) {
            playTakeawayAlertSound();
          }
          if (listChanged || reason === 'online' || forceTakeaway) {
            setOnlineTakeawayChangeSeq((prev) => prev + 1);
          }
        }
      } catch {
        // Keep last known badge counts on transient errors.
      }
    },
    [enabled, restaurantSlug],
  );

  // Keep reference stable across renders so mount effect does not re-fire and bypass cooldown.
  const reconcileRefresh = useCallback(
    (reason: StaffEntryReconcileReason) => {
      void fetchBadges({ reason });
    },
    [fetchBadges],
  );

  useRestaurantStaffEntryReconcile(enabled, reconcileRefresh, restaurantId);

  const refreshBadges = useCallback(() => fetchBadges(), [fetchBadges]);

  const onCheckoutRealtime = useCallback(() => {
    void fetchBadges({ forceNotify: 'checkout' });
  }, [fetchBadges]);

  const onReservationsRealtime = useCallback(() => {
    void fetchBadges({ forceNotify: 'reservations' });
  }, [fetchBadges]);

  const onTakeawayRealtime = useCallback(() => {
    void fetchBadges({ forceNotify: 'takeaway' });
  }, [fetchBadges]);

  const supabase = useMemo(() => createClient(), []);

  useDebouncedPostgresRealtimeRefresh(
    supabase,
    `queue-badges-checkout:${restaurantId}`,
    checkoutEnabled,
    [{ table: 'bill_splits', filter: `restaurant_id=eq.${restaurantId}` }],
    onCheckoutRealtime,
    800,
  );

  useDebouncedPostgresRealtimeRefresh(
    supabase,
    `queue-badges-reservations:${restaurantId}`,
    reservationsEnabled,
    [{ table: 'reservations', filter: `restaurant_id=eq.${restaurantId}` }],
    onReservationsRealtime,
    800,
  );

  useDebouncedPostgresRealtimeRefresh(
    supabase,
    `queue-badges-takeaway:${restaurantId}`,
    onlineTakeawayEnabled,
    [{ table: 'online_takeaway_orders', filter: `restaurant_id=eq.${restaurantId}` }],
    onTakeawayRealtime,
    1200,
  );

  const value = useMemo<DashboardQueueBadgesContextValue>(
    () => ({
      checkoutPendingCount,
      checkoutChangeSeq,
      reservationsEnabled,
      reservationsNewCount,
      reservationsArrivalSeq,
      reservationsChangeSeq,
      reservationsSoundEnabled,
      setReservationsSoundEnabled,
      onlineTakeawayPendingCount,
      onlineTakeawayChangeSeq,
      onlineTakeawaySoundEnabled,
      setOnlineTakeawaySoundEnabled,
      refreshBadges,
    }),
    [
      checkoutPendingCount,
      checkoutChangeSeq,
      reservationsEnabled,
      reservationsNewCount,
      reservationsArrivalSeq,
      reservationsChangeSeq,
      reservationsSoundEnabled,
      setReservationsSoundEnabled,
      onlineTakeawayPendingCount,
      onlineTakeawayChangeSeq,
      onlineTakeawaySoundEnabled,
      setOnlineTakeawaySoundEnabled,
      refreshBadges,
    ],
  );

  return (
    <DashboardQueueBadgesContext.Provider value={value}>
      {children}
    </DashboardQueueBadgesContext.Provider>
  );
}

export function OnlineTakeawayBanner() {
  const { onlineTakeawayPendingCount } = useDashboardQueueBadges();
  const { slug } = useDashboardStore();
  const pathname = usePathname();
  const { lang } = useLanguage();
  const t = getOnlineTakeawayMessages(lang).staff;

  const targetHref = dashboardStoreHref(slug, '/online-takeaway');
  if (onlineTakeawayPendingCount <= 0 || pathname.startsWith(targetHref)) return null;

  return (
    <div className="mb-4 w-full">
      <Link
        href={targetHref}
        className="flex items-center justify-between rounded-xl border border-brand-gold bg-brand-gold/15 px-4 py-2.5 text-sm font-semibold text-brand-ink shadow-sm transition-colors hover:bg-brand-gold/25"
      >
        <span>
          🛵 {fillTemplate(t.newOrderBanner, { count: String(onlineTakeawayPendingCount) })}
        </span>
        <span className="text-xs underline">→</span>
      </Link>
    </div>
  );
}
