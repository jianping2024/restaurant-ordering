import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  describeGuestOrderStopCoverage,
  findInvalidGuestOrderStopTimeIndex,
  formatGuestOrderStopNotice,
  normalizeGuestOrderStopConfig,
  resolveGuestOrderStop,
} from '@/lib/guest-order-stop';
import type { RestaurantBusinessHours } from '@/lib/restaurant-business-hours';

const hours: RestaurantBusinessHours = {
  week: {
    '1': [
      { open: '12:00', close: '15:00' },
      { open: '19:00', close: '23:00' },
    ],
  },
};

/** Monday 2026-03-02 in Lisbon. */
function atLisbon(isoLocal: string): Date {
  // Pass as UTC-equivalent wall by constructing with explicit offset +00:00 then
  // resolveGuestOrderStop uses Europe/Lisbon parts — use Date with Z that maps correctly.
  // Simpler: use noon UTC on a known Monday and adjust — prefer Intl-stable fixed instants.
  return new Date(isoLocal);
}

describe('findInvalidGuestOrderStopTimeIndex', () => {
  it('returns null when empty or all times normalize cleanly', () => {
    assert.equal(findInvalidGuestOrderStopTimeIndex([]), null);
    assert.equal(findInvalidGuestOrderStopTimeIndex(['14:30', '22', '9:0']), null);
  });

  it('flags blank or out-of-range draft rows instead of silently dropping them', () => {
    assert.equal(findInvalidGuestOrderStopTimeIndex(['14:30', '']), 1);
    assert.equal(findInvalidGuestOrderStopTimeIndex(['23:6', '22:00']), 0);
    assert.equal(findInvalidGuestOrderStopTimeIndex(['25:00']), 0);
  });
});

describe('normalizeGuestOrderStopConfig', () => {
  it('defaults grace to 60 and sorts unique times', () => {
    const c = normalizeGuestOrderStopConfig({
      times: ['22:00', '14:30', '14:30', 'bad'],
    });
    assert.deepEqual(c.times, ['14:30', '22:00']);
    assert.equal(c.afterCloseMinutes, 60);
  });
});

describe('resolveGuestOrderStop', () => {
  it('allows when disabled', () => {
    const r = resolveGuestOrderStop({ timeZone: 'Europe/Lisbon',
      enabled: false,
      config: { times: ['14:30'], after_close_minutes: 60 },
      businessHours: hours,
      now: atLisbon('2026-03-02T15:00:00+00:00'),
    });
    assert.equal(r.blocked, false);
  });

  it('blocks after lunch stop inside window', () => {
    // 14:45 Lisbon ≈ 14:45WET / 13:45 UTC in March (WET=UTC). Use March before DST: WET.
    const r = resolveGuestOrderStop({ timeZone: 'Europe/Lisbon',
      enabled: true,
      config: { times: ['14:30', '22:00'], after_close_minutes: 60 },
      businessHours: hours,
      now: atLisbon('2026-03-02T14:45:00+00:00'),
    });
    assert.equal(r.blocked, true);
    if (r.blocked) {
      assert.equal(r.stopAt, '14:30');
      assert.match(r.hoursLabel, /12:00/);
    }
  });

  it('allows before lunch stop', () => {
    const r = resolveGuestOrderStop({ timeZone: 'Europe/Lisbon',
      enabled: true,
      config: { times: ['14:30', '22:00'], after_close_minutes: 60 },
      businessHours: hours,
      now: atLisbon('2026-03-02T14:00:00+00:00'),
    });
    assert.equal(r.blocked, false);
  });

  it('blocks during grace after lunch close when past stop', () => {
    const r = resolveGuestOrderStop({ timeZone: 'Europe/Lisbon',
      enabled: true,
      config: { times: ['14:30'], after_close_minutes: 60 },
      businessHours: hours,
      now: atLisbon('2026-03-02T15:30:00+00:00'),
    });
    assert.equal(r.blocked, true);
  });

  it('allows in the gap after grace before dinner', () => {
    const r = resolveGuestOrderStop({ timeZone: 'Europe/Lisbon',
      enabled: true,
      config: { times: ['14:30', '22:00'], after_close_minutes: 60 },
      businessHours: hours,
      now: atLisbon('2026-03-02T16:30:00+00:00'),
    });
    assert.equal(r.blocked, false);
  });

  it('allows early dinner before dinner stop', () => {
    const r = resolveGuestOrderStop({ timeZone: 'Europe/Lisbon',
      enabled: true,
      config: { times: ['14:30', '22:00'], after_close_minutes: 60 },
      businessHours: hours,
      now: atLisbon('2026-03-02T20:00:00+00:00'),
    });
    assert.equal(r.blocked, false);
  });

  it('uses close as stop when no times fall in the window', () => {
    const r = resolveGuestOrderStop({ timeZone: 'Europe/Lisbon',
      enabled: true,
      config: { times: [], after_close_minutes: 60 },
      businessHours: hours,
      now: atLisbon('2026-03-02T15:10:00+00:00'),
    });
    assert.equal(r.blocked, true);
    if (r.blocked) assert.equal(r.stopAt, '15:00');
  });
});

