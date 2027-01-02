'use client';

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
import { useDashboardQueueBadges } from '@/components/dashboard/DashboardQueueBadgesProvider';
import {
  DEFAULT_ONLINE_TAKEAWAY_SETTINGS,
  type OnlineTakeawayOrderListItem,
  type OnlineTakeawaySettings,
} from '@/lib/online-takeaway/online-takeaway-rules';

export type OnlineTakeawayLoadStatus = 'loading' | 'ready' | 'failed';

type OnlineTakeawayContextValue = {
  status: OnlineTakeawayLoadStatus;
  orders: OnlineTakeawayOrderListItem[];
  onlinePaused: boolean;
  settings: OnlineTakeawaySettings;
  canManage: boolean;
  canToggleOnline: boolean;
  canCheckout: boolean;
  canPrintInvoice: boolean;
  reload: () => Promise<void>;
};

const OnlineTakeawayContext = createContext<OnlineTakeawayContextValue | null>(null);

export function useOnlineTakeaway(): OnlineTakeawayContextValue {
  const ctx = useContext(OnlineTakeawayContext);
  if (!ctx) {
    throw new Error('useOnlineTakeaway must be used within OnlineTakeawayProvider');
  }
  return ctx;
}

/**
 * Route-scoped detail provider mounted only under `/dashboard/r/[slug]/online-takeaway`.
 * Badges, banner, voice alert, and Realtime subscription live in `DashboardQueueBadgesProvider`.
 */
export function OnlineTakeawayProvider({
  restaurantSlug,
  enabled,
  canManage,
  canToggleOnline,
  children,
}: {
  restaurantSlug: string;
  enabled: boolean;
  canManage: boolean;
  canToggleOnline: boolean;
  children: ReactNode;
}) {
  const { onlineTakeawayChangeSeq } = useDashboardQueueBadges();
  const [status, setStatus] = useState<OnlineTakeawayLoadStatus>(enabled ? 'loading' : 'ready');
  const [orders, setOrders] = useState<OnlineTakeawayOrderListItem[]>([]);
  const [onlinePaused, setOnlinePaused] = useState(false);
  const [canCheckout, setCanCheckout] = useState(false);
  const [canPrintInvoice, setCanPrintInvoice] = useState(false);
  const [settings, setSettings] = useState<OnlineTakeawaySettings>(
    DEFAULT_ONLINE_TAKEAWAY_SETTINGS,
  );
  const reloadSeqRef = useRef(0);
  const lastSeenChangeSeqRef = useRef(onlineTakeawayChangeSeq);

  const reload = useCallback(async () => {
    if (!enabled) return;
    const seq = ++reloadSeqRef.current;
    try {
      const res = await fetch(
        `/api/restaurants/${encodeURIComponent(restaurantSlug)}/online-takeaway`,
        { credentials: 'include', cache: 'no-store' },
      );
      if (seq !== reloadSeqRef.current) return;
      if (!res.ok) {
        setStatus((prev) => (prev === 'ready' ? prev : 'failed'));
        return;
      }
      const data = (await res.json()) as {
        orders?: OnlineTakeawayOrderListItem[];
        onlinePaused?: boolean;
        settings?: OnlineTakeawaySettings | null;
        canCheckout?: boolean;
        canPrintInvoice?: boolean;
      };
      if (seq !== reloadSeqRef.current) return;
      if (!Array.isArray(data.orders)) {
        setStatus((prev) => (prev === 'ready' ? prev : 'failed'));
        return;
      }
      setOrders(data.orders);
      if (typeof data.onlinePaused === 'boolean') setOnlinePaused(data.onlinePaused);
      if (typeof data.canCheckout === 'boolean') setCanCheckout(data.canCheckout);
      if (typeof data.canPrintInvoice === 'boolean') setCanPrintInvoice(data.canPrintInvoice);
      if (data.settings) setSettings(data.settings);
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
    if (onlineTakeawayChangeSeq === lastSeenChangeSeqRef.current) return;
    lastSeenChangeSeqRef.current = onlineTakeawayChangeSeq;
    void reload();
  }, [onlineTakeawayChangeSeq, reload]);

  const value = useMemo<OnlineTakeawayContextValue>(
    () => ({
      status,
      orders,
      onlinePaused,
      settings,
      canManage,
      canToggleOnline,
      canCheckout,
      canPrintInvoice,
      reload,
    }),
    [
      status,
      orders,
      onlinePaused,
      settings,
      canManage,
      canToggleOnline,
      canCheckout,
      canPrintInvoice,
      reload,
    ],
  );

  return (
    <OnlineTakeawayContext.Provider value={value}>
      {children}
    </OnlineTakeawayContext.Provider>
  );
}
