import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { MenuCategory, MenuItem } from '@/types';
import {
  customerMenuNavTopCategories,
  MENU_RECOMMENDED_ITEMS_MAX,
  parseRecommendedMenuItemIds,
  resolveCustomerMenuCatalogView,
  visibleRecommendedMenuItems,
} from './menu-recommended.ts';
import { filterRecommendedPickerItems } from './menu-admin.ts';
import {
  menuItemWithChannelDisplayPrice,
  narrowMenuItemsToTableBuffet,
  type MenuItemBuffetPriceMap,
} from '@/lib/instore-takeaway';
import { repriceCartLines } from '@/lib/customer-cart-lines';
import type { CartItem } from '@/types';

/** Views take table-priced rows (sole `menuItemWithChannelDisplayPrice`); no buffet here. */
function priced(rows: MenuItem[], channel: 'dine_in' | 'takeaway' = 'dine_in') {
  return rows.map((row) =>
    menuItemWithChannelDisplayPrice(row, { channel, buffetId: null, buffetPrices: {} }),
  );
}

const cat = (row: Partial<MenuCategory> & Pick<MenuCategory, 'id'>): MenuCategory => ({
  restaurant_id: 'r1',
  parent_id: null,
  name_pt: row.id,
  sort_order: 0,
  active: true,
  created_at: '',
  ...row,
});

const item = (
  row: Partial<MenuItem> & Pick<MenuItem, 'id' | 'category_id' | 'available'>,
): MenuItem => ({
  restaurant_id: 'r1',
  name_pt: row.id,
  price: 1,
  vat_rate: 23,
  category: 'Pratos',
  emoji: '🍽️',
  sort_order: 0,
  created_at: '',
  ...row,
});

const mains = cat({ id: 'c-mains', name_pt: 'Pratos', sort_order: 1 });
const drinks = cat({ id: 'c-drinks', name_pt: 'Bebidas', sort_order: 2 });
const fish = cat({ id: 'c-fish', parent_id: 'c-mains', name_pt: 'Peixe', sort_order: 1 });

const bacalhau = item({ id: 'i-bacalhau', category_id: 'c-fish', available: true, sort_order: 1 });
const frango = item({ id: 'i-frango', category_id: 'c-mains', available: true, sort_order: 2 });
const vinho = item({ id: 'i-vinho', category_id: 'c-drinks', available: true, sort_order: 1 });
const soldOut = item({ id: 'i-sold', category_id: 'c-mains', available: false, sort_order: 3 });

describe('visibleRecommendedMenuItems', () => {
  it('keeps curated order and drops unavailable / missing ids', () => {
    assert.deepEqual(
      visibleRecommendedMenuItems(
        [frango, bacalhau, soldOut, vinho],
        ['i-sold', 'i-vinho', 'missing', 'i-bacalhau'],
      ).map((row) => row.id),
      ['i-vinho', 'i-bacalhau'],
    );
  });
});

