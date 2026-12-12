import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  customerMenuCatalogOrderingFields,
  isCustomerMenuCatalogUnchanged,
  parseCustomerMenuCatalogApiBody,
} from './customer-menu-catalog-client-cache.ts';

describe('customerMenuCatalogOrderingFields', () => {
  it('empty catalog → list motion off and empty catalogs', () => {
    const fields = customerMenuCatalogOrderingFields(null);
    assert.equal(fields.guestListMotionEnabled, false);
    assert.deepEqual(fields.menuItems, []);
    assert.deepEqual(fields.choiceCatalog, { groups: [] });
    assert.deepEqual(fields.notePresetCatalog, { groups: [] });
  });

  it('passes through list motion only when strictly true', () => {
    const base = {
      menuItems: [],
      menuCategories: [],
      recommendedItemIds: [] as string[],
      notePresetCatalog: { groups: [] },
      choiceCatalog: { groups: [] },
      menuTimeSlots: [],
      menuCalendarConfig: { fridayWeekendFrom: null, overrides: [] },
      menuItemBuffetPrices: {},
      menuItemBuffetAvailability: {},
    };
    assert.equal(
      customerMenuCatalogOrderingFields({ ...base, guestListMotionEnabled: true })
        .guestListMotionEnabled,
      true,
    );
    assert.equal(
      customerMenuCatalogOrderingFields({ ...base, guestListMotionEnabled: false })
        .guestListMotionEnabled,
      false,
    );
  });
});

describe('parseCustomerMenuCatalogApiBody', () => {
  it('parses unchanged envelope', () => {
    const body = parseCustomerMenuCatalogApiBody({ version: 3, unchanged: true });
    assert.equal(isCustomerMenuCatalogUnchanged(body), true);
    assert.equal(body.version, 3);
  });

  it('parses full catalog envelope', () => {
    const body = parseCustomerMenuCatalogApiBody({
      version: 4,
      menuItems: [],
      menuCategories: [],
      recommendedItemIds: ['a'],
      notePresetCatalog: { groups: [] },
      choiceCatalog: { groups: [] },
      menuTimeSlots: [],
      menuCalendarConfig: { fridayWeekendFrom: null, overrides: [] },
      menuItemBuffetPrices: { d1: { b1: 0 } },
      menuItemBuffetAvailability: { d1: { b1: null } },
      guestListMotionEnabled: true,
    });
    assert.equal(isCustomerMenuCatalogUnchanged(body), false);
    if (isCustomerMenuCatalogUnchanged(body)) throw new Error('expected full');
    assert.equal(body.version, 4);
    assert.deepEqual(body.menuItems, []);
    assert.deepEqual(body.menuCategories, []);
    assert.deepEqual(body.recommendedItemIds, ['a']);
    assert.deepEqual(body.notePresetCatalog, { groups: [] });
    assert.deepEqual(body.choiceCatalog, { groups: [] });
    assert.deepEqual(body.menuTimeSlots, []);
    assert.deepEqual(body.menuItemBuffetPrices, { d1: { b1: 0 } });
    assert.equal(body.guestListMotionEnabled, true);
  });

  it('rejects missing version', () => {
    assert.throws(() =>
      parseCustomerMenuCatalogApiBody({
        menuItems: [],
        menuCategories: [],
        recommendedItemIds: [],
        notePresetCatalog: { groups: [] },
      }),
    );
  });

  it('rejects catalog without menuTimeSlots', () => {
    assert.throws(() =>
      parseCustomerMenuCatalogApiBody({
        version: 1,
        menuItems: [],
        menuCategories: [],
        recommendedItemIds: [],
        notePresetCatalog: { groups: [] },
      }),
    );
  });

  it('rejects catalog without notePresetCatalog', () => {
    assert.throws(() =>
      parseCustomerMenuCatalogApiBody({
        version: 1,
        menuItems: [],
        menuCategories: [],
        recommendedItemIds: [],
      }),
    );
  });
});
