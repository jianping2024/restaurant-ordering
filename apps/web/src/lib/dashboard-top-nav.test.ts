import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DASHBOARD_NAV_ITEMS } from '@/lib/dashboard-feature-registry';
import {
  buttonPressReliefSoftClass,
  buttonPressReliefStrongClass,
} from '@/components/ui/button-press-relief';
import {
  DASHBOARD_TOP_NAV_ORDER,
  STAFF_TOP_BAR_COLLAPSED_NAV_MQ,
  buildDashboardTopNavItems,
  dashboardLogoHref,
  dashboardWaiterTableIdFromPath,
  isDashboardWaiterTableDetailPath,
  isLogoHrefActive,
  isNavItemActive,
  dashboardTopBarDesktopDropdownPanelClass,
  isTopBarLogoHrefActive,
  personalSettingsDropdownActionRowClass,
  personalSettingsDropdownRowClass,
  topNavAccountTriggerClass,
  topNavDesktopScrollNavClassName,
  topNavDesktopLinkClass,
  topNavMenuRowClass,
} from '@/lib/dashboard-top-nav';
import { toCapabilitiesPayload } from '@/lib/permissions/can';
import { capabilitiesFromKeys } from '@/lib/permissions/can';
import { resolveCapabilitiesForOwner } from '@/lib/permissions/resolve';
import { ROLE_TEMPLATES } from '@/lib/permissions/role-templates';

describe('DASHBOARD_TOP_NAV_ORDER', () => {
  it('is the sole master list: every registry nav id + kitchenBoard once', () => {
    const orderIds = [...DASHBOARD_TOP_NAV_ORDER];
    assert.equal(new Set(orderIds).size, orderIds.length);
    assert.deepEqual(
      orderIds.filter((id) => id === 'kitchenBoard'),
      ['kitchenBoard'],
    );
    const registryIds = Object.keys(DASHBOARD_NAV_ITEMS).sort();
    assert.deepEqual(
      orderIds.filter((id) => id !== 'kitchenBoard').sort(),
      registryIds,
    );
  });
});

