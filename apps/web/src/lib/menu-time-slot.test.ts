import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  EMPTY_MENU_CALENDAR_CONFIG,
  isMenuItemServedInAvailability,
  parseMenuBlockedAvailabilityBody,
  resolveMenuCalendarKind,
  resolveMenuTimeSlotId,
  resolveSessionMenuAvailabilityContext,
  toggleBlockedAvailabilityCell,
  toggleBlockedAvailabilityColumn,
  toggleBlockedAvailabilityRow,
  type MenuCalendarConfig,
  type MenuTimeSlot,
} from './menu-time-slot';

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const LUNCH_ID = '11111111-1111-4111-8111-111111111111';
const DINNER_ID = '22222222-2222-4222-8222-222222222222';
const lunch: MenuTimeSlot = {
  id: LUNCH_ID,
  name: '午市',
  start_time: '12:00:00',
  end_time: '15:00:00',
  weekdays: ALL_DAYS,
  sort_order: 0,
};
const dinner: MenuTimeSlot = {
  id: DINNER_ID,
  name: '晚市',
  start_time: '19:00:00',
  end_time: '23:00:00',
  weekdays: ALL_DAYS,
  sort_order: 1,
};
const slots = [lunch, dinner];

/** 2026-10-20 is a Tuesday; Lisbon is UTC+1 (WEST) that day. */
function lisbon(hhmm: string, date = '2026-10-20'): Date {
  return new Date(`${date}T${hhmm}:00+01:00`);
}

describe('resolveMenuTimeSlotId', () => {
  it('inside a slot → that slot', () => {
    assert.equal(resolveMenuTimeSlotId(slots, lisbon('13:00'), 'Europe/Lisbon'), LUNCH_ID);
    assert.equal(resolveMenuTimeSlotId(slots, lisbon('20:00'), 'Europe/Lisbon'), DINNER_ID);
  });

  it('overtime after lunch stays lunch until the midpoint', () => {
    assert.equal(resolveMenuTimeSlotId(slots, lisbon('16:30'), 'Europe/Lisbon'), LUNCH_ID);
    assert.equal(resolveMenuTimeSlotId(slots, lisbon('16:59'), 'Europe/Lisbon'), LUNCH_ID);
  });

  it('early dinner opening picks dinner', () => {
    assert.equal(resolveMenuTimeSlotId(slots, lisbon('18:30'), 'Europe/Lisbon'), DINNER_ID);
    assert.equal(resolveMenuTimeSlotId(slots, lisbon('17:01'), 'Europe/Lisbon'), DINNER_ID);
  });

  it('exact midpoint tie → lower sort_order', () => {
    assert.equal(resolveMenuTimeSlotId(slots, lisbon('17:00'), 'Europe/Lisbon'), LUNCH_ID);
  });

  it('weekday filter skips slots not running that day', () => {
    const weekdayLunch = { ...lunch, weekdays: [1, 2, 3, 4, 5] };
    // 2026-10-25 is a Sunday (Lisbon back on UTC+0 after DST end).
    const sundayNoon = new Date('2026-10-25T12:30:00+00:00');
    assert.equal(resolveMenuTimeSlotId([weekdayLunch, dinner], sundayNoon, 'Europe/Lisbon'), DINNER_ID);
    assert.equal(resolveMenuTimeSlotId([weekdayLunch], sundayNoon, 'Europe/Lisbon'), null);
  });

  it('no slots → null', () => {
    assert.equal(resolveMenuTimeSlotId([], lisbon('13:00'), 'Europe/Lisbon'), null);
  });
});

describe('resolveMenuCalendarKind', () => {
  const calendar: MenuCalendarConfig = {
    fridayWeekendFrom: '18:00:00',
    overrides: [
      { on_date: '2026-10-20', kind: 'holiday' },
      { on_date: '2026-10-21', kind: 'special' },
    ],
  };

  it('matches holiday and special overrides first', () => {
    assert.equal(resolveMenuCalendarKind(lisbon('13:00', '2026-10-20'), 'Europe/Lisbon', calendar), 'holiday');
    assert.equal(resolveMenuCalendarKind(lisbon('13:00', '2026-10-21'), 'Europe/Lisbon', calendar), 'special');
  });

  it('respects Friday weekend cutoff and Saturday/Sunday', () => {
    // 2026-10-23 is Friday; 2026-10-24 is Saturday
    assert.equal(resolveMenuCalendarKind(lisbon('13:00', '2026-10-23'), 'Europe/Lisbon', calendar), 'weekday');
    assert.equal(resolveMenuCalendarKind(lisbon('18:00', '2026-10-23'), 'Europe/Lisbon', calendar), 'weekend');
    assert.equal(resolveMenuCalendarKind(lisbon('13:00', '2026-10-24'), 'Europe/Lisbon', calendar), 'weekend');
  });
});

describe('resolveSessionMenuAvailabilityContext', () => {
  it('session opened at weekday lunch keeps weekday lunch even at dinner time', () => {
    const openedAt = lisbon('14:50', '2026-10-22').toISOString(); // Thursday
    assert.deepEqual(
      resolveSessionMenuAvailabilityContext(
        slots,
        openedAt,
        lisbon('19:30', '2026-10-22'),
        'Europe/Lisbon',
        EMPTY_MENU_CALENDAR_CONFIG,
      ),
      { slotId: LUNCH_ID, calendarKind: 'weekday' },
    );
  });
});

