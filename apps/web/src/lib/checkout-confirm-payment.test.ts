import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import './next-server.test-helper';
import type { SupabaseClient } from '@supabase/supabase-js';
import { confirmBillSplitPayment } from './checkout-confirm-payment';
import { checkoutReceiptIdempotencyKey } from './order-receipt-enqueue';

const RESTAURANT_ID = '11111111-1111-4111-8111-111111111111';
const BILL_SPLIT_ID = '22222222-2222-4222-8222-222222222222';

function mockAdminRpc(
  data: unknown,
  rpcError: { message: string } | null = null,
): SupabaseClient {
  return {
    rpc: async () => ({ data, error: rpcError }),
  } as unknown as SupabaseClient;
}

describe('checkoutReceiptIdempotencyKey', () => {
  it('builds pre_bill, split, and final keys', () => {
    assert.equal(
      checkoutReceiptIdempotencyKey('pre_bill', BILL_SPLIT_ID),
      `checkout:${BILL_SPLIT_ID}:pre_bill`,
    );
    assert.equal(
      checkoutReceiptIdempotencyKey('split_payment', BILL_SPLIT_ID, 1),
      `checkout:${BILL_SPLIT_ID}:split:1`,
    );
    assert.equal(
      checkoutReceiptIdempotencyKey('split_payment', BILL_SPLIT_ID, 1, 'pay-2'),
      `checkout:${BILL_SPLIT_ID}:split:1:payment:pay-2`,
    );
    assert.equal(
      checkoutReceiptIdempotencyKey('final', BILL_SPLIT_ID),
      `checkout:${BILL_SPLIT_ID}:final`,
    );
  });

  it('returns undefined for checkout_bill', () => {
    assert.equal(checkoutReceiptIdempotencyKey('checkout_bill', BILL_SPLIT_ID), undefined);
  });
});

describe('confirmBillSplitPayment', () => {
  const baseParams = {
    restaurantId: RESTAURANT_ID,
    billSplitId: BILL_SPLIT_ID,
    partyId: '11111111-1111-4111-8111-111111111111',
    paymentMethod: 'MULTIBANCO' as const,
    collectedAmount: 50,
    clientRequestId: '11111111-1111-4111-8111-111111111111',
  };

  it('maps RPC already_paid to 409', async () => {
    const r = await confirmBillSplitPayment({
      ...baseParams,
      admin: mockAdminRpc({ ok: false, code: 'already_paid' }),
    });
    assert.equal(r.ok, false);
    if (r.ok) return;
    assert.equal(r.status, 409);
    assert.equal(r.code, 'already_paid');
  });

  it('maps RPC bill_split_not_found to 404', async () => {
    const r = await confirmBillSplitPayment({
      ...baseParams,
      admin: mockAdminRpc({ ok: false, code: 'bill_split_not_found' }),
    });
    assert.equal(r.ok, false);
    if (r.ok) return;
    assert.equal(r.status, 404);
  });

  it('maps transport rpc error to bill_update_failed 500', async () => {
    const r = await confirmBillSplitPayment({
      ...baseParams,
      admin: mockAdminRpc(null, { message: 'network' }),
    });
    assert.equal(r.ok, false);
    if (r.ok) return;
    assert.equal(r.status, 500);
    assert.equal(r.code, 'bill_update_failed');
  });

  it('returns success payload from RPC without printing when flags false', async () => {
    const r = await confirmBillSplitPayment({
      ...baseParams,
      admin: mockAdminRpc({
        ok: true,
        newly_paid: true,
        should_print_split: false,
        should_print_final: false,
        all_paid: false,
        result: [{ name: 'A', amount: 50, paid: true }],
        final_amount: 50,
        collected_payment_id: 'pay-1',
        confirmed_party_id: '11111111-1111-4111-8111-111111111111',
        confirmed_person_index: 0,
        row_name: 'A',
        row_amount: 50,
      }),
    });
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.equal(r.all_paid, false);
    assert.equal(r.final_amount, 50);
    assert.equal(r.result[0]?.paid, true);
    assert.equal(r.collection?.id, 'pay-1');
    assert.equal(r.collection?.person_index, 0);
    assert.equal(r.collection?.amount, 50);
  });

  it('purges party membership when should_close_session', async () => {
    const purged: string[] = [];
    const tableId = '33333333-3333-4333-8333-333333333333';
    const admin = {
      rpc: async () => ({
        data: {
          ok: true,
          newly_paid: true,
          should_close_session: true,
          all_paid: true,
          table_id: tableId,
          result: [{ name: 'A', amount: 50, paid: true }],
          final_amount: 50,
          collected_payment_id: 'pay-1',
          confirmed_party_id: '11111111-1111-4111-8111-111111111111',
        confirmed_person_index: 0,
          row_name: 'A',
          row_amount: 50,
        },
        error: null,
      }),
      from(table: string) {
        const filters: string[] = [];
        const chain = {
          select: () => chain,
          order: () => chain,
          limit: () => chain,
          eq: (_column: string, value: string) => (filters.push(value), chain),
          delete: () => {
            if (table === 'table_party_group_members') purged.push(table);
            return chain;
          },
          maybeSingle: async () => ({
            data:
              table === 'table_party_group_members' && filters.join() === `${RESTAURANT_ID},${tableId}`
                ? { party_id: 'party-1' }
                : null,
            error: null,
          }),
          then: (resolve: (value: unknown) => unknown) =>
            Promise.resolve({ data: [], error: null, count: 1 }).then(resolve),
        };
        return chain;
      },
    } as unknown as SupabaseClient;

    const r = await confirmBillSplitPayment({ ...baseParams, admin });
    assert.equal(r.ok, true);
    assert.deepEqual(purged, ['table_party_group_members']);
  });
});
