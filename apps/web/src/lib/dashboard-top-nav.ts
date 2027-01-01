import { STAFF_TOP_BAR_TRAILING_TEXT_MAX_CLASS } from '@/lib/waiter-staff-sticky-chrome';
import {
  buttonPressReliefSoftClass,
  buttonPressReliefStrongClass,
} from '@/components/ui/button-press-relief';
import { DASHBOARD_NAV_ITEMS, type DashboardNavBadgeKind } from '@/lib/dashboard-feature-registry';
import {
  dashboardStoreHref,
  dashboardStorePage,
  MULTI_STORE_OVERVIEW_PATH,
} from '@/lib/dashboard-store-routes';
import type { getMessages } from '@/lib/i18n/messages';
import { parseTableIdParam } from '@/lib/restaurant-tables';
import { STAFF_TOP_BAR_TOTAL_HEIGHT } from '@/lib/waiter-staff-sticky-chrome';
import {
  can,
  fromCapabilitiesPayload,
  type CapabilitiesPayload,
} from '@/lib/permissions/can';
import { staffLandingPathFromCapabilities } from '@/lib/permissions/resolve';
import { NAV_PERMISSION } from '@/lib/permissions/registry';
import { isOpsOnlyPremiumKey } from '@mesa/shared';
import { NAV_PREMIUM_KEY } from '@/lib/premium/catalog';

export type ProductTopNavItem = {
  id: string;
  href: string;
  labelKey: string;
  icon: string;
  exact?: boolean;
  matchPrefix?: string;
  badge?: DashboardNavBadgeKind;
  external?: boolean;
};

/**
 * Sole top-nav master order (floor → ops → config → analytics).
 * `buildDashboardTopNavItems` filters by capability; relative order never re-sorts.
 * Kitchen is in this list — not appended after Object.values.
 */
export const DASHBOARD_TOP_NAV_ORDER = [
  'waiterBoard',
  'kitchenBoard',
  'checkout',
  'reservations',
  'onlineTakeaway',
  'customers',
  'orders',
  'dishHistory',
  'guestNotice',
  'tables',
  'menu',
  'settings',
  'overview',
  'valueAnalytics',
  'abnormalOps',
  'operationLogs',
] as const;

export type DashboardTopNavOrderId = (typeof DASHBOARD_TOP_NAV_ORDER)[number];

/** Matches Tailwind `lg` — collapse nav into hamburger menu below this width. */
export const STAFF_TOP_BAR_COLLAPSED_NAV_MQ = '(max-width: 1023px)';

export function dashboardLogoHref(
  restaurantSlug: string,
  capabilities: CapabilitiesPayload,
): string {
  return staffLandingPathFromCapabilities(
    restaurantSlug,
    fromCapabilitiesPayload(capabilities),
  );
}

export function isLogoHrefActive(
  pathname: string,
  restaurantSlug: string,
  capabilities: CapabilitiesPayload,
): boolean {
  const href = dashboardLogoHref(restaurantSlug, capabilities);
  return isTopBarLogoHrefActive(pathname, href, href === dashboardStoreHref(restaurantSlug));
}

/** Icon trigger aligned to the staff top-bar row — no pill chrome. */
export function topNavIconTriggerClass(open: boolean): string {
  return `relative inline-flex h-full min-w-11 shrink-0 items-center justify-center px-2 text-lg leading-none transition-colors ${
    open ? 'text-brand-text' : 'text-brand-text-muted hover:text-brand-text'
  }`;
}

/** Account / role menu trigger — SVG person + role label + chevron; same row alignment, no pill chrome. */
export function topNavAccountTriggerClass(open: boolean): string {
  return `inline-flex h-full ${STAFF_TOP_BAR_TRAILING_TEXT_MAX_CLASS} shrink-0 items-center gap-1 truncate px-2 text-sm font-medium transition-colors sm:max-w-none ${
    open ? 'text-brand-text' : 'text-brand-text-muted hover:text-brand-text'
  }`;
}

/** Personal settings dropdown — single-line rows (notify / theme / language). */
export function personalSettingsDropdownRowClass(): string {
  return 'flex min-h-11 w-full items-center justify-between gap-2 border-b border-brand-border/70 px-3 py-2 text-sm text-brand-text';
}

