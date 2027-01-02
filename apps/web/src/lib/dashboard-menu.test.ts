import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  mapMenuCategoryApiError,
  mapMenuItemApiError,
  mapRecommendedMenuApiError,
} from './dashboard-menu-client';
import {
  deleteMenuCategory,
  parseCategoryBody,
  parseCategoryParentId,
} from './dashboard-menu/categories';
import { parsePrintStationBody } from './dashboard-menu/print-stations';
import {
  deleteMenuItem,
  parseMenuItemBody,
} from './dashboard-menu-server';
import { MESSAGES } from './i18n/messages';
import type { AuthorizedRestaurantId } from './permissions/authorized-restaurant-id';

const categoryLabels = {
  errCategoryCodeRequired: 'code required',
  errCategoryCodeDuplicate: 'code duplicate',
  ptNameRequired: 'pt required',
  depthExceeded: 'max {max} depth {depth}',
  errMigrateTargetInSubtree: 'migrate invalid',
  categoryReorderStale: 'categories stale',
  errDeleteCategoryItemsInUse: 'category dishes in use',
  saveFail: 'save fail',
};

const itemLabels = {
  errItemCodeRequired: 'item code required',
  errItemCodeDuplicate: 'item code duplicate',
  ptNameRequired: 'pt required',
  validPrice: 'invalid price',
  vatRateRequired: 'vat required',
  categoryRequired: 'category required',
  imageTypeInvalid: 'bad image',
  dishReorderScopeMismatch: 'scope mismatch',
  saveFail: 'save fail',
  errDeleteItemInUse: 'item in use',
  errDeleteFail: 'delete fail',
  buffetPriceInvalid: 'buffet price invalid',
};

describe('parseCategoryBody', () => {
  it('accepts valid category fields', () => {
    const parsed = parseCategoryBody({
      name_pt: 'Bebidas',
      name_en: 'Drinks',
      item_code: 'A01',
      print_station_id: 'station-1',
    });
    assert.ok(!('error' in parsed));
    if ('error' in parsed) return;
    assert.equal(parsed.name_pt, 'Bebidas');
    assert.equal(parsed.name_en, 'Drinks');
    assert.equal(parsed.name_zh, null);
    assert.equal(parsed.item_code, 'A01');
    assert.equal(parsed.print_station_id, 'station-1');
  });

  it('rejects missing required fields', () => {
    const parsed = parseCategoryBody({ name_pt: 'Only PT' });
    assert.equal('error' in parsed, true);
    if (!('error' in parsed)) return;
    assert.equal(parsed.error, 'invalid_category_body');
  });
});

describe('parseCategoryParentId', () => {
  it('treats absent parent as top-level', () => {
    assert.equal(parseCategoryParentId({}), null);
    assert.equal(parseCategoryParentId({ parent_id: null }), null);
  });

  it('accepts string parent id', () => {
    assert.equal(parseCategoryParentId({ parent_id: 'parent-uuid' }), 'parent-uuid');
  });

  it('rejects invalid parent id', () => {
    const parsed = parseCategoryParentId({ parent_id: 42 });
    assert.ok(parsed && typeof parsed === 'object' && 'error' in parsed);
    if (!parsed || typeof parsed !== 'object' || !('error' in parsed)) return;
    assert.equal(parsed.error, 'invalid_parent_id');
  });
});

describe('parsePrintStationBody', () => {
  it('accepts valid station fields', () => {
    const parsed = parsePrintStationBody({
      name_pt: 'Cozinha',
      name_en: 'Kitchen',
      name_zh: '后厨',
    });
    assert.ok(!('error' in parsed));
    if ('error' in parsed) return;
    assert.equal(parsed.name_pt, 'Cozinha');
    assert.equal(parsed.name_en, 'Kitchen');
    assert.equal(parsed.name_zh, '后厨');
  });

  it('rejects missing name_pt', () => {
    const parsed = parsePrintStationBody({
      name_en: 'Kitchen',
    });
    assert.equal('error' in parsed, true);
    if (!('error' in parsed)) return;
    assert.equal(parsed.error, 'invalid_station_body');
  });
});