describe('formatGuestOrderStopNotice', () => {
  it('fills hours and stop', () => {
    assert.equal(
      formatGuestOrderStopNotice({
        hoursLabel: '12:00–15:00',
        stopAt: '14:30',
        template: '本店的工作时间为 {hours}，{stop} 后停止接单，敬请谅解',
      }),
      '本店的工作时间为 12:00–15:00，14:30 后停止接单，敬请谅解',
    );
  });
});

describe('resolveGuestOrderStop restaurant time zone', () => {
  const config = { times: ['22:45'], after_close_minutes: 0 };
  // Monday 2026-07-06, summer: Lisbon = UTC+1, Azores = UTC+0.
  it('Azores store is still open at 22:40 local', () => {
    const r = resolveGuestOrderStop({
      enabled: true,
      config,
      businessHours: hours,
      timeZone: 'Atlantic/Azores',
      now: new Date('2026-07-06T22:40:00Z'),
    });
    assert.equal(r.blocked, false);
  });

  it('Azores store stops at 22:45 local, not 22:45 Lisbon', () => {
    const atLisbonStop = new Date('2026-07-06T21:45:00Z');
    assert.equal(
      resolveGuestOrderStop({ enabled: true, config, businessHours: hours, timeZone: 'Atlantic/Azores', now: atLisbonStop }).blocked,
      false,
    );
    assert.equal(
      resolveGuestOrderStop({ enabled: true, config, businessHours: hours, timeZone: 'Europe/Lisbon', now: atLisbonStop }).blocked,
      true,
    );
    assert.equal(
      resolveGuestOrderStop({ enabled: true, config, businessHours: hours, timeZone: 'Atlantic/Azores', now: new Date('2026-07-06T22:45:00Z') }).blocked,
      true,
    );
  });
});

describe('describeGuestOrderStopCoverage', () => {
  it('flags empty business hours (gate never blocks)', () => {
    const c = describeGuestOrderStopCoverage({
      config: { times: ['13:56'], after_close_minutes: 60 },
      businessHours: {},
    });
    assert.equal(c.hasBusinessHours, false);
    assert.deepEqual(c.windows, []);
    assert.deepEqual(c.unusedTimes, ['13:56']);
  });

  it('maps times to windows like the gate and lists out-of-window times', () => {
    const c = describeGuestOrderStopCoverage({
      config: { times: ['13:56', '17:00'], after_close_minutes: 60 },
      businessHours: hours,
    });
    assert.equal(c.hasBusinessHours, true);
    assert.deepEqual(c.windows, [
      { open: '12:00', close: '15:00', stopAt: '13:56' },
      { open: '19:00', close: '23:00', stopAt: '23:00' },
    ]);
    assert.deepEqual(c.unusedTimes, ['17:00']);
  });

  it('dedupes the same window across weekdays and handles overnight', () => {
    const c = describeGuestOrderStopCoverage({
      config: { times: ['01:00'] },
      businessHours: {
        week: {
          '5': [{ open: '20:00', close: '02:00' }],
          '6': [{ open: '20:00', close: '02:00' }],
        },
      },
    });
    assert.deepEqual(c.windows, [{ open: '20:00', close: '02:00', stopAt: '01:00' }]);
    assert.deepEqual(c.unusedTimes, []);
  });
});
