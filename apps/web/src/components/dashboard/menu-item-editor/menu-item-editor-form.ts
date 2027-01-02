import type { MenuItemBuffetPriceDraftRow } from '@/components/dashboard/MenuItemBuffetPricesField';
import type { MenuAvailabilityMatrixLabels } from '@/components/dashboard/MenuAvailabilityMatrixField';

/** Required, finite, ≥ 0 (0 = included in the buffet in sushi mode). */
export function isValidBuffetPriceDraft(price: string): boolean {
  if (!price.trim()) return false;
  const n = Number(price);
  return Number.isFinite(n) && n >= 0;
}
import type { UILanguage } from '@/lib/i18n';
import type { getMessages } from '@/lib/i18n/messages';
import {
  normalizeTakeawayRole,
  salesChannelsFromTakeawayRole,
  takeawayRoleFromSalesChannels,
  takeawayRoleNeedsTakeawayPrice,
  type TakeawayRole,
} from '@/lib/instore-takeaway';
import { menuItemHasDuplicateCode } from '@/lib/menu-code-uniqueness';
import {
  choiceBindingsForDishForm,
  type MenuChoiceBinding,
} from '@/lib/menu-choice-options';
import { normalizeMenuItemCode } from '@/lib/menu-print-label';
import type { MenuBlockedAvailabilityEntry } from '@/lib/menu-time-slot';
import type { MenuToppingBinding } from '@/lib/menu-topping-binding';
import {
  DEFAULT_MENU_VAT_RATE,
  isAllowedMenuVatRate,
  normalizeMenuVatRate,
  parseMenuVatRate,
} from '@/lib/menu-vat-rate';
import { normalizePrintStationIds } from '@/lib/print-station-resolve';
import { normalizeMenuItemLimitFields } from '@/lib/sushi-buffet-limits';
import type { MenuCategory, MenuItem } from '@/types';

export type DishEditorTab = 'basic' | 'pricing' | 'options' | 'kitchen';
export type DishEditorLang = 'pt' | 'en' | 'zh';

export type MenuItemEditorFieldKey =
  | 'name_pt'
  | 'category_id'
  | 'price'
  | 'vat_rate'
  | 'item_code'
  | 'takeaway_price'
  | 'buffet_prices'
  | 'per_person_qty_limit'
  | 'over_limit_unit_price';

/** Strict top-to-bottom visual validation order inside the dish editor. */
export const MENU_ITEM_VALIDATION_ORDER: readonly MenuItemEditorFieldKey[] = [
  'name_pt',
  'category_id',
  'price',
  'vat_rate',
  'item_code',
  'takeaway_price',
  'buffet_prices',
  'per_person_qty_limit',
  'over_limit_unit_price',
];

export const MENU_ITEM_FIELD_META: Record<
  MenuItemEditorFieldKey,
  { tab: DishEditorTab; lang?: DishEditorLang; domId: string }
> = {
  name_pt: { tab: 'basic', lang: 'pt', domId: 'menu-item-field-name-pt' },
  category_id: { tab: 'basic', domId: 'menu-item-field-category' },
  price: { tab: 'basic', domId: 'menu-item-field-price' },
  vat_rate: { tab: 'basic', domId: 'menu-item-field-vat' },
  item_code: { tab: 'basic', domId: 'menu-item-field-code' },
  takeaway_price: { tab: 'pricing', domId: 'menu-item-field-takeaway-price' },
  buffet_prices: { tab: 'pricing', domId: 'menu-item-field-buffet-prices' },
  per_person_qty_limit: { tab: 'pricing', domId: 'menu-item-field-limit-qty' },
  over_limit_unit_price: { tab: 'pricing', domId: 'menu-item-field-limit-price' },
};

export const FOOD_EMOJIS = [
  '🍽️',
  '🍞',
  '🥗',
  '🥣',
  '🐟',
  '🥚',
  '🍗',
  '🐙',
  '🥩',
  '🦆',
  '🫒',
  '🍷',
  '🍺',
  '💧',
  '☕',
  '🥧',
  '🍮',
  '🫕',
  '🥘',
  '🍲',
];

