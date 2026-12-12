import type { MenuCategory, MenuItem } from '@/types';
import type { MenuNotePresetCatalog } from '@/lib/menu-note-presets';
import type { MenuChoiceCatalog } from '@/lib/menu-choice-options';
import {
  EMPTY_MENU_CALENDAR_CONFIG,
  type MenuCalendarConfig,
  type MenuItemBuffetAvailabilityMap,
  type MenuTimeSlot,
} from '@/lib/menu-time-slot';
import type { MenuItemBuffetPriceMap } from '@/lib/instore-takeaway';

export type CustomerMenuCatalog = {
  menuItems: MenuItem[];
  menuCategories: MenuCategory[];
  /** Curated order of existing menu_item ids (may include unavailable). */
  recommendedItemIds: string[];
  /** Active note-preset groups/items for guest cart chips. */
  notePresetCatalog: MenuNotePresetCatalog;
  /** Active 口味分组 for guest detail picks. */
  choiceCatalog: MenuChoiceCatalog;
  /** Slot windows for dish availability schedule. */
  menuTimeSlots: MenuTimeSlot[];
  /** Calendar overrides + Friday weekend cutoff for dish availability schedule. */
  menuCalendarConfig: MenuCalendarConfig;
  /** Per-buffet dine-in dish prices (`menu_item_buffet_prices`). */
  menuItemBuffetPrices: MenuItemBuffetPriceMap;
  /** Per-buffet dine-in availability overrides (`null` = inherit dish default). */
  menuItemBuffetAvailability: MenuItemBuffetAvailabilityMap;
  /** Sole guest list-card motion gate (from resolveDishVideoAccess.guestListVisible). */
  guestListMotionEnabled: boolean;
};

/**
 * Sole map: customer catalog → classic/sushi ordering surfaces' catalog fields
 * (incl. `guestListMotionEnabled`). Guest `MenuPage` and staff continue-order
 * drawer both call this — do not hand-pick list-motion / choice fields on one
 * surface only.
 */
export function customerMenuCatalogOrderingFields(
  catalog: CustomerMenuCatalog | null | undefined,
): CustomerMenuCatalog {
  if (!catalog) {
    return {
      menuItems: [],
      menuCategories: [],
      recommendedItemIds: [],
      notePresetCatalog: { groups: [] },
      choiceCatalog: { groups: [] },
      menuTimeSlots: [],
      menuCalendarConfig: EMPTY_MENU_CALENDAR_CONFIG,
      menuItemBuffetPrices: {},
      menuItemBuffetAvailability: {},
      guestListMotionEnabled: false,
    };
  }
  return {
    menuItems: catalog.menuItems,
    menuCategories: catalog.menuCategories,
    recommendedItemIds: catalog.recommendedItemIds,
    notePresetCatalog: catalog.notePresetCatalog ?? { groups: [] },
    choiceCatalog: catalog.choiceCatalog ?? { groups: [] },
    menuTimeSlots: catalog.menuTimeSlots,
    menuCalendarConfig: catalog.menuCalendarConfig ?? EMPTY_MENU_CALENDAR_CONFIG,
    menuItemBuffetPrices: catalog.menuItemBuffetPrices,
    menuItemBuffetAvailability: catalog.menuItemBuffetAvailability ?? {},
    guestListMotionEnabled: catalog.guestListMotionEnabled === true,
  };
}

/** Full catalog payload from GET menu-catalog (version + body). */
export type CustomerMenuCatalogPayload = CustomerMenuCatalog & {
  version: number;
};

/** Conditional GET: same knownVersion → unchanged. */
export type CustomerMenuCatalogUnchanged = {
  version: number;
  unchanged: true;
};

export type CustomerMenuCatalogApiBody = CustomerMenuCatalogPayload | CustomerMenuCatalogUnchanged;

/** v10: catalog carries `menuCalendarConfig` + `menuItemBuffetAvailability`. */
const CACHE_SCHEMA_VERSION = 10;
const STORAGE_KEY_PREFIX = 'mesa:customer-menu-catalog';

type CacheEntry = {
  version: number;
  restaurantId: string;
  /** Durable server menu_catalog_version — sole client freshness signal. */
  catalogVersion: number;
  catalog: CustomerMenuCatalog;
};

