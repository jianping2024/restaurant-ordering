/**
 * Single catalog of staff permission keys.
 * Nav, routes, buttons, and API gates all reference these — never role enums.
 */

import type { PremiumKey } from '@mesa/shared';

export const PERMISSION_GROUPS = [
  'dashboard_nav',
  'settings',
  'checkout',
  'tables',
  'orders',
  'floor',
  'print',
] as const;

export type PermissionGroup = (typeof PERMISSION_GROUPS)[number];

export type PermissionDef = {
  /** Catalog bucket only — role editor IA is ROLE_PERMISSION_PAGE_TREE, not these groups. */
  group: PermissionGroup;
  /**
   * Stable id for action-row copy in rolePermissionsMessages.perm.* when the page tree
   * uses source:'action'. Page/settings nodes resolve labels from nav/settingsHub instead.
   */
  labelKey: string;
  dangerous?: boolean;
  requires?: readonly string[];
  /**
   * When set: role-editor checkbox is hidden unless this Pro feature is effective.
   * Stored grants are kept; save merges them back if the parent `requires` are still on.
   */
  premiumKey?: PremiumKey;
};

/**
 * Permission keys. Add here first, then wire NAV/ROUTE/API/templates.
 */
export const PERMISSIONS = {
  // Dashboard nav (page entry)
  'dashboard.overview.view': { group: 'dashboard_nav', labelKey: 'dashboardOverview' },
  'dashboard.value_analytics.view': { group: 'dashboard_nav', labelKey: 'dashboardValueAnalytics' },
  'dashboard.abnormal_ops.view': { group: 'dashboard_nav', labelKey: 'dashboardAbnormalOps' },
  'dashboard.operation_logs.view': { group: 'dashboard_nav', labelKey: 'dashboardOperationLogs' },
  'dashboard.settings.view': { group: 'dashboard_nav', labelKey: 'dashboardSettings' },
  'dashboard.checkout.view': { group: 'dashboard_nav', labelKey: 'dashboardCheckout' },
  'dashboard.orders.view': { group: 'dashboard_nav', labelKey: 'dashboardOrders' },
  'dashboard.tables.view': { group: 'dashboard_nav', labelKey: 'dashboardTables' },
  'dashboard.menu.view': { group: 'dashboard_nav', labelKey: 'dashboardMenu' },
  /** 出品档口 Tab + print_stations CRUD; category/item binding stays on dashboard.menu.view. */
  'dashboard.menu.print_stations.manage': {
    group: 'dashboard_nav',
    labelKey: 'dashboardMenuPrintStations',
    requires: ['dashboard.menu.view'],
  },
  /** Generate / change dish motion videos in the dish form (also needs Pro `menu_dish_video`). */
  'dashboard.menu.video.manage': {
    group: 'dashboard_nav',
    labelKey: 'menuDishVideoManage',
    requires: ['dashboard.menu.view'],
    premiumKey: 'menu_dish_video',
  },
  'dashboard.waiter_board.view': { group: 'dashboard_nav', labelKey: 'dashboardWaiterBoard' },
  /** Dining KPI A/C wings only. Table-card headcount stays on the board itself. */
  'dashboard.waiter_board.dining_headcount.view': {
    group: 'dashboard_nav',
    labelKey: 'diningHeadcount',
    requires: ['dashboard.waiter_board.view'],
  },
  /**
   * Floor € visibility: table-detail ordered-items chrome (饮食/合计 sticky + line
   * unit € + chargeable hints) and board-card amountText. Not buffet open prices
   * or checkout.
   */
  'dashboard.waiter_board.table_detail_amounts.view': {
    group: 'dashboard_nav',
    labelKey: 'tableDetailAmounts',
    requires: ['dashboard.waiter_board.view'],
  },
  'dashboard.guest_notice.view': { group: 'dashboard_nav', labelKey: 'dashboardGuestNotice' },
  /** 「预订」page + banner + nav badge + manage status/online toggle (Pro `online_reservation`). */
  'dashboard.reservations.view': {
    group: 'dashboard_nav',
    labelKey: 'dashboardReservations',
    premiumKey: 'online_reservation',
  },
  /** 「线上外卖」page + banner + nav badge (Pro `online_takeaway`). */
  'dashboard.online_takeaway.view': {
    group: 'dashboard_nav',
    labelKey: 'dashboardOnlineTakeaway',
    premiumKey: 'online_takeaway',
  },
  /** Accept, decline, mark ready/complete, reprint online takeaway orders. */
  'dashboard.online_takeaway.manage': {
    group: 'dashboard_nav',
    labelKey: 'onlineTakeawayManage',
    requires: ['dashboard.online_takeaway.view'],
    premiumKey: 'online_takeaway',
  },
  /** Pause or resume the public online takeaway link. */
  'dashboard.online_takeaway.online.manage': {
    group: 'dashboard_nav',
    labelKey: 'onlineTakeawayToggle',
    requires: ['dashboard.online_takeaway.view'],
    premiumKey: 'online_takeaway',
  },
  /** 「客户管理」list + 客户 360 (only when the Ops `customer_program_enabled` switch is on). */
  'customers.view': { group: 'dashboard_nav', labelKey: 'customersView' },
  /** Edit tags / note, anonymize, and clear guest info on reservations and takeaway (every store). */
  'customers.manage': {
    group: 'dashboard_nav',
    labelKey: 'customersManage',
    dangerous: true,
    requires: ['customers.view'],
  },
  /** Rebind a member's e-mail (the key to the card): preset owner only, so staff cannot take over a card. */
  'customers.email_change': {
    group: 'dashboard_nav',
    labelKey: 'customersEmailChange',
    dangerous: true,
    requires: ['customers.view'],
  },
  /** Issue coupons by hand and run theme campaigns, within the per-coupon limits. */
  'coupons.issue': {
    group: 'dashboard_nav',
    labelKey: 'couponsIssue',
    dangerous: true,
    requires: ['customers.view'],
  },
  /** Change the coupon limits; who holds it is not bound by them. */
  'coupons.settings': {
    group: 'dashboard_nav',
    labelKey: 'couponsSettings',
    dangerous: true,
    requires: ['customers.view'],
  },
  'coupons.void': {
    group: 'dashboard_nav',
    labelKey: 'couponsVoid',
    dangerous: true,
    requires: ['customers.view'],
  },
  /** Correct a wrong member scan on a same-day dine-in payment without coupons. */
  'loyalty.correct': {
    group: 'dashboard_nav',
    labelKey: 'loyaltyCorrect',
    dangerous: true,
    requires: ['customers.view'],
  },

  // Settings (formerly owner-only; grantable to any role per product)
  'settings.profile.manage': {
    group: 'settings',
    labelKey: 'settingsProfile',
    requires: ['dashboard.settings.view'],
  },
  'settings.staff.manage': {
    group: 'settings',
    labelKey: 'settingsStaff',
    dangerous: true,
    requires: ['dashboard.settings.view'],
  },
  'settings.roles.manage': {
    group: 'settings',
    labelKey: 'settingsRoles',
    dangerous: true,
    requires: ['dashboard.settings.view'],
  },
  'settings.features.manage': {
    group: 'settings',
    labelKey: 'settingsFeatures',
    requires: ['dashboard.settings.view'],
  },
  'settings.buffet.manage': {
    group: 'settings',
    labelKey: 'settingsBuffet',
    requires: ['dashboard.settings.view'],
  },
  'settings.print_assistant.manage': {
    group: 'settings',
    labelKey: 'settingsPrintAssistant',
    requires: ['dashboard.settings.view'],
  },
  /** Reservation link + slot rules (settings «订座»). */
  'settings.reservations.manage': {
    group: 'settings',
    labelKey: 'settingsReservations',
    requires: ['dashboard.settings.view'],
    premiumKey: 'online_reservation',
  },
  /** Online takeaway link + pickup/delivery rules (settings «线上外卖»). */
  'settings.online_takeaway.manage': {
    group: 'settings',
    labelKey: 'settingsOnlineTakeaway',
    requires: ['dashboard.settings.view'],
    premiumKey: 'online_takeaway',
  },

  // Checkout actions
  /** Confirm payment + pre-collect discount (one gate; no separate discount key). */
  'checkout.confirm_payment': { group: 'checkout', labelKey: 'checkoutConfirmPayment', dangerous: true },
  /** Sole staff gate for assisted checkout request (ensure-entry + checkout/request). */
  'checkout.assist_bill': { group: 'checkout', labelKey: 'checkoutAssistBill' },
  'checkout.print_pre_bill': { group: 'checkout', labelKey: 'checkoutPrintPreBill' },
  'checkout.open_pending_tables': { group: 'checkout', labelKey: 'checkoutOpenPendingTables' },
  /** 结账详情「同步账单」— sole gate (feature flag still required to enqueue). */
  'checkout.sync_bill': { group: 'checkout', labelKey: 'checkoutSyncBill' },

  // Tables / sessions (楼面 · 桌台详情 actions)
  'tables.manage': { group: 'tables', labelKey: 'tablesManage', dangerous: true },
  /** Sole gate for 开台与改人数 on table detail (POST …/waiter/buffet). */
  'tables.open_session': { group: 'tables', labelKey: 'tablesOpenSession' },
  'tables.checkout_close': { group: 'tables', labelKey: 'tablesCallCheckout', dangerous: true },
  'tables.force_close': { group: 'tables', labelKey: 'tablesForceClose', dangerous: true },
  'tables.transfer': { group: 'tables', labelKey: 'tablesTransfer', dangerous: true },
  'tables.merge': { group: 'tables', labelKey: 'tablesMerge', dangerous: true },

  // Orders
  'orders.append': { group: 'orders', labelKey: 'ordersAppend' },
  'orders.menu_decrement': { group: 'orders', labelKey: 'ordersMenuDecrement', dangerous: true },
  'orders.kitchen_update': { group: 'orders', labelKey: 'ordersKitchenUpdate' },
  'orders.serve_to_table': { group: 'orders', labelKey: 'ordersServeToTable' },

  // Floor boards
  'floor.kitchen_board.view': { group: 'floor', labelKey: 'floorKitchenBoard' },
  /** Lives under 餐厅设置 hub; group settings so role UI nests it once under settings entry. */
  'floor.kitchen_screens.manage': {
    group: 'settings',
    labelKey: 'floorKitchenScreensManage',
    requires: ['dashboard.settings.view'],
  },

  // Dish history (当日菜品)
  'dashboard.dish_history.view': { group: 'dashboard_nav', labelKey: 'dashboardDishHistory' },

  // Print agent dashboard (device/pair/settings UI = settings.print_assistant.manage)
  'print_agent.receipt_printers.read': { group: 'print', labelKey: 'printAgentReceiptPrinters' },
} as const satisfies Record<string, PermissionDef>;

