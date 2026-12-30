import assert from 'node:assert/strict';
import test from 'node:test';
import { printReservations } from '@/lib/reservations/print-reservation';
import type { ReservationRow } from '@/lib/reservations/reservation-rules';

const baseRow: ReservationRow = {
  id: '11111111-1111-4111-8111-111111111111',
  reservation_date: '2027-01-05',
  slot_time: '19:00',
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
  created_at: '2026-12-30T14:20:00Z',
};

const handledRow: ReservationRow = {
  id: '22222222-2222-4222-8222-222222222222',
  reservation_date: '2027-03-19',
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
  created_at: '2026-12-19T14:26:06Z',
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

test('printReservations returns false when items is empty without opening a window', () => {
  const stub = installWindowStub();
  const ok = printReservations({
    items: [],
    restaurantName: 'Baiyun',
    lang: 'zh',
    timeZone: 'Europe/Lisbon',
  });
  assert.equal(ok, false);
  assert.equal(stub.calls.length, 0);
});

test('printReservations renders a single escaped sheet and triggers print', () => {
  const stub = installWindowStub();
  const ok = printReservations({
    items: [{ row: baseRow, whenLabel: '1月5日 周二 19:00' }],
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

test('printReservations renders batch sheets with page breaks and count', () => {
  const stub = installWindowStub();
  const ok = printReservations({
    items: [
      { row: baseRow, whenLabel: '1月5日 周二 19:00' },
      { row: handledRow, whenLabel: '3月19日 周五 19:00' },
    ],
    restaurantName: 'Baiyun',
    lang: 'zh',
    timeZone: 'Europe/Lisbon',
  });
  assert.equal(ok, true);
  const html = stub.getHtml();
  assert.equal((html.match(/<main class="sheet">/g) || []).length, 2);
  assert.ok(html.includes('UAT Maria'));
  assert.ok(html.includes('已发邮件'));
  assert.ok(html.includes('page-break-after: always'));
  assert.ok(html.includes('已选 2 条'));
  assert.deepEqual(stub.calls, ['write', 'close', 'focus', 'print']);
});

test('printReservations returns false when pop-up is blocked', () => {
  installWindowStub(true);
  const ok = printReservations({
    items: [{ row: baseRow, whenLabel: '1月5日 周二 19:00' }],
    restaurantName: 'Baiyun',
    lang: 'zh',
    timeZone: 'Europe/Lisbon',
  });
  assert.equal(ok, false);
});