const memoryByRestaurantId = new Map<string, CacheEntry>();
const inFlightByRestaurantId = new Map<string, Promise<CustomerMenuCatalog>>();

function storageKey(restaurantId: string): string {
  return `${STORAGE_KEY_PREFIX}:v${CACHE_SCHEMA_VERSION}:${restaurantId}`;
}

function isMenuItemBuffetPriceMap(value: unknown): value is MenuItemBuffetPriceMap {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return Object.values(value as Record<string, unknown>).every(
    (byBuffet) =>
      !!byBuffet &&
      typeof byBuffet === 'object' &&
      Object.values(byBuffet as Record<string, unknown>).every(
        (price) => typeof price === 'number' && Number.isFinite(price),
      ),
  );
}

function isMenuCalendarConfig(value: unknown): value is MenuCalendarConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const row = value as { fridayWeekendFrom?: unknown; overrides?: unknown };
  if (row.fridayWeekendFrom !== null && typeof row.fridayWeekendFrom !== 'string') return false;
  if (!Array.isArray(row.overrides)) return false;
  return row.overrides.every(
    (o) =>
      !!o &&
      typeof o === 'object' &&
      typeof (o as { on_date?: unknown }).on_date === 'string' &&
      ((o as { kind?: unknown }).kind === 'holiday' || (o as { kind?: unknown }).kind === 'special'),
  );
}

function isMenuItemBuffetAvailabilityMap(value: unknown): value is MenuItemBuffetAvailabilityMap {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return Object.values(value as Record<string, unknown>).every(
    (byBuffet) =>
      !!byBuffet &&
      typeof byBuffet === 'object' &&
      !Array.isArray(byBuffet) &&
      Object.values(byBuffet as Record<string, unknown>).every(
        (entries) => entries === null || Array.isArray(entries),
      ),
  );
}

function isMenuNotePresetCatalog(value: unknown): value is MenuNotePresetCatalog {
  if (!value || typeof value !== 'object') return false;
  const groups = (value as { groups?: unknown }).groups;
  if (!Array.isArray(groups)) return false;
  return groups.every((group) => {
    if (!group || typeof group !== 'object') return false;
    const row = group as Record<string, unknown>;
    return (
      typeof row.id === 'string' &&
      typeof row.name_en === 'string' &&
      typeof row.name_pt === 'string' &&
      typeof row.name_zh === 'string' &&
      Array.isArray(row.presets)
    );
  });
}

function isMenuChoiceCatalog(value: unknown): value is MenuChoiceCatalog {
  if (!value || typeof value !== 'object') return false;
  const groups = (value as { groups?: unknown }).groups;
  if (!Array.isArray(groups)) return false;
  return groups.every((group) => {
    if (!group || typeof group !== 'object') return false;
    const row = group as Record<string, unknown>;
    return (
      typeof row.id === 'string' &&
      typeof row.name_en === 'string' &&
      typeof row.name_pt === 'string' &&
      typeof row.name_zh === 'string' &&
      Array.isArray(row.options)
    );
  });
}

function readStorage(restaurantId: string): CacheEntry | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(storageKey(restaurantId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEntry;
    if (parsed.version !== CACHE_SCHEMA_VERSION) return null;
    if (parsed.restaurantId !== restaurantId) return null;
    if (!Number.isFinite(parsed.catalogVersion)) return null;
    if (!parsed.catalog?.menuItems || !parsed.catalog?.menuCategories) return null;
    if (!Array.isArray(parsed.catalog.recommendedItemIds)) return null;
    if (!isMenuNotePresetCatalog(parsed.catalog.notePresetCatalog)) return null;
    if (!isMenuChoiceCatalog(parsed.catalog.choiceCatalog)) return null;
    if (!Array.isArray(parsed.catalog.menuTimeSlots)) return null;
    if (!isMenuCalendarConfig(parsed.catalog.menuCalendarConfig)) return null;
    if (!isMenuItemBuffetPriceMap(parsed.catalog.menuItemBuffetPrices)) return null;
    if (!isMenuItemBuffetAvailabilityMap(parsed.catalog.menuItemBuffetAvailability)) return null;
    if (typeof parsed.catalog.guestListMotionEnabled !== 'boolean') return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeStorage(entry: CacheEntry): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(storageKey(entry.restaurantId), JSON.stringify(entry));
  } catch {
    // Quota or private mode — memory cache still works for the session.
  }
}

