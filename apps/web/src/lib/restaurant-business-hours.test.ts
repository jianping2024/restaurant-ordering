import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applyRestaurantDayWindowsToDays,
  findInvalidRestaurantHoursWindow,
  isRestaurantOpenNow,
  normalizeRestaurantBusinessHours,
  restaurantDayWindows,
  restaurantOpenUntilLabel,
  setRestaurantDayWindows,
} from './restaurant-business-hours';

describe('restaurant-business-hours', () => {
  const hours = normalizeRestaurantBusinessHours({
    timezone: 'Europe/Lisbon',
    week: {
      '1': [
        { open: '12:00', close: '15:00' },
        { open: '18:00', close: '23:00' },
      ],
    },
  });

  it('normalizes week windows', () => {
    assert.equal(hours.week['1']?.length, 2);
    assert.equal(hours.week['1']?.[0]?.open, '12:00');
  });

  it('detects open inside a window (Lisbon Monday lunch)', () => {
    // 2026-10-12 is a Monday
    const noon = new Date('2026-10-12T11:30:00.000Z'); // 12:30 Lisbon (WEST/UTC+1 in Oct)
    assert.equal(isRestaurantOpenNow(hours, 'Europe/Lisbon', noon), true);
    assert.equal(restaurantOpenUntilLabel(hours, 'Europe/Lisbon', noon), '15:00');
  });

  it('detects closed between lunch and dinner', () => {
    const afternoon = new Date('2026-10-12T15:00:00.000Z'); // 16:00 Lisbon
    assert.equal(isRestaurantOpenNow(hours, 'Europe/Lisbon', afternoon), false);
    assert.equal(restaurantOpenUntilLabel(hours, 'Europe/Lisbon', afternoon), null);
  });

  it('setRestaurantDayWindows clears a day when empty', () => {
    const next = setRestaurantDayWindows(hours, '1', []);
    assert.equal(restaurantDayWindows(next, '1').length, 0);
  });

  it('applyRestaurantDayWindowsToDays copies Monday onto weekdays', () => {
    const monday = restaurantDayWindows(hours, '1');
    const next = applyRestaurantDayWindowsToDays(hours, '1', ['2', '3']);
    assert.deepEqual(restaurantDayWindows(next, '2'), monday);
    assert.deepEqual(restaurantDayWindows(next, '3'), monday);
  });

  it('findInvalidRestaurantHoursWindow flags incomplete and same-time windows', () => {
    assert.equal(findInvalidRestaurantHoursWindow(hours), null);
    assert.deepEqual(
      findInvalidRestaurantHoursWindow({
        week: { '2': [{ open: '12:00', close: '12' }] },
      }),
      { day: '2', index: 0, reason: 'incomplete' },
    );
    assert.deepEqual(
      findInvalidRestaurantHoursWindow({
        week: { '3': [{ open: '12:00', close: '12:00' }] },
      }),
      { day: '3', index: 0, reason: 'same_time' },
    );
  });

  it('findInvalidRestaurantHoursWindow catches malformed API rows', () => {
    assert.equal(findInvalidRestaurantHoursWindow(hours), null);
    assert.deepEqual(
      findInvalidRestaurantHoursWindow({ week: { '1': [{ open: '12:00', close: '' }] } }),
      { day: '1', index: 0, reason: 'incomplete' },
    );
    assert.deepEqual(
      findInvalidRestaurantHoursWindow({ week: { '5': [{ open: '18:00', close: '18:00' }] } }),
      { day: '5', index: 0, reason: 'same_time' },
    );
  });
});
