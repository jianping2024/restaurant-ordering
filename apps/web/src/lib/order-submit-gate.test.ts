import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { verifyGuestOrderGeoGate } from './order-submit-gate';
import type { OrderRestaurantContext } from './order-restaurant-context';

const baseRestaurant: OrderRestaurantContext = {
  restaurantId: 'rest-1',
  slug: 'lucky-tea',
  buffetServiceMode: 'classic',
  geo: {
    latitude: 38.72,
    longitude: -9.14,
    orderRadiusMeters: 500,
  },
};

function makeRequest(host = 'mesa.example.com'): Request {
  return new Request(`https://${host}/api/restaurants/lucky-tea/orders/append`, {
    method: 'POST',
    headers: { host },
  });
}

describe('verifyGuestOrderGeoGate', () => {
  it('requires coords for dine-in guest when geo fence is active', () => {
    const res = verifyGuestOrderGeoGate({
      req: makeRequest(),
      restaurant: baseRestaurant,
      orderingChannel: 'dine_in',
      body: {},
    });
    assert.deepEqual(res, { ok: false, status: 400, error: 'location_required' });
  });

  it('rejects out-of-range dine-in guest', () => {
    const res = verifyGuestOrderGeoGate({
      req: makeRequest(),
      restaurant: baseRestaurant,
      orderingChannel: 'dine_in',
      body: { latitude: 38.73, longitude: -9.14 },
    });
    assert.deepEqual(res, { ok: false, status: 403, error: 'location_too_far' });
  });

  it('allows in-range dine-in guest', () => {
    const res = verifyGuestOrderGeoGate({
      req: makeRequest(),
      restaurant: baseRestaurant,
      orderingChannel: 'dine_in',
      body: { latitude: 38.7202, longitude: -9.1402 },
    });
    assert.deepEqual(res, { ok: true });
  });

  it('exempts takeaway channel from geo fence even without coords', () => {
    const res = verifyGuestOrderGeoGate({
      req: makeRequest(),
      restaurant: baseRestaurant,
      orderingChannel: 'takeaway',
      body: {},
    });
    assert.deepEqual(res, { ok: true });
  });
});