function commitEntry(
  restaurantId: string,
  catalogVersion: number,
  catalog: CustomerMenuCatalog,
): CustomerMenuCatalog {
  const entry: CacheEntry = {
    version: CACHE_SCHEMA_VERSION,
    restaurantId,
    catalogVersion,
    catalog,
  };
  memoryByRestaurantId.set(restaurantId, entry);
  writeStorage(entry);
  return catalog;
}

function readEntry(restaurantId: string): CacheEntry | null {
  const mem = memoryByRestaurantId.get(restaurantId);
  if (mem) return mem;
  const stored = readStorage(restaurantId);
  if (!stored) return null;
  memoryByRestaurantId.set(restaurantId, stored);
  return stored;
}

/** Seed client cache from SSR/demo when version is known. */
export function seedCustomerMenuCatalogCache(
  restaurantId: string,
  catalog: CustomerMenuCatalog,
  catalogVersion = 0,
): void {
  commitEntry(restaurantId, catalogVersion, catalog);
}

/** Read memory or localStorage without network (version-gated freshness is via ensure). */
export function peekCustomerMenuCatalogCache(restaurantId: string): CustomerMenuCatalog | null {
  return readEntry(restaurantId)?.catalog ?? null;
}

export function peekCustomerMenuCatalogVersion(restaurantId: string): number | null {
  const entry = readEntry(restaurantId);
  return entry ? entry.catalogVersion : null;
}

/** Drop memory + localStorage for one restaurant (or all Mesa catalog keys). */
export function clearCustomerMenuCatalogCache(restaurantId?: string): void {
  if (restaurantId) {
    memoryByRestaurantId.delete(restaurantId);
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.removeItem(storageKey(restaurantId));
      } catch {
        /* ignore */
      }
    }
    return;
  }
  memoryByRestaurantId.clear();
  if (typeof localStorage === 'undefined') return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key?.startsWith(STORAGE_KEY_PREFIX)) keys.push(key);
    }
    for (const key of keys) localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

export function isCustomerMenuCatalogUnchanged(
  body: CustomerMenuCatalogApiBody,
): body is CustomerMenuCatalogUnchanged {
  return 'unchanged' in body && body.unchanged === true;
}

export function parseCustomerMenuCatalogApiBody(data: unknown): CustomerMenuCatalogApiBody {
  if (!data || typeof data !== 'object') throw new Error('menu_catalog_invalid_body');
  const row = data as Record<string, unknown>;
  const version = Number(row.version);
  if (!Number.isFinite(version)) throw new Error('menu_catalog_invalid_version');
  if (row.unchanged === true) return { version, unchanged: true };
  if (
    !Array.isArray(row.menuItems) ||
    !Array.isArray(row.menuCategories) ||
    !Array.isArray(row.recommendedItemIds) ||
    !isMenuNotePresetCatalog(row.notePresetCatalog) ||
    !isMenuChoiceCatalog(row.choiceCatalog) ||
    !Array.isArray(row.menuTimeSlots) ||
    !isMenuCalendarConfig(row.menuCalendarConfig) ||
    !isMenuItemBuffetPriceMap(row.menuItemBuffetPrices) ||
    !isMenuItemBuffetAvailabilityMap(row.menuItemBuffetAvailability)
  ) {
    throw new Error('menu_catalog_invalid_body');
  }
  if (row.recommendedItemIds.some((id) => typeof id !== 'string')) {
    throw new Error('menu_catalog_invalid_body');
  }
  return {
    version,
    menuItems: row.menuItems as MenuItem[],
    menuCategories: row.menuCategories as MenuCategory[],
    recommendedItemIds: row.recommendedItemIds as string[],
    notePresetCatalog: row.notePresetCatalog,
    choiceCatalog: row.choiceCatalog,
    menuTimeSlots: row.menuTimeSlots as MenuTimeSlot[],
    menuCalendarConfig: row.menuCalendarConfig,
    menuItemBuffetPrices: row.menuItemBuffetPrices,
    menuItemBuffetAvailability: row.menuItemBuffetAvailability,
    guestListMotionEnabled: row.guestListMotionEnabled === true,
  };
}

