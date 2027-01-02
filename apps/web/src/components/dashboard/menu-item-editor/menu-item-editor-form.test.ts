import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildMenuItemSavePayload,
  defaultItemForm,
  MENU_ITEM_VALIDATION_ORDER,
  validateMenuItemForm,
  type ItemForm,
  type MenuItemValidationErrorLabels,
} from './menu-item-editor-form';

const LABELS: MenuItemValidationErrorLabels = {
  ptNameRequired: 'ptNameRequired',
  categoryRequired: 'categoryRequired',
  validPrice: 'validPrice',
  vatRateRequired: 'vatRateRequired',
  errItemCodeRequired: 'errItemCodeRequired',
  errItemCodeDuplicate: 'errItemCodeDuplicate',
  validTakeawayPrice: 'validTakeawayPrice',
  buffetPriceInvalid: 'buffetPriceInvalid',
  invalidPerPersonLimit: 'invalidPerPersonLimit',
  invalidOverLimitPrice: 'invalidOverLimitPrice',
  limitRequiresOveragePrice: 'limitRequiresOveragePrice',
};

import type { MenuItem } from '@/types';

const CATEGORIES = [{ id: 'cat-1' }];
const EXISTING_ITEMS = [{ id: 'item-1', item_code: '102' } as MenuItem];

function validForm(overrides: Partial<ItemForm> = {}): ItemForm {
  return {
    ...defaultItemForm,
    name_pt: 'Bacalhau',
    category_id: 'cat-1',
    price: '12.50',
    vat_rate: '13',
    item_code: 'A10',
    ...overrides,
  };
}

describe('validateMenuItemForm', () => {
  it('returns no errors for a complete valid dine-in dish', () => {
    const res = validateMenuItemForm({
      form: validForm(),
      categories: CATEGORIES,
      items: EXISTING_ITEMS,
      editingItem: null,
      takeawayOrderingEnabled: true,
      labels: LABELS,
    });
    assert.deepEqual(res.errors, {});
    assert.equal(res.firstErrorField, null);
    assert.equal(res.salesRole, 'none');
    assert.equal(res.sellsDineIn, true);
  });

  it('reports every invalid field and selects firstErrorField in strict top-to-bottom order', () => {
    const res = validateMenuItemForm({
      form: {
        ...defaultItemForm,
        name_pt: '   ',
        category_id: '',
        price: '',
        vat_rate: '99',
        item_code: '',
        sales_takeaway: true,
        takeaway_price: '',
        buffet_prices: [{ buffet_id: 'b-1', price: '', blocked_availability: null }],
        per_person_qty_limit: '2',
        over_limit_unit_price: '',
      },
      categories: CATEGORIES,
      items: EXISTING_ITEMS,
      editingItem: null,
      takeawayOrderingEnabled: true,
      labels: LABELS,
    });

    assert.equal(res.errors.name_pt, 'ptNameRequired');
    assert.equal(res.errors.category_id, 'categoryRequired');
    assert.equal(res.errors.price, 'validPrice');
    assert.equal(res.errors.vat_rate, 'vatRateRequired');
    assert.equal(res.errors.item_code, 'errItemCodeRequired');
    assert.equal(res.errors.takeaway_price, 'validTakeawayPrice');
    assert.equal(res.errors.buffet_prices, 'buffetPriceInvalid');
    assert.equal(res.errors.over_limit_unit_price, 'limitRequiresOveragePrice');
    assert.equal(res.firstErrorField, MENU_ITEM_VALIDATION_ORDER[0]);
  });

  it('orders category before price when both are invalid (matches visual form order)', () => {
    const res = validateMenuItemForm({
      form: validForm({ category_id: '', price: '-1' }),
      categories: CATEGORIES,
      items: EXISTING_ITEMS,
      editingItem: null,
      takeawayOrderingEnabled: false,
      labels: LABELS,
    });
    assert.equal(res.firstErrorField, 'category_id');
    assert.equal(res.errors.price, 'validPrice');
  });

  it('detects duplicate item code case-insensitively and ignores the item being edited', () => {
    const createRes = validateMenuItemForm({
      form: validForm({ item_code: '102' }),
      categories: CATEGORIES,
      items: EXISTING_ITEMS,
      editingItem: null,
      takeawayOrderingEnabled: false,
      labels: LABELS,
    });
    assert.equal(createRes.errors.item_code, 'errItemCodeDuplicate');

    const editRes = validateMenuItemForm({
      form: validForm({ item_code: '102' }),
      categories: CATEGORIES,
      items: EXISTING_ITEMS,
      editingItem: { id: 'item-1' } as never,
      takeawayOrderingEnabled: false,
      labels: LABELS,
    });
    assert.equal(editRes.errors.item_code, undefined);
  });

  it('pins limit_requires_overage_price to the missing paired field', () => {
    const missingPrice = validateMenuItemForm({
      form: validForm({ per_person_qty_limit: '3', over_limit_unit_price: '' }),
      categories: CATEGORIES,
      items: EXISTING_ITEMS,
      editingItem: null,
      takeawayOrderingEnabled: false,
      labels: LABELS,
    });
    assert.equal(missingPrice.errors.over_limit_unit_price, 'limitRequiresOveragePrice');
    assert.equal(missingPrice.errors.per_person_qty_limit, undefined);

    const missingLimit = validateMenuItemForm({
      form: validForm({ per_person_qty_limit: '', over_limit_unit_price: '4.5' }),
      categories: CATEGORIES,
      items: EXISTING_ITEMS,
      editingItem: null,
      takeawayOrderingEnabled: false,
      labels: LABELS,
    });
    assert.equal(missingLimit.errors.per_person_qty_limit, 'limitRequiresOveragePrice');
    assert.equal(missingLimit.errors.over_limit_unit_price, undefined);
  });

  it('skips buffet_prices validation when dish is packaging-only', () => {
    const res = validateMenuItemForm({
      form: validForm({
        sales_dine_in: false,
        sales_takeaway: false,
        sales_packaging: true,
        buffet_prices: [{ buffet_id: 'b-1', price: '', blocked_availability: null }],
      }),
      categories: CATEGORIES,
      items: EXISTING_ITEMS,
      editingItem: null,
      takeawayOrderingEnabled: true,
      labels: LABELS,
    });
    assert.equal(res.salesRole, 'packaging');
    assert.equal(res.errors.buffet_prices, undefined);
    const payload = buildMenuItemSavePayload({
      form: validForm({
        sales_dine_in: false,
        sales_takeaway: false,
        sales_packaging: true,
        buffet_prices: [{ buffet_id: 'b-1', price: '', blocked_availability: null }],
      }),
      editingItem: null,
      takeawayOrderingEnabled: true,
    });
    assert.deepEqual(payload.buffet_prices, []);
  });
});
