import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { can, capabilitiesFromKeys } from '@/lib/permissions/can';
import {
  ALL_PERMISSION_KEYS,
  NAV_PERMISSION,
  DASHBOARD_ROUTE_PERMISSIONS,
  isPermissionKey,
} from '@/lib/permissions/registry';
import { ROLE_PRESET_KEYS, ROLE_TEMPLATES } from '@/lib/permissions/role-templates';
import {
  enforcePermissionRequires,
  floorBoardCapabilitiesFromCaps,
  mayForceCloseFromCaps,
  normalizeStoredPermissions,
  resolveCapabilitiesForOwner,
  staffLandingPathFromCapabilities,
} from '@/lib/permissions/resolve';
import {
  SETTINGS_ENTRY_PERMISSION,
  applyPermissionToggle,
  normalizeRolePermissions,
  settingsPermissionChildren,
} from '@/lib/permissions/role-permission-set';
import { SETTINGS_NAV_TABS, firstAccessibleSettingsChildPage, resolveSettingsHubDestination } from '@/lib/settings-nav';
describe('permissions registry integrity', () => {
  it('every ROLE_TEMPLATES key is registered', () => {
    const known = new Set(ALL_PERMISSION_KEYS);
    for (const preset of ROLE_PRESET_KEYS) {
      for (const key of ROLE_TEMPLATES[preset]) {
        assert.equal(known.has(key), true, `${preset}: ${key}`);
      }
    }
  });

  it('ROLE_TEMPLATES matches Pirata frozen preset sets (2026-10-28) plus customers keys', () => {
    const sorted = (keys: readonly string[]) => [...keys].sort();
    assert.deepEqual(sorted(ROLE_TEMPLATES.kitchen), sorted([
      'floor.kitchen_board.view',
      'orders.kitchen_update',
    ]));
    assert.deepEqual(sorted(ROLE_TEMPLATES.waiter), sorted([
      'dashboard.waiter_board.view',
      'orders.append',
      'tables.open_session',
      'tables.transfer',
    ]));
    assert.deepEqual(sorted(ROLE_TEMPLATES.cashier), sorted([
      'customers.view',
      'checkout.assist_bill',
      'checkout.confirm_payment',
      'checkout.open_pending_tables',
      'checkout.sync_bill',
      'dashboard.checkout.view',
      'dashboard.waiter_board.dining_headcount.view',
      'dashboard.waiter_board.table_detail_amounts.view',
      'dashboard.waiter_board.view',
      'orders.append',
      'orders.menu_decrement',
      'print_agent.receipt_printers.read',
      'tables.checkout_close',
      'tables.force_close',
      'tables.manage',
      'tables.merge',
      'tables.open_session',
      'tables.transfer',
    ]));
    assert.deepEqual(sorted(ROLE_TEMPLATES.frontdesk), sorted([
      'customers.manage',
      'customers.view',
      'checkout.assist_bill',
      'checkout.confirm_payment',
      'checkout.open_pending_tables',
      'checkout.print_pre_bill',
      'checkout.sync_bill',
      'dashboard.checkout.view',
      'dashboard.guest_notice.view',
      'dashboard.menu.view',
      'dashboard.operation_logs.view',
      'dashboard.orders.view',
      'dashboard.tables.view',
      'dashboard.waiter_board.dining_headcount.view',
      'dashboard.waiter_board.table_detail_amounts.view',
      'dashboard.waiter_board.view',
      'orders.append',
      'orders.menu_decrement',
      'print_agent.receipt_printers.read',
      'tables.checkout_close',
      'tables.force_close',
      'tables.manage',
      'tables.merge',
      'tables.open_session',
      'tables.transfer',
    ]));
    assert.deepEqual(sorted(ROLE_TEMPLATES.owner), sorted([
      'coupons.issue',
      'coupons.settings',
      'coupons.void',
      'customers.email_change',
      'customers.manage',
      'customers.view',
      'dashboard.abnormal_ops.view',
      'dashboard.operation_logs.view',
      'dashboard.orders.view',
      'dashboard.overview.view',
      'dashboard.settings.view',
      'dashboard.value_analytics.view',
      'loyalty.correct',
      'settings.buffet.manage',
      'settings.features.manage',
      'settings.profile.manage',
      'settings.staff.manage',
    ]));
  });

  it('cloud align + drop-dead-permission migrations match ROLE_TEMPLATES (one matrix)', () => {
    const resolveMigration = (name: string) =>
      [
        path.resolve(process.cwd(), `supabase/migrations/${name}`),
        path.resolve(process.cwd(), `../../supabase/migrations/${name}`),
      ].find((p) => fs.existsSync(p));

    const alignFile = resolveMigration('20261028140000_cloud_roles_align_pirata_defaults.sql');
    assert.ok(alignFile, 'align migration file missing');
    const dropEditFile = resolveMigration('20261028210000_drop_unused_orders_edit_permission.sql');
    assert.ok(dropEditFile, 'drop orders.edit migration file missing');
    const dropEditSql = fs.readFileSync(dropEditFile!, 'utf8');
    assert.match(dropEditSql, /orders\.edit/);
    assert.match(dropEditSql, /jsonb_agg/);

    const dropDeadFile = resolveMigration('20261106180000_drop_unused_permission_keys.sql');
    assert.ok(dropDeadFile, 'drop unused permission keys migration file missing');
    const dropDeadSql = fs.readFileSync(dropDeadFile!, 'utf8');
    for (const key of [
      'checkout.apply_discount',
      'checkout.request_whole_table',
      'orders.print_receipt',
      'print_agent.manage',
    ]) {
      assert.match(dropDeadSql, new RegExp(key.replace(/\./g, '\\.')));
    }

    const sql = fs.readFileSync(alignFile!, 'utf8');
    const sorted = (keys: readonly string[]) => [...keys].sort();
    const DEAD_PERMISSION_KEYS = new Set([
      'orders.edit',
      'checkout.apply_discount',
      'checkout.request_whole_table',
      'orders.print_receipt',
      'print_agent.manage',
    ]);
    const withoutDeadKeys = (keys: readonly string[]) =>
      keys.filter((k) => !DEAD_PERMISSION_KEYS.has(k));
    const customersFile = resolveMigration('20270101120000_customers_phase1.sql');
    assert.ok(customersFile, 'customers migration file missing');
    assert.match(
      fs.readFileSync(customersFile!, 'utf8'),
      /preset_key = 'cashier'\s+THEN ARRAY\['customers\.view'\] ELSE ARRAY\['customers\.view', 'customers\.manage'\] END\)[\s\S]*?IN \('owner', 'frontdesk', 'cashier'\)/,
    );
    const membersFile = resolveMigration('20270102120000_customers_phase2.sql');
    assert.ok(membersFile, 'members migration file missing');
    assert.match(
      fs.readFileSync(membersFile!, 'utf8'),
      /SELECT 'customers\.email_change'[\s\S]*?WHERE r\.preset_key = 'owner';/,
    );
    const couponsFile = resolveMigration('20270103120000_coupons_issue.sql');
    assert.ok(couponsFile, 'coupons migration file missing');
    assert.match(
      fs.readFileSync(couponsFile!, 'utf8'),
      /ARRAY\['coupons\.issue', 'coupons\.settings', 'coupons\.void'\][\s\S]*?WHERE r\.preset_key = 'owner';/,
    );
    const loyaltyFile = resolveMigration('20270105120000_loyalty_phase4.sql');
    assert.ok(loyaltyFile, 'loyalty migration file missing');
    assert.match(
      fs.readFileSync(loyaltyFile!, 'utf8'),
      /SELECT 'loyalty\.correct'[\s\S]*?WHERE r\.preset_key = 'owner';/,
    );
    const customerKeys: Record<(typeof ROLE_PRESET_KEYS)[number], string[]> = {
      owner: [
        'customers.view',
        'customers.manage',
        'customers.email_change',
        'coupons.issue',
        'coupons.settings',
        'coupons.void',
        'loyalty.correct',
      ],
      frontdesk: ['customers.view', 'customers.manage'],
      cashier: ['customers.view'],
      waiter: [],
      kitchen: [],
    };
    for (const preset of ROLE_PRESET_KEYS) {
      // Align migration is historical; live matrix = those arrays after later migrations.
      const all = [...sql.matchAll(new RegExp(`'${preset}'(?:::text)?[\\s\\S]*?'(\\[[\\s\\S]*?\\])'::jsonb`, 'g'))];
      assert.ok(all.length >= 1, `migration missing ${preset}`);
      for (const m of all) {
        const parsed = JSON.parse(m[1]!) as string[];
        assert.deepEqual(
          sorted([...withoutDeadKeys(parsed), ...customerKeys[preset]]),
          sorted(ROLE_TEMPLATES[preset]),
          preset,
        );
      }
    }
    for (const preset of ROLE_PRESET_KEYS) {
      for (const dead of DEAD_PERMISSION_KEYS) {
        assert.equal(
          ROLE_TEMPLATES[preset].includes(dead as never),
          false,
          `${preset} must not list dead ${dead}`,
        );
      }
    }
  });

  it('NAV_PERMISSION and ROUTE values are registered', () => {
    for (const key of Object.values(NAV_PERMISSION)) {
      assert.equal(isPermissionKey(key), true, key);
    }
    for (const row of DASHBOARD_ROUTE_PERMISSIONS) {
      assert.equal(isPermissionKey(row.permission), true, row.permission);
    }
  });
});