async function fetchCatalogFromApi(
  slug: string,
  knownVersion: number | null,
  forceRefresh: boolean,
): Promise<CustomerMenuCatalogApiBody> {
  const params = new URLSearchParams();
  if (!forceRefresh && knownVersion != null) {
    params.set('knownVersion', String(knownVersion));
  }
  const qs = params.toString();
  const res = await fetch(
    `/api/restaurants/${encodeURIComponent(slug)}/customer/menu-catalog${qs ? `?${qs}` : ''}`,
    {
      credentials: 'include',
      cache: 'no-store',
    },
  );
  if (!res.ok) throw new Error('menu_catalog_fetch_failed');
  return parseCustomerMenuCatalogApiBody(await res.json());
}

/**
 * Ensure catalog is current — compare server menu_catalog_version, full GET only on mismatch.
 * Sole network path for customer + staff-assisted catalog.
 */
export function ensureCustomerMenuCatalog(params: {
  restaurantId: string;
  slug: string;
  seed?: CustomerMenuCatalog | null;
  seedVersion?: number;
  forceRefresh?: boolean;
}): Promise<CustomerMenuCatalog> {
  if (params.seed) {
    seedCustomerMenuCatalogCache(params.restaurantId, params.seed, params.seedVersion ?? 0);
  }

  const running = inFlightByRestaurantId.get(params.restaurantId);
  if (running && !params.forceRefresh) return running;

  const knownVersion = params.forceRefresh
    ? null
    : peekCustomerMenuCatalogVersion(params.restaurantId);

  const promise = fetchCatalogFromApi(params.slug, knownVersion, Boolean(params.forceRefresh))
    .then((body) => {
      if (isCustomerMenuCatalogUnchanged(body)) {
        const cached = peekCustomerMenuCatalogCache(params.restaurantId);
        if (!cached) throw new Error('menu_catalog_unchanged_without_cache');
        commitEntry(params.restaurantId, body.version, cached);
        return cached;
      }
      return commitEntry(params.restaurantId, body.version, {
        menuItems: body.menuItems,
        menuCategories: body.menuCategories,
        recommendedItemIds: body.recommendedItemIds,
        notePresetCatalog: body.notePresetCatalog,
        choiceCatalog: body.choiceCatalog,
        menuTimeSlots: body.menuTimeSlots,
        menuCalendarConfig: body.menuCalendarConfig,
        menuItemBuffetPrices: body.menuItemBuffetPrices,
        menuItemBuffetAvailability: body.menuItemBuffetAvailability,
        guestListMotionEnabled: body.guestListMotionEnabled,
      });
    })
    .finally(() => {
      inFlightByRestaurantId.delete(params.restaurantId);
    });

  inFlightByRestaurantId.set(params.restaurantId, promise);
  return promise;
}

/**
 * Customer menu entry / attention resume: show cache immediately, then version-reconcile.
 * Sole path is {@link ensureCustomerMenuCatalog}.
 */
export function reconcileCustomerMenuCatalogOnEntry(params: {
  restaurantId: string;
  slug: string;
  seed?: CustomerMenuCatalog | null;
  seedVersion?: number;
}): {
  initial: CustomerMenuCatalog | null;
  ready: Promise<CustomerMenuCatalog>;
} {
  if (params.seed) {
    seedCustomerMenuCatalogCache(params.restaurantId, params.seed, params.seedVersion ?? 0);
  }
  const initial = peekCustomerMenuCatalogCache(params.restaurantId);
  const ready = ensureCustomerMenuCatalog({
    restaurantId: params.restaurantId,
    slug: params.slug,
  }).catch(() => {
    if (initial) return initial;
    throw new Error('menu_catalog_fetch_failed');
  });
  return { initial, ready };
}

/** Warm catalog while table detail is visible (replaces full menu page prefetch). */
export function warmCustomerMenuCatalog(params: {
  restaurantId: string;
  slug: string;
}): void {
  void ensureCustomerMenuCatalog(params).catch(() => {});
}
