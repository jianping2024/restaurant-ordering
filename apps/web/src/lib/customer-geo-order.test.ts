import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearWarmCustomerGeoSnapshot,
  geoFailureFromAppendErrorCode,
  prefetchCustomerGeoIfGranted,
  resolveCustomerGeoForOrder,
} from './customer-geo-order';

function fakePosition(latitude: number, longitude: number): GeolocationPosition {
  return {
    coords: {
      latitude,
      longitude,
      accuracy: 20,
      altitude: null,
      altitudeAccuracy: null,
      heading: null,
      speed: null,
      toJSON: () => ({}),
    },
    timestamp: Date.now(),
    toJSON: () => ({}),
  };
}

describe('resolveCustomerGeoForOrder', () => {
  afterEach(() => {
    clearWarmCustomerGeoSnapshot();
  });

  it('skips geo when restriction is off', async () => {
    const result = await resolveCustomerGeoForOrder({
      restaurant: {
        geo_latitude: 39.1,
        geo_longitude: -9.2,
        feature_flags: { geo_order_restriction: false },
        order_radius_meters: 100,
      },
      isWaiterFlow: false,
      isLocalDevHost: false,
    });
    assert.deepEqual(result, { ok: true });
  });

  it('skips geo for waiter flow', async () => {
    const result = await resolveCustomerGeoForOrder({
      restaurant: {
        geo_latitude: 39.1,
        geo_longitude: -9.2,
        feature_flags: {},
        order_radius_meters: 100,
      },
      isWaiterFlow: true,
      isLocalDevHost: false,
    });
    assert.deepEqual(result, { ok: true });
  });

  it('skips geo for takeaway channel', async () => {
    let called = false;
    const result = await resolveCustomerGeoForOrder({
      restaurant: {
        geo_latitude: 39.1,
        geo_longitude: -9.2,
        feature_flags: { geo_order_restriction: true },
        order_radius_meters: 100,
      },
      isWaiterFlow: false,
      orderingChannel: 'takeaway',
      isLocalDevHost: false,
      getPosition: async () => {
        called = true;
        return fakePosition(39.1, -9.2);
      },
    });
    assert.deepEqual(result, { ok: true });
    assert.equal(called, false);
  });

  it('returns measured distanceMeters and maxRadiusMeters when outside fence', async () => {
    const result = await resolveCustomerGeoForOrder({
      restaurant: {
        geo_latitude: 38.72,
        geo_longitude: -9.14,
        feature_flags: { geo_order_restriction: true },
        order_radius_meters: 100,
      },
      isWaiterFlow: false,
      orderingChannel: 'dine_in',
      isLocalDevHost: false,
      getPosition: async () => fakePosition(38.725, -9.14),
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.reason, 'too_far');
      assert.equal(result.maxRadiusMeters, 100);
      assert.equal(typeof result.distanceMeters, 'number');
      assert.ok((result.distanceMeters ?? 0) > 400);
    }
  });

  it('prefetchCustomerGeoIfGranted only warms cache when permission state is granted', async () => {
    let calls = 0;
    await prefetchCustomerGeoIfGranted({
      restaurant: {
        geo_latitude: 38.72,
        geo_longitude: -9.14,
        feature_flags: { geo_order_restriction: true },
        order_radius_meters: 500,
      },
      isWaiterFlow: false,
      orderingChannel: 'dine_in',
      isLocalDevHost: false,
      queryPermission: async () => 'prompt',
      resolveGeo: async () => {
        calls += 1;
        return { ok: true, latitude: 38.72, longitude: -9.14 };
      },
    });
    assert.equal(calls, 0);

    await prefetchCustomerGeoIfGranted({
      restaurant: {
        geo_latitude: 38.72,
        geo_longitude: -9.14,
        feature_flags: { geo_order_restriction: true },
        order_radius_meters: 500,
      },
      isWaiterFlow: false,
      orderingChannel: 'dine_in',
      isLocalDevHost: false,
      queryPermission: async () => 'granted',
      resolveGeo: async () => {
        calls += 1;
        return { ok: true, latitude: 38.72, longitude: -9.14 };
      },
    });
    assert.equal(calls, 1);
  });

  it('geoFailureFromAppendErrorCode maps location codes and ignores others', () => {
    assert.deepEqual(geoFailureFromAppendErrorCode('location_too_far'), { reason: 'too_far' });
    assert.deepEqual(geoFailureFromAppendErrorCode('location_required'), {
      reason: 'permission_denied',
    });
    assert.equal(geoFailureFromAppendErrorCode('buffet_required'), null);
  });
});