/** Personal settings dropdown — action rows (change password, sign out). */
export function personalSettingsDropdownActionRowClass(): string {
  return 'flex min-h-11 w-full items-center gap-2 border-b border-brand-border/70 px-3 py-2.5 text-sm transition-colors';
}

/**
 * Desktop horizontal nav — raised chips with the sole press-relief tokens (same feel as
 * table-detail `Button`s): idle paper chip + soft relief; current page = ink face + strong relief.
 */
export function topNavDesktopLinkClass(active: boolean): string {
  const base =
    'inline-flex shrink-0 items-center whitespace-nowrap rounded-lg border px-3 py-1.5 text-[13px] font-medium transition-all duration-150 select-none outline-none focus-visible:ring-2 focus-visible:ring-brand-ink/30';
  return active
    ? `${base} border-transparent bg-brand-ink text-brand-on-ink hover:bg-brand-ink-light ${buttonPressReliefStrongClass}`
    : `${base} border-brand-border bg-brand-bg text-brand-text-muted hover:border-brand-ink/30 hover:text-brand-ink ${buttonPressReliefSoftClass}`;
}

/**
 * Staff top bar desktop nav (lg+): sole bounded scroll strip inside
 * `staffTopBarChrome.navClassName`. `w-full min-w-0 max-w-full` + `.mesa-chip-scroll`
 * fills brand→trailing; chips start after the brand — no parallel “More” overflow UI.
 * Hamburger below lg.
 */
export function topNavDesktopScrollNavClassName(): string {
  return 'mesa-chip-scroll hidden min-h-full min-w-0 w-full max-w-full items-center lg:flex';
}

export function topNavMenuRowClass(active: boolean): string {
  return `flex min-h-11 w-full items-center gap-2 px-3 py-2.5 text-sm transition-colors ${
    active
      ? 'bg-brand-ink/10 text-brand-ink border-l-2 border-brand-gold font-medium'
      : 'text-brand-text-muted hover:bg-brand-bg/80 hover:text-brand-ink border-l-2 border-transparent'
  }`;
}

export function dashboardTopBarMobileDropdownPanelClass(): string {
  return 'rounded-xl border border-brand-border bg-brand-card py-2 shadow-lg shadow-black/10';
}

export type TopBarDropdownAlign = 'start' | 'end';

export function dashboardTopBarDesktopDropdownPanelClass(
  align: TopBarDropdownAlign = 'start',
): string {
  const edge = align === 'end' ? 'right-0' : 'left-0';
  return `absolute ${edge} top-full z-50 mt-1.5 w-64 rounded-xl border border-brand-border bg-brand-card py-2 shadow-lg shadow-black/10`;
}

/** Viewport-safe fixed panel for mobile staff top-bar dropdowns (portal to body). */
export function dashboardTopBarMobileDropdownPanelStyle(): {
  position: 'fixed';
  top: string;
  left: string;
  width: string;
  maxHeight: string;
  overflowY: 'auto';
  zIndex: number;
} {
  return {
    position: 'fixed',
    top: `calc(${STAFF_TOP_BAR_TOTAL_HEIGHT} + 4px)`,
    left: 'max(0.5rem, env(safe-area-inset-left, 0px))',
    width: 'min(16rem, calc(100vw - 24px))',
    maxHeight: `calc(100dvh - (${STAFF_TOP_BAR_TOTAL_HEIGHT}) - 16px - env(safe-area-inset-bottom, 0px))`,
    overflowY: 'auto',
    zIndex: 50,
  };
}

export function isTopBarLogoHrefActive(
  pathname: string,
  logoHref: string,
  exact = false,
): boolean {
  if (exact) return pathname === logoHref;
  return pathname === logoHref || pathname.startsWith(`${logoHref}/`);
}

export function isNavItemActive(
  pathname: string,
  item: Pick<ProductTopNavItem, 'href' | 'exact' | 'matchPrefix'>,
): boolean {
  if (item.matchPrefix) {
    return pathname === item.matchPrefix || pathname.startsWith(`${item.matchPrefix}/`);
  }
  if (item.exact) {
    return pathname === item.href;
  }
  return pathname.startsWith(item.href);
}

