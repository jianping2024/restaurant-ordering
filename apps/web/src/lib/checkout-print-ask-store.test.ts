import assert from 'node:assert/strict';
import test from 'node:test';
import type { CheckoutPrintAsk } from '@/components/dashboard/checkout/CheckoutPrintChoiceDialog';
import {
  clearPendingCheckoutPrintAskForOtherStore,
  clearPendingCheckoutPrintAskIfMatch,
  readPendingCheckoutPrintAsk,
  subscribeCheckoutPrintAsk,
  writePendingCheckoutPrintAsk,
} from './checkout-print-ask-store';

function makeAsk(billSplitId: string): CheckoutPrintAsk {
  return {
    billSplitId,
    sessionId: `sess-${billSplitId}`,
    tableId: 'table-1',
    discountRate: 0,
    fiscal: false,
    wholeTable: true,
    allPaid: true,
    obligation: 10,
    paymentMethod: 'CASH',
    customerNif: null,
    customerName: null,
    cashTendered: 10,
    collection: {
      id: `col-${billSplitId}`,
      party_id: null,
      person_index: 0,
      person_name: 'Guest',
      amount: 10,
      gross_amount: 10, coupon_amount: 0,
      created_at: '2027-01-01T00:00:00.000Z',
      payment_method: 'CASH',
      invoice_ticket_id: null,
    },
    autoIssueFiscal: false,
  };
}

test('scopes print ask by restaurantId and clears on store switch', () => {
  let notifications = 0;
  const unsub = subscribeCheckoutPrintAsk(() => {
    notifications += 1;
  });
  try {
    const askA = makeAsk('split-a');
    writePendingCheckoutPrintAsk('store-a', askA);
    assert.equal(readPendingCheckoutPrintAsk('store-a'), askA);
    assert.equal(readPendingCheckoutPrintAsk('store-b'), null);
    assert.equal(notifications, 1);

    clearPendingCheckoutPrintAskForOtherStore('store-b');
    assert.equal(readPendingCheckoutPrintAsk('store-a'), null);
    assert.equal(notifications, 2);
  } finally {
    unsub();
    writePendingCheckoutPrintAsk('store-a', null);
  }
});

test('conditional clear does not wipe a newer ask', () => {
  const ask1 = makeAsk('split-1');
  const ask2 = makeAsk('split-2');
  writePendingCheckoutPrintAsk('store-a', ask1);
  writePendingCheckoutPrintAsk('store-b', ask2);

  // Late async callback for ask1 must NOT clear ask2.
  clearPendingCheckoutPrintAskIfMatch(ask1);
  assert.equal(readPendingCheckoutPrintAsk('store-b'), ask2);

  clearPendingCheckoutPrintAskIfMatch(ask2);
  assert.equal(readPendingCheckoutPrintAsk('store-b'), null);
});
