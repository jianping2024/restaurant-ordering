import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyBillingCheckoutModeExclusions,
  toggleRestaurantFeature,
  featureFlagsPatchTouchesNonPrintSettings,
  featureFlagsPatchTouchesPrintSettings,
  groupRestaurantFeaturesForFeatureSettings,
  groupRestaurantFeaturesForPrintSettings,
  isPrintSettingsFeatureKey,
  mergeRestaurantFeatureFlags,
  mergeRestaurantFeatureFlagsJsonb,
  normalizeRestaurantFeatureFlags,
  parseFeatureFlagsRecord,
  pickRestaurantFeatureFlagsForModules,
} from './restaurant-features';

describe('parseFeatureFlagsRecord', () => {
  it('accepts known boolean keys', () => {
    const patch = parseFeatureFlagsRecord({
      kitchen_serve_to_table: true,
      bill_receipt_print: false,
    });
    assert.deepEqual(patch, { kitchen_serve_to_table: true, bill_receipt_print: false });
  });

  it('ignores unknown and retired keys', () => {
    const patch = parseFeatureFlagsRecord({
      kitchen_board: true,
      bill_receipt_print: true,
      unknown_flag: true,
    });
    assert.deepEqual(patch, { bill_receipt_print: true });
  });

  it('rejects non-boolean values', () => {
    assert.equal(parseFeatureFlagsRecord({ bill_receipt_print: 'yes' }), null);
  });

  it('returns null for empty patch after filtering', () => {
    assert.equal(parseFeatureFlagsRecord({ kitchen_board: true, unknown: true }), null);
  });
});

describe('mergeRestaurantFeatureFlags', () => {
  it('merges patch over stored values', () => {
    const merged = mergeRestaurantFeatureFlags(
      { kitchen_serve_to_table: false },
      { bill_receipt_print: true },
    );
    assert.equal(merged.kitchen_serve_to_table, false);
    assert.equal(merged.bill_receipt_print, true);
  });
});

describe('mergeRestaurantFeatureFlagsJsonb', () => {
  it('preserves flags managed outside the features registry and strips retired kitchen_board / guest_individual_checkout', () => {
    const merged = mergeRestaurantFeatureFlagsJsonb(
      { geo_order_restriction: false, kitchen_board: true, guest_individual_checkout: true },
      { bill_receipt_print: true },
    );
    assert.equal(merged.geo_order_restriction, false);
    assert.equal(merged.kitchen_board, undefined);
    assert.equal(merged.guest_individual_checkout, undefined);
    assert.equal(merged.bill_receipt_print, true);
  });

  it('applies registry defaults for missing known keys', () => {
    const merged = mergeRestaurantFeatureFlagsJsonb(
      { geo_order_restriction: true },
      { kitchen_serve_to_table: true },
    );
    assert.equal(merged.geo_order_restriction, true);
    assert.equal(merged.kitchen_serve_to_table, true);
    assert.equal(merged.bill_receipt_print, false);
    assert.equal(merged.open_table_receipt_print, false);
    assert.equal(merged.bill_sync_to_fiscal, false);
    assert.equal(merged.quick_table_close, false);
    assert.equal(merged.menu_flavor_hints_enabled, false);
  });

  it('turns off bill_sync_to_fiscal when enabling quick_table_close', () => {
    const merged = mergeRestaurantFeatureFlagsJsonb(
      { bill_sync_to_fiscal: true },
      { quick_table_close: true },
    );
    assert.equal(merged.quick_table_close, true);
    assert.equal(merged.bill_sync_to_fiscal, false);
  });

  it('turns off quick_table_close when enabling bill_sync_to_fiscal', () => {
    const merged = mergeRestaurantFeatureFlagsJsonb(
      { quick_table_close: true },
      { bill_sync_to_fiscal: true },
    );
    assert.equal(merged.bill_sync_to_fiscal, true);
    assert.equal(merged.quick_table_close, false);
  });
});

describe('applyBillingCheckoutModeExclusions', () => {
  it('prefers print invoice when both are true without an enabling patch', () => {
    const flags = normalizeRestaurantFeatureFlags({
      quick_table_close: true,
      bill_sync_to_fiscal: true,
    });
    const next = applyBillingCheckoutModeExclusions(flags, {});
    assert.equal(next.bill_sync_to_fiscal, true);
    assert.equal(next.quick_table_close, false);
  });
});