export const DISH_EDITOR_TAB_LABELS: Record<UILanguage, Record<DishEditorTab, string>> = {
  zh: { basic: '基本信息', pricing: '销售与定价', options: '口味与加料', kitchen: '厨房与打印' },
  en: {
    basic: 'Basic Info',
    pricing: 'Sales & Pricing',
    options: 'Options & Tags',
    kitchen: 'Kitchen & Print',
  },
  pt: {
    basic: 'Info básica',
    pricing: 'Vendas e preços',
    options: 'Opções e notas',
    kitchen: 'Cozinha e impressão',
  },
  es: {
    basic: 'Info básica',
    pricing: 'Ventas y precios',
    options: 'Opciones y notas',
    kitchen: 'Cocina e impresión',
  },
  fr: {
    basic: 'Infos de base',
    pricing: 'Ventes et prix',
    options: 'Options et notes',
    kitchen: 'Cuisine et impression',
  },
  de: {
    basic: 'Basisinfos',
    pricing: 'Verkauf & Preise',
    options: 'Optionen & Notizen',
    kitchen: 'Küche & Druck',
  },
};

export const DISH_EDITOR_LANGS: Array<{ id: DishEditorLang; label: string }> = [
  { id: 'pt', label: 'PT' },
  { id: 'en', label: 'EN' },
  { id: 'zh', label: 'ZH' },
];

export const NOTE_UI_TEXT: Record<UILanguage, { title: string; hint: string }> = {
  zh: {
    title: '预选备注',
    hint: '可选。勾选备注大类后，顾客下单时可在该类里单选一条快捷备注。',
  },
  en: {
    title: 'Preset notes',
    hint: 'Optional. Enable note groups; guests pick at most one chip per group when ordering.',
  },
  pt: {
    title: 'Observacoes predefinidas',
    hint: 'Opcional. Ative grupos; o cliente escolhe no maximo uma opcao por grupo.',
  },
  es: {
    title: 'Notas predefinidas',
    hint: 'Opcional. Active grupos; el cliente elige como maximo una opcion por grupo.',
  },
  fr: {
    title: 'Notes prédéfinies',
    hint: 'Facultatif. Activez des groupes ; le client choisit au plus une option par groupe.',
  },
  de: {
    title: 'Vorgegebene Notizen',
    hint: 'Optional. Gruppen aktivieren; Gäste wählen höchstens eine Option pro Gruppe.',
  },
};

export type ItemForm = {
  name_pt: string;
  name_en: string;
  name_zh: string;
  description_pt: string;
  description_en: string;
  description_zh: string;
  price: string;
  vat_rate: string;
  category_id: string;
  item_code: string;
  print_station_ids: string[];
  emoji: string;
  available: boolean;
  is_vegetarian: boolean;
  station_print_pt: boolean;
  station_print_en: boolean;
  station_print_zh: boolean;
  note_preset_group_ids: string[];
  allergen_codes: string[];
  flavor_codes: string[];
  choice_bindings: MenuChoiceBinding[];
  topping_binding: MenuToppingBinding | null;
  per_person_qty_limit: string;
  over_limit_unit_price: string;
  blocked_availability: MenuBlockedAvailabilityEntry[];
  sales_dine_in: boolean;
  sales_takeaway: boolean;
  sales_packaging: boolean;
  takeaway_price: string;
  buffet_prices: MenuItemBuffetPriceDraftRow[];
};

