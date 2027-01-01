import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { TablePriced } from '@/lib/instore-takeaway';
import type { MenuChoiceCatalog } from '@/lib/menu-choice-options';
import type { CartItem, MenuItem } from '@/types';
import {
  applyDraftToppingQty,
  executeConfiguredDetailAdd,
  formatSushiDetailLimitHint,
} from '@/lib/use-customer-dish-detail-draft';

const EMPTY_CHOICES: MenuChoiceCatalog = { groups: [] };

const CHOICE_CATALOG: MenuChoiceCatalog = {
  groups: [
    {
      id: 'g-spice',
      name_zh: '辣度',
      name_en: 'Spice',
      name_pt: 'Picante',
      options: [
        {
          id: 'o-mild',
          name_zh: '微辣',
          name_en: 'Mild',
          name_pt: 'Suave',
        },
      ],
    },
  ],
};

function makeDish(overrides: Partial<MenuItem> = {}): TablePriced<MenuItem> {
  return {
    id: 'dish-1',
    restaurant_id: 'r1',
    name: 'Ramen',
    name_pt: 'Ramen',
    name_en: 'Ramen',
    name_zh: '拉面',
    price: 12,
    category: 'Pratos',
    emoji: '🍜',
    available: true,
    ...overrides,
  } as TablePriced<MenuItem>;
}

describe('applyDraftToppingQty', () => {
  it('adds, replaces, and removes topping picks cleanly', () => {
    const added = applyDraftToppingQty([], 't1', 2);
    assert.deepEqual(added, [{ menuItemId: 't1', qty: 2 }]);

    const addedSecond = applyDraftToppingQty(added, 't2', 1);
    assert.deepEqual(addedSecond, [
      { menuItemId: 't1', qty: 2 },
      { menuItemId: 't2', qty: 1 },
    ]);

    const replaced = applyDraftToppingQty(addedSecond, 't1', 3);
    assert.deepEqual(replaced, [
      { menuItemId: 't2', qty: 1 },
      { menuItemId: 't1', qty: 3 },
    ]);

    const removed = applyDraftToppingQty(replaced, 't1', 0);
    assert.deepEqual(removed, [{ menuItemId: 't2', qty: 1 }]);
  });
});

describe('formatSushiDetailLimitHint', () => {
  it('returns null without item or limit rules', () => {
    assert.equal(formatSushiDetailLimitHint('sushi', null, '{perPerson}/{price}'), null);
    assert.equal(formatSushiDetailLimitHint('classic', makeDish({ price: 0 }), '{perPerson}/{price}'), null);
  });

  it('formats per-person limit and over-limit price for sushi items', () => {
    const dish = makeDish({
      price: 0,
      per_person_qty_limit: 2,
      over_limit_unit_price: 3.5,
    });
    assert.equal(
      formatSushiDetailLimitHint('sushi', dish, '每人{perPerson}件，超额€{price}'),
      '每人2件，超额€3.50',
    );
  });
});

describe('executeConfiguredDetailAdd', () => {
  it('ignores when no item or item does not require config', async () => {
    const a = await executeConfiguredDetailAdd({
      detailItem: null,
      detailNeedsConfig: true,
      lang: 'zh',
      choiceCatalog: EMPTY_CHOICES,
      choicePicks: {},
      toppingPicks: [],
      note: '',
      selectedNotePresetIds: [],
      menuItems: [],
      currentCart: [],
      ensureGate: async () => {
        throw new Error('gate should not run');
      },
    });
    assert.deepEqual(a, { status: 'ignored' });

    const b = await executeConfiguredDetailAdd({
      detailItem: makeDish(),
      detailNeedsConfig: false,
      lang: 'zh',
      choiceCatalog: EMPTY_CHOICES,
      choicePicks: {},
      toppingPicks: [],
      note: '',
      selectedNotePresetIds: [],
      menuItems: [makeDish()],
      currentCart: [],
      ensureGate: async () => {
        throw new Error('gate should not run');
      },
    });
    assert.deepEqual(b, { status: 'ignored' });
  });

  it('returns blocked with hint when gate rejects ordering', async () => {
    const outcome = await executeConfiguredDetailAdd({
      detailItem: makeDish(),
      detailNeedsConfig: true,
      lang: 'zh',
      choiceCatalog: CHOICE_CATALOG,
      choicePicks: {},
      toppingPicks: [],
      note: '',
      selectedNotePresetIds: [],
      menuItems: [makeDish()],
      currentCart: [],
      ensureGate: async () => ({ canPlace: false, sessionStatus: 'billing' }),
    });
    assert.equal(outcome.status, 'blocked');
    assert.match(outcome.message, /结账/);
  });

  it('returns invalid warning when required choice group is missing', async () => {
    const dish = makeDish({ choice_bindings: [{ group_id: 'g-spice', option_ids: [] }] });
    const outcome = await executeConfiguredDetailAdd({
      detailItem: dish,
      detailNeedsConfig: true,
      lang: 'zh',
      choiceCatalog: CHOICE_CATALOG,
      choicePicks: {},
      toppingPicks: [],
      note: '',
      selectedNotePresetIds: [],
      menuItems: [dish],
      currentCart: [],
      ensureGate: async () => ({ canPlace: true, sessionStatus: 'open' }),
    });
    assert.equal(outcome.status, 'invalid');
    assert.ok(outcome.warn.length > 0);
  });

  it('rejects commit when optional canCommitCart guard returns false (sushi free-quota)', async () => {
    const dish = makeDish({
      price: 0,
      choice_bindings: [{ group_id: 'g-spice', option_ids: [] }],
    });
    let guardedNext: CartItem[] = [];
    const outcome = await executeConfiguredDetailAdd({
      detailItem: dish,
      detailNeedsConfig: true,
      lang: 'zh',
      choiceCatalog: CHOICE_CATALOG,
      choicePicks: { 'g-spice': 'o-mild' },
      toppingPicks: [],
      note: '少冰',
      selectedNotePresetIds: [],
      menuItems: [dish],
      currentCart: [],
      ensureGate: async () => ({ canPlace: true, sessionStatus: 'open' }),
      canCommitCart: (_item, next) => {
        guardedNext = next;
        return false;
      },
    });
    assert.deepEqual(outcome, { status: 'rejected_by_guard' });
    assert.equal(guardedNext.length, 1);
  });

  it('commits configured dish line into cart when gate, validation, and guard pass', async () => {
    const dish = makeDish({ choice_bindings: [{ group_id: 'g-spice', option_ids: [] }] });
    const outcome = await executeConfiguredDetailAdd({
      detailItem: dish,
      detailNeedsConfig: true,
      lang: 'zh',
      choiceCatalog: CHOICE_CATALOG,
      choicePicks: { 'g-spice': 'o-mild' },
      toppingPicks: [],
      note: '加葱',
      selectedNotePresetIds: [],
      menuItems: [dish],
      currentCart: [],
      ensureGate: async () => ({ canPlace: true, sessionStatus: 'open' }),
      canCommitCart: () => true,
    });
    assert.equal(outcome.status, 'committed');
    assert.equal(outcome.prev.length, 0);
    assert.equal(outcome.next.length, 1);
    assert.equal(outcome.next[0]?.menuItemId, 'dish-1');
    assert.equal(outcome.next[0]?.note, '加葱');
    assert.equal(outcome.next[0]?.qty, 1);
  });
});
