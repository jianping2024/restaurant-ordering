import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  findTableConflicts,
  pickUpcomingWaiterReservationHint,
  reservationRangesOverlap,
  resolveReservationTimeWindow,
  suggestReservationTables,
  type AssignableTable,
  type ReservationOccupancyEntry,
} from '@/lib/reservations/reservation-table-assignment';
import type { RestaurantBusinessHours } from '@/lib/restaurant-business-hours';

const HOURS: RestaurantBusinessHours = {
  week: {
    '1': [
      { open: '12:00', close: '15:00' },
      { open: '18:30', close: '23:00' },
    ],
    '2': [{ open: '19:00', close: '01:00' }],
  },
};

const TABLES: AssignableTable[] = [
  { id: 't1', displayName: 'T1', seatMin: 1, seatMax: 2, sortOrder: 1, groupId: 'g1', groupName: '大厅', isTakeaway: false },
  { id: 't2', displayName: 'T2', seatMin: 2, seatMax: 4, sortOrder: 2, groupId: 'g1', groupName: '大厅', isTakeaway: false },
  { id: 't3', displayName: 'T3', seatMin: 2, seatMax: 4, sortOrder: 3, groupId: 'g1', groupName: '大厅', isTakeaway: false },
  { id: 't4', displayName: 'T4', seatMin: 4, seatMax: 6, sortOrder: 4, groupId: 'g2', groupName: '包厢', isTakeaway: false },
  { id: 'tw', displayName: 'W1', seatMin: 1, seatMax: 2, sortOrder: 9, groupId: 'gt', groupName: '外卖', isTakeaway: true },
];

describe('resolveReservationTimeWindow', () => {
  it('uses Buffet time slot end for Buffet stores', () => {
    const w = resolveReservationTimeWindow({
      reservationDate: '2026-12-28', // Monday (1)
      slotTime: '19:30',
      timeZone: 'Europe/Lisbon',
      isBuffetStore: true,
      buffetTimeSlots: [
        { startTime: '12:00', endTime: '15:00', weekdays: [1, 2, 3, 4, 5] },
        { startTime: '18:30', endTime: '22:30', weekdays: [1, 2, 3, 4, 5] },
      ],
      hours: HOURS,
    });
    assert.equal(w.source, 'buffet_slot');
    assert.equal(w.endTimeLabel, '22:30');
    assert.equal(w.durationMinutes, 180);
  });

  it('falls back to business hours close for Buffet stores when no slot matches', () => {
    const w = resolveReservationTimeWindow({
      reservationDate: '2026-12-28',
      slotTime: '19:00',
      timeZone: 'Europe/Lisbon',
      isBuffetStore: true,
      buffetTimeSlots: [],
      hours: HOURS,
    });
    assert.equal(w.source, 'business_hours');
    assert.equal(w.endTimeLabel, '23:00');
    assert.equal(w.durationMinutes, 240);
  });

  it('handles overnight business hours cleanly for Buffet stores', () => {
    const w = resolveReservationTimeWindow({
      reservationDate: '2026-12-29', // Tuesday (2): 19:00–01:00
      slotTime: '23:00',
      timeZone: 'Europe/Lisbon',
      isBuffetStore: true,
      buffetTimeSlots: [],
      hours: HOURS,
    });
    assert.equal(w.source, 'business_hours');
    assert.equal(w.endTimeLabel, '01:00');
    assert.equal(w.durationMinutes, 120);
    assert.ok(w.endMs > w.startMs);
  });

  it('defaults to 180 minutes (3 hours) for non-Buffet stores', () => {
    const w = resolveReservationTimeWindow({
      reservationDate: '2026-12-28',
      slotTime: '18:00',
      timeZone: 'Europe/Lisbon',
      isBuffetStore: false,
      hours: HOURS,
    });
    assert.equal(w.source, 'default_duration');
    assert.equal(w.durationMinutes, 180);
    assert.equal(w.endTimeLabel, '21:00');
  });

  it('respects explicit per-reservation duration override', () => {
    const w = resolveReservationTimeWindow({
      reservationDate: '2026-12-28',
      slotTime: '18:00',
      timeZone: 'Europe/Lisbon',
      isBuffetStore: true,
      durationMinutesOverride: 90,
      hours: HOURS,
    });
    assert.equal(w.source, 'override');
    assert.equal(w.durationMinutes, 90);
    assert.equal(w.endTimeLabel, '19:30');
  });
});

