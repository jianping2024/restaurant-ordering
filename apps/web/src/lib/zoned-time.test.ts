import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  calendarDateInTimezone,
  getZonedCalendarParts,
  parseRestaurantTimeZone,
  suggestRestaurantTimeZoneFromGeo,
  zonedDayStartUtcIso,
  zonedWallTimeToUtcIso,
} from '@/lib/zoned-time';

describe('suggestRestaurantTimeZoneFromGeo', () => {
  it('maps Portuguese regions', () => {
    assert.equal(suggestRestaurantTimeZoneFromGeo(37.74, -25.67), 'Atlantic/Azores'); // Ponta Delgada
    assert.equal(suggestRestaurantTimeZoneFromGeo(32.65, -16.91), 'Atlantic/Madeira'); // Funchal
    assert.equal(suggestRestaurantTimeZoneFromGeo(38.72, -9.14), 'Europe/Lisbon');
    assert.equal(suggestRestaurantTimeZoneFromGeo(null, -9.14), null);
    assert.equal(suggestRestaurantTimeZoneFromGeo(Number.NaN, -9.14), null);
  });
});

describe('parseRestaurantTimeZone', () => {
  it('falls back to Lisbon for unknown values', () => {
    assert.equal(parseRestaurantTimeZone('Atlantic/Azores'), 'Atlantic/Azores');
    assert.equal(parseRestaurantTimeZone('Asia/Shanghai'), 'Europe/Lisbon');
    assert.equal(parseRestaurantTimeZone(null), 'Europe/Lisbon');
  });
});

describe('zoned day boundaries', () => {
  it('Azores day starts one hour after Lisbon', () => {
    assert.equal(zonedDayStartUtcIso('2026-07-06', 'Europe/Lisbon'), '2026-07-05T23:00:00.000Z');
    assert.equal(zonedDayStartUtcIso('2026-07-06', 'Atlantic/Azores'), '2026-07-06T00:00:00.000Z');
  });

  it('handles the Azores DST jump (midnight skipped)', () => {
    assert.equal(zonedDayStartUtcIso('2026-03-29', 'Atlantic/Azores'), '2026-03-29T01:00:00.000Z');
  });

  it('calendar date differs around midnight', () => {
    const at = new Date('2026-07-05T23:30:00Z');
    assert.equal(calendarDateInTimezone(at, 'Europe/Lisbon'), '2026-07-06');
    assert.equal(calendarDateInTimezone(at, 'Atlantic/Azores'), '2026-07-05');
  });

  it('reads the hour after midnight as 0, not 24', () => {
    assert.deepEqual(getZonedCalendarParts(new Date('2026-12-22T00:58:00Z'), 'Europe/Lisbon'), {
      dateKey: '2026-12-22',
      hour: 0,
      minute: 58,
    });
  });

  it('wall time converts per zone', () => {
    assert.equal(zonedWallTimeToUtcIso('2026-07-06', '22:45', 'Atlantic/Azores'), '2026-07-06T22:45:00.000Z');
    assert.equal(zonedWallTimeToUtcIso('2026-07-06', '22:45', 'Europe/Lisbon'), '2026-07-06T21:45:00.000Z');
  });
});