export function topNavItemLabel(
  item: Pick<ProductTopNavItem, 'labelKey'>,
  navT: ReturnType<typeof getMessages>['nav'],
): string {
  if (item.labelKey === 'viewKitchen') return navT.viewKitchen;
  const key = item.labelKey as keyof typeof navT;
  return typeof navT[key] === 'string' ? (navT[key] as string) : item.labelKey;
}

/**
 * Sole top-nav gate: capabilities (+ optional Pro lock href). Owner `*` and staff Sets share this path.
 * `multiStoreOverview` (account can enter ≥2 stores, `accountHasMultiStoreEntry`) appends the
 * store-less multi-store overview last — UX only; the page authorizes per store.
 */
export function buildDashboardTopNavItems(input: {
  capabilities: CapabilitiesPayload;
  restaurantSlug: string;
  premiumLockedNavIds?: ReadonlySet<string>;
  multiStoreOverview?: boolean;
  /** `loadCustomersNavVisible` — the customer program is an Ops switch, not a capability. */
  customersVisible?: boolean;
}): ProductTopNavItem[] {
  const {
    capabilities: capsPayload,
    restaurantSlug,
    premiumLockedNavIds,
    multiStoreOverview,
    customersVisible,
  } = input;
  const capabilities = fromCapabilitiesPayload(capsPayload);

  const items: ProductTopNavItem[] = [];
  for (const id of DASHBOARD_TOP_NAV_ORDER) {
    if (id === 'kitchenBoard') {
      if (can(capabilities, 'floor.kitchen_board.view')) {
        items.push({
          id: 'kitchenBoard',
          href: `/${restaurantSlug}/kitchen`,
          labelKey: 'viewKitchen',
          icon: '🍳',
          external: true,
        });
      }
      continue;
    }

    const item = DASHBOARD_NAV_ITEMS[id];
    if (!item) {
      throw new Error(`DASHBOARD_TOP_NAV_ORDER id missing from DASHBOARD_NAV_ITEMS: ${id}`);
    }
    const permission = NAV_PERMISSION[item.id];
    if (!permission || !can(capabilities, permission)) continue;
    if (id === 'customers' && !customersVisible) continue;
    const premiumKey = NAV_PREMIUM_KEY[item.id as keyof typeof NAV_PREMIUM_KEY];
    const proLocked = Boolean(premiumLockedNavIds?.has(item.id) && premiumKey);
    // Ops-only add-ons stay hidden unless entitled for this store (no upgrade-link teaser).
    if (proLocked && isOpsOnlyPremiumKey(premiumKey!)) continue;
    // Regular Pro lock = upgrade href only; no top-nav Pro chrome (upgrade page owns Pro copy).
    items.push({
      id: item.id,
      href: dashboardStoreHref(
        restaurantSlug,
        proLocked ? `/upgrade?feature=${encodeURIComponent(premiumKey!)}` : item.page,
      ),
      labelKey: item.key,
      icon: item.icon,
      exact: item.exact,
      matchPrefix: item.matchPage ? dashboardStoreHref(restaurantSlug, item.matchPage) : undefined,
      badge: proLocked ? undefined : item.badge,
    });
  }

  if (multiStoreOverview) {
    items.push({
      id: 'multiStoreOverview',
      href: MULTI_STORE_OVERVIEW_PATH,
      labelKey: 'multiStoreOverview',
      icon: '▤',
      exact: true,
    });
  }

  return items;
}

export function isDashboardWaiterBoardListPath(pathname: string): boolean {
  return dashboardStorePage(pathname) === '/waiter';
}

export function isDashboardWaiterTableDetailPath(pathname: string): boolean {
  return /^\/waiter\/[^/]+$/.test(dashboardStorePage(pathname) ?? '');
}

/** Table UUID from store page `/waiter/[tableId]` — null when path or id is invalid. */
export function dashboardWaiterTableIdFromPath(pathname: string): string | null {
  const match = (dashboardStorePage(pathname) ?? '').match(/^\/waiter\/([^/]+)$/);
  if (!match?.[1]) return null;
  try {
    return parseTableIdParam(decodeURIComponent(match[1]));
  } catch {
    return null;
  }
}
