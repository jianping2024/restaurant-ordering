import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RestaurantBusinessHours } from '@/lib/restaurant-business-hours';
import {
  RESERVATION_LINK_CHANNELS,
  RESERVATION_SETTINGS_DEFAULT,
  buildReservationSourceLink,
  closestReservationSlot,
  firstBookableReservationDate,
  normalizeReservationSettings,
  parseReservationSettingsBody,
  normalizeStaffGuestPhone,
  parseReservationSubmitBody,
  parseReservationUpdateBody,
  parseStaffReservationCreateBody,
  reservationDateRange,
  reservationGuestLocale,
  reservationSettingsToDbJson,
  reservationSlotGroups,
  reservationSlots,
  reservationWhatsAppUrl,
} from '@/lib/reservations/reservation-rules';

const LUNCH = { open: '12:00', close: '15:00' };
const DINNER = { open: '19:00', close: '23:00' };
/** Monday closed; Tue–Sun lunch + dinner. */
const hours: RestaurantBusinessHours = {
  week: { '2': [LUNCH, DINNER], '3': [LUNCH, DINNER], '4': [LUNCH, DINNER], '5': [LUNCH, DINNER], '6': [LUNCH, DINNER], '7': [LUNCH, DINNER] },
};
const S = RESERVATION_SETTINGS_DEFAULT; // 30 min · last 60 before close · 90 days
const LISBON = 'Europe/Lisbon';
/** Saturday 2026-12-19 13:10 in Lisbon (WET = UTC). */
const SAT_LUNCH = new Date('2026-12-19T13:10:00Z');
const TODAY = '2026-12-19';

describe('reservation slots', () => {
  it('today: only times still ahead, one group per business window', () => {
    assert.deepEqual(reservationSlotGroups(hours, LISBON, S, '2026-12-19', SAT_LUNCH), [
      ['13:30', '14:00'],
      ['19:00', '19:30', '20:00', '20:30', '21:00', '21:30', '22:00'],
    ]);
  });

  it('closed weekday, past day and beyond the window are not bookable', () => {
    assert.deepEqual(reservationSlots(hours, LISBON, S, '2026-12-21', SAT_LUNCH), []);
    assert.deepEqual(reservationSlots(hours, LISBON, S, '2026-12-18', SAT_LUNCH), []);
    assert.deepEqual(reservationDateRange(LISBON, S, SAT_LUNCH), { first: '2026-12-19', last: '2027-03-19' });
    assert.equal(reservationSlots(hours, LISBON, S, '2027-03-19', SAT_LUNCH).length, 12);
    assert.deepEqual(reservationSlots(hours, LISBON, S, '2027-03-20', SAT_LUNCH), []);
  });

  it('interval and last-slot settings shape the list', () => {
    const tight = { ...S, slotIntervalMinutes: 45, lastSlotBeforeCloseMinutes: 90 };
    // lunch 12:00 → last start 13:30; dinner 19:00 → last start 21:30
    assert.deepEqual(reservationSlotGroups(hours, LISBON, tight, '2026-12-22', SAT_LUNCH), [
      ['12:00', '12:45', '13:30'],
      ['19:00', '19:45', '20:30', '21:15'],
    ]);
  });

  it('overnight window stops at the end of the visit day', () => {
    const late: RestaurantBusinessHours = { week: { '5': [{ open: '20:00', close: '02:00' }] } };
    assert.deepEqual(reservationSlots(late, LISBON, S, '2026-12-25', SAT_LUNCH), [
      '20:00', '20:30', '21:00', '21:30', '22:00', '22:30', '23:00', '23:30',
    ]);
  });

  it('store today follows restaurants.timezone, not UTC', () => {
    // 00:30 UTC on the 19th is still 23:30 on the 18th in the Azores (UTC−1).
    const now = new Date('2026-12-19T00:30:00Z');
    assert.equal(reservationDateRange('Atlantic/Azores', S, now).first, '2026-12-18');
    assert.equal(reservationDateRange(LISBON, S, now).first, '2026-12-19');
  });

  it('a closed date has no times and the first bookable day skips it', () => {
    const closed = { ...S, closedDates: ['2026-12-19', '2026-12-20', '2026-12-22'] };
    assert.deepEqual(reservationSlots(hours, LISBON, closed, '2026-12-22', SAT_LUNCH), []);
    assert.equal(reservationSlots(hours, LISBON, closed, '2026-12-23', SAT_LUNCH).length, 12);
    // 19th + 20th closed, 21st is Monday, 22nd closed
    assert.equal(firstBookableReservationDate(hours, LISBON, closed, SAT_LUNCH), '2026-12-23');
  });

  it('closest slot to 19:30, ties go earlier', () => {
    assert.equal(closestReservationSlot(reservationSlots(hours, LISBON, S, '2026-12-19', SAT_LUNCH)), '19:30');
    assert.equal(closestReservationSlot(['19:00', '20:00']), '19:00');
    assert.equal(closestReservationSlot(['12:00', '13:00']), '13:00');
    assert.equal(closestReservationSlot([]), null);
  });

  it('first bookable day skips a finished today and a closed Monday', () => {
    const sunLate = new Date('2026-12-20T22:30:00Z'); // Sunday 22:30, last dinner slot 22:00 gone
    assert.equal(firstBookableReservationDate(hours, LISBON, S, sunLate), '2026-12-22');
    assert.equal(firstBookableReservationDate({ week: {} }, LISBON, S, sunLate), null);
  });
});

