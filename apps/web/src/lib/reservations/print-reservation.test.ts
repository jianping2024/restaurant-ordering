import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getPrintableDayReservations,
  printReservation,
  printReservationDayList,
} from '@/lib/reservations/print-reservation';
import type { ReservationRow } from '@/lib/reservations/reservation-rules';

const baseRow: ReservationRow = {
  id: '11111111-1111-4111-8111-111111111111',
  reservation_date: '2027-01-05',
  slot_time: '20:30',
  party_size: 4,
  guest_name: 'UAT Print Test <script>x</script>',
  guest_phone: '+351912999888',
  guest_email: 'print-uat@example.com',
  guest_locale: 'zh',
  guest_note: '靠窗 & 安静',
  status: 'new',
  merchant_note: '留大桌',
  handled_by_name: null,
  handled_at: null,
  email_status: null,
  email_sent_at: null,
  email_error: null,
  last_emailed_status: null,
  source: 'instagram',
  duration_minutes: null,
  assigned_tables: [],
  created_at: '2026-12-30T14:20:00Z',
};

const earlierSameDayRow: ReservationRow = {
  id: '22222222-2222-4222-8222-222222222222',
  reservation_date: '2027-01-05',
  slot_time: '19:00',
  party_size: 2,
  guest_name: 'UAT Maria',
  guest_phone: '+351912000004',
  guest_email: 'maria@example.com',
  guest_locale: 'pt',
  guest_note: 'janela',
  status: 'confirmed',
  merchant_note: null,
  handled_by_name: 'Admin',
  handled_at: '2026-12-30T14:25:00Z',
  email_status: 'sent',
  email_sent_at: null,
  email_error: null,
  last_emailed_status: 'confirmed',
  source: 'google',
  duration_minutes: null,
  assigned_tables: [{ id: 't1', displayName: 'A1' }],
  created_at: '2026-12-19T14:26:06Z',
};

const declinedSameDayRow: ReservationRow = {
  ...earlierSameDayRow,
  id: '33333333-3333-4333-8333-333333333333',
  slot_time: '18:00',
  guest_name: 'Declined Guest',
  status: 'declined',
};

const otherDayRow: ReservationRow = {
  ...earlierSameDayRow,
  id: '44444444-4444-4444-8444-444444444444',
  reservation_date: '2027-01-06',
  guest_name: 'Next Day Guest',
};

function installWindowStub(returnNull = false) {
  let html = '';
  const calls: string[] = [];
  (globalThis as { window?: unknown }).window = {
    open: () =>
      returnNull
        ? null
        : {
            document: {
              write: (s: string) => {
                html = s;
                calls.push('write');
              },
              close: () => calls.push('close'),
            },
            focus: () => calls.push('focus'),
            print: () => calls.push('print'),
          },
  };
  return { getHtml: () => html, calls };
}

test('getPrintableDayReservations filters by date, excludes declined, and sorts by slot_time', () => {
  const result = getPrintableDayReservations(
    [baseRow, otherDayRow, declinedSameDayRow, earlierSameDayRow],
    '2027-01-05',
  );
  assert.deepEqual(
    result.map((r) => r.id),
    [earlierSameDayRow.id, baseRow.id],
  );
});

test('printReservation renders a single escaped slip and triggers print', () => {
  const stub = installWindowStub();
  const ok = printReservation({
    item: { row: baseRow, whenLabel: '1月5日 周二 20:30' },
    restaurantName: 'Baiyun',
    lang: 'zh',
    timeZone: 'Europe/Lisbon',
  });
  assert.equal(ok, true);
  const html = stub.getHtml();
  assert.equal((html.match(/<main class="sheet">/g) || []).length, 1);
  assert.ok(html.includes('&lt;script&gt;x&lt;/script&gt;'));
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('靠窗 &amp; 安静'));
  assert.ok(html.includes('留大桌'));
  assert.ok(html.includes('instagram'));
  assert.deepEqual(stub.calls, ['write', 'close', 'focus', 'print']);
});

test('printReservationDayList returns false when day has no active reservations', () => {
  const stub = installWindowStub();
  const ok = printReservationDayList({
    date: '2027-01-05',
    dateLabel: '1月5日 周二',
    reservations: [declinedSameDayRow, otherDayRow],
    restaurantName: 'Baiyun',
    lang: 'zh',
    timeZone: 'Europe/Lisbon',
  });
  assert.equal(ok, false);
  assert.equal(stub.calls.length, 0);
});

test('printReservationDayList renders a single-day host-stand table sorted by slot_time', () => {
  const stub = installWindowStub();
  const ok = printReservationDayList({
    date: '2027-01-05',
    dateLabel: '1月5日 周二',
    reservations: [baseRow, otherDayRow, declinedSameDayRow, earlierSameDayRow],
    restaurantName: 'Baiyun',
    lang: 'zh',
    timeZone: 'Europe/Lisbon',
  });
  assert.equal(ok, true);
  const html = stub.getHtml();
  assert.ok(html.includes('共 2 组 · 6 位'));
  assert.ok(html.includes('19:00'));
  assert.ok(html.includes('20:30'));
  assert.ok(html.indexOf('19:00') < html.indexOf('20:30'));
  assert.ok(html.includes('A1'));
  assert.ok(html.includes('UAT Maria'));
  assert.ok(html.includes('&lt;script&gt;x&lt;/script&gt;'));
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('Declined Guest'));
  assert.ok(!html.includes('Next Day Guest'));
  assert.deepEqual(stub.calls, ['write', 'close', 'focus', 'print']);
});

test('printReservationDayList returns false when pop-up is blocked', () => {
  installWindowStub(true);
  const ok = printReservationDayList({
    date: '2027-01-05',
    dateLabel: '1月5日 周二',
    reservations: [earlierSameDayRow],
    restaurantName: 'Baiyun',
    lang: 'zh',
    timeZone: 'Europe/Lisbon',
  });
  assert.equal(ok, false);
});