describe('can / resolve', () => {
  it('backend admin owner capabilities are sole star covering registry', () => {
    const caps = resolveCapabilitiesForOwner();
    assert.equal(caps, '*');
    for (const key of ALL_PERMISSION_KEYS) {
      assert.equal(can(caps, key), true, key);
    }
  });

  it('set membership works', () => {
    const caps = capabilitiesFromKeys(['dashboard.checkout.view']);
    assert.equal(can(caps, 'dashboard.checkout.view'), true);
    assert.equal(can(caps, 'tables.force_close'), false);
  });

  it('enforcePermissionRequires adds deps', () => {
    const keys = enforcePermissionRequires(['settings.staff.manage']);
    assert.equal(keys.includes('dashboard.settings.view'), true);
  });

  it('print stations manage requires menu.view', () => {
    const keys = enforcePermissionRequires(['dashboard.menu.print_stations.manage']);
    assert.equal(keys.includes('dashboard.menu.view'), true);
    assert.equal(keys.includes('dashboard.menu.print_stations.manage'), true);
  });

  it('floor caps derive from permissions only', () => {
    const waiter = floorBoardCapabilitiesFromCaps(
      capabilitiesFromKeys(['dashboard.waiter_board.view']),
    );
    assert.equal(waiter.canMenuDecrement, false);
    assert.equal(waiter.canCallCheckout, false);
    assert.equal(waiter.canTransfer, false);
    assert.equal(waiter.canMerge, false);
    assert.equal(waiter.canOpenTableSession, false);
    assert.equal(waiter.canViewDiningHeadcount, false);

    const desk = floorBoardCapabilitiesFromCaps(
      capabilitiesFromKeys([
        'orders.menu_decrement',
        'tables.checkout_close',
        'tables.transfer',
        'tables.merge',
        'checkout.assist_bill',
        'checkout.open_pending_tables',
        'checkout.print_pre_bill',
        'tables.open_session',
      ]),
    );
    assert.equal(desk.canMenuDecrement, true);
    assert.equal(desk.canPrintSessionPreBill, true);
    assert.equal(desk.canTransfer, true);
    assert.equal(desk.canMerge, true);
    assert.equal(desk.canOpenTableSession, true);
    assert.equal(desk.canViewDiningHeadcount, false);
    assert.equal(desk.canViewTableDetailAmounts, false);

    const withHeadcount = floorBoardCapabilitiesFromCaps(
      capabilitiesFromKeys(['dashboard.waiter_board.dining_headcount.view']),
    );
    assert.equal(withHeadcount.canViewDiningHeadcount, true);

    const withAmounts = floorBoardCapabilitiesFromCaps(
      capabilitiesFromKeys(['dashboard.waiter_board.table_detail_amounts.view']),
    );
    assert.equal(withAmounts.canViewTableDetailAmounts, true);
  });

  it('dining headcount requires the floor board', () => {
    const keys = enforcePermissionRequires(['dashboard.waiter_board.dining_headcount.view']);
    assert.equal(keys.includes('dashboard.waiter_board.view'), true);
    assert.equal(keys.includes('dashboard.waiter_board.dining_headcount.view'), true);
  });

  it('table detail amounts requires the floor board', () => {
    const keys = enforcePermissionRequires(['dashboard.waiter_board.table_detail_amounts.view']);
    assert.equal(keys.includes('dashboard.waiter_board.view'), true);
    assert.equal(keys.includes('dashboard.waiter_board.table_detail_amounts.view'), true);
  });

  it('legacy permission aliases normalize to sole live keys', () => {
    const keys = normalizeStoredPermissions([
      'buffet.post_to_table',
      'floor.waiter_board.view',
      'dashboard.kitchen_shortcut.view',
      'tables.open_session',
    ]);
    assert.deepEqual(
      keys.sort(),
      ['dashboard.waiter_board.view', 'floor.kitchen_board.view', 'tables.open_session'].sort(),
    );
  });

  it('force close from caps', () => {
    assert.equal(mayForceCloseFromCaps('*'), true);
    assert.equal(mayForceCloseFromCaps(capabilitiesFromKeys(['tables.force_close'])), true);
    assert.equal(mayForceCloseFromCaps(capabilitiesFromKeys(['tables.checkout_close'])), false);
  });

  it('landing prefers waiter board then checkout', () => {
    assert.equal(
      staffLandingPathFromCapabilities('demo', capabilitiesFromKeys(['dashboard.checkout.view'])),
      '/dashboard/r/demo/checkout',
    );
    assert.equal(
      staffLandingPathFromCapabilities(
        'demo',
        capabilitiesFromKeys(['floor.kitchen_board.view']),
      ),
      '/demo/kitchen',
    );
    assert.equal(
      staffLandingPathFromCapabilities(
        'demo',
        capabilitiesFromKeys([
          'dashboard.overview.view',
          'floor.kitchen_board.view',
        ]),
      ),
      '/dashboard/r/demo',
    );
  });

  it('owner star landing is waiter board (same rule as staff + logo)', () => {
    assert.equal(
      staffLandingPathFromCapabilities('demo', resolveCapabilitiesForOwner()),
      '/dashboard/r/demo/waiter',
    );
  });
});

