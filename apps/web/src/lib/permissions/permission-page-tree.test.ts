import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ROLE_PERMISSION_PAGE_TREE,
  assertPermissionPageTreeCoversRegistry,
  flattenPermissionTreeKeys,
  resolvePermissionTreeLabel,
} from '@/lib/permissions/permission-page-tree';
import { ALL_PERMISSION_KEYS } from '@/lib/permissions/registry';
import { settingsPermissionChildren } from '@/lib/permissions/role-permission-set';
import { SETTINGS_NAV_TABS } from '@/lib/settings-nav';

describe('ROLE_PERMISSION_PAGE_TREE', () => {
  it('covers every registry key exactly once', () => {
    assert.doesNotThrow(() => assertPermissionPageTreeCoversRegistry());
    const flat = flattenPermissionTreeKeys();
    assert.equal(flat.length, ALL_PERMISSION_KEYS.length);
    assert.equal(new Set(flat).size, flat.length);
  });

  it('nests settings tabs (incl. 后厨大屏) once under 餐厅设置', () => {
    const settings = ROLE_PERMISSION_PAGE_TREE.find(
      (n) => n.permission === 'dashboard.settings.view',
    );
    assert.ok(settings?.children?.length);
    const childKeys = settings!.children!.map((c) => c.permission);
    assert.equal(childKeys.filter((k) => k === 'floor.kitchen_screens.manage').length, 1);
    assert.ok(!flattenPermissionTreeKeys().filter((k) => k === 'floor.kitchen_screens.manage').slice(1).length);

    const navPerms = SETTINGS_NAV_TABS.filter((t) => t.permission && !t.backendAdminOnPremOnly).map(
      (t) => t.permission!,
    );
    assert.deepEqual(new Set(childKeys), new Set(navPerms));
    assert.deepEqual(new Set(childKeys), new Set(settingsPermissionChildren()));
    assert.equal(childKeys.filter((k) => k === 'settings.profile.manage').length, 1);
  });

  it('resolves unified Chinese labels for merged profile, bookings, takeaway, and printers', () => {
    const settings = ROLE_PERMISSION_PAGE_TREE.find(
      (n) => n.permission === 'dashboard.settings.view',
    );
    const profileNode = settings?.children?.find((c) => c.permission === 'settings.profile.manage');
    assert.ok(profileNode);
    assert.equal(resolvePermissionTreeLabel(profileNode.label, 'zh'), '基本资料（含欢迎页）');
    assert.equal(resolvePermissionTreeLabel({ source: 'nav', key: 'reservations' }, 'zh'), '订座');
    assert.equal(
      resolvePermissionTreeLabel({ source: 'settingsTab', labelKey: 'tabReservations' }, 'zh'),
      '订座设置',
    );
    assert.equal(
      resolvePermissionTreeLabel({ source: 'settingsTab', labelKey: 'tabOnlineTakeaway' }, 'zh'),
      '线上外卖设置',
    );
    assert.equal(
      resolvePermissionTreeLabel({ source: 'action', labelKey: 'printAgentReceiptPrinters' }, 'zh'),
      '查看打印机列表',
    );
  });

  it('resolves settings tab label from product settings i18n (not a second name)', () => {
    const zh = resolvePermissionTreeLabel(
      { source: 'settingsTab', labelKey: 'tabKitchenScreens' },
      'zh',
    );
    assert.equal(zh, '后厨大屏');
    const settingsNav = resolvePermissionTreeLabel({ source: 'nav', key: 'settings' }, 'zh');
    assert.equal(settingsNav, '餐厅设置');
  });

  it('nests 出品档口 under 菜单管理 with product tab copy', () => {
    const menu = ROLE_PERMISSION_PAGE_TREE.find((n) => n.permission === 'dashboard.menu.view');
    assert.ok(menu?.children?.some((c) => c.permission === 'dashboard.menu.print_stations.manage'));
    const zh = resolvePermissionTreeLabel({ source: 'menuTab', key: 'tabStations' }, 'zh');
    assert.equal(zh, '出品档口');
    assert.equal(
      flattenPermissionTreeKeys().filter((k) => k === 'dashboard.menu.print_stations.manage').length,
      1,
    );
  });

  it('places open/save under 楼面看板 only', () => {
    const waiter = ROLE_PERMISSION_PAGE_TREE.find(
      (n) => n.permission === 'dashboard.waiter_board.view',
    );
    assert.ok(waiter?.children?.some((c) => c.permission === 'tables.open_session'));
    assert.ok(
      waiter?.children?.some(
        (c) => c.permission === 'dashboard.waiter_board.dining_headcount.view',
      ),
    );
    assert.ok(
      waiter?.children?.some(
        (c) => c.permission === 'dashboard.waiter_board.table_detail_amounts.view',
      ),
    );
    assert.equal(
      flattenPermissionTreeKeys().filter(
        (k) => k === 'dashboard.waiter_board.dining_headcount.view',
      ).length,
      1,
    );
    assert.equal(
      flattenPermissionTreeKeys().filter(
        (k) => k === 'dashboard.waiter_board.table_detail_amounts.view',
      ).length,
      1,
    );
    const openCount = flattenPermissionTreeKeys().filter((k) => k === 'tables.open_session').length;
    assert.equal(openCount, 1);
  });

  it('kitchen board is one tree row (top-nav + page share floor.kitchen_board.view)', () => {
    const kitchenRows = ROLE_PERMISSION_PAGE_TREE.filter(
      (n) => n.permission === 'floor.kitchen_board.view',
    );
    assert.equal(kitchenRows.length, 1);
    assert.ok(kitchenRows[0]?.children?.some((c) => c.permission === 'orders.kitchen_update'));
    assert.equal(
      flattenPermissionTreeKeys().filter((k) => k === 'dashboard.kitchen_shortcut.view').length,
      0,
    );
    const zh = resolvePermissionTreeLabel({ source: 'navExtra', key: 'viewKitchen' }, 'zh');
    assert.equal(zh, '厨房看板');
    const labels = ROLE_PERMISSION_PAGE_TREE.map((n) => resolvePermissionTreeLabel(n.label, 'zh'));
    assert.equal(labels.filter((l) => l === '厨房看板').length, 1);
  });
});