describe('parseMenuItemBody', () => {
  it('accepts valid item fields', () => {
    const parsed = parseMenuItemBody({
      name_pt: 'Bacalhau',
      category_id: 'cat-1',
      item_code: 'D01',
      price: 12.5,
      vat_rate: '6',
      emoji: '🐟',
      note_preset_group_ids: ['no_onion'],
      allergen_codes: ['fish', 'egg'],
      flavor_codes: ['spice_mild', 'aroma_garlic'],
      available: true,
      is_vegetarian: true,
      description_zh: '新鲜鳕鱼',
      buffet_prices: [{ buffet_id: 'b0000001-0000-4000-8000-000000000001', price: 0 }],
    });
    assert.ok(!('error' in parsed));
    if ('error' in parsed) return;
    assert.equal(parsed.price, 12.5);
    assert.equal(parsed.vat_rate, 6);
    assert.deepEqual(parsed.note_preset_group_ids, ['no_onion']);
    assert.deepEqual(parsed.allergen_codes, ['fish', 'egg']);
    assert.deepEqual(parsed.flavor_codes, ['spice_mild', 'aroma_garlic']);
    assert.equal(parsed.is_vegetarian, true);
    assert.equal(parsed.description_zh, '新鲜鳕鱼');
    assert.deepEqual(parsed.buffet_prices, [
      {
        buffet_id: 'b0000001-0000-4000-8000-000000000001',
        price: 0,
        blocked_availability: null,
      },
    ]);
    assert.equal(parsed.per_person_qty_limit, null);
    assert.equal(parsed.over_limit_unit_price, null);
  });

  it('accepts paired sushi limit fields', () => {
    const parsed = parseMenuItemBody({
      name_pt: 'Nigiri',
      category_id: 'cat-1',
      item_code: 'S01',
      price: 0,
      vat_rate: '6',
      emoji: '🍣',
      note_preset_group_ids: [],
      allergen_codes: [],
      flavor_codes: [],
      available: true,
      per_person_qty_limit: 2,
      over_limit_unit_price: 3.5,
      buffet_prices: [],
    });
    assert.ok(!('error' in parsed));
    if ('error' in parsed) return;
    assert.equal(parsed.per_person_qty_limit, 2);
    assert.equal(parsed.over_limit_unit_price, 3.5);
  });

  it('requires buffet_prices and rejects negative buffet price', () => {
    const base = {
      name_pt: 'Nigiri',
      category_id: 'cat-1',
      item_code: 'S01',
      price: 2,
      vat_rate: '6',
      emoji: '🍣',
      note_preset_group_ids: [],
      allergen_codes: [],
      flavor_codes: [],
    };
    const missing = parseMenuItemBody(base);
    assert.equal('error' in missing && missing.error, 'invalid_buffet_prices');
    const negative = parseMenuItemBody({
      ...base,
      buffet_prices: [{ buffet_id: 'b0000001-0000-4000-8000-000000000001', price: -1 }],
    });
    assert.equal('error' in negative && negative.error, 'invalid_buffet_prices');
  });

  it('rejects limit without overage price', () => {
    const parsed = parseMenuItemBody({
      name_pt: 'Nigiri',
      category_id: 'cat-1',
      item_code: 'S01',
      price: 0,
      vat_rate: '6',
      emoji: '🍣',
      note_preset_group_ids: [],
      allergen_codes: [],
      flavor_codes: [],
      per_person_qty_limit: 2,
    });
    assert.equal('error' in parsed, true);
    if (!('error' in parsed)) return;
    assert.equal(parsed.error, 'limit_requires_overage_price');
  });

  it('rejects invalid allergen codes', () => {
    const parsed = parseMenuItemBody({
      name_pt: 'Bacalhau',
      category_id: 'cat-1',
      item_code: 'D01',
      price: 12.5,
      vat_rate: '6',
      emoji: '🐟',
      note_preset_group_ids: [],
      allergen_codes: ['shellfish'],
      flavor_codes: [],
    });
    assert.equal('error' in parsed, true);
    if (!('error' in parsed)) return;
    assert.equal(parsed.error, 'invalid_allergen_codes');
  });

  it('rejects invalid flavor codes', () => {
    const parsed = parseMenuItemBody({
      name_pt: 'Bacalhau',
      category_id: 'cat-1',
      item_code: 'D01',
      price: 12.5,
      vat_rate: '6',
      emoji: '🐟',
      note_preset_group_ids: [],
      allergen_codes: [],
      flavor_codes: ['spicy'],
    });
    assert.equal('error' in parsed, true);
    if (!('error' in parsed)) return;
    assert.equal(parsed.error, 'invalid_flavor_codes');
  });

  it('rejects more than FLAVOR_CODES_MAX_SELECTED flavor codes', () => {
    const parsed = parseMenuItemBody({
      name_pt: 'Bacalhau',
      category_id: 'cat-1',
      item_code: 'D01',
      price: 12.5,
      vat_rate: '6',
      emoji: '🐟',
      note_preset_group_ids: [],
      allergen_codes: [],
      flavor_codes: ['spice_mild', 'sour', 'umami', 'aroma_garlic'],
    });
    assert.equal('error' in parsed, true);
    if (!('error' in parsed)) return;
    assert.equal(parsed.error, 'invalid_flavor_codes');
  });

  it('rejects invalid vat rate', () => {
    const parsed = parseMenuItemBody({
      name_pt: 'Bacalhau',
      category_id: 'cat-1',
      item_code: 'D01',
      price: 12.5,
      vat_rate: 'bad',
      emoji: '🐟',
      note_preset_group_ids: [],
      allergen_codes: [],
      flavor_codes: [],
    });
    assert.equal('error' in parsed, true);
    if (!('error' in parsed)) return;
    assert.equal(parsed.error, 'invalid_vat_rate');
  });
});

