import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { TablePriced } from '@/lib/instore-takeaway';
import type { CartItem, MenuItem } from '@/types';
import {
  applyCartItemQty,
  findPlainCartLine,
  upsertCartLineByConfig,
} from '@/lib/customer-cart-lines';

function makeDish(overrides: Partial<MenuItem> = {}): TablePriced<MenuItem> {
  return {
    id: 'dish-olives',
    restaurant_id: 'r1',
    name: 'Azeitonas',
    name_pt: 'Azeitonas',
    name_en: 'Olives',
    name_zh: '调味橄榄',
    price: 4.5,
    category: 'Entradas',
    emoji: '🫒',
    available: true,
    ...overrides,
  } as TablePriced<MenuItem>;
}

describe('applyCartItemQty', () => {
  it('keeps list-card split-by-note behavior when lineId is omitted (original requirement)', () => {
    const dish = makeDish();
    const withNote = upsertCartLineByConfig([], dish, { note: '少蒜' }, 1, [dish]);
    const notedLineId = withNote[0]!.lineId;

    // Without lineId (list-card `+`), plain line stays separate from noted line.
    const afterListAdd = applyCartItemQty(withNote, dish, 1);
    assert.equal(afterListAdd.length, 2);
    assert.equal(afterListAdd.find((c) => c.lineId === notedLineId)?.note, '少蒜');
    assert.equal(afterListAdd.find((c) => c.lineId === notedLineId)?.qty, 1);
    assert.equal(afterListAdd.find((c) => c.lineId !== notedLineId)?.note, '');
    assert.equal(afterListAdd.find((c) => c.lineId !== notedLineId)?.qty, 1);
  });

  it('updates the noted line in place when lineId is provided (detail sheet `+` / `-`)', () => {
    const dish = makeDish();
    const withNote = upsertCartLineByConfig([], dish, { note: '少蒜' }, 1, [dish]);
    const notedLineId = withNote[0]!.lineId;

    const incremented = applyCartItemQty(withNote, dish, 2, notedLineId);
    assert.equal(incremented.length, 1);
    assert.equal(incremented[0]?.lineId, notedLineId);
    assert.equal(incremented[0]?.note, '少蒜');
    assert.equal(incremented[0]?.qty, 2);

    const decremented = applyCartItemQty(incremented, dish, 1, notedLineId);
    assert.equal(decremented.length, 1);
    assert.equal(decremented[0]?.qty, 1);
    assert.equal(decremented[0]?.note, '少蒜');

    const removed = applyCartItemQty(decremented, dish, 0, notedLineId);
    assert.deepEqual(removed, []);
  });

  it('falls back to creating a plain line when lineId is undefined (item not yet in cart)', () => {
    const dish = makeDish();
    const next = applyCartItemQty([], dish, 1, undefined);
    assert.equal(next.length, 1);
    assert.ok(next[0]?.lineId);
    assert.equal(next[0]?.menuItemId, dish.id);
    assert.equal(next[0]?.qty, 1);
    assert.equal(next[0]?.note, '');
    assert.deepEqual(next[0]?.selectedNotePresetIds, []);
  });

  it('does not touch other lines with different notes when incrementing one lineId', () => {
    const dish = makeDish();
    let cart: CartItem[] = [];
    cart = upsertCartLineByConfig(cart, dish, { note: '少蒜' }, 1, [dish]);
    cart = upsertCartLineByConfig(cart, dish, { note: '' }, 2, [dish]);
    const noted = cart.find((c) => c.note === '少蒜')!;
    const plain = cart.find((c) => c.note === '')!;

    const next = applyCartItemQty(cart, dish, 3, noted.lineId);
    assert.equal(next.length, 2);
    assert.equal(next.find((c) => c.lineId === noted.lineId)?.qty, 3);
    assert.equal(next.find((c) => c.lineId === plain.lineId)?.qty, 2);
  });
});

describe('findPlainCartLine', () => {
  it('ignores noted and preset lines and only returns the plain emptyConfig line', () => {
    const dish = makeDish();
    let cart: CartItem[] = [];
    cart = upsertCartLineByConfig(cart, dish, { note: '少蒜' }, 1, [dish]);
    cart = upsertCartLineByConfig(cart, dish, { selectedNotePresetIds: ['p1'] }, 2, [dish]);
    assert.equal(findPlainCartLine(cart, dish.id), undefined);

    // Simulates list-card `+`: reads plain qty (0), adds 1 → creates plain line qty=1 (NOT qty=2!)
    const plainBefore = findPlainCartLine(cart, dish.id)?.qty ?? 0;
    assert.equal(plainBefore, 0);
    const afterListPlus = applyCartItemQty(cart, dish, plainBefore + 1);
    assert.equal(afterListPlus.length, 3);
    assert.equal(findPlainCartLine(afterListPlus, dish.id)?.qty, 1);
    assert.equal(afterListPlus.find((c) => c.note === '少蒜')?.qty, 1);
    assert.equal(afterListPlus.find((c) => c.selectedNotePresetIds?.includes('p1'))?.qty, 2);

    // Simulates list-card `−`: removes plain line without touching noted/preset lines
    const afterListMinus = applyCartItemQty(afterListPlus, dish, 0);
    assert.equal(afterListMinus.length, 2);
    assert.equal(findPlainCartLine(afterListMinus, dish.id), undefined);
    assert.equal(afterListMinus.find((c) => c.note === '少蒜')?.qty, 1);
  });
});