describe('resolveCustomerMenuCatalogView', () => {
  it('defaults to first real category when nothing is recommended', () => {
    const view = resolveCustomerMenuCatalogView({
      menuCategories: [mains, drinks, fish],
      menuItems: priced([bacalhau, frango, vinho]),
      recommendedItemIds: [],
      menuAvailability: null,
      tableBuffet: null,
      activeTopId: '',
      activeSubpath: '',
    });
    assert.equal(view.currentTopId, 'c-mains');
    assert.equal(view.recommendedItems.length, 0);
    assert.deepEqual(view.currentItems.map((row) => row.id).sort(), ['i-bacalhau', 'i-frango']);
  });

  it('defaults to first real category even when curated dishes are available', () => {
    const view = resolveCustomerMenuCatalogView({
      menuCategories: [mains, drinks],
      menuItems: priced([frango, vinho, soldOut]),
      recommendedItemIds: ['i-sold', 'i-vinho'],
      menuAvailability: null,
      tableBuffet: null,
      activeTopId: 'Pratos',
      activeSubpath: '',
    });
    assert.equal(view.currentTopId, 'c-mains');
    assert.deepEqual(view.recommendedItems.map((row) => row.id), ['i-vinho']);
    assert.ok(view.currentItems.some((row) => row.id === 'i-frango'));
    assert.ok(!view.currentItems.some((row) => row.id === 'i-vinho'));
  });

  it('ignores a stale recommended sentinel as the active top', () => {
    const view = resolveCustomerMenuCatalogView({
      menuCategories: [mains],
      menuItems: priced([soldOut, frango]),
      recommendedItemIds: ['i-sold'],
      menuAvailability: null,
      tableBuffet: null,
      activeTopId: 'recommended',
      activeSubpath: '',
    });
    assert.equal(view.currentTopId, 'c-mains');
    assert.equal(view.recommendedItems.length, 0);
  });

  it('keeps subcategory filtering on a real top category', () => {
    const view = resolveCustomerMenuCatalogView({
      menuCategories: [mains, fish, drinks],
      menuItems: priced([bacalhau, frango, vinho]),
      recommendedItemIds: ['i-vinho'],
      menuAvailability: null,
      tableBuffet: null,
      activeTopId: 'c-mains',
      activeSubpath: 'c-fish',
    });
    assert.equal(view.currentTopId, 'c-mains');
    assert.equal(view.currentSubpath, 'c-fish');
    assert.deepEqual(view.currentItems.map((row) => row.id), ['i-bacalhau']);
  });

  it('availability schedule: hides blocked dishes, recommended and categories emptied by schedule', () => {
    const lunchSet = item({
      id: 'i-lunch',
      category_id: 'c-fish',
      available: true,
      blocked_availability: [{ calendar_kind: 'weekday', time_slot_id: 'dinner' }],
    });
    const dinnerOnly = cat({ id: 'c-dinner', name_pt: 'Jantar', sort_order: 3 });
    const dinnerDish = item({
      id: 'i-dinner',
      category_id: 'c-dinner',
      available: true,
      blocked_availability: [{ calendar_kind: 'weekday', time_slot_id: 'lunch' }],
    });
    const empty = cat({ id: 'c-empty', name_pt: 'Vazio', sort_order: 4 });
    const args = {
      menuCategories: [mains, fish, drinks, dinnerOnly, empty],
      menuItems: priced([lunchSet, frango, vinho, dinnerDish]),
      recommendedItemIds: ['i-dinner', 'i-lunch', 'i-vinho'],
      activeTopId: 'c-mains',
      activeSubpath: '',
      tableBuffet: null,
    };

    const atLunch = resolveCustomerMenuCatalogView({
      ...args,
      menuAvailability: { slotId: 'lunch', calendarKind: 'weekday' },
    });
    assert.deepEqual(atLunch.realTopCategories.map((c) => c.id), ['c-mains', 'c-drinks']);
    assert.deepEqual(atLunch.subCategories.map((c) => c.id), ['c-fish']);
    assert.deepEqual(atLunch.recommendedItems.map((r) => r.id), ['i-lunch', 'i-vinho']);
    assert.deepEqual(atLunch.currentItems.map((r) => r.id).sort(), ['i-frango', 'i-lunch']);

    const atDinner = resolveCustomerMenuCatalogView({
      ...args,
      menuAvailability: { slotId: 'dinner', calendarKind: 'weekday' },
    });
    assert.deepEqual(
      atDinner.realTopCategories.map((c) => c.id),
      ['c-mains', 'c-drinks', 'c-dinner'],
    );
    assert.deepEqual(atDinner.subCategories.map((c) => c.id), []);
    assert.deepEqual(atDinner.recommendedItems.map((r) => r.id), ['i-dinner', 'i-vinho']);
    assert.deepEqual(atDinner.currentItems.map((r) => r.id), ['i-frango']);

    // Weekend lunch: dinnerDish is only blocked on weekday lunch → served on weekend lunch!
    const atWeekendLunch = resolveCustomerMenuCatalogView({
      ...args,
      menuAvailability: { slotId: 'lunch', calendarKind: 'weekend' },
    });
    assert.deepEqual(
      atWeekendLunch.realTopCategories.map((c) => c.id),
      ['c-mains', 'c-drinks', 'c-dinner'],
    );
  });

  it('takeaway: sellable+takeaway_only; dine-in hides packaging+takeaway_only', () => {
    const dineOnlyCat = cat({ id: 'c-dine-only', name_pt: 'Só sala', sort_order: 3 });
    const takeawayOnlyCat = cat({ id: 'c-tw-only', name_pt: 'Só takeaway', sort_order: 5 });
    const empty = cat({ id: 'c-empty', name_pt: 'Vazio', sort_order: 4 });
    const dineDish = item({
      id: 'i-dine',
      category_id: 'c-dine-only',
      available: true,
      takeaway_role: 'none',
    });
    const sellDish = item({
      id: 'i-sell',
      category_id: 'c-drinks',
      available: true,
      takeaway_role: 'sellable',
      takeaway_price: 2.5,
    });
    const takeawayOnlyDish = item({
      id: 'i-tw-only',
      category_id: 'c-tw-only',
      available: true,
      takeaway_role: 'takeaway_only',
      takeaway_price: 3.5,
      price: 4,
    });
    const packDish = item({
      id: 'i-pack',
      category_id: 'c-mains',
      available: true,
      takeaway_role: 'packaging',
    });
    const cats = [mains, drinks, dineOnlyCat, empty, takeawayOnlyCat];
    const items = [dineDish, sellDish, takeawayOnlyDish, packDish, frango];

    const takeaway = resolveCustomerMenuCatalogView({
      menuCategories: cats,
      menuItems: priced(items, 'takeaway'),
      recommendedItemIds: ['i-sell', 'i-dine', 'i-tw-only'],
      menuAvailability: null,
      tableBuffet: null,
      activeTopId: 'c-dine-only',
      activeSubpath: '',
      orderingChannel: 'takeaway',
    });
    assert.deepEqual(takeaway.realTopCategories.map((c) => c.id), ['c-drinks', 'c-tw-only']);
    assert.equal(takeaway.currentTopId, 'c-drinks');
    assert.deepEqual(takeaway.currentItems.map((r) => r.id), ['i-sell']);
    assert.equal(takeaway.currentItems[0]?.price, 2.5);
    assert.deepEqual(takeaway.recommendedItems.map((r) => r.id), ['i-sell', 'i-tw-only']);
    assert.equal(takeaway.recommendedItems[0]?.price, 2.5);
    assert.equal(takeaway.recommendedItems[1]?.price, 3.5);

    const dineIn = resolveCustomerMenuCatalogView({
      menuCategories: cats,
      menuItems: priced(items, 'dine_in'),
      recommendedItemIds: ['i-tw-only'],
      menuAvailability: null,
      tableBuffet: null,
      activeTopId: '',
      activeSubpath: '',
      orderingChannel: 'dine_in',
    });
    assert.deepEqual(dineIn.realTopCategories.map((c) => c.id), ['c-mains', 'c-drinks', 'c-dine-only']);
    assert.ok(!dineIn.realTopCategories.some((c) => c.id === 'c-empty'));
    assert.ok(!dineIn.realTopCategories.some((c) => c.id === 'c-tw-only'));
    assert.ok(!dineIn.currentItems.some((r) => r.id === 'i-pack' || r.id === 'i-tw-only'));
    assert.deepEqual(dineIn.recommendedItems.map((r) => r.id), []);
  });
});