describe('mapMenuCategoryApiError', () => {
  it('maps known API codes to labels', () => {
    assert.equal(
      mapMenuCategoryApiError('category_code_duplicate', undefined, categoryLabels),
      'code duplicate',
    );
    assert.equal(
      mapMenuCategoryApiError('category_depth_exceeded', undefined, categoryLabels),
      'max 5 depth 5',
    );
    assert.equal(
      mapMenuCategoryApiError('reorder_scope_mismatch', undefined, categoryLabels),
      'categories stale',
    );
  });

  it('falls back to message then saveFail', () => {
    assert.equal(mapMenuCategoryApiError('insert_failed', 'db down', categoryLabels), 'db down');
    assert.equal(mapMenuCategoryApiError('unknown', undefined, categoryLabels), 'save fail');
  });
});

describe('mapMenuItemApiError', () => {
  it('maps known API codes to labels', () => {
    assert.equal(
      mapMenuItemApiError('item_code_duplicate', undefined, itemLabels),
      'item code duplicate',
    );
    assert.equal(mapMenuItemApiError('invalid_image', undefined, itemLabels), 'bad image');
    assert.equal(
      mapMenuItemApiError('reorder_scope_mismatch', undefined, itemLabels),
      'scope mismatch',
    );
    assert.equal(mapMenuItemApiError('menu_item_in_use', undefined, itemLabels), 'item in use');
    assert.equal(
      mapMenuItemApiError('delete_failed', 'violates foreign key', itemLabels),
      'delete fail',
    );
  });
});

describe('mapMenuCategoryApiError menu_item_in_use', () => {
  it('maps in-use dishes when deleting a category tree', () => {
    assert.equal(
      mapMenuCategoryApiError('menu_item_in_use', undefined, categoryLabels),
      'category dishes in use',
    );
  });
});

describe('mapRecommendedMenuApiError', () => {
  it('maps curated-list codes', () => {
    const labels = {
      saveFail: 'save fail',
      recommendedAlready: 'already',
      recommendedMax: 'max',
      recommendedMissing: 'missing',
      dishReorderScopeMismatch: 'scope',
    };
    assert.equal(mapRecommendedMenuApiError('already_recommended', undefined, labels), 'already');
    assert.equal(mapRecommendedMenuApiError('recommended_limit', undefined, labels), 'max');
    assert.equal(mapRecommendedMenuApiError('recommended_not_found', undefined, labels), 'missing');
  });
});