export const defaultItemForm: ItemForm = {
  name_pt: '',
  name_en: '',
  name_zh: '',
  description_pt: '',
  description_en: '',
  description_zh: '',
  price: '',
  vat_rate: String(DEFAULT_MENU_VAT_RATE),
  category_id: '',
  item_code: '',
  print_station_ids: [],
  emoji: '🍽️',
  available: true,
  is_vegetarian: false,
  station_print_pt: true,
  station_print_en: false,
  station_print_zh: false,
  note_preset_group_ids: [],
  allergen_codes: [],
  flavor_codes: [],
  choice_bindings: [],
  topping_binding: null,
  per_person_qty_limit: '',
  over_limit_unit_price: '',
  blocked_availability: [],
  sales_dine_in: true,
  sales_takeaway: false,
  sales_packaging: false,
  takeaway_price: '',
  buffet_prices: [],
};

export type MenuManagerMessages = ReturnType<typeof getMessages>['menuManager'];

export function buildMenuAvailabilityMatrixLabels(
  t: MenuManagerMessages,
): MenuAvailabilityMatrixLabels {
  return {
    slotColumn: t.itemAvailabilitySlotCol,
    weekday: t.itemAvailabilityWeekday,
    weekend: t.itemAvailabilityWeekend,
    holiday: t.itemAvailabilityHoliday,
    served: t.itemAvailabilityServed,
    notServed: t.itemAvailabilityNotServed,
    allServed: t.itemTimeSlotAllDay,
    noneServed: t.itemAvailabilityNone,
    resetAllServed: t.itemAvailabilityResetAll,
    notServedSuffix: t.itemAvailabilityNotServedSuffix,
    onlyServedPrefix: t.itemAvailabilityOnlyServedPrefix,
    onlyServedSuffix: t.itemAvailabilityOnlyServedSuffix,
    allDaySuffix: t.itemAvailabilityAllDaySuffix,
    matrixHint: t.itemAvailabilityMatrixHint,
  };
}

export function buildItemFormFromMenuItem(params: {
  editingItem: MenuItem | null;
  defaultCategoryId: string;
  buffetPrices: Record<string, number>;
  buffetAvailability: Readonly<Record<string, readonly MenuBlockedAvailabilityEntry[] | null>>;
}): ItemForm {
  const { editingItem, defaultCategoryId, buffetPrices, buffetAvailability } = params;
  if (!editingItem) {
    return { ...defaultItemForm, category_id: defaultCategoryId };
  }
  const channels = salesChannelsFromTakeawayRole(editingItem.takeaway_role);
  return {
    name_pt: editingItem.name_pt,
    name_en: editingItem.name_en || '',
    name_zh: editingItem.name_zh || '',
    description_pt: editingItem.description_pt || '',
    description_en: editingItem.description_en || '',
    description_zh: editingItem.description_zh || '',
    price: String(editingItem.price),
    vat_rate: String(normalizeMenuVatRate(editingItem.vat_rate)),
    category_id: editingItem.category_id || '',
    item_code: editingItem.item_code || '',
    print_station_ids: normalizePrintStationIds(editingItem.print_station_ids),
    emoji: editingItem.emoji,
    available: editingItem.available,
    is_vegetarian: editingItem.is_vegetarian === true,
    station_print_pt: editingItem.station_print_pt !== false,
    station_print_en: editingItem.station_print_en === true,
    station_print_zh: editingItem.station_print_zh === true,
    note_preset_group_ids: editingItem.note_preset_group_ids || [],
    allergen_codes: editingItem.allergen_codes || [],
    flavor_codes: editingItem.flavor_codes || [],
    choice_bindings: choiceBindingsForDishForm(editingItem.choice_bindings || []),
    topping_binding: editingItem.topping_binding ?? null,
    per_person_qty_limit:
      editingItem.per_person_qty_limit != null ? String(editingItem.per_person_qty_limit) : '',
    over_limit_unit_price:
      editingItem.over_limit_unit_price != null ? String(editingItem.over_limit_unit_price) : '',
    blocked_availability: [...(editingItem.blocked_availability ?? [])],
    sales_dine_in: channels.dineIn,
    sales_takeaway: channels.takeaway,
    sales_packaging: channels.packaging,
    takeaway_price: editingItem.takeaway_price != null ? String(editingItem.takeaway_price) : '',
    buffet_prices: Object.entries(buffetPrices).map(([buffetId, price]) => {
      const override = buffetAvailability[buffetId] ?? null;
      return {
        buffet_id: buffetId,
        price: String(price),
        blocked_availability: override ? [...override] : null,
      };
    }),
  };
}

