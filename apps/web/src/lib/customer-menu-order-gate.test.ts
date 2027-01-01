import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  guestOrderGateFromCachedState,
  guestOrderGateFromSessionContext,
  guestOrderingActionHint,
  guestOrderingBannerHint,
  resolveGuestOrderGate,
} from '@/lib/customer-menu-order-gate';

describe('guestOrderGateFromSessionContext', () => {
  it('blocks billing session', () => {
    const gate = guestOrderGateFromSessionContext({
      table_id: 't1',
      display_name: 'A1',
      active_session: { id: 's1', status: 'billing' } as never,
      recent_orders: [],
    });
    assert.equal(gate.canPlace, false);
    assert.equal(gate.sessionStatus, 'billing');
  });

  it('allows open session without buffet lines', () => {
    const gate = guestOrderGateFromSessionContext({
      table_id: 't1',
      display_name: 'A1',
      active_session: { id: 's1', status: 'open' } as never,
      recent_orders: [],
    });
    assert.equal(gate.canPlace, true);
    assert.equal(gate.sessionStatus, 'open');
  });
});

describe('guestOrderGateFromCachedState', () => {
  it('returns null when refresh is needed', () => {
    assert.equal(guestOrderGateFromCachedState(false, { status: 'billing' }), null);
  });

  it('short-circuits demo', () => {
    assert.deepEqual(guestOrderGateFromCachedState(true, null), {
      canPlace: true,
      sessionStatus: null,
    });
  });

  it('returns open gate from cached session', () => {
    assert.deepEqual(guestOrderGateFromCachedState(false, { status: 'open' }), {
      canPlace: true,
      sessionStatus: 'open',
    });
  });
});

describe('guestOrderingActionHint', () => {
  it('maps billing to bill disabled copy', () => {
    assert.match(guestOrderingActionHint('zh', 'billing'), /结账/);
  });
});

describe('guestOrderingBannerHint', () => {
  it('maps closed buffet to waiting copy', () => {
    assert.match(guestOrderingBannerHint('zh', 'open'), /登记自助餐/);
  });
});

describe('resolveGuestOrderGate', () => {
  it('refreshes session context when sessionResolved is false', async () => {
    let refreshes = 0;
    const gate = await resolveGuestOrderGate({
      sessionResolved: false,
      isDemo: false,
      activeSession: { status: 'open' },
      individualHold: false,
      refreshSessionContext: async () => {
        refreshes += 1;
        return {
          table_id: 't1',
          display_name: 'A1',
          active_session: { id: 's1', status: 'billing' } as never,
          recent_orders: [],
        };
      },
    });
    assert.equal(refreshes, 1);
    assert.deepEqual(gate, { canPlace: false, sessionStatus: 'billing' });
  });

  it('uses cached open session without refreshing', async () => {
    let refreshes = 0;
    const gate = await resolveGuestOrderGate({
      sessionResolved: true,
      isDemo: false,
      activeSession: { status: 'open' },
      individualHold: false,
      refreshSessionContext: async () => {
        refreshes += 1;
        return null;
      },
    });
    assert.equal(refreshes, 0);
    assert.deepEqual(gate, { canPlace: true, sessionStatus: 'open' });
  });

  it('uses demo bypass without refreshing', async () => {
    let refreshes = 0;
    const gate = await resolveGuestOrderGate({
      sessionResolved: true,
      isDemo: true,
      activeSession: null,
      individualHold: false,
      refreshSessionContext: async () => {
        refreshes += 1;
        return null;
      },
    });
    assert.equal(refreshes, 0);
    assert.deepEqual(gate, { canPlace: true, sessionStatus: null });
  });

  it('refreshes when cached state cannot allow ordering', async () => {
    let refreshes = 0;
    const gate = await resolveGuestOrderGate({
      sessionResolved: true,
      isDemo: false,
      activeSession: { status: 'billing' },
      individualHold: false,
      refreshSessionContext: async () => {
        refreshes += 1;
        return {
          table_id: 't1',
          display_name: 'A1',
          active_session: { id: 's1', status: 'open' } as never,
          recent_orders: [],
        };
      },
    });
    assert.equal(refreshes, 1);
    assert.deepEqual(gate, { canPlace: true, sessionStatus: 'open' });
  });

  it('applies individualHold even when cached session is open or demo', async () => {
    const openGate = await resolveGuestOrderGate({
      sessionResolved: true,
      isDemo: false,
      activeSession: { status: 'open' },
      individualHold: true,
      refreshSessionContext: async () => null,
    });
    assert.deepEqual(openGate, {
      canPlace: false,
      sessionStatus: 'open',
      individualHold: true,
    });

    const demoGate = await resolveGuestOrderGate({
      sessionResolved: true,
      isDemo: true,
      activeSession: null,
      individualHold: true,
      refreshSessionContext: async () => null,
    });
    assert.deepEqual(demoGate, {
      canPlace: false,
      sessionStatus: null,
      individualHold: true,
    });
  });
});