describe('reservation settings', () => {
  it('normalize keeps valid snake_case keys and defaults the rest', () => {
    assert.deepEqual(normalizeReservationSettings({ slot_interval_minutes: 15, booking_window_days: 0 }, TODAY), {
      ...S,
      slotIntervalMinutes: 15,
    });
    assert.deepEqual(normalizeReservationSettings(null, TODAY), S);
    assert.deepEqual(reservationSettingsToDbJson(S), {
      closed_dates: [],
      slot_interval_minutes: 30,
      last_slot_before_close_minutes: 60,
      booking_window_days: 90,
      min_party_size: 1,
      large_party_hint_size: 9,
      default_duration_minutes: 180,
    });
  });

  it('settings body needs every key in range', () => {
    assert.deepEqual(
      parseReservationSettingsBody({ slotIntervalMinutes: 20, lastSlotBeforeCloseMinutes: 0, bookingWindowDays: 30, minPartySize: 4, largePartyHintSize: 8, closedDates: [] }, TODAY),
      { ok: true, settings: { slotIntervalMinutes: 20, lastSlotBeforeCloseMinutes: 0, bookingWindowDays: 30, minPartySize: 4, largePartyHintSize: 8, defaultDurationMinutes: 180, closedDates: [] } },
    );
    assert.deepEqual(parseReservationSettingsBody({ slotIntervalMinutes: 20 }, TODAY), { ok: false, field: 'lastSlotBeforeCloseMinutes' });
    assert.deepEqual(
      parseReservationSettingsBody({ slotIntervalMinutes: 4, lastSlotBeforeCloseMinutes: 0, bookingWindowDays: 30, minPartySize: 4, largePartyHintSize: 8, closedDates: [] }, TODAY),
      { ok: false, field: 'slotIntervalMinutes' },
    );
    for (const minPartySize of [0, 21, 2.5, undefined]) {
      assert.deepEqual(parseReservationSettingsBody({ ...S, minPartySize }, TODAY), { ok: false, field: 'minPartySize' });
    }
    for (const minPartySize of [1, 20]) {
      assert.deepEqual(parseReservationSettingsBody({ ...S, minPartySize }, TODAY), { ok: true, settings: { ...S, minPartySize } });
    }
  });

  it('closed dates: sorted, unique, past dropped; body rejects bad days', () => {
    const dates = ['2027-01-01', '2026-12-31', '2026-12-18', '2026-12-31', TODAY];
    const kept = [TODAY, '2026-12-31', '2027-01-01'];
    assert.deepEqual(parseReservationSettingsBody({ ...S, closedDates: dates }, TODAY), {
      ok: true,
      settings: { ...S, closedDates: kept },
    });
    assert.deepEqual(normalizeReservationSettings({ closed_dates: [...dates, '2027-02-30', 5] }, TODAY).closedDates, kept);
    assert.deepEqual(
      normalizeReservationSettings(reservationSettingsToDbJson({ ...S, closedDates: kept }), TODAY).closedDates,
      kept,
    );
    for (const closedDates of [undefined, '2026-12-31', ['2027-02-30'], ['31/12/2026'], [5], ['2027-12-20']]) {
      assert.deepEqual(parseReservationSettingsBody({ ...S, closedDates }, TODAY), { ok: false, field: 'closedDates' });
    }
    assert.equal(parseReservationSettingsBody({ ...S, closedDates: ['2027-12-19'] }, TODAY).ok, true);
  });
});