export function resolveDishSalesRole(params: {
  form: ItemForm;
  takeawayOrderingEnabled: boolean;
  editingItem: MenuItem | null;
}): TakeawayRole {
  const { form, takeawayOrderingEnabled, editingItem } = params;
  if (takeawayOrderingEnabled) {
    return takeawayRoleFromSalesChannels({
      dineIn: form.sales_dine_in,
      takeaway: form.sales_takeaway,
      packaging: form.sales_packaging,
    });
  }
  return editingItem ? normalizeTakeawayRole(editingItem.takeaway_role) : 'none';
}

export type MenuItemValidationErrorLabels = Pick<
  MenuManagerMessages,
  | 'ptNameRequired'
  | 'categoryRequired'
  | 'validPrice'
  | 'vatRateRequired'
  | 'errItemCodeRequired'
  | 'errItemCodeDuplicate'
  | 'validTakeawayPrice'
  | 'buffetPriceInvalid'
  | 'invalidPerPersonLimit'
  | 'invalidOverLimitPrice'
  | 'limitRequiresOveragePrice'
>;

export type MenuItemValidationErrors = Partial<Record<MenuItemEditorFieldKey, string>>;

/**
 * Sole client validator for the dish editor — matches server checks in
 * `dashboard-menu-server.ts` and `sushi-buffet-limits.ts`.
 */
export function validateMenuItemForm(params: {
  form: ItemForm;
  categories: Pick<MenuCategory, 'id'>[];
  items: MenuItem[];
  editingItem: MenuItem | null;
  takeawayOrderingEnabled: boolean;
  labels: MenuItemValidationErrorLabels;
}): {
  errors: MenuItemValidationErrors;
  firstErrorField: MenuItemEditorFieldKey | null;
  salesRole: TakeawayRole;
  sellsDineIn: boolean;
} {
  const { form, categories, items, editingItem, takeawayOrderingEnabled, labels } = params;
  const errors: MenuItemValidationErrors = {};

  if (!form.name_pt.trim()) {
    errors.name_pt = labels.ptNameRequired;
  }

  if (!form.category_id || !categories.some((c) => c.id === form.category_id)) {
    errors.category_id = labels.categoryRequired;
  }

  const trimmedPrice = form.price.trim();
  const parsedPrice = trimmedPrice ? Number(trimmedPrice) : Number.NaN;
  if (!trimmedPrice || !Number.isFinite(parsedPrice) || parsedPrice < 0) {
    errors.price = labels.validPrice;
  }

  const vatRate = parseMenuVatRate(form.vat_rate);
  if (vatRate === null || !isAllowedMenuVatRate(vatRate)) {
    errors.vat_rate = labels.vatRateRequired;
  }

  const normalizedItemCode = normalizeMenuItemCode(form.item_code);
  if (!normalizedItemCode) {
    errors.item_code = labels.errItemCodeRequired;
  } else if (menuItemHasDuplicateCode(items, normalizedItemCode, editingItem?.id)) {
    errors.item_code = labels.errItemCodeDuplicate;
  }

  const salesRole = resolveDishSalesRole({ form, takeawayOrderingEnabled, editingItem });
  if (takeawayOrderingEnabled && takeawayRoleNeedsTakeawayPrice(salesRole)) {
    const trimmedTakeaway = form.takeaway_price.trim();
    const parsedTakeaway = trimmedTakeaway ? Number(trimmedTakeaway) : Number.NaN;
    if (!trimmedTakeaway || !Number.isFinite(parsedTakeaway) || parsedTakeaway < 0) {
      errors.takeaway_price = labels.validTakeawayPrice;
    }
  }

  const sellsDineIn = salesRole === 'none' || salesRole === 'sellable';
  if (sellsDineIn && form.buffet_prices.some((row) => !isValidBuffetPriceDraft(row.price))) {
    errors.buffet_prices = labels.buffetPriceInvalid;
  }

  const limits = normalizeMenuItemLimitFields({
    per_person_qty_limit: form.per_person_qty_limit.trim() || null,
    over_limit_unit_price: form.over_limit_unit_price.trim() || null,
  });
  if (!limits.ok) {
    if (limits.error === 'invalid_per_person_qty_limit') {
      errors.per_person_qty_limit = labels.invalidPerPersonLimit;
    } else if (limits.error === 'invalid_over_limit_unit_price') {
      errors.over_limit_unit_price = labels.invalidOverLimitPrice;
    } else {
      // Pin the paired requirement error to whichever field is missing.
      if (!form.per_person_qty_limit.trim()) {
        errors.per_person_qty_limit = labels.limitRequiresOveragePrice;
      } else {
        errors.over_limit_unit_price = labels.limitRequiresOveragePrice;
      }
    }
  }

  const firstErrorField =
    MENU_ITEM_VALIDATION_ORDER.find((key) => Boolean(errors[key])) ?? null;

  return { errors, firstErrorField, salesRole, sellsDineIn };
}