describe('normalizeRestaurantFeatureFlags', () => {
  it('applies defaults for missing keys', () => {
    const flags = normalizeRestaurantFeatureFlags({});
    assert.equal(flags.bill_receipt_print, false);
    assert.equal(flags.open_table_receipt_print, false);
    assert.equal(flags.kitchen_serve_to_table, false);
    assert.equal(flags.bill_sync_to_fiscal, false);
    assert.equal(flags.quick_table_close, false);
    assert.equal(flags.menu_flavor_hints_enabled, false);
    assert.equal(flags.staff_menu_dish_search_enabled, false);
    assert.equal('kitchen_board' in flags, false);
  });
});

describe('print settings feature host split', () => {
  it('marks billing keys as print-settings', () => {
    assert.equal(isPrintSettingsFeatureKey('bill_receipt_print'), true);
    assert.equal(isPrintSettingsFeatureKey('quick_table_close'), true);
    assert.equal(isPrintSettingsFeatureKey('kitchen_serve_to_table'), false);
    assert.equal(isPrintSettingsFeatureKey('menu_flavor_hints_enabled'), false);
  });

  it('picks only requested modules for a save body', () => {
    const flags = normalizeRestaurantFeatureFlags({
      bill_receipt_print: true,
      kitchen_serve_to_table: true,
    });
    assert.deepEqual(pickRestaurantFeatureFlagsForModules(flags, ['billing']), {
      bill_receipt_print: true,
      open_table_receipt_print: false,
      bill_sync_to_fiscal: false,
      consulta_via_fiscal: false,
      quick_table_close: false,
    });
    assert.deepEqual(pickRestaurantFeatureFlagsForModules(flags, ['kitchen', 'menuDisplay']), {
      kitchen_serve_to_table: true,
      menu_flavor_hints_enabled: false,
      menu_dish_video_enabled: false,
      menu_dish_list_video_enabled: false,
    });
    assert.deepEqual(pickRestaurantFeatureFlagsForModules(flags, ['ordering']), {
      takeaway_ordering: false,
      staff_menu_dish_search_enabled: false,
      guest_order_stop_enabled: false,
    });
  });

  it('classifies patches for permission gates', () => {
    assert.equal(featureFlagsPatchTouchesPrintSettings({ quick_table_close: true }), true);
    assert.equal(featureFlagsPatchTouchesNonPrintSettings({ quick_table_close: true }), false);
    assert.equal(featureFlagsPatchTouchesPrintSettings({ kitchen_serve_to_table: true }), false);
    assert.equal(featureFlagsPatchTouchesNonPrintSettings({ kitchen_serve_to_table: true }), true);
  });

  it('splits module groups for the two settings pages', () => {
    const printIds = groupRestaurantFeaturesForPrintSettings().map((g) => g.module.id);
    const featureIds = groupRestaurantFeaturesForFeatureSettings().map((g) => g.module.id);
    assert.deepEqual(printIds, ['billing']);
    assert.ok(featureIds.includes('kitchen'));
    assert.ok(featureIds.includes('menuDisplay'));
    assert.ok(!featureIds.includes('billing'));
  });
});

describe('toggleRestaurantFeature', () => {
  const on = normalizeRestaurantFeatureFlags({
    bill_sync_to_fiscal: true,
    consulta_via_fiscal: true,
    menu_dish_video_enabled: true,
    menu_dish_list_video_enabled: true,
  });

  it('turning the parent off turns off what needs it', () => {
    assert.equal(toggleRestaurantFeature(on, 'bill_sync_to_fiscal', false).consulta_via_fiscal, false);
    assert.equal(
      toggleRestaurantFeature(on, 'menu_dish_video_enabled', false).menu_dish_list_video_enabled,
      false,
    );
  });

  it('quick close excludes invoices, and with them signed pre-bills', () => {
    const next = toggleRestaurantFeature(on, 'quick_table_close', true);
    assert.deepEqual(
      [next.quick_table_close, next.bill_sync_to_fiscal, next.consulta_via_fiscal],
      [true, false, false],
    );
  });
});
