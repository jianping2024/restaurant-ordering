import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  getBrowserPositionForGeoFence,
  isGeoPermissionDeniedError,
  type GeolocationLike,
} from './browser-geolocation';

function fakePosition(latitude: number, longitude: number): GeolocationPosition {
  return {
    coords: {
      latitude,
      longitude,
      accuracy: 25,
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

describe('getBrowserPositionForGeoFence', () => {
  it('aborts immediately without invoking getCurrentPosition when permissions API says denied', async () => {
    let calls = 0;
    const geolocation: GeolocationLike = {
      getCurrentPosition: () => {
        calls += 1;
      },
    };
    await assert.rejects(
      () =>
        getBrowserPositionForGeoFence({
          geolocation,
          queryPermission: async () => 'denied',
        }),
      (err) => isGeoPermissionDeniedError(err),
    );
    assert.equal(calls, 0);
  });

  it('stops immediately on PERMISSION_DENIED without firing a second geolocation attempt', async () => {
    const seen: PositionOptions[] = [];
    const geolocation: GeolocationLike = {
      getCurrentPosition: (_ok, err, options) => {
        if (options) seen.push(options);
        err?.({ code: 1, message: 'denied', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });
      },
    };
    await assert.rejects(
      () =>
        getBrowserPositionForGeoFence({
          acceptWithinFence: { latitude: 38.72, longitude: -9.14, maxMeters: 500 },
          geolocation,
          queryPermission: async () => 'prompt',
        }),
      (err) => isGeoPermissionDeniedError(err),
    );
    assert.equal(seen.length, 1);
    assert.equal(seen[0]?.enableHighAccuracy, false);
  });

  it('returns immediately on guest coarse fix when inside fence (skips high-accuracy GPS wait)', async () => {
    const seen: PositionOptions[] = [];
    const geolocation: GeolocationLike = {
      getCurrentPosition: (ok, _err, options) => {
        if (options) seen.push(options);
        ok(fakePosition(38.7201, -9.1401));
      },
    };
    const pos = await getBrowserPositionForGeoFence({
      acceptWithinFence: { latitude: 38.72, longitude: -9.14, maxMeters: 500 },
      geolocation,
      queryPermission: async () => 'granted',
    });
    assert.equal(seen.length, 1);
    assert.equal(seen[0]?.enableHighAccuracy, false);
    assert.equal(pos.coords.latitude, 38.7201);
  });

  it('refines with high-accuracy GPS when guest coarse fix drifts outside fence', async () => {
    const seen: PositionOptions[] = [];
    const geolocation: GeolocationLike = {
      getCurrentPosition: (ok, _err, options) => {
        if (options) seen.push(options);
        if (options?.enableHighAccuracy === false) {
          // ~1.1km away coarse drift
          ok(fakePosition(38.73, -9.14));
          return;
        }
        // GPS returns inside fence
        ok(fakePosition(38.7202, -9.1401));
      },
    };
    const pos = await getBrowserPositionForGeoFence({
      acceptWithinFence: { latitude: 38.72, longitude: -9.14, maxMeters: 500 },
      geolocation,
      queryPermission: async () => 'granted',
    });
    assert.equal(seen.length, 2);
    assert.equal(seen[0]?.enableHighAccuracy, false);
    assert.equal(seen[1]?.enableHighAccuracy, true);
    assert.equal(pos.coords.latitude, 38.7202);
  });

  it('falls back to coarse candidate if coarse was outside and high-accuracy times out', async () => {
    const geolocation: GeolocationLike = {
      getCurrentPosition: (ok, err, options) => {
        if (options?.enableHighAccuracy === false) {
          ok(fakePosition(38.73, -9.14));
          return;
        }
        err?.({ code: 3, message: 'timeout', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });
      },
    };
    const pos = await getBrowserPositionForGeoFence({
      acceptWithinFence: { latitude: 38.72, longitude: -9.14, maxMeters: 500 },
      geolocation,
      queryPermission: async () => 'granted',
    });
    assert.equal(pos.coords.latitude, 38.73);
  });

  it('settings anchor prefers high accuracy and stops on PERMISSION_DENIED', async () => {
    const seen: PositionOptions[] = [];
    const geolocation: GeolocationLike = {
      getCurrentPosition: (_ok, err, options) => {
        if (options) seen.push(options);
        err?.({ code: 1, message: 'denied', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });
      },
    };
    await assert.rejects(
      () =>
        getBrowserPositionForGeoFence({
          geolocation,
          queryPermission: async () => 'prompt',
        }),
      (err) => isGeoPermissionDeniedError(err),
    );
    assert.equal(seen.length, 1);
    assert.equal(seen[0]?.enableHighAccuracy, true);
  });
});