describe('customerMenuNavTopCategories', () => {
  it('lists only real top categories even when recommended dishes exist', () => {
    const withRec = resolveCustomerMenuCatalogView({
      menuCategories: [mains, drinks],
      menuItems: priced([vinho]),
      recommendedItemIds: ['i-vinho'],
      menuAvailability: null,
      tableBuffet: null,
      activeTopId: '',
      activeSubpath: '',
    });
    assert.deepEqual(
      customerMenuNavTopCategories(withRec, (c) => c.name_pt).map((c) => c.id),
      ['c-drinks'],
    );
    assert.deepEqual(withRec.recommendedItems.map((row) => row.id), ['i-vinho']);

    const without = resolveCustomerMenuCatalogView({
      menuCategories: [mains],
      menuItems: priced([frango]),
      recommendedItemIds: [],
      menuAvailability: null,
      tableBuffet: null,
      activeTopId: '',
      activeSubpath: '',
    });
    assert.deepEqual(
      customerMenuNavTopCategories(without, (c) => c.name_pt).map((c) => c.id),
      ['c-mains'],
    );
  });

  it('sums cart qty per top category including sub-category dishes', () => {
    const view = resolveCustomerMenuCatalogView({
      menuCategories: [mains, drinks, fish],
      menuItems: priced([bacalhau, frango, vinho]),
      recommendedItemIds: [],
      menuAvailability: null,
      tableBuffet: null,
      activeTopId: '',
      activeSubpath: '',
    });
    const rows = customerMenuNavTopCategories(view, (c) => c.name_pt, [
      { menuItemId: 'i-bacalhau', qty: 2 },
      { menuItemId: 'i-frango', qty: 1 },
      { menuItemId: 'i-unknown', qty: 5 },
      { menuItemId: 'i-vinho', qty: 0 },
    ]);
    assert.deepEqual(
      rows.map((r) => [r.id, r.cartQty]),
      [
        ['c-mains', 3],
        ['c-drinks', 0],
      ],
    );
  });

  it('caps the dashboard list at 12', () => {
    assert.equal(MENU_RECOMMENDED_ITEMS_MAX, 12);
  });
});