export function buildMenuItemSavePayload(params: {
  form: ItemForm;
  editingItem: MenuItem | null;
  takeawayOrderingEnabled: boolean;
}) {
  const { form, editingItem, takeawayOrderingEnabled } = params;
  const salesRole = resolveDishSalesRole({ form, takeawayOrderingEnabled, editingItem });
  const sellsDineIn = salesRole === 'none' || salesRole === 'sellable';
  const buffetPriceRows = sellsDineIn ? form.buffet_prices : [];
  const vatRate = parseMenuVatRate(form.vat_rate) ?? DEFAULT_MENU_VAT_RATE;

  return {
    name_pt: form.name_pt.trim(),
    name_en: form.name_en.trim() || null,
    name_zh: form.name_zh.trim() || null,
    description_pt: form.description_pt.trim() || null,
    description_en: form.description_en.trim() || null,
    description_zh: form.description_zh.trim() || null,
    price: Number(form.price),
    vat_rate: vatRate,
    category_id: form.category_id,
    emoji: form.emoji,
    available: form.available,
    is_vegetarian: form.is_vegetarian,
    station_print_pt: form.station_print_pt,
    station_print_en: form.station_print_en && !!form.name_en.trim(),
    station_print_zh: form.station_print_zh && !!form.name_zh.trim(),
    note_preset_group_ids: form.note_preset_group_ids,
    allergen_codes: form.allergen_codes,
    flavor_codes: form.flavor_codes,
    choice_bindings: form.choice_bindings,
    topping_binding: form.topping_binding,
    print_station_ids: normalizePrintStationIds(form.print_station_ids),
    item_code: normalizeMenuItemCode(form.item_code) ?? '',
    per_person_qty_limit: form.per_person_qty_limit.trim()
      ? Number(form.per_person_qty_limit)
      : null,
    over_limit_unit_price: form.over_limit_unit_price.trim()
      ? Number(form.over_limit_unit_price)
      : null,
    blocked_availability: form.blocked_availability,
    takeaway_role: salesRole,
    takeaway_price: takeawayRoleNeedsTakeawayPrice(salesRole)
      ? Number(
          takeawayOrderingEnabled
            ? form.takeaway_price
            // ui-guard-ignore: no-raw-takeaway-price editing raw form field, not channel display
            : (editingItem?.takeaway_price ?? form.takeaway_price),
        )
      : null,
    buffet_prices: buffetPriceRows.map((row) => ({
      buffet_id: row.buffet_id,
      price: Number(row.price),
      blocked_availability: row.blocked_availability,
    })),
  };
}
