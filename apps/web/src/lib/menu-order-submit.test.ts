import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CartItem } from '@/types';
import {
  appendCartFingerprint,
  appendCartLinesFromCart,
  appendFailureNeedsSessionRefresh,
  executeMenuOrderSubmit,
  geoFailureFromMenuOrderSubmitFailure,
  handleMenuOrderSubmitFailure,
  mapAppendErrorCode,
  postMenuOrderAppend,
  resolveAppendClientRequestId,
  type MenuOrderSubmitFailure,
  type MenuOrderSubmitFailureMessages,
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

function createFailureSpy() {
  const calls = {
    toasts: [] as Array<{ message: string; tone: 'info' | 'error' }>,
    geo: [] as Array<{ reason: string; distanceMeters?: number; maxRadiusMeters?: number }>,
    stopped: [] as Array<{ stopAt: string; hoursLabel: string }>,
    holds: 0,
    refreshes: 0,
    clears: 0,
  };
  const baseMessages: MenuOrderSubmitFailureMessages = {
    individualCalledHint: 'INDIVIDUAL_CALLED',
    buffetChangedRetry: 'BUFFET_CHANGED',
    billDisabledHint: 'BILL_DISABLED',
    buffetRequired: 'BUFFET_REQUIRED',
    submitRateLimited: 'RATE_LIMITED',
    submitFailed: 'SUBMIT_FAILED',
    limitErrorMessage: (code) => `LIMIT:${code}`,
  };
  const run = (
    failure: MenuOrderSubmitFailure,
    messages: MenuOrderSubmitFailureMessages = baseMessages,
  ) =>
    handleMenuOrderSubmitFailure({
      failure,
      messages,
      gateHint: (status, hold) => `GATE:${status ?? 'none'}:${hold ? 'hold' : 'ok'}`,
      markIndividualHold: () => {
        calls.holds += 1;
      },
      refreshSessionContext: async () => {
        calls.refreshes += 1;
      },
      onToast: (message, tone) => {
        calls.toasts.push({ message, tone });
      },
      onGeoFailure: (detail) => {
        calls.geo.push(detail);
      },
      onOrderStopped: (notice) => {
        calls.stopped.push(notice);
      },
      clearWarmGeoSnapshot: () => {
        calls.clears += 1;
      },
    });
  return { calls, baseMessages, run };
}

describe('handleMenuOrderSubmitFailure', () => {
  it('routes gate failures to info toast without clearing geo or refreshing', async () => {
    const spy = createFailureSpy();
    await spy.run({ kind: 'gate', sessionStatus: 'billing', individualHold: true });
    assert.deepEqual(spy.calls.toasts, [{ message: 'GATE:billing:hold', tone: 'info' }]);
    assert.equal(spy.calls.clears, 0);
    assert.equal(spy.calls.refreshes, 0);
    assert.equal(spy.calls.holds, 0);
    assert.equal(spy.calls.geo.length, 0);
  });

  it('routes client geo failure without clearing warm snapshot', async () => {
    const spy = createFailureSpy();
    await spy.run({
      kind: 'geo',
      reason: 'too_far',
      distanceMeters: 650,
      maxRadiusMeters: 500,
    });
    assert.equal(spy.calls.clears, 0);
    assert.deepEqual(spy.calls.geo, [
      { reason: 'too_far', distanceMeters: 650, maxRadiusMeters: 500 },
    ]);
    assert.equal(spy.calls.toasts.length, 0);
  });

  it('clears warm snapshot on append location errors', async () => {
    for (const [code, reason] of [
      ['location_too_far', 'too_far'],
      ['location_required', 'permission_denied'],
    ] as const) {
      const spy = createFailureSpy();
      await spy.run({ kind: 'append', code, clientRequestId: REQUEST_ID });
      assert.equal(spy.calls.clears, 1);
      assert.deepEqual(spy.calls.geo, [{ reason }]);
      assert.equal(spy.calls.toasts.length, 0);
    }
  });

  it('marks individual hold on individual_called', async () => {
    const spy = createFailureSpy();
    await spy.run({ kind: 'append', code: 'individual_called', clientRequestId: REQUEST_ID });
    assert.equal(spy.calls.holds, 1);
    assert.deepEqual(spy.calls.toasts, [{ message: 'INDIVIDUAL_CALLED', tone: 'info' }]);
  });

  it('reports guest_order_stopped with defaults when stop metadata is omitted', async () => {
    const spyA = createFailureSpy();
    await spyA.run({
      kind: 'append',
      code: 'guest_order_stopped',
      clientRequestId: REQUEST_ID,
      stopAt: '22:30',
      hoursLabel: '12:00–23:00',
    });
    assert.deepEqual(spyA.calls.stopped, [{ stopAt: '22:30', hoursLabel: '12:00–23:00' }]);

    const spyB = createFailureSpy();
    await spyB.run({ kind: 'append', code: 'guest_order_stopped', clientRequestId: REQUEST_ID });
    assert.deepEqual(spyB.calls.stopped, [{ stopAt: '—', hoursLabel: '' }]);
  });

  it('refreshes session on buffet_changed and session_billing', async () => {
    const spyBuffet = createFailureSpy();
    await spyBuffet.run({ kind: 'append', code: 'buffet_changed', clientRequestId: REQUEST_ID });
    assert.equal(spyBuffet.calls.refreshes, 1);
    assert.deepEqual(spyBuffet.calls.toasts, [{ message: 'BUFFET_CHANGED', tone: 'info' }]);

    const spyBilling = createFailureSpy();
    await spyBilling.run({ kind: 'append', code: 'session_billing', clientRequestId: REQUEST_ID });
    assert.equal(spyBilling.calls.refreshes, 1);
    assert.deepEqual(spyBilling.calls.toasts, [{ message: 'BILL_DISABLED', tone: 'info' }]);
  });

  it('routes buffet_required, sushi limit codes, and rate_limited with exact tones', async () => {
    const spyReq = createFailureSpy();
    await spyReq.run({ kind: 'append', code: 'buffet_required', clientRequestId: REQUEST_ID });
    assert.deepEqual(spyReq.calls.toasts, [{ message: 'BUFFET_REQUIRED', tone: 'info' }]);

    for (const code of [
      'per_person_limit_exceeded',
      'limited_item_requires_headcount',
      'menu_item_off_time_slot',
    ] as const) {
      const spy = createFailureSpy();
      await spy.run({ kind: 'append', code, clientRequestId: REQUEST_ID });
      assert.deepEqual(spy.calls.toasts, [{ message: `LIMIT:${code}`, tone: 'info' }]);
    }

    const spyRate = createFailureSpy();
    await spyRate.run({ kind: 'append', code: 'rate_limited', clientRequestId: REQUEST_ID });
    assert.deepEqual(spyRate.calls.toasts, [{ message: 'RATE_LIMITED', tone: 'error' }]);
  });

  it('handles sushi_round_required differently for sushi vs classic pages', async () => {
    const spySushi = createFailureSpy();
    await spySushi.run(
      { kind: 'append', code: 'sushi_round_required', clientRequestId: REQUEST_ID },
      { ...spySushi.baseMessages, sushiRoundRequired: 'SUSHI_ROUND_LOCKED' },
    );
    assert.deepEqual(spySushi.calls.toasts, [{ message: 'SUSHI_ROUND_LOCKED', tone: 'info' }]);

    const spyClassic = createFailureSpy();
    await spyClassic.run({
      kind: 'append',
      code: 'sushi_round_required',
      clientRequestId: REQUEST_ID,
    });
    assert.deepEqual(spyClassic.calls.toasts, [{ message: 'SUBMIT_FAILED', tone: 'error' }]);
  });

  it('falls back to submitFailed error toast for other append codes and network failures', async () => {
    for (const code of ['append_in_progress', 'invalid_client_request_id', 'submit_failed'] as const) {
      const spy = createFailureSpy();
      await spy.run({ kind: 'append', code, clientRequestId: REQUEST_ID });
      assert.deepEqual(spy.calls.toasts, [{ message: 'SUBMIT_FAILED', tone: 'error' }]);
    }

    const spyNet = createFailureSpy();
    await spyNet.run({ kind: 'network', clientRequestId: REQUEST_ID });
    assert.deepEqual(spyNet.calls.toasts, [{ message: 'SUBMIT_FAILED', tone: 'error' }]);
    assert.equal(spyNet.calls.refreshes, 0);
    assert.equal(spyNet.calls.clears, 0);
  });
});
