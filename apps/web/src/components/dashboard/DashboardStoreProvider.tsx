'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import {
  dashboardStoreHref,
  restaurantApiPath,
  type DashboardPagePath,
} from '@/lib/dashboard-store-routes';
import type { RestaurantTimeZone } from '@/lib/zoned-time';

export type DashboardStore = {
  restaurantId: string;
  slug: string;
  /** Sole restaurant wall-clock zone for every on-screen date/time. */
  timeZone: RestaurantTimeZone;
  /** `customers.manage` — clear guest info, edit / anonymize customers (UX only; APIs re-check). */
  canManageCustomers: boolean;
  /** `customers.email_change` — rebind a member's e-mail (UX only). */
  canChangeMemberEmail: boolean;
  /** `coupons.issue` — issue coupons, run campaigns (UX only). */
  canIssueCoupons: boolean;
  /** `coupons.void` (UX only). */
  canVoidCoupons: boolean;
  /** `coupons.settings` — coupon limits (UX only). */
  canChangeCouponSettings: boolean;
  /** Store page href (`/dashboard/r/{slug}{page}`). */
  href: (page?: DashboardPagePath) => string;
  /** Store API URL (`/api/restaurants/{slug}{path}`). */
  api: (path: string) => string;
};

const DashboardStoreContext = createContext<DashboardStore | null>(null);

/** Sole client source of the current store (from the `/dashboard/r/[slug]` layout). */
export function DashboardStoreProvider({
  restaurantId,
  slug,
  timeZone,
  canManageCustomers,
  canChangeMemberEmail,
  canIssueCoupons,
  canVoidCoupons,
  canChangeCouponSettings,
  children,
}: {
  restaurantId: string;
  slug: string;
  timeZone: RestaurantTimeZone;
  canManageCustomers: boolean;
  canChangeMemberEmail: boolean;
  canIssueCoupons: boolean;
  canVoidCoupons: boolean;
  canChangeCouponSettings: boolean;
  children: ReactNode;
}) {
  const value = useMemo<DashboardStore>(
    () => ({
      restaurantId,
      slug,
      timeZone,
      canManageCustomers,
      canChangeMemberEmail,
      canIssueCoupons,
      canVoidCoupons,
      canChangeCouponSettings,
      href: (page = '') => dashboardStoreHref(slug, page),
      api: (path) => restaurantApiPath(slug, path),
    }),
    [
      restaurantId,
      slug,
      timeZone,
      canManageCustomers,
      canChangeMemberEmail,
      canIssueCoupons,
      canVoidCoupons,
      canChangeCouponSettings,
    ],
  );
  return <DashboardStoreContext.Provider value={value}>{children}</DashboardStoreContext.Provider>;
}

export function useDashboardStore(): DashboardStore {
  const store = useContext(DashboardStoreContext);
  if (!store) throw new Error('useDashboardStore outside /dashboard/r/[slug]');
  return store;
}