describe('reservationRangesOverlap & findTableConflicts', () => {
  it('treats adjacent half-open intervals as non-overlapping', () => {
    const start1 = Date.parse('2026-12-28T18:00:00Z');
    const end1 = Date.parse('2026-12-28T21:00:00Z');
    const start2 = Date.parse('2026-12-28T21:00:00Z');
    const end2 = Date.parse('2026-12-28T23:00:00Z');
    assert.equal(reservationRangesOverlap(start1, end1, start2, end2), false);
    assert.equal(reservationRangesOverlap(start1, end1, start2 - 1, end2), true);
  });

  it('ignores non-confirmed (new/declined) reservations and self when finding conflicts', () => {
    const entries: ReservationOccupancyEntry[] = [
      {
        reservationId: 'r-self',
        reservationDate: '2026-12-28',
        slotTime: '19:00',
        partySize: 2,
        guestName: 'Self',
        status: 'confirmed',
        tableIds: ['t2'],
        startMs: Date.parse('2026-12-28T19:00:00Z'),
        endMs: Date.parse('2026-12-28T22:00:00Z'),
        endTimeLabel: '22:00',
      },
      {
        reservationId: 'r-declined',
        reservationDate: '2026-12-28',
        slotTime: '19:00',
        partySize: 4,
        guestName: 'Gone',
        status: 'declined',
        tableIds: ['t3'],
        startMs: Date.parse('2026-12-28T19:00:00Z'),
        endMs: Date.parse('2026-12-28T22:00:00Z'),
        endTimeLabel: '22:00',
      },
      {
        reservationId: 'r-new',
        reservationDate: '2026-12-28',
        slotTime: '19:00',
        partySize: 2,
        guestName: 'Pending',
        status: 'new',
        tableIds: ['t4'],
        startMs: Date.parse('2026-12-28T19:00:00Z'),
        endMs: Date.parse('2026-12-28T22:00:00Z'),
        endTimeLabel: '22:00',
      },
      {
        reservationId: 'r-busy',
        reservationDate: '2026-12-28',
        slotTime: '20:00',
        partySize: 2,
        guestName: 'Alice',
        status: 'confirmed',
        tableIds: ['t1'],
        startMs: Date.parse('2026-12-28T20:00:00Z'),
        endMs: Date.parse('2026-12-28T23:00:00Z'),
        endTimeLabel: '23:00',
      },
    ];
    const conflicts = findTableConflicts({
      targetReservationId: 'r-self',
      targetStartMs: Date.parse('2026-12-28T19:00:00Z'),
      targetEndMs: Date.parse('2026-12-28T22:00:00Z'),
      entries,
    });
    assert.equal(conflicts.has('t2'), false);
    assert.equal(conflicts.has('t3'), false);
    assert.equal(conflicts.has('t4'), false);
    assert.equal(conflicts.get('t1')?.[0]?.reservationId, 'r-busy');
  });
});

describe('suggestReservationTables', () => {
  it('picks smallest fitting non-takeaway single table', () => {
    const suggestions = suggestReservationTables({
      tables: TABLES,
      partySize: 2,
      conflictsByTableId: new Map(),
    });
    assert.equal(suggestions[0]?.kind, 'single');
    assert.deepEqual(suggestions[0]?.tableIds, ['t1']);
    assert.equal(suggestions.some((s) => s.tableIds.includes('tw')), false);
  });

  it('prefers same-group combo when no single table fits', () => {
    const noBigSingle = TABLES.filter((t) => t.id !== 't4');
    const suggestions = suggestReservationTables({
      tables: noBigSingle,
      partySize: 6,
      conflictsByTableId: new Map(),
    });
    assert.equal(suggestions[0]?.kind, 'combo_same_group');
    assert.deepEqual(suggestions[0]?.tableIds, ['t1', 't2']);
    assert.equal(suggestions[0]?.seatMaxSum, 6);
    assert.equal(suggestions[0]?.waste, 0);
  });
});

describe('pickUpcomingWaiterReservationHint', () => {
  it('returns nearest booking within [now-15m, now+120m] with zero PII', () => {
    const nowMs = Date.parse('2026-12-28T18:00:00Z');
    const picked = pickUpcomingWaiterReservationHint(
      [
        { reservationId: 'too-old', slotTime: '17:30', partySize: 2, startMs: nowMs - 30 * 60_000 },
        { reservationId: 'later', slotTime: '19:45', partySize: 4, startMs: nowMs + 105 * 60_000 },
        { reservationId: 'nearest', slotTime: '18:30', partySize: 3, startMs: nowMs + 30 * 60_000 },
        { reservationId: 'too-far', slotTime: '21:00', partySize: 2, startMs: nowMs + 180 * 60_000 },
      ],
      nowMs,
    );
    assert.deepEqual(picked, { reservationId: 'nearest', slotTime: '18:30', partySize: 3 });
  });
});