describe('isMenuItemServedInAvailability', () => {
  const wagyu = {
    id: 'wagyu',
    blocked_availability: [{ calendar_kind: 'weekday' as const, time_slot_id: LUNCH_ID }],
  };

  it('Wagyu default blocks weekday lunch across dine-in, takeaway, and inherit buffet', () => {
    const weekdayLunch = { slotId: LUNCH_ID, calendarKind: 'weekday' as const };
    const buffetAvailability = { wagyu: { std: null, prem: [] } };

    assert.equal(
      isMenuItemServedInAvailability({ item: wagyu, availability: weekdayLunch, orderingChannel: 'dine_in' }),
      false,
    );
    assert.equal(
      isMenuItemServedInAvailability({ item: wagyu, availability: weekdayLunch, orderingChannel: 'takeaway' }),
      false,
    );
    assert.equal(
      isMenuItemServedInAvailability({
        item: wagyu,
        availability: weekdayLunch,
        orderingChannel: 'dine_in',
        buffetId: 'std',
        buffetAvailability,
      }),
      false,
    );
    // Premium buffet explicitly overrides to [] (all served)
    assert.equal(
      isMenuItemServedInAvailability({
        item: wagyu,
        availability: weekdayLunch,
        orderingChannel: 'dine_in',
        buffetId: 'prem',
        buffetAvailability,
      }),
      true,
    );
  });

  it('Wagyu served at weekday dinner, weekend all day, holiday all day, and special day', () => {
    assert.equal(
      isMenuItemServedInAvailability({ item: wagyu, availability: { slotId: DINNER_ID, calendarKind: 'weekday' } }),
      true,
    );
    assert.equal(
      isMenuItemServedInAvailability({ item: wagyu, availability: { slotId: LUNCH_ID, calendarKind: 'weekend' } }),
      true,
    );
    assert.equal(
      isMenuItemServedInAvailability({ item: wagyu, availability: { slotId: LUNCH_ID, calendarKind: 'holiday' } }),
      true,
    );
    assert.equal(
      isMenuItemServedInAvailability({ item: wagyu, availability: { slotId: LUNCH_ID, calendarKind: 'special' } }),
      true,
    );
  });

  it('per-buffet override blocks only that buffet while a-la-carte and takeaway stay served', () => {
    const dish = { id: 'd1', blocked_availability: [] };
    const buffetAvailability = {
      d1: { std: [{ calendar_kind: 'weekday' as const, time_slot_id: LUNCH_ID }] },
    };
    const weekdayLunch = { slotId: LUNCH_ID, calendarKind: 'weekday' as const };

    assert.equal(
      isMenuItemServedInAvailability({
        item: dish,
        availability: weekdayLunch,
        orderingChannel: 'dine_in',
        buffetId: 'std',
        buffetAvailability,
      }),
      false,
    );
    assert.equal(
      isMenuItemServedInAvailability({
        item: dish,
        availability: weekdayLunch,
        orderingChannel: 'takeaway',
        buffetId: 'std',
        buffetAvailability,
      }),
      true,
    );
  });
});

describe('parseMenuBlockedAvailabilityBody & toggles', () => {
  it('validates, deduplicates, and rejects invalid calendar kinds or unknown slots', () => {
    const validSlots = new Set([LUNCH_ID, DINNER_ID]);
    assert.deepEqual(
      parseMenuBlockedAvailabilityBody(
        [
          { calendar_kind: 'holiday', time_slot_id: DINNER_ID },
          { calendar_kind: 'weekday', time_slot_id: LUNCH_ID },
          { calendar_kind: 'weekday', time_slot_id: LUNCH_ID },
        ],
        validSlots,
      ),
      [
        { calendar_kind: 'weekday', time_slot_id: LUNCH_ID },
        { calendar_kind: 'holiday', time_slot_id: DINNER_ID },
      ],
    );
    assert.equal(
      parseMenuBlockedAvailabilityBody([{ calendar_kind: 'special', time_slot_id: LUNCH_ID }], validSlots),
      null,
    );
    assert.equal(
      parseMenuBlockedAvailabilityBody(
        [{ calendar_kind: 'weekday', time_slot_id: '33333333-3333-4333-8333-333333333333' }],
        validSlots,
      ),
      null,
    );
  });

  it('toggles single cell, whole column, and whole row', () => {
    let cur = toggleBlockedAvailabilityCell([], 'weekday', LUNCH_ID);
    assert.equal(cur.length, 1);
    cur = toggleBlockedAvailabilityColumn(cur, 'weekend', [LUNCH_ID, DINNER_ID]);
    assert.equal(cur.length, 3);
    cur = toggleBlockedAvailabilityColumn(cur, 'weekend', [LUNCH_ID, DINNER_ID]);
    assert.equal(cur.length, 1);
    cur = toggleBlockedAvailabilityRow([], DINNER_ID);
    assert.equal(cur.length, 3);
    cur = toggleBlockedAvailabilityRow(cur, DINNER_ID);
    assert.equal(cur.length, 0);
  });
});
