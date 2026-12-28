import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_ONLINE_TAKEAWAY_SETTINGS,
  onlineTakeawayTodayPickupSlots,
  onlineTakeawayWindowCutoffTime,
  parseOnlineTakeawaySettingsBody,
  resolveOnlineTakeawayWindowState,
} from './online-takeaway-rules';
import { normalizeRestaurantBusinessHours } from '@/lib/restaurant-business-hours';

describe('online-takeaway cutoff rules', () => {
  const grandeHours = normalizeRestaurantBusinessHours({
    week: {
      '1': [{ open: '12:00', close: '23:00' }],
      '2': [{ open: '11:00', close: '23:00' }],
    },
  });

  const grandeSettings = {
    ...DEFAULT_ONLINE_TAKEAWAY_SETTINGS,
    prepMinutes: 20,
    cutoffBeforeCloseMinutes: 20,
  };

  it('defaults cutoffBeforeCloseMinutes to 30', () => {
    assert.equal(DEFAULT_ONLINE_TAKEAWAY_SETTINGS.cutoffBeforeCloseMinutes, 30);
  });

  it('keeps accepting orders until close - cutoff (no prep/rounding double deduction)', () => {
    // Mon 2026-12-28 22:33 WET (UTC+0)
    const at2233 = new Date('2026-12-28T22:33:00Z');
    assert.deepEqual(
      resolveOnlineTakeawayWindowState(grandeHours, 'Europe/Lisbon', grandeSettings, at2233),
      { open: true, openTime: '12:00', closeTime: '23:00', cutoffTime: '22:40' },
    );

    const at2239 = new Date('2026-12-28T22:39:00Z');
    assert.equal(
      resolveOnlineTakeawayWindowState(grandeHours, 'Europe/Lisbon', grandeSettings, at2239).open,
      true,
    );

    const at2240 = new Date('2026-12-28T22:40:00Z');
    assert.deepEqual(
      resolveOnlineTakeawayWindowState(grandeHours, 'Europe/Lisbon', grandeSettings, at2240),
      {
        open: false,
        reason: 'cutoff',
        cutoffTime: '22:40',
        nextOpen: { weekday: 2, open: '11:00', isToday: false, isTomorrow: true },
      },
    );

    const at2300 = new Date('2026-12-28T23:00:00Z');
    assert.deepEqual(
      resolveOnlineTakeawayWindowState(grandeHours, 'Europe/Lisbon', grandeSettings, at2300),
      {
        open: false,
        reason: 'closed',
        cutoffTime: null,
        nextOpen: { weekday: 2, open: '11:00', isToday: false, isTomorrow: true },
      },
    );
  });

  it('stays closed before opening time', () => {
    const at1000 = new Date('2026-12-28T10:00:00Z');
    assert.deepEqual(
      resolveOnlineTakeawayWindowState(grandeHours, 'Europe/Lisbon', grandeSettings, at1000),
      {
        open: false,
        reason: 'closed',
        cutoffTime: null,
        nextOpen: { weekday: 1, open: '12:00', isToday: true, isTomorrow: false },
      },
    );
    assert.deepEqual(
      onlineTakeawayTodayPickupSlots(grandeHours, 'Europe/Lisbon', grandeSettings, at1000),
      [],
    );
  });

  it('supports split shifts and points nextOpen to dinner after lunch cutoff', () => {
    const splitHours = normalizeRestaurantBusinessHours({
      week: {
        '1': [
          { open: '12:00', close: '15:00' },
          { open: '19:00', close: '23:00' },
        ],
      },
    });
    const at1440 = new Date('2026-12-28T14:40:00Z');
    assert.deepEqual(
      resolveOnlineTakeawayWindowState(
        splitHours,
        'Europe/Lisbon',
        DEFAULT_ONLINE_TAKEAWAY_SETTINGS,
        at1440,
      ),
      {
        open: false,
        reason: 'cutoff',
        cutoffTime: '14:30',
        nextOpen: { weekday: 1, open: '19:00', isToday: true, isTomorrow: false },
      },
    );
  });

  it('supports overnight windows cleanly', () => {
    const overnight = normalizeRestaurantBusinessHours({
      week: {
        '1': [{ open: '19:00', close: '01:00' }],
        '2': [{ open: '19:00', close: '01:00' }],
      },
    });
    assert.equal(onlineTakeawayWindowCutoffTime({ open: '19:00', close: '01:00' }, 30), '00:30');
    assert.equal(onlineTakeawayWindowCutoffTime({ open: '19:00', close: '00:00' }, 30), '23:30');

    // Tue 00:15 is still inside Monday's 19:00-01:00 window (cutoff 00:30)
    const tue0015 = new Date('2026-12-29T00:15:00Z');
    assert.equal(
      resolveOnlineTakeawayWindowState(
        overnight,
        'Europe/Lisbon',
        DEFAULT_ONLINE_TAKEAWAY_SETTINGS,
        tue0015,
      ).open,
      true,
    );

    const tue0035 = new Date('2026-12-29T00:35:00Z');
    assert.deepEqual(
      resolveOnlineTakeawayWindowState(
        overnight,
        'Europe/Lisbon',
        DEFAULT_ONLINE_TAKEAWAY_SETTINGS,
        tue0035,
      ),
      {
        open: false,
        reason: 'cutoff',
        cutoffTime: '00:30',
        nextOpen: { weekday: 2, open: '19:00', isToday: true, isTomorrow: false },
      },
    );
  });

  it('strictly validates settings bounds on PATCH', () => {
    const ok = parseOnlineTakeawaySettingsBody(
      { cutoffBeforeCloseMinutes: 45, prepMinutes: 25 },
      DEFAULT_ONLINE_TAKEAWAY_SETTINGS,
    );
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.settings.cutoffBeforeCloseMinutes, 45);
      assert.equal(ok.settings.prepMinutes, 25);
    }

    assert.deepEqual(
      parseOnlineTakeawaySettingsBody(
        { cutoffBeforeCloseMinutes: 181 },
        DEFAULT_ONLINE_TAKEAWAY_SETTINGS,
      ),
      { ok: false, field: 'cutoffBeforeCloseMinutes' },
    );

    assert.deepEqual(
      parseOnlineTakeawaySettingsBody(
        { cutoffBeforeCloseMinutes: 12.5 },
        DEFAULT_ONLINE_TAKEAWAY_SETTINGS,
      ),
      { ok: false, field: 'cutoffBeforeCloseMinutes' },
    );

    assert.deepEqual(
      parseOnlineTakeawaySettingsBody(
        { packagingFeeEur: -1 },
        DEFAULT_ONLINE_TAKEAWAY_SETTINGS,
      ),
      { ok: false, field: 'packagingFeeEur' },
    );

    const withNullPhone = parseOnlineTakeawaySettingsBody(
      { ...DEFAULT_ONLINE_TAKEAWAY_SETTINGS, whatsappPhone: null },
      DEFAULT_ONLINE_TAKEAWAY_SETTINGS,
    );
    assert.equal(withNullPhone.ok, true);
    if (withNullPhone.ok) {
      assert.equal(withNullPhone.settings.whatsappPhone, null);
    }
  });
});
