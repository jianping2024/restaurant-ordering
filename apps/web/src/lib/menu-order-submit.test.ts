import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CartItem } from '@/types';
import {
  appendCartFingerprint,
  appendCartLinesFromCart,
  appendFailureNeedsSessionRefresh,
  executeMenuOrderSubmit,
  geoFailureFromMenuOrderSubmitFailure,
  mapAppendErrorCode,
  postMenuOrderAppend,
  resolveAppendClientRequestId,
} from './menu-order-submit';
import { parseAppendClientRequestId } from './append-idempotency';

const REQUEST_ID = '11111111-1111-4111-8111-111111111111';
const EMPTY_NOTE_CTX = { catalog: { groups: [] }, lang: 'zh' as const };

describe('menu-order-submit', () => {
  it('appendCartLinesFromCart maps trusted cart fields only', () => {
    const cart: CartItem[] = [
      {
        menuItemId: 'dish-1',
        name_pt: 'Bacalhau',
        price: 12.5,
        emoji: '🐟',
        qty: 2,
        note: '  sem cebola ',
        notePresetGroupIds: [],
      },
    ];
    assert.deepEqual(appendCartLinesFromCart(cart, EMPTY_NOTE_CTX), [
      { menu_item_id: 'dish-1', qty: 2, note: 'sem cebola' },
    ]);
  });

  it('mapAppendErrorCode maps known append errors', () => {
    assert.equal(mapAppendErrorCode('session_billing'), 'session_billing');
    assert.equal(mapAppendErrorCode('rate_limited'), 'rate_limited');
    assert.equal(mapAppendErrorCode('append_in_progress'), 'append_in_progress');
    assert.equal(mapAppendErrorCode('invalid_client_request_id'), 'invalid_client_request_id');
    assert.equal(mapAppendErrorCode('unknown'), 'submit_failed');
  });

  it('appendFailureNeedsSessionRefresh is true only for session_billing', () => {
    assert.equal(appendFailureNeedsSessionRefresh('session_billing'), true);
    assert.equal(appendFailureNeedsSessionRefresh('buffet_required'), false);
  });

  it('resolveAppendClientRequestId reuses id when cart fingerprint matches', () => {
    const cart: CartItem[] = [
      {
        menuItemId: 'dish-1',
        name_pt: 'Bacalhau',
        price: 10,
        emoji: '🐟',
        qty: 1,
        note: '',
        notePresetGroupIds: [],
      },
    ];
    const fingerprint = appendCartFingerprint(cart, EMPTY_NOTE_CTX);
    const first = resolveAppendClientRequestId({
      cart,
      noteContext: EMPTY_NOTE_CTX,
      previous: null,
      createId: () => REQUEST_ID,
    });
    assert.equal(first.clientRequestId, REQUEST_ID);
    assert.equal(first.reused, false);
    assert.equal(first.fingerprint, fingerprint);

    const second = resolveAppendClientRequestId({
      cart,
      noteContext: EMPTY_NOTE_CTX,
      previous: { clientRequestId: REQUEST_ID, fingerprint },
      createId: () => '22222222-2222-4222-8222-222222222222',
    });
    assert.equal(second.clientRequestId, REQUEST_ID);
    assert.equal(second.reused, true);
  });

  it('resolveAppendClientRequestId mints a new id when cart changes', () => {
    const cartA: CartItem[] = [
      {
        menuItemId: 'dish-1',
        name_pt: 'A',
        price: 1,
        emoji: '🍽️',
        qty: 1,
        note: '',
        notePresetGroupIds: [],
      },
    ];
    const cartB: CartItem[] = [
      {
        menuItemId: 'dish-2',
        name_pt: 'B',
        price: 2,
        emoji: '🍽️',
        qty: 1,
        note: '',
        notePresetGroupIds: [],
      },
    ];
    const next = resolveAppendClientRequestId({
      cart: cartB,
      noteContext: EMPTY_NOTE_CTX,
      previous: {
        clientRequestId: REQUEST_ID,
        fingerprint: appendCartFingerprint(cartA, EMPTY_NOTE_CTX),
      },
      createId: () => '33333333-3333-4333-8333-333333333333',
    });
    assert.equal(next.clientRequestId, '33333333-3333-4333-8333-333333333333');
    assert.equal(next.reused, false);
  });

  it('parseAppendClientRequestId accepts uuids only', () => {
    assert.equal(parseAppendClientRequestId(REQUEST_ID), REQUEST_ID);
    assert.equal(parseAppendClientRequestId('not-a-uuid'), null);
    assert.equal(parseAppendClientRequestId(undefined), null);
  });

  it('executeMenuOrderSubmit stops at gate when ordering is blocked', async () => {
    const result = await executeMenuOrderSubmit({
      flow: 'guest',
      cart: [],
      noteContext: EMPTY_NOTE_CTX,
      slug: 'cafe',
      tableId: 'table-1',
      waiterFlow: false,
      clientRequestId: REQUEST_ID,
      ensureGate: async () => ({ canPlace: false, sessionStatus: 'billing' }),
      resolveGeo: async () => {
        throw new Error('geo should not run');
      },
    });
    assert.deepEqual(result, { kind: 'gate', sessionStatus: 'billing' });
  });

  it('executeMenuOrderSubmit returns append success for staff flow', async () => {
    const result = await executeMenuOrderSubmit({
      flow: 'staff_assisted',
      cart: [
        {
          menuItemId: 'dish-1',
          name_pt: 'Bacalhau',
          price: 10,
          emoji: '🐟',
          qty: 1,
          note: '',
          notePresetGroupIds: [],
        },
      ],
      noteContext: EMPTY_NOTE_CTX,
      slug: 'cafe',
      tableId: 'table-1',
      waiterFlow: true,
      clientRequestId: REQUEST_ID,
      ensureGate: async () => ({ canPlace: true, sessionStatus: 'open' }),
      resolveGeo: async () => ({ ok: true }),
      fetchImpl: async (_input, init) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as { client_request_id?: string };
        assert.equal(body.client_request_id, REQUEST_ID);
        return new Response(
          JSON.stringify({
            order_id: 'order-1',
            batch_id: 'batch-1',
            enqueue_token: 'token-1',
            session_id: 'session-1',
            idempotent_replay: false,
          }),
          { status: 200 },
        );
      },
    });

    assert.deepEqual(result, {
      flow: 'staff_assisted',
      orderId: 'order-1',
      batchId: 'batch-1',
      enqueueToken: 'token-1',
      sessionId: 'session-1',
      clientRequestId: REQUEST_ID,
      idempotentReplay: false,
    });
  });

  it('postMenuOrderAppend maps HTTP errors', async () => {
    const result = await postMenuOrderAppend({
      slug: 'cafe',
      tableId: 'table-1',
      items: [{ menu_item_id: 'dish-1', qty: 1 }],
      clientRequestId: REQUEST_ID,
      waiterFlow: false,
      fetchImpl: async () =>
        new Response(JSON.stringify({ error: 'buffet_required' }), { status: 403 }),
    });
    assert.deepEqual(result, { ok: false, code: 'buffet_required' });
  });

  it('postMenuOrderAppend maps rate_limited', async () => {
    const result = await postMenuOrderAppend({
      slug: 'cafe',
      tableId: 'table-1',
      items: [{ menu_item_id: 'dish-1', qty: 1 }],
      clientRequestId: REQUEST_ID,
      waiterFlow: false,
      fetchImpl: async () =>
        new Response(JSON.stringify({ error: 'rate_limited' }), {
          status: 429,
          headers: { 'Retry-After': '42' },
        }),
    });
    assert.deepEqual(result, { ok: false, code: 'rate_limited' });
  });

  it('executeMenuOrderSubmit keeps clientRequestId on network failure', async () => {
    const result = await executeMenuOrderSubmit({
      flow: 'guest',
      cart: [
        {
          menuItemId: 'dish-1',
          name_pt: 'Bacalhau',
          price: 10,
          qty: 1,
          note: '',
          notePresetGroupIds: [],
        },
      ],
      slug: 'cafe',
      tableId: 'table-1',
      waiterFlow: false,
      clientRequestId: REQUEST_ID,
      ensureGate: async () => ({ canPlace: true, sessionStatus: 'open' }),
      resolveGeo: async () => ({ ok: true }),
      fetchImpl: async () => {
        throw new Error('offline');
      },
    });
    assert.deepEqual(result, { kind: 'network', clientRequestId: REQUEST_ID });
  });

  it('geoFailureFromMenuOrderSubmitFailure maps client geo and append location errors', () => {
    assert.deepEqual(
      geoFailureFromMenuOrderSubmitFailure({
        kind: 'geo',
        reason: 'too_far',
        distanceMeters: 620,
        maxRadiusMeters: 500,
      }),
      { reason: 'too_far', distanceMeters: 620, maxRadiusMeters: 500 },
    );
    assert.deepEqual(
      geoFailureFromMenuOrderSubmitFailure({
        kind: 'append',
        code: 'location_too_far',
        clientRequestId: REQUEST_ID,
      }),
      { reason: 'too_far' },
    );
    assert.deepEqual(
      geoFailureFromMenuOrderSubmitFailure({
        kind: 'append',
        code: 'location_required',
        clientRequestId: REQUEST_ID,
      }),
      { reason: 'permission_denied' },
    );
    assert.equal(
      geoFailureFromMenuOrderSubmitFailure({
        kind: 'append',
        code: 'buffet_required',
        clientRequestId: REQUEST_ID,
      }),
      null,
    );
  });
});
