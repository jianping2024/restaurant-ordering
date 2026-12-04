import {
  resolveActiveGeoOrderCoords,
  type GeoOrderRestrictionFields,
} from '@mesa/shared';
import {
  getBrowserPositionForGeoFence,
  isGeoPermissionDeniedError,
  queryBrowserGeoPermissionState,
  type GeoPermissionState,
} from '@/lib/browser-geolocation';
import { distanceMeters } from '@/lib/geo-distance';
import { normalizeOrderingChannel, type OrderingChannel } from '@/lib/instore-takeaway';
import { normalizeOrderRadiusMeters } from '@/lib/order-radius';

export type CustomerGeoOrderFailure =
  | 'permission_denied'
  | 'not_supported'
  | 'check_failed'
  | 'too_far';

export type CustomerGeoOrderFailureDetail = {
  reason: CustomerGeoOrderFailure;
  distanceMeters?: number;
  maxRadiusMeters?: number;
};

export type CustomerGeoOrderResult =
  | { ok: true; latitude?: number; longitude?: number }
  | ({ ok: false } & CustomerGeoOrderFailureDetail);

type RestaurantGeoConfig = GeoOrderRestrictionFields & {
  order_radius_meters?: number | null;
};

/** Reuse entry/submit coords when still within TTL and inside fence. */
export const CUSTOMER_GEO_WARM_TTL_MS = 90_000;

/** Localhost / loopback only — matches server append geo bypass hosts. */
export function isCustomerGeoLocalDevHost(): boolean {
  if (typeof window === 'undefined') return false;
  return ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname);
}

type WarmGeoSnapshot = {
  latitude: number;
  longitude: number;
  fetchedAt: number;
};

let warmGeoSnapshot: WarmGeoSnapshot | null = null;

export function clearWarmCustomerGeoSnapshot(): void {
  warmGeoSnapshot = null;
}

function storeWarmGeoSnapshot(latitude: number, longitude: number): void {
  warmGeoSnapshot = { latitude, longitude, fetchedAt: Date.now() };
}

function readWarmGeoSnapshot(): { latitude: number; longitude: number } | null {
  if (!warmGeoSnapshot) return null;
  if (Date.now() - warmGeoSnapshot.fetchedAt > CUSTOMER_GEO_WARM_TTL_MS) {
    warmGeoSnapshot = null;
    return null;
  }
  return {
    latitude: warmGeoSnapshot.latitude,
    longitude: warmGeoSnapshot.longitude,
  };
}

function coordsWithinFence(
  latitude: number,
  longitude: number,
  anchor: { latitude: number; longitude: number },
  orderRadiusMeters: number | null | undefined,
): boolean {
  const maxMeters = normalizeOrderRadiusMeters(orderRadiusMeters);
  return distanceMeters(latitude, longitude, anchor.latitude, anchor.longitude) <= maxMeters;
}

function classifyGeoError(error: unknown): CustomerGeoOrderFailure {
  if (isGeoPermissionDeniedError(error)) return 'permission_denied';
  if (error instanceof Error && error.message === 'not-supported') return 'not_supported';
  return 'check_failed';
}

function resolveWarmCoordsForAnchor(
  restaurant: RestaurantGeoConfig,
  anchor: { latitude: number; longitude: number },
): { latitude: number; longitude: number } | null {
  const warm = readWarmGeoSnapshot();
  if (!warm) return null;
  if (!coordsWithinFence(warm.latitude, warm.longitude, anchor, restaurant.order_radius_meters)) {
    return null;
  }
  return warm;
}

export function geoFailureFromAppendErrorCode(
  code: string | undefined,
): CustomerGeoOrderFailureDetail | null {
  if (code === 'location_too_far') return { reason: 'too_far' };
  if (code === 'location_required') return { reason: 'permission_denied' };
  return null;
}

/** Resolve optional customer coordinates before append/round-send; skips waiter, takeaway, or disabled fence. */
export async function resolveCustomerGeoForOrder(params: {
  restaurant: RestaurantGeoConfig;
  isWaiterFlow: boolean;
  orderingChannel?: OrderingChannel | string | null;
  isLocalDevHost: boolean;
  getPosition?: typeof getBrowserPositionForGeoFence;
}): Promise<CustomerGeoOrderResult> {
  const { restaurant, isWaiterFlow, orderingChannel, isLocalDevHost } = params;
  if (isWaiterFlow || normalizeOrderingChannel(orderingChannel) === 'takeaway') {
    return { ok: true };
  }

  const anchor = resolveActiveGeoOrderCoords(restaurant);
  if (!anchor) return { ok: true };

  const warm = resolveWarmCoordsForAnchor(restaurant, anchor);
  if (warm) {
    return { ok: true, latitude: warm.latitude, longitude: warm.longitude };
  }

  const maxRadiusMeters = normalizeOrderRadiusMeters(restaurant.order_radius_meters);
  const locate = params.getPosition ?? getBrowserPositionForGeoFence;

  let position: GeolocationPosition;
  try {
    position = await locate({
      acceptWithinFence: {
        latitude: anchor.latitude,
        longitude: anchor.longitude,
        maxMeters: maxRadiusMeters,
      },
    });
  } catch (error) {
    if (isLocalDevHost) {
      return {
        ok: true,
        latitude: anchor.latitude,
        longitude: anchor.longitude,
      };
    }
    return { ok: false, reason: classifyGeoError(error) };
  }

  const latitude = position.coords.latitude;
  const longitude = position.coords.longitude;
  const dist = distanceMeters(latitude, longitude, anchor.latitude, anchor.longitude);

  if (dist > maxRadiusMeters) {
    if (isLocalDevHost) {
      return { ok: true, latitude, longitude };
    }
    return {
      ok: false,
      reason: 'too_far',
      distanceMeters: Math.round(dist),
      maxRadiusMeters,
    };
  }

  storeWarmGeoSnapshot(latitude, longitude);
  return { ok: true, latitude, longitude };
}

/**
 * Silent entry warm-up: only pre-populates warm coords when browser permission is
 * already granted, so prompt/denied phones are never disturbed on menu open.
 */
export async function prefetchCustomerGeoIfGranted(params: {
  restaurant: RestaurantGeoConfig;
  isWaiterFlow: boolean;
  orderingChannel?: OrderingChannel | string | null;
  isLocalDevHost: boolean;
  queryPermission?: () => Promise<GeoPermissionState>;
  resolveGeo?: typeof resolveCustomerGeoForOrder;
}): Promise<void> {
  if (params.isWaiterFlow || normalizeOrderingChannel(params.orderingChannel) === 'takeaway') {
    return;
  }
  const anchor = resolveActiveGeoOrderCoords(params.restaurant);
  if (!anchor) return;
  if (resolveWarmCoordsForAnchor(params.restaurant, anchor)) return;

  const state = await (params.queryPermission ?? queryBrowserGeoPermissionState)();
  if (state !== 'granted') return;

  await (params.resolveGeo ?? resolveCustomerGeoForOrder)({
    restaurant: params.restaurant,
    isWaiterFlow: params.isWaiterFlow,
    orderingChannel: params.orderingChannel,
    isLocalDevHost: params.isLocalDevHost,
  });
}