describe('reservation guest input', () => {
  const valid = {
    date: '2026-12-20',
    slot_time: '19:30',
    party_size: 2,
    guest_name: '  Maria Silva ',
    guest_phone: '+351912345678',
    guest_email: ' Maria@Example.com ',
    guest_note: '',
    locale: 'pt',
    source: 'Google',
    client_request_id: '7F0C7C2E-4D7A-4B6E-9C2B-1A2B3C4D5E6F',
  };

  it('valid body is trimmed and normalized', () => {
    assert.deepEqual(parseReservationSubmitBody(valid), {
      ok: true,
      input: {
        date: '2026-12-20',
        slotTime: '19:30',
        partySize: 2,
        guestName: 'Maria Silva',
        guestPhone: '+351912345678',
        guestEmail: 'maria@example.com',
        guestNote: null,
        locale: 'pt',
        source: 'google',
        clientRequestId: '7f0c7c2e-4d7a-4b6e-9c2b-1a2b3c4d5e6f',
      },
    });
  });

  it('reports the first bad field', () => {
    assert.deepEqual(parseReservationSubmitBody({ ...valid, party_size: 100 }), { ok: false, field: 'party' });
    assert.deepEqual(parseReservationSubmitBody({ ...valid, party_size: 0 }), { ok: false, field: 'party' });
    assert.deepEqual(parseReservationSubmitBody({ ...valid, guest_name: ' ' }), { ok: false, field: 'name' });
    assert.deepEqual(parseReservationSubmitBody({ ...valid, guest_phone: '912345678' }), { ok: false, field: 'phone' });
    assert.deepEqual(parseReservationSubmitBody({ ...valid, guest_email: 'nope' }), { ok: false, field: 'email' });
    assert.deepEqual(parseReservationSubmitBody({ ...valid, guest_email: '' }), { ok: false, field: 'email' });
    assert.deepEqual(parseReservationSubmitBody({ ...valid, guest_email: null }), { ok: false, field: 'email' });
    assert.deepEqual(parseReservationSubmitBody({ ...valid, slot_time: '24:00' }), { ok: false, field: 'slot' });
    assert.deepEqual(parseReservationSubmitBody({ ...valid, client_request_id: 'x' }), { ok: false, field: 'request' });
  });

  it('hidden UI languages store English; bad source dropped', () => {
    assert.equal(reservationGuestLocale('de'), 'en');
    assert.equal(reservationGuestLocale('zh'), 'zh');
    const parsed = parseReservationSubmitBody({ ...valid, source: 'bad source!' });
    assert.equal(parsed.ok && parsed.input.source, null);
  });
});

describe('reservation staff input', () => {
  it('update body: status and/or note, empty note clears', () => {
    assert.deepEqual(parseReservationUpdateBody({ status: 'confirmed' }), { status: 'confirmed' });
    assert.deepEqual(parseReservationUpdateBody({ merchant_note: '  ' }), { merchantNote: null });
    assert.deepEqual(parseReservationUpdateBody({ status: 'declined', merchant_note: '改到 20:00' }), {
      status: 'declined',
      merchantNote: '改到 20:00',
    });
    assert.equal(parseReservationUpdateBody({}), null);
    assert.equal(parseReservationUpdateBody({ status: 'seated' }), null);
  });

  it('whatsapp link uses digits only and encodes the text', () => {
    assert.equal(reservationWhatsAppUrl('+351912345678', 'Olá'), 'https://wa.me/351912345678?text=Ol%C3%A1');
  });

  it('platform reservation links tag src per channel', () => {
    const urls = RESERVATION_LINK_CHANNELS.map(({ source }) =>
      buildReservationSourceLink('https://example.com/demo/reserve', source),
    );
    assert.deepEqual(urls, [
      'https://example.com/demo/reserve?src=google',
      'https://example.com/demo/reserve?src=instagram',
      'https://example.com/demo/reserve?src=facebook',
    ]);
    assert.equal(
      buildReservationSourceLink('https://example.com/reserve?src=old', 'instagram'),
      'https://example.com/reserve?src=instagram',
    );
  });

  it('normalizes staff phone numbers and parses manual booking input', () => {
    assert.equal(normalizeStaffGuestPhone(''), null);
    assert.equal(normalizeStaffGuestPhone('912 345 678'), '+351912345678');
    assert.equal(normalizeStaffGuestPhone('+351 912-345-678'), '+351912345678');
    assert.equal(normalizeStaffGuestPhone('abc'), false);

    const reqId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const ok = parseStaffReservationCreateBody(
      {
        date: TODAY,
        slot_time: '19:45',
        party_size: 4,
        guest_name: ' 老王 ',
        guest_phone: '912 345 678',
        source: 'phone',
        client_request_id: reqId,
      },
      TODAY,
    );
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.input.guestName, '老王');
      assert.equal(ok.input.guestPhone, '+351912345678');
      assert.equal(ok.input.guestEmail, null);
      assert.equal(ok.input.sendEmail, false);
      assert.equal(ok.input.source, 'phone');
    }

    const past = parseStaffReservationCreateBody(
      {
        date: '2026-01-01',
        slot_time: '19:00',
        party_size: 2,
        guest_name: 'Past',
        client_request_id: reqId,
      },
      TODAY,
    );
    assert.deepEqual(past, { ok: false, field: 'date' });
  });
});