describe('buildDashboardTopNavItems', () => {
  it('lists Pirata frontdesk nav in master order (capability filter)', () => {
    const items = buildDashboardTopNavItems({
      capabilities: toCapabilitiesPayload(capabilitiesFromKeys([...ROLE_TEMPLATES.frontdesk])),
      restaurantSlug: 'demo',
    });
    assert.deepEqual(items.map((item) => item.id), [
      'waiterBoard',
      'checkout',
      'orders',
      'guestNotice',
      'tables',
      'menu',
      'operationLogs',
    ]);
  });

  it('places kitchen in master order when board capability is present', () => {
    const items = buildDashboardTopNavItems({
      capabilities: toCapabilitiesPayload(
        capabilitiesFromKeys([
          'dashboard.waiter_board.view',
          'floor.kitchen_board.view',
          'dashboard.checkout.view',
        ]),
      ),
      restaurantSlug: 'demo',
    });
    assert.equal(items[0]?.id, 'waiterBoard');
    assert.equal(items[1]?.id, 'kitchenBoard');
    assert.equal(items[2]?.id, 'checkout');
  });

  it('appends the store-less multi-store overview last only when asked', () => {
    const capabilities = toCapabilitiesPayload(capabilitiesFromKeys(['dashboard.checkout.view']));
    const without = buildDashboardTopNavItems({ capabilities, restaurantSlug: 'demo' });
    assert.equal(without.some((i) => i.id === 'multiStoreOverview'), false);
    const withEntry = buildDashboardTopNavItems({ capabilities, restaurantSlug: 'demo', multiStoreOverview: true });
    assert.equal(withEntry.at(-1)?.href, '/dashboard/multi-store');
  });

  it('omits kitchen top-nav entry without board capability', () => {
    const items = buildDashboardTopNavItems({
      capabilities: toCapabilitiesPayload(capabilitiesFromKeys([...ROLE_TEMPLATES.cashier])),
      restaurantSlug: 'demo',
    });
    assert.equal(items.some((item) => item.id === 'kitchenBoard'), false);
  });

  it('keeps cashier relative order: waiter board then checkout', () => {
    const items = buildDashboardTopNavItems({
      capabilities: toCapabilitiesPayload(capabilitiesFromKeys([...ROLE_TEMPLATES.cashier])),
      restaurantSlug: 'demo',
    });
    assert.deepEqual(items.map((item) => item.id), ['waiterBoard', 'checkout']);
  });

  it('lists owner star nav in full master order', () => {
    const items = buildDashboardTopNavItems({
      capabilities: toCapabilitiesPayload(resolveCapabilitiesForOwner()),
      restaurantSlug: 'demo',
      customersVisible: true,
    });
    assert.deepEqual(items.map((item) => item.id), [...DASHBOARD_TOP_NAV_ORDER]);
  });

  it('hides customers unless the store program makes it visible', () => {
    const capabilities = toCapabilitiesPayload(resolveCapabilitiesForOwner());
    for (const customersVisible of [undefined, false]) {
      const items = buildDashboardTopNavItems({ capabilities, restaurantSlug: 'demo', customersVisible });
      assert.deepEqual(
        items.map((item) => item.id),
        DASHBOARD_TOP_NAV_ORDER.filter((id) => id !== 'customers'),
      );
    }
  });

  it('hides locked ops-only Pro add-ons while keeping regular Pro upgrade links', () => {
    const items = buildDashboardTopNavItems({
      capabilities: toCapabilitiesPayload(resolveCapabilitiesForOwner()),
      restaurantSlug: 'demo',
      premiumLockedNavIds: new Set(['reservations', 'onlineTakeaway', 'valueAnalytics']),
    });
    const ids = items.map((item) => item.id);
    assert.equal(ids.includes('reservations'), false);
    assert.equal(ids.includes('onlineTakeaway'), false);
    const analytics = items.find((item) => item.id === 'valueAnalytics');
    assert.equal(analytics?.href, '/dashboard/r/demo/upgrade?feature=value_analytics');
  });

  it('lists Pirata owner-preset staff nav (settings/analytics; no floor boards)', () => {
    const items = buildDashboardTopNavItems({
      capabilities: toCapabilitiesPayload(capabilitiesFromKeys([...ROLE_TEMPLATES.owner])),
      restaurantSlug: 'demo',
    });
    const ids = items.map((item) => item.id);
    assert.equal(ids.includes('guestNotice'), false);
    assert.ok(ids.includes('settings'));
    assert.ok(ids.includes('valueAnalytics'));
    assert.ok(ids.includes('abnormalOps'));
    assert.ok(ids.includes('orders'));
    assert.equal(ids.includes('waiterBoard'), false);
    assert.equal(ids.includes('checkout'), false);
    assert.equal(ids.includes('kitchenBoard'), false);
    // Filtered list stays a subsequence of the master order.
    let cursor = 0;
    for (const id of ids) {
      const at = DASHBOARD_TOP_NAV_ORDER.indexOf(id as (typeof DASHBOARD_TOP_NAV_ORDER)[number], cursor);
      assert.ok(at >= 0, `out of master order: ${id}`);
      cursor = at + 1;
    }
  });
});

describe('topNavDesktopScrollNavClassName', () => {
  it('uses mesa-chip-scroll + w-full bounded strip at lg (fills nav zone)', () => {
    const className = topNavDesktopScrollNavClassName();
    assert.match(className, /mesa-chip-scroll/);
    assert.match(className, /\bw-full\b/);
    assert.match(className, /max-w-full/);
    assert.match(className, /min-w-0/);
    assert.match(className, /lg:flex/);
  });
});

describe('topNavDesktopLinkClass / topNavMenuRowClass', () => {
  it('renders desktop links as raised chips: active = ink face + strong relief; idle = paper + soft relief', () => {
    const active = topNavDesktopLinkClass(true);
    const idle = topNavDesktopLinkClass(false);
    assert.ok(active.includes(buttonPressReliefStrongClass));
    assert.match(active, /bg-brand-ink/);
    assert.match(active, /text-brand-on-ink/);
    assert.ok(idle.includes(buttonPressReliefSoftClass));
    assert.match(idle, /text-brand-text-muted/);
    assert.match(idle, /hover:text-brand-ink/);
    for (const cls of [active, idle]) {
      assert.match(cls, /rounded-lg/);
      assert.doesNotMatch(cls, /underline/);
    }
  });

  it('press tokens fire on <a> links (not gated by :enabled)', () => {
    assert.match(buttonPressReliefSoftClass, /\[&:not\(:disabled\)\]:active:translate-y/);
    assert.doesNotMatch(buttonPressReliefSoftClass, /enabled:active/);
  });

  it('marks active mobile rows with brand-ink; idle is muted', () => {
    const active = topNavMenuRowClass(true);
    const idle = topNavMenuRowClass(false);
    assert.match(active, /text-brand-ink/);
    assert.match(active, /border-brand-gold/);
    assert.match(idle, /text-brand-text-muted/);
  });
});