describe('settings permission tree / cascade', () => {
  it('settings nav tab permissions are requires-children of settings entry (one tree)', () => {
    const children = new Set(settingsPermissionChildren());
    for (const item of SETTINGS_NAV_TABS) {
      assert.equal(
        children.has(item.permission),
        true,
        `${item.id} permission ${item.permission} must require ${SETTINGS_ENTRY_PERMISSION}`,
      );
    }
  });

  it('normalizeRolePermissions 补父 for settings child', () => {
    const keys = normalizeRolePermissions(['settings.profile.manage']);
    assert.equal(keys.includes(SETTINGS_ENTRY_PERMISSION), true);
    assert.equal(keys.includes('settings.profile.manage'), true);
  });

  it('toggle child on 补父; toggle entry off 剔子', () => {
    let set = applyPermissionToggle(new Set(), 'settings.profile.manage', true);
    assert.equal(set.has(SETTINGS_ENTRY_PERMISSION), true);
    assert.equal(set.has('settings.profile.manage'), true);

    set = applyPermissionToggle(set, 'floor.kitchen_screens.manage', true);
    assert.equal(set.has('floor.kitchen_screens.manage'), true);

    set = applyPermissionToggle(set, SETTINGS_ENTRY_PERMISSION, false);
    assert.equal(set.has(SETTINGS_ENTRY_PERMISSION), false);
    assert.equal(set.has('settings.profile.manage'), false);
    assert.equal(set.has('floor.kitchen_screens.manage'), false);
  });

  it('toggle entry on does not auto-enable children', () => {
    const set = applyPermissionToggle(new Set(), SETTINGS_ENTRY_PERMISSION, true);
    assert.equal(set.has(SETTINGS_ENTRY_PERMISSION), true);
    assert.equal(set.has('settings.profile.manage'), false);
  });

  it('firstAccessibleSettingsChildPage skips profile hub', () => {
    assert.equal(
      firstAccessibleSettingsChildPage(
        capabilitiesFromKeys([SETTINGS_ENTRY_PERMISSION, 'settings.staff.manage']),
      ),
      '/settings/staff',
    );
    assert.equal(
      firstAccessibleSettingsChildPage(capabilitiesFromKeys([SETTINGS_ENTRY_PERMISSION])),
      null,
    );
    assert.equal(
      can(capabilitiesFromKeys([SETTINGS_ENTRY_PERMISSION]), SETTINGS_ENTRY_PERMISSION),
      true,
    );
  });

  it('resolveSettingsHubDestination: profile / child / empty (kitchen bug)', () => {
    assert.equal(
      resolveSettingsHubDestination(
        capabilitiesFromKeys([SETTINGS_ENTRY_PERMISSION, 'settings.profile.manage']),
      ).kind,
      'profile',
    );
    assert.deepEqual(
      resolveSettingsHubDestination(
        capabilitiesFromKeys([
          SETTINGS_ENTRY_PERMISSION,
          'dashboard.menu.view',
          'floor.kitchen_screens.manage',
        ]),
      ),
      { kind: 'redirect', page: '/settings/kitchen-screens' },
    );
    assert.equal(
      resolveSettingsHubDestination(capabilitiesFromKeys([SETTINGS_ENTRY_PERMISSION])).kind,
      'empty',
    );
  });
});