function createDeleteMockAdmin(options: {
  itemRow?: Record<string, unknown> | null;
  categories?: Array<Record<string, unknown>>;
  menuItems?: Array<Record<string, unknown>>;
  rpcResult: { data: unknown; error: { message: string } | null };
}) {
  const rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const storageRemoves: string[][] = [];
  let categoryDeleteCalled = false;

  const makeSelectChain = (rows: Array<Record<string, unknown>>, singleRow: Record<string, unknown> | null) => {
    const result = Promise.resolve({ data: rows, error: null });
    const chain = {
      eq() {
        return chain;
      },
      order: async () => ({ data: rows, error: null }),
      maybeSingle: async () => ({ data: singleRow, error: null }),
      then: result.then.bind(result),
    };
    return chain;
  };

  const admin = {
    from(table: string) {
      if (table === 'menu_items') {
        return {
          select: () => makeSelectChain(options.menuItems ?? [], options.itemRow ?? null),
        };
      }
      if (table === 'menu_categories') {
        return {
          select: () => makeSelectChain(options.categories ?? [], null),
          delete() {
            categoryDeleteCalled = true;
            const res = Promise.resolve({ error: null });
            const chain = {
              eq() {
                return chain;
              },
              then: res.then.bind(res),
            };
            return chain;
          },
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    },
    rpc(fn: string, args: Record<string, unknown>) {
      rpcCalls.push({ fn, args });
      const result = Promise.resolve(options.rpcResult);
      return Object.assign(result, { single: () => result });
    },
    storage: {
      from() {
        return {
          async remove(paths: string[]) {
            storageRemoves.push(paths);
            return { error: null };
          },
        };
      },
    },
  };

  return {
    admin: admin as unknown as Parameters<typeof deleteMenuItem>[0],
    rpcCalls,
    storageRemoves,
    wasCategoryDeleted: () => categoryDeleteCalled,
  };
}

describe('deleteMenuItem and deleteMenuCategory active-round guard', () => {
  const restaurantId = '11111111-1111-4111-8111-111111111111' as AuthorizedRestaurantId;
  const itemId = '22222222-2222-4222-8222-222222222222';
  const categoryId = '33333333-3333-4333-8333-333333333333';

  it('returns 409 menu_item_in_use and preserves storage when active round holds the dish', async () => {
    const mock = createDeleteMockAdmin({
      itemRow: {
        id: itemId,
        image_url: 'https://example.supabase.co/storage/v1/object/public/menu-images/a/b.jpg',
        list_image_url: null,
        video_url: null,
        rail_video_url: null,
      },
      rpcResult: { data: { ok: false, error: 'menu_item_in_use' }, error: null },
    });

    const result = await deleteMenuItem(mock.admin, restaurantId, itemId, true);
    assert.deepEqual(result, { error: 'menu_item_in_use', status: 409 });
    assert.deepEqual(mock.rpcCalls, [
      {
        fn: 'delete_menu_items',
        args: { p_restaurant_id: restaurantId, p_item_ids: [itemId] },
      },
    ]);
    assert.equal(mock.storageRemoves.length, 0);
  });

  it('returns 500 delete_failed without touching storage when delete_menu_items RPC fails', async () => {
    const mock = createDeleteMockAdmin({
      itemRow: {
        id: itemId,
        image_url: 'https://example.supabase.co/storage/v1/object/public/menu-images/a/b.jpg',
        list_image_url: null,
        video_url: null,
        rail_video_url: null,
      },
      rpcResult: { data: null, error: { message: 'rpc failed' } },
    });

    const result = await deleteMenuItem(mock.admin, restaurantId, itemId, true);
    assert.deepEqual(result, { error: 'delete_failed', message: 'rpc failed', status: 500 });
    assert.equal(mock.storageRemoves.length, 0);
  });

  it('blocks category delete_all with 409 menu_item_in_use without deleting categories or storage', async () => {
    const mock = createDeleteMockAdmin({
      categories: [
        {
          id: categoryId,
          restaurant_id: restaurantId,
          parent_id: null,
          name_pt: 'Sushi',
          name_en: 'Sushi',
          name_zh: '寿司',
          sort_order: 0,
          active: true,
        },
      ],
      menuItems: [
        {
          id: itemId,
          restaurant_id: restaurantId,
          category_id: categoryId,
          image_url: 'https://example.supabase.co/storage/v1/object/public/menu-images/a/b.jpg',
          list_image_url: null,
          video_url: null,
          rail_video_url: null,
        },
      ],
      rpcResult: { data: { ok: false, error: 'menu_item_in_use' }, error: null },
    });

    const result = await deleteMenuCategory(mock.admin, restaurantId, {
      category_id: categoryId,
      mode: 'delete_all',
      confirm_coupons: true,
    });
    assert.deepEqual(result, { error: 'menu_item_in_use', status: 409 });
    assert.equal(mock.wasCategoryDeleted(), false);
    assert.equal(mock.storageRemoves.length, 0);
  });

  it('asks first when unused coupons are for the dish; nothing is deleted', async () => {
    const mock = createDeleteMockAdmin({
      itemRow: { id: itemId, image_url: null, list_image_url: null, video_url: null, rail_video_url: null },
      rpcResult: { data: { coupons: 3, campaigns: 1 }, error: null },
    });
    assert.deepEqual(await deleteMenuItem(mock.admin, restaurantId, itemId, false), {
      error: 'menu_item_has_coupons',
      status: 409,
      couponUsage: { coupons: 3, campaigns: 1 },
    });
    assert.deepEqual(mock.rpcCalls.map((call) => call.fn), ['menu_items_coupon_usage']);
  });

  it('maps menu_item_in_use across locales to active-unsent-round copy', () => {
    assert.ok(MESSAGES.zh.menuManager.errDeleteItemInUse.includes('未送厨'));
    assert.ok(!MESSAGES.zh.menuManager.errDeleteItemInUse.includes('点单记录'));
    assert.ok(MESSAGES.en.menuManager.errDeleteItemInUse.includes('unsent round'));
    assert.ok(MESSAGES.pt.menuManager.errDeleteItemInUse.includes('ronda ativa'));
    assert.equal(
      mapMenuItemApiError('menu_item_in_use', undefined, MESSAGES.zh.menuManager),
      MESSAGES.zh.menuManager.errDeleteItemInUse,
    );
    assert.equal(
      mapMenuCategoryApiError('menu_item_in_use', undefined, MESSAGES.zh.menuManager),
      MESSAGES.zh.menuManager.errDeleteCategoryItemsInUse,
    );
  });
});