const ID_A = '11111111-1111-4111-8111-111111111111';
const ID_B = '22222222-2222-4222-8222-222222222222';

describe('parseRecommendedMenuItemIds', () => {
  it('keeps first-seen order and drops duplicates', () => {
    assert.deepEqual(parseRecommendedMenuItemIds([ID_A, ID_B, ID_A]), [ID_A, ID_B]);
  });

  it('rejects a missing array, empty list, or non-uuid', () => {
    assert.equal(parseRecommendedMenuItemIds(undefined), null);
    assert.equal(parseRecommendedMenuItemIds([]), null);
    assert.equal(parseRecommendedMenuItemIds([ID_A, 'not-a-uuid']), null);
    assert.equal(parseRecommendedMenuItemIds(ID_A), null);
  });
});

describe('filterRecommendedPickerItems', () => {
  it('limits to a top category including descendants', () => {
    const rows = filterRecommendedPickerItems(
      [bacalhau, frango, vinho],
      [mains, drinks, fish],
      'c-mains',
      '',
    );
    assert.deepEqual(rows.map((row) => row.id).sort(), ['i-bacalhau', 'i-frango']);
  });

  it('searches within the selected category', () => {
    const rows = filterRecommendedPickerItems(
      [bacalhau, frango, vinho],
      [mains, drinks, fish],
      'c-mains',
      'vinho',
    );
    assert.deepEqual(rows.map((row) => row.id), []);
    const hit = filterRecommendedPickerItems(
      [bacalhau, frango, vinho],
      [mains, drinks, fish],
      null,
      'vinho',
    );
    assert.deepEqual(hit.map((row) => row.id), ['i-vinho']);
  });
});

describe('narrowMenuItemsToTableBuffet', () => {
  const dineIn = (buffetPrices: MenuItemBuffetPriceMap, buffetId: string | null = 'b1') => ({
    channel: 'dine_in' as const,
    buffetId,
    buffetPrices,
  });
  const all = [bacalhau, frango, vinho, soldOut];
  const ids = (rows: readonly MenuItem[]) => rows.map((r) => r.id);

  it('no dish configured for the buffet → every dish stays', () => {
    assert.deepEqual(ids(narrowMenuItemsToTableBuffet(all, dineIn({}))), ids(all));
    assert.deepEqual(
      ids(narrowMenuItemsToTableBuffet(all, dineIn({ 'i-frango': { b2: 3 } }))),
      ids(all),
    );
  });

  it('configured dishes only (0 € counts; unavailable configured dish stays as sold out)', () => {
    assert.deepEqual(
      ids(
        narrowMenuItemsToTableBuffet(
          all,
          dineIn({ 'i-bacalhau': { b1: 0 }, 'i-frango': { b1: 5 }, 'i-sold': { b1: 2 } }),
        ),
      ),
      ['i-bacalhau', 'i-frango', 'i-sold'],
    );
  });

  it('only unavailable dishes configured → every dish stays', () => {
    assert.deepEqual(
      ids(narrowMenuItemsToTableBuffet(all, dineIn({ 'i-sold': { b1: 0 } }))),
      ids(all),
    );
  });

  it('takeaway / no buffet → unchanged', () => {
    const prices = { 'i-frango': { b1: 5 } };
    assert.deepEqual(
      ids(narrowMenuItemsToTableBuffet(all, { channel: 'takeaway', buffetId: 'b1', buffetPrices: prices })),
      ids(all),
    );
    assert.deepEqual(ids(narrowMenuItemsToTableBuffet(all, dineIn(prices, null))), ids(all));
  });
});