export type PermissionKey = keyof typeof PERMISSIONS;

export const ALL_PERMISSION_KEYS = Object.keys(PERMISSIONS) as PermissionKey[];

export function isPermissionKey(value: string): value is PermissionKey {
  return Object.prototype.hasOwnProperty.call(PERMISSIONS, value);
}

/** Nav item → permission that gates visibility and middleware. */
export const NAV_PERMISSION: Record<string, PermissionKey> = {
  overview: 'dashboard.overview.view',
  valueAnalytics: 'dashboard.value_analytics.view',
  abnormalOps: 'dashboard.abnormal_ops.view',
  operationLogs: 'dashboard.operation_logs.view',
  settings: 'dashboard.settings.view',
  checkout: 'dashboard.checkout.view',
  orders: 'dashboard.orders.view',
  dishHistory: 'dashboard.dish_history.view',
  tables: 'dashboard.tables.view',
  menu: 'dashboard.menu.view',
  waiterBoard: 'dashboard.waiter_board.view',
  guestNotice: 'dashboard.guest_notice.view',
  reservations: 'dashboard.reservations.view',
  onlineTakeaway: 'dashboard.online_takeaway.view',
  customers: 'customers.view',
};

/** Store-relative dashboard page prefix → required permission (longest match wins; `''` = every other page). */
export const DASHBOARD_ROUTE_PERMISSIONS: { prefix: string; permission: PermissionKey }[] = [
  { prefix: '/settings', permission: 'dashboard.settings.view' },
  { prefix: '/checkout', permission: 'dashboard.checkout.view' },
  { prefix: '/orders', permission: 'dashboard.orders.view' },
  { prefix: '/dish-history', permission: 'dashboard.dish_history.view' },
  { prefix: '/tables', permission: 'dashboard.tables.view' },
  { prefix: '/menu', permission: 'dashboard.menu.view' },
  { prefix: '/waiter', permission: 'dashboard.waiter_board.view' },
  { prefix: '/value-analytics', permission: 'dashboard.value_analytics.view' },
  { prefix: '/abnormal-operations', permission: 'dashboard.abnormal_ops.view' },
  { prefix: '/operation-logs', permission: 'dashboard.operation_logs.view' },
  { prefix: '/guest-notice', permission: 'dashboard.guest_notice.view' },
  { prefix: '/reservations', permission: 'dashboard.reservations.view' },
  { prefix: '/online-takeaway', permission: 'dashboard.online_takeaway.view' },
  { prefix: '/customers', permission: 'customers.view' },
  { prefix: '', permission: 'dashboard.overview.view' },
];

export function dashboardRoutePermission(page: string): PermissionKey | null {
  const bare = page.split('?')[0] ?? '';
  const sorted = [...DASHBOARD_ROUTE_PERMISSIONS].sort((a, b) => b.prefix.length - a.prefix.length);
  for (const row of sorted) {
    if (row.prefix === '' || bare === row.prefix || bare.startsWith(`${row.prefix}/`)) {
      return row.permission;
    }
  }
  return null;
}
