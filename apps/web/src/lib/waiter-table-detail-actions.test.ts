import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resolveWaiterTableDetailActions } from '@/lib/waiter-table-detail-actions';
import { floorBoardCapabilitiesFromCaps } from '@/lib/permissions/resolve';
import { capabilitiesFromKeys } from '@/lib/permissions/can';
import { ROLE_TEMPLATES } from '@/lib/permissions/role-templates';

describe('resolveWaiterTableDetailActions', () => {
  const frontdeskCaps = capabilitiesFromKeys([...ROLE_TEMPLATES.frontdesk]);
  const waiterCaps = capabilitiesFromKeys([...ROLE_TEMPLATES.waiter]);
  const cashierCaps = capabilitiesFromKeys([...ROLE_TEMPLATES.cashier]);
  
  const desk = floorBoardCapabilitiesFromCaps(frontdeskCaps);
  const waiter = floorBoardCapabilitiesFromCaps(waiterCaps);
  const cashier = floorBoardCapabilitiesFromCaps(cashierCaps);

  it('shows buffet panel for production open tables with buffet config', () => {
    const flags = resolveWaiterTableDetailActions({
      caps: desk,
      isDemo: false,
      isCheckoutPending: false,
      hasOpenSession: true,
      hasActiveBuffets: true,
      sessionBuffet: 'locked',
    });
    assert.equal(flags.buffetPanel, 'shown');
    assert.equal(flags.buffetHeadcountLocked, false);
    assert.equal(flags.showOccupiedToolbar, true);
    assert.equal(flags.showTransfer, true);
    assert.equal(flags.showMerge, true);
    assert.equal(flags.showCallCheckout, true);
    assert.equal(flags.showCheckoutClose, false);
    assert.equal(flags.showForceClose, true);
  });

  it('locks buffet headcount on an idle takeaway desk without hiding the panel', () => {
    const flags = resolveWaiterTableDetailActions({
      caps: desk,
      isDemo: false,
      isCheckoutPending: false,
      hasOpenSession: false,
      hasActiveBuffets: true,
      sessionBuffet: 'none',
      takeawayHeadcountLock: true,
    });
    assert.equal(flags.buffetPanel, 'shown');
    assert.equal(flags.buffetHeadcountLocked, true);
  });

  it('swaps call-checkout for settled close when quick_table_close is on', () => {
    const flags = resolveWaiterTableDetailActions({
      caps: desk,
      isDemo: false,
      isCheckoutPending: false,
      hasOpenSession: true,
      hasActiveBuffets: false,
      sessionBuffet: 'locked',
      quickTableClose: true,
    });
    assert.equal(flags.showCallCheckout, false);
    assert.equal(flags.showCheckoutClose, true);
  });

  it('hides buffet panel during checkout and in demo', () => {
    assert.equal(
      resolveWaiterTableDetailActions({
        caps: desk,
        isDemo: false,
        isCheckoutPending: true,
        hasOpenSession: true,
        hasActiveBuffets: true,
        sessionBuffet: 'locked',
      }).buffetPanel,
      'hidden',
    );
    assert.equal(
      resolveWaiterTableDetailActions({
        caps: waiter,
        isDemo: true,
        isCheckoutPending: false,
        hasOpenSession: true,
        hasActiveBuffets: true,
        sessionBuffet: 'locked',
      }).buffetPanel,
      'hidden',
    );
  });

  it('limits call-checkout to desk roles with an open session', () => {
    const waiterFlags = resolveWaiterTableDetailActions({
      caps: waiter,
      isDemo: false,
      isCheckoutPending: false,
      hasOpenSession: true,
      hasActiveBuffets: true,
      sessionBuffet: 'locked',
    });
    assert.equal(waiterFlags.showOccupiedToolbar, true);
    assert.equal(waiterFlags.showTransfer, true);
    assert.equal(waiterFlags.showMerge, false);
    assert.equal(waiterFlags.showCallCheckout, false);
    assert.equal(waiterFlags.showForceClose, false);

    const idle = resolveWaiterTableDetailActions({
      caps: desk,
      isDemo: false,
      isCheckoutPending: false,
      hasOpenSession: false,
      hasActiveBuffets: true,
      sessionBuffet: 'locked',
    });
    assert.equal(idle.showOccupiedToolbar, false);
    assert.equal(idle.showTransfer, false);
    assert.equal(idle.showMerge, false);
    assert.equal(idle.showCallCheckout, false);
    assert.equal(idle.showForceClose, false);
  });

  it('allows cashier call-checkout when session is open', () => {
    const flags = resolveWaiterTableDetailActions({
      caps: cashier,
      isDemo: false,
      isCheckoutPending: false,
      hasOpenSession: true,
      hasActiveBuffets: false,
      sessionBuffet: 'locked',
    });
    assert.equal(flags.showCallCheckout, true);
    assert.equal(flags.showForceClose, true);
    assert.equal(flags.showTransfer, true);
    assert.equal(flags.showMerge, true);
  });

  it('keeps force-close visible during checkout lock when capability present', () => {
    const flags = resolveWaiterTableDetailActions({
      caps: desk,
      isDemo: false,
      isCheckoutPending: true,
      hasOpenSession: true,
      hasActiveBuffets: false,
      sessionBuffet: 'locked',
    });
    assert.equal(flags.showCallCheckout, false);
    assert.equal(flags.showForceClose, true);
  });

  it('hides transfer/merge without capability even when session is open', () => {
    const noRelocate = floorBoardCapabilitiesFromCaps(
      capabilitiesFromKeys(['tables.checkout_close']),
    );
    const flags = resolveWaiterTableDetailActions({
      caps: noRelocate,
      isDemo: false,
      isCheckoutPending: false,
      hasOpenSession: true,
      hasActiveBuffets: false,
      sessionBuffet: 'locked',
    });
    assert.equal(flags.showTransfer, false);
    assert.equal(flags.showMerge, false);
    assert.equal(flags.showCallCheckout, true);
    assert.equal(flags.showForceClose, false);
  });

  it('shows toolbar for session-only tables without buffet lines', () => {
    const flags = resolveWaiterTableDetailActions({
      caps: waiter,
      isDemo: false,
      isCheckoutPending: false,
      hasOpenSession: true,
      hasActiveBuffets: true,
      sessionBuffet: 'none',
    });
    assert.equal(flags.showOccupiedToolbar, true);
    assert.equal(flags.buffetPanel, 'hidden');
    assert.equal(flags.buffetHeadcountLocked, false);
  });

  it('shows the locked buffet panel on an open takeaway session from first paint', () => {
    for (const sessionBuffet of ['pending', 'none'] as const) {
      const flags = resolveWaiterTableDetailActions({
        caps: desk,
        isDemo: false,
        isCheckoutPending: false,
        hasOpenSession: true,
        hasActiveBuffets: true,
        sessionBuffet,
        takeawayHeadcountLock: true,
      });
      assert.equal(flags.buffetPanel, 'shown');
      assert.equal(flags.buffetHeadcountLocked, true);
    }
  });

  it('holds the buffet slot as pending until an open session package is known', () => {
    const flags = resolveWaiterTableDetailActions({
      caps: desk,
      isDemo: false,
      isCheckoutPending: false,
      hasOpenSession: true,
      hasActiveBuffets: true,
      sessionBuffet: 'pending',
    });
    assert.equal(flags.buffetPanel, 'pending');
    assert.equal(flags.buffetHeadcountLocked, false);
  });
});
