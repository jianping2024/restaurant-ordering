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
import { useLanguage } from '@/components/providers/LanguageProvider';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { dashboardStoreHref } from '@/lib/dashboard-store-routes';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getOnlineTakeawayMessages } from '@/lib/i18n/online-takeaway-messages';
import {
  DEFAULT_ONLINE_TAKEAWAY_SETTINGS,
  isOnlineTakeawayOrderPending,
  type OnlineTakeawayOrderListItem,
  type OnlineTakeawaySettings,
} from '@/lib/online-takeaway/online-takeaway-rules';
import {
  loadTakeawaySoundEnabled,
  playTakeawayAlertSound,
  saveTakeawaySoundEnabled,
  unlockTakeawayAlertSound,
} from '@/lib/online-takeaway/online-takeaway-alert-sound';
import { useDebouncedPostgresRealtimeRefresh } from '@/lib/use-restaurant-realtime-refresh';
import { createClient } from '@/lib/supabase/client';

type OnlineTakeawayContextValue = {
  orders: OnlineTakeawayOrderListItem[];
  onlinePaused: boolean;
  settings: OnlineTakeawaySettings;
  pendingCount: number;
  soundEnabled: boolean;
  setSoundEnabled: (enabled: boolean) => void;
  canManage: boolean;
  canToggleOnline: boolean;
  canCheckout: boolean;
  loading: boolean;
  reload: () => Promise<void>;
};

const OnlineTakeawayContext = createContext<OnlineTakeawayContextValue>({
  orders: [],
  onlinePaused: false,
  settings: DEFAULT_ONLINE_TAKEAWAY_SETTINGS,
  pendingCount: 0,
  soundEnabled: true,
  setSoundEnabled: () => {},
  canManage: false,
  canToggleOnline: false,
  canCheckout: false,
  loading: false,
  reload: async () => {},
});

export function useOnlineTakeaway() {
  return useContext(OnlineTakeawayContext);
}

export function OnlineTakeawayProvider({
  restaurantId,
  restaurantSlug,
  enabled,
  canManage,
  canToggleOnline,
  children,
}: {
  restaurantId: string;
  restaurantSlug: string;
  enabled: boolean;
  canManage: boolean;
  canToggleOnline: boolean;
  children: ReactNode;
}) {
  const [orders, setOrders] = useState<OnlineTakeawayOrderListItem[]>([]);
  const [onlinePaused, setOnlinePaused] = useState(false);
  const [canCheckout, setCanCheckout] = useState(false);
  const [settings, setSettings] = useState<OnlineTakeawaySettings>(
    DEFAULT_ONLINE_TAKEAWAY_SETTINGS,
  );
  const [loading, setLoading] = useState(false);
  const [soundEnabled, setSoundEnabledState] = useState(true);
  const knownPendingIdsRef = useRef<Set<string> | null>(null);
  const soundEnabledRef = useRef(true);

  useEffect(() => {
    const initial = loadTakeawaySoundEnabled();
    setSoundEnabledState(initial);
    soundEnabledRef.current = initial;
  }, []);

  useEffect(() => {
    if (!enabled || !soundEnabled) return;
    const unlock = () => unlockTakeawayAlertSound();
    window.addEventListener('pointerdown', unlock, { capture: true, passive: true, once: true });
    window.addEventListener('keydown', unlock, { capture: true, passive: true, once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock, { capture: true });
      window.removeEventListener('keydown', unlock, { capture: true });
    };
  }, [enabled, soundEnabled]);

  const setSoundEnabled = useCallback((next: boolean) => {
    setSoundEnabledState(next);
    soundEnabledRef.current = next;
    saveTakeawaySoundEnabled(next);
    if (next) unlockTakeawayAlertSound();
  }, []);

  const reload = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    try {
      const res = await fetch(
        `/api/restaurants/${encodeURIComponent(restaurantSlug)}/online-takeaway`,
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        orders?: OnlineTakeawayOrderListItem[];
        onlinePaused?: boolean;
        settings?: OnlineTakeawaySettings | null;
        canCheckout?: boolean;
      };
      if (Array.isArray(data.orders)) {
        const nextPendingIds = new Set(
          data.orders.filter((o) => isOnlineTakeawayOrderPending(o.status)).map((o) => o.id),
        );
        if (knownPendingIdsRef.current !== null && soundEnabledRef.current) {
          const hasNewPending = Array.from(nextPendingIds).some(
            (id) => !knownPendingIdsRef.current!.has(id),
          );
          if (hasNewPending) {
            playTakeawayAlertSound();
          }
        }
        knownPendingIdsRef.current = nextPendingIds;
        setOrders(data.orders);
      }
      if (typeof data.onlinePaused === 'boolean') setOnlinePaused(data.onlinePaused);
      if (typeof data.canCheckout === 'boolean') setCanCheckout(data.canCheckout);
      if (data.settings) setSettings(data.settings);
    } catch {
      /* keep last known state on transient failure */
    } finally {
      setLoading(false);
    }
  }, [enabled, restaurantSlug]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const supabase = useMemo(() => createClient(), []);

  useDebouncedPostgresRealtimeRefresh(
    supabase,
    `online-takeaway:${restaurantId}`,
    enabled,
    [{ table: 'online_takeaway_orders', filter: `restaurant_id=eq.${restaurantId}` }],
    reload,
  );

  const pendingCount = useMemo(
    () => orders.filter((o) => isOnlineTakeawayOrderPending(o.status)).length,
    [orders],
  );

  const value = useMemo(
    () => ({
      orders,
      onlinePaused,
      settings,
      pendingCount,
      soundEnabled,
      setSoundEnabled,
      canManage,
      canToggleOnline,
      canCheckout,
      loading,
      reload,
    }),
    [
      orders,
      onlinePaused,
      settings,
      pendingCount,
      soundEnabled,
      setSoundEnabled,
      canManage,
      canToggleOnline,
      canCheckout,
      loading,
      reload,
    ],
  );

  return (
    <OnlineTakeawayContext.Provider value={value}>
      {children}
    </OnlineTakeawayContext.Provider>
  );
}

export function OnlineTakeawayBanner() {
  const { pendingCount } = useOnlineTakeaway();
  const { slug } = useDashboardStore();
  const pathname = usePathname();
  const { lang } = useLanguage();
  const t = getOnlineTakeawayMessages(lang).staff;

  const targetHref = dashboardStoreHref(slug, '/online-takeaway');
  if (pendingCount <= 0 || pathname.startsWith(targetHref)) return null;

  return (
    <div className="mb-4 w-full">
      <Link
        href={targetHref}
        className="flex items-center justify-between rounded-xl border border-brand-gold bg-brand-gold/15 px-4 py-2.5 text-sm font-semibold text-brand-ink shadow-sm transition-colors hover:bg-brand-gold/25"
      >
        <span>🛵 {fillTemplate(t.newOrderBanner, { count: String(pendingCount) })}</span>
        <span className="text-xs underline">→</span>
      </Link>
    </div>
  );
}
