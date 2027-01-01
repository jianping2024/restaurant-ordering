import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  isReservationGuestInfoClearable,
  isTakeawayGuestInfoClearable,
  parseCustomerNotesBody,
} from './customer-rules';

describe('guest info clearable', () => {
  const row = { status: 'confirmed', reservation_date: '2027-01-01', guest_name: 'Ana' } as const;

  it('reservation: past day or declined, and not cleared yet', () => {
    assert.equal(isReservationGuestInfoClearable(row, '2027-01-01'), false);
    assert.equal(isReservationGuestInfoClearable(row, '2027-01-02'), true);
    assert.equal(isReservationGuestInfoClearable({ ...row, status: 'new' }, '2027-01-02'), true);
    assert.equal(isReservationGuestInfoClearable({ ...row, status: 'declined' }, '2026-12-01'), true);
    assert.equal(isReservationGuestInfoClearable({ ...row, guest_name: null }, '2027-01-02'), false);
  });

  it('takeaway: terminal status only', () => {
    for (const status of ['completed', 'declined', 'cancelled', 'refunded'] as const) {
      assert.equal(isTakeawayGuestInfoClearable({ status, guest_name: 'Ana' }), true, status);
      assert.equal(isTakeawayGuestInfoClearable({ status, guest_name: null }), false, status);
    }
    for (const status of ['pending_payment', 'paid', 'accepted', 'preparing', 'ready', 'out_for_delivery'] as const) {
      assert.equal(isTakeawayGuestInfoClearable({ status, guest_name: 'Ana' }), false, status);
    }
  });
});

describe('parseCustomerNotesBody', () => {
  it('trims, drops blank and repeated tags, blank note → null', () => {
    assert.deepEqual(
      parseCustomerNotesBody({ tags: [' 靠窗 ', '', '靠窗', '不吃辣'], preference_note: '  ' }),
      { tags: ['靠窗', '不吃辣'], preferenceNote: null },
    );
  });

  it('rejects wrong types and over-limit input', () => {
    for (const body of [
      null,
      { preference_note: null },
      { tags: [1], preference_note: null },
      { tags: [], preference_note: 3 },
      { tags: ['x'.repeat(31)], preference_note: null },
      { tags: Array.from({ length: 21 }, (_, i) => `t${i}`), preference_note: null },
      { tags: [], preference_note: 'x'.repeat(501) },
    ]) {
      assert.equal(parseCustomerNotesBody(body), null);
    }
  });
});