describe('resolveCustomerMenuCatalogView buffet narrowing', () => {
  const buffetPrices: MenuItemBuffetPriceMap = { 'i-bacalhau': { b1: 0 }, 'i-frango': { b1: 5 } };
  const base = {
    menuCategories: [mains, drinks, fish],
    menuItems: priced([bacalhau, frango, vinho, soldOut]),
    recommendedItemIds: ['i-vinho', 'i-frango'],
    menuAvailability: null,
    activeTopId: 'c-drinks',
    activeSubpath: '',
  };

  it('guest: list / nav / recommended / search follow the configured dishes', () => {
    const view = resolveCustomerMenuCatalogView({
      ...base,
      tableBuffet: { buffetId: 'b1', buffetPrices, staffAssisted: false },
    });
    assert.deepEqual(view.realTopCategories.map((c) => c.id), ['c-mains']);
    assert.equal(view.currentTopId, 'c-mains');
    assert.deepEqual(view.subCategories.map((c) => c.id), ['c-fish']);
    assert.deepEqual(view.recommendedItems.map((r) => r.id), ['i-frango']);
    assert.deepEqual(view.servedItems.map((r) => r.id).sort(), ['i-bacalhau', 'i-frango']);
    assert.deepEqual([...view.buffetHiddenItemIds].sort(), ['i-sold', 'i-vinho']);
  });

  it('staff-assisted / no table buffet → never narrowed', () => {
    for (const tableBuffet of [
      { buffetId: 'b1', buffetPrices, staffAssisted: true },
      null,
    ]) {
      const view = resolveCustomerMenuCatalogView({ ...base, tableBuffet });
      assert.equal(view.servedItems.length, 4);
      assert.equal(view.buffetHiddenItemIds.size, 0);
      assert.deepEqual(view.realTopCategories.map((c) => c.id), ['c-mains', 'c-drinks']);
    }
  });

  it('configured dishes blocked in the table slot → every served dish stays', () => {
    const lunchBacalhau = {
      ...bacalhau,
      blocked_availability: [{ calendar_kind: 'weekday' as const, time_slot_id: 'dinner' }],
    };
    const lunchFrango = {
      ...frango,
      blocked_availability: [{ calendar_kind: 'weekday' as const, time_slot_id: 'dinner' }],
    };
    const view = resolveCustomerMenuCatalogView({
      ...base,
      menuItems: priced([lunchBacalhau, lunchFrango, vinho]),
      menuAvailability: { slotId: 'dinner', calendarKind: 'weekday' },
      tableBuffet: { buffetId: 'b1', buffetPrices, staffAssisted: false },
    });
    assert.deepEqual(view.servedItems.map((r) => r.id), ['i-vinho']);
    assert.equal(view.buffetHiddenItemIds.size, 0);
  });

  it('dietary prefs filter after narrowing and never flip it', () => {
    const vegVinho = { ...vinho, is_vegetarian: true };
    const view = resolveCustomerMenuCatalogView({
      ...base,
      menuItems: priced([bacalhau, frango, vegVinho]),
      tableBuffet: { buffetId: 'b1', buffetPrices, staffAssisted: false },
      dietaryPrefs: { vegetarianOnly: true, excludeAllergenCodes: [] },
    });
    assert.deepEqual(view.servedItems, []);
    assert.deepEqual([...view.buffetHiddenItemIds], ['i-vinho']);
  });
});

describe('repriceCartLines', () => {
  const line = (menuItemId: string, price: number): CartItem => ({
    lineId: `l-${menuItemId}`,
    menuItemId,
    name_pt: menuItemId,
    price,
    emoji: '',
    qty: 1,
  });
  const rows = priced([frango, vinho]);

  it('drops narrowing-hidden dishes and keeps the rest', () => {
    const cart = [line('i-frango', 1), line('i-vinho', 1)];
    assert.deepEqual(
      repriceCartLines(cart, rows, new Set(['i-vinho'])).map((l) => l.menuItemId),
      ['i-frango'],
    );
  });

  it('returns the same array when nothing changes; reprices from the catalog', () => {
    const cart = [line('i-frango', 1), line('i-gone', 9)];
    assert.equal(repriceCartLines(cart, rows, new Set()), cart);
    const repriced = repriceCartLines([line('i-frango', 4)], rows, new Set());
    assert.equal(repriced[0].price, 1);
  });
});
