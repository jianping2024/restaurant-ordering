import { distanceMeters } from '@/lib/geo-distance';
import { normalizeOrderingChannel, type OrderingChannel } from '@/lib/instore-takeaway';
import type { OrderRestaurantContext } from '@/lib/order-restaurant-context';

const isDevBypassHost = (host: string) =>
  host.startsWith('localhost') || host.startsWith('127.0.0.1') || host.endsWith('.local');

export type OrderAppendGateBody = {
  latitude?: unknown;
  longitude?: unknown;
};

export type OrderAppendGeoGateResult =
  | { ok: true }
  | { ok: false; status: number; error: string };

/** Guest geo fence for orders/append + sushi submit-request (dine-in only; takeaway exempt). */
export function verifyGuestOrderGeoGate(params: {
  req: Request;
  restaurant: OrderRestaurantContext;
  orderingChannel?: OrderingChannel | string | null;
  body: OrderAppendGateBody;
}): OrderAppendGeoGateResult {
  const { req, restaurant, orderingChannel, body } = params;

  if (restaurant.geo && normalizeOrderingChannel(orderingChannel) !== 'takeaway') {
    const lat = Number(body.latitude);
    const lon = Number(body.longitude);
    const host = req.headers.get('host') || '';
    const devBypass = process.env.NODE_ENV !== 'production' && isDevBypassHost(host);

    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return { ok: false, status: 400, error: 'location_required' };
    }

    const dist = distanceMeters(lat, lon, restaurant.geo.latitude, restaurant.geo.longitude);
    if (dist > restaurant.geo.orderRadiusMeters && !devBypass) {
      return { ok: false, status: 403, error: 'location_too_far' };
    }
  }

  return { ok: true };
}