describe('dashboardTopBarDesktopDropdownPanelClass', () => {
  it('aligns trailing menus to the anchor end edge', () => {
    assert.match(dashboardTopBarDesktopDropdownPanelClass('start'), /left-0/);
    assert.match(dashboardTopBarDesktopDropdownPanelClass('end'), /right-0/);
  });
});

describe('personal settings dropdown chrome', () => {
  it('uses single-line row classes for settings and actions', () => {
    assert.match(personalSettingsDropdownRowClass(), /justify-between/);
    assert.match(personalSettingsDropdownRowClass(), /min-h-11/);
    assert.match(personalSettingsDropdownActionRowClass(), /min-h-11/);
    assert.doesNotMatch(personalSettingsDropdownActionRowClass(), /justify-between/);
  });

  it('account trigger includes person icon spacing and desktop width relief', () => {
    const className = topNavAccountTriggerClass(false);
    assert.match(className, /gap-1/);
    assert.match(className, /sm:max-w-none/);
  });
});

describe('STAFF_TOP_BAR_COLLAPSED_NAV_MQ', () => {
  it('aligns with Tailwind lg breakpoint', () => {
    assert.equal(STAFF_TOP_BAR_COLLAPSED_NAV_MQ, '(max-width: 1023px)');
  });
});

describe('dashboardLogoHref', () => {
  it('routes from capabilities, not role enum', () => {
    const frontdeskCaps = toCapabilitiesPayload(capabilitiesFromKeys([...ROLE_TEMPLATES.frontdesk]));
    assert.equal(
      dashboardLogoHref('demo', frontdeskCaps),
      '/dashboard/r/demo/waiter',
    );
    const overviewCaps = toCapabilitiesPayload(
      capabilitiesFromKeys(['dashboard.overview.view', 'floor.kitchen_board.view']),
    );
    assert.equal(dashboardLogoHref('demo', overviewCaps), '/dashboard/r/demo');
  });
});

describe('isLogoHrefActive', () => {
  const overviewCaps = toCapabilitiesPayload(capabilitiesFromKeys(['dashboard.overview.view']));

  it('matches overview landing for capability set', () => {
    assert.equal(isLogoHrefActive('/dashboard/r/demo', 'demo', overviewCaps), true);
    assert.equal(isLogoHrefActive('/dashboard/r/demo/settings', 'demo', overviewCaps), false);
  });

  it('matches waiter board list and detail paths', () => {
    const waiterCaps = toCapabilitiesPayload(capabilitiesFromKeys([...ROLE_TEMPLATES.waiter]));
    assert.equal(isLogoHrefActive('/dashboard/r/demo/waiter', 'demo', waiterCaps), true);
    assert.equal(isLogoHrefActive('/dashboard/r/demo/waiter/table-1', 'demo', waiterCaps), true);
    const cashierCaps = toCapabilitiesPayload(capabilitiesFromKeys([...ROLE_TEMPLATES.cashier]));
    assert.equal(isLogoHrefActive('/dashboard/r/demo/checkout', 'demo', cashierCaps), false);
  });
});

describe('isTopBarLogoHrefActive', () => {
  it('matches slug waiter shell paths', () => {
    assert.equal(isTopBarLogoHrefActive('/demo/waiter', '/demo/waiter'), true);
    assert.equal(isTopBarLogoHrefActive('/demo/waiter/table-1', '/demo/waiter'), true);
    assert.equal(isTopBarLogoHrefActive('/demo/kitchen', '/demo/waiter'), false);
  });
});

describe('isNavItemActive', () => {
  it('matches waiter board detail under matchPrefix', () => {
    assert.equal(
      isNavItemActive('/dashboard/r/demo/waiter/table-1', {
        href: '/dashboard/r/demo/waiter',
        matchPrefix: '/dashboard/r/demo/waiter',
      }),
      true,
    );
  });
});

describe('dashboardWaiterTableIdFromPath', () => {
  const tableId = '2db46804-d02a-4227-8193-1e061768938d';

  it('parses uuid from detail path', () => {
    assert.equal(dashboardWaiterTableIdFromPath(`/dashboard/r/demo/waiter/${tableId}`), tableId);
  });

  it('returns null for board list and invalid ids', () => {
    assert.equal(dashboardWaiterTableIdFromPath('/dashboard/r/demo/waiter'), null);
    assert.equal(dashboardWaiterTableIdFromPath('/dashboard/r/demo/waiter/not-a-uuid'), null);
    assert.equal(isDashboardWaiterTableDetailPath(`/dashboard/r/demo/waiter/${tableId}`), true);
  });
});
