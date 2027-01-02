import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildReservationWhatsAppText,
  computeReservationFilterCounts,
  formatReservationDayLabel,
  selectInboxReservations,
} from './reservation-inbox';
import type { ReservationRow } from './reservation-rules';

function makeRow(overrides: Partial<ReservationRow> = {}): ReservationRow {
  return {
    id: 'r-1',
    status: 'new',
    source: 'online',
    reservation_date: '2027-01-02',
    slot_time: '19:30',
    duration_minutes: 90,
    party_size: 4,
    guest_name: 'Maria',
    guest_phone: '+351912345678',
    guest_email: null,
    guest_note: null,
    guest_locale: 'pt',
    merchant_note: null,
    email_status: null,
    email_error: null,
    assigned_tables: [],
    created_at: '2027-01-02T10:00:00Z',
    handled_at: null,
    handled_by_name: null,
    ...overrides,
  } as ReservationRow;
}

describe('reservation-inbox helpers', () => {
  it('computes accurate counts across statuses and unassigned confirmed rows', () => {
    const rows = [
      makeRow({ id: 'n1', status: 'new' }),
      makeRow({ id: 'c1', status: 'confirmed', assigned_tables: [] }),
      makeRow({
        id: 'c2',
        status: 'confirmed',
        assigned_tables: [{ id: 't1', displayName: 'M1', capacity: 4 }],
      }),
      makeRow({ id: 'd1', status: 'declined' }),
    ];

    assert.deepEqual(computeReservationFilterCounts(rows), {
      all: 4,
      unassigned: 1,
      new: 1,
      confirmed: 2,
      declined: 1,
    });
  });

  it('pins new requests newest-first and groups non-new rows by date', () => {
    const rows = [
      makeRow({ id: 'c-day1-a', status: 'confirmed', reservation_date: '2027-01-03' }),
      makeRow({ id: 'n-old', status: 'new', created_at: '2027-01-01T08:00:00Z' }),
      makeRow({ id: 'c-day2', status: 'confirmed', reservation_date: '2027-01-04' }),
      makeRow({ id: 'n-new', status: 'new', created_at: '2027-01-02T12:00:00Z' }),
      makeRow({ id: 'c-day1-b', status: 'confirmed', reservation_date: '2027-01-03' }),
      makeRow({ id: 'd1', status: 'declined', reservation_date: '2027-01-05' }),
    ];

    assert.deepEqual(
      selectInboxReservations(rows, 'all').map((r) => r.id),
      ['n-new', 'n-old', 'c-day1-a', 'c-day1-b', 'c-day2', 'd1'],
    );
    assert.deepEqual(
      selectInboxReservations(rows, 'new').map((r) => r.id),
      ['n-new', 'n-old'],
    );
    assert.deepEqual(
      selectInboxReservations(rows, 'unassigned').map((r) => r.id),
      ['c-day1-a', 'c-day1-b', 'c-day2'],
    );
    assert.deepEqual(
      selectInboxReservations(rows, 'declined').map((r) => r.id),
      ['d1'],
    );
  });

  it('excludes assigned confirmed rows from unassigned filter', () => {
    const rows = [
      makeRow({ id: 'c-empty', status: 'confirmed', assigned_tables: [] }),
      makeRow({
        id: 'c-assigned',
        status: 'confirmed',
        assigned_tables: [{ id: 't1', displayName: 'M1', capacity: 4 }],
      }),
    ];
    assert.deepEqual(
      selectInboxReservations(rows, 'unassigned').map((r) => r.id),
      ['c-empty'],
    );
  });

  it('prefixes today/tomorrow labels and builds localized WhatsApp text', () => {
    assert.match(
      formatReservationDayLabel({
        ymd: '2027-01-02',
        today: '2027-01-02',
        lang: 'zh',
        todayLabel: '今天',
        tomorrowLabel: '明天',
      }),
      /^今天 · /,
    );
    assert.match(
      formatReservationDayLabel({
        ymd: '2027-01-03',
        today: '2027-01-02',
        lang: 'zh',
        todayLabel: '今天',
        tomorrowLabel: '明天',
      }),
      /^明天 · /,
    );
    const later = formatReservationDayLabel({
      ymd: '2027-01-10',
      today: '2027-01-02',
      lang: 'zh',
      todayLabel: '今天',
      tomorrowLabel: '明天',
    });
    assert.doesNotMatch(later, /^(今天|明天) · /);

    const msg = buildReservationWhatsAppText(
      makeRow({ guest_name: 'Maria', party_size: 4, slot_time: '19:30', guest_locale: 'pt' }),
      'Restaurante Oulin',
    );
    assert.match(msg, /Maria/);
    assert.match(msg, /Restaurante Oulin/);
    assert.match(msg, /19:30/);
  });
});
