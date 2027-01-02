'use client';

import type { Dispatch, SetStateAction } from 'react';
import { DECIMAL_INPUT_HTML_PROPS, normalizeDecimalInput } from '@mesa/shared';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { ModalConfirmActions } from '@/components/ui/ModalConfirmActions';
import { NativeSelect } from '@/components/ui/NativeSelect';
import {
  MenuAvailabilityMatrixField,
  summarizeMenuBlockedAvailability,
  type MenuAvailabilityMatrixLabels,
} from '@/components/dashboard/MenuAvailabilityMatrixField';
import {
  isValidBuffetPriceDraft,
  MenuItemBuffetPricesField,
  type MenuItemBuffetPriceDraftRow,
} from '@/components/dashboard/MenuItemBuffetPricesField';
import { MenuItemOrderConfigFields } from '@/components/dashboard/MenuItemOrderConfigFields';
import {
  MenuItemPhotoField,
  type MenuItemPhotoDraft,
} from '@/components/dashboard/MenuItemPhotoField';
import { MenuItemPrintStationPicker } from '@/components/dashboard/MenuItemPrintStationPicker';
import { ALLERGENS, ALLERGEN_SECTION_UI } from '@/lib/allergens';
import {
  FLAVORS,
  FLAVOR_SECTION_UI,
  flavorDraftPickBlocked,
  toggleFlavorCodeInDraft,
} from '@/lib/flavors';
import type { UILanguage } from '@/lib/i18n';
import type { getMessages } from '@/lib/i18n/messages';
import {
  mesaSelectionChipShellClass,
  mesaSelectionChipSoftClass,
} from '@/lib/mesa-selection-chip';
import type { MenuChoiceBinding, MenuChoiceGroup } from '@/lib/menu-choice-options';
import {
  menuNotePresetLocalizedName,
  type buildMenuNotePresetEditorGroups,
} from '@/lib/menu-note-presets';
import { MENU_ITEM_CODE_MAX_LENGTH } from '@/lib/menu-print-label';
import type { MenuBlockedAvailabilityEntry, MenuTimeSlot } from '@/lib/menu-time-slot';
import type { MenuToppingBinding } from '@/lib/menu-topping-binding';
import { DEFAULT_MENU_VAT_RATE, MENU_VAT_RATE_OPTIONS } from '@/lib/menu-vat-rate';
import type { Buffet, MenuCategory, MenuItem, PrintStation } from '@/types';

const FOOD_EMOJIS = [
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

export type DishEditorTab = 'basic' | 'pricing' | 'options' | 'kitchen';
export type DishEditorLang = 'pt' | 'en' | 'zh';

const DISH_EDITOR_TAB_LABELS: Record<UILanguage, Record<DishEditorTab, string>> = {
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

const DISH_EDITOR_LANGS: Array<{ id: DishEditorLang; label: string }> = [
  { id: 'pt', label: 'PT' },
  { id: 'en', label: 'EN' },
  { id: 'zh', label: 'ZH' },
];

const NOTE_UI_TEXT: Record<UILanguage, { title: string; hint: string }> = {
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
  /** Default blocked (calendar_kind, time_slot_id) pairs; empty = all served. */
  blocked_availability: MenuBlockedAvailabilityEntry[];
  /** Sales channels: 堂食/外卖 multi-select; packaging exclusive. */
  sales_dine_in: boolean;
  sales_takeaway: boolean;
  sales_packaging: boolean;
  takeaway_price: string;
  /** 「Buffet 价格」rows; only saved when the dish sells dine-in. */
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

interface MenuItemEditorModalProps {
  open: boolean;
  onClose: () => void;
  onSave: () => void;
  editingItem: MenuItem | null;
  itemForm: ItemForm;
  setItemForm: Dispatch<SetStateAction<ItemForm>>;
  itemSaving: boolean;
  itemError: string;
  setItemError: (msg: string) => void;
  isImageError: boolean;
  photoDraft: MenuItemPhotoDraft;
  setPhotoDraft: (draft: MenuItemPhotoDraft) => void;
  photoFieldKey: number;
  itemEditorTab: DishEditorTab;
  setItemEditorTab: (tab: DishEditorTab) => void;
  itemEditorLang: DishEditorLang;
  setItemEditorLang: (lang: DishEditorLang) => void;
  defaultScheduleExpanded: boolean;
  setDefaultScheduleExpanded: Dispatch<SetStateAction<boolean>>;
  emojiPickerExpanded: boolean;
  setEmojiPickerExpanded: Dispatch<SetStateAction<boolean>>;
  buffetPriceErrorsShown: boolean;
  lang: UILanguage;
  t: ReturnType<typeof getMessages>['menuManager'];
  proBadgeLabel: string;
  canManageDishVideo: boolean;
  dishVideoPro: boolean;
  flavorHintsEnabled: boolean;
  takeawayOrderingEnabled: boolean;
  groupedCategoryOptions: Array<{
    top: MenuCategory;
    children: Array<MenuCategory & { depth: number }>;
  }>;
  getCategoryLabel: (c: MenuCategory) => string;
  buffets: Array<Pick<Buffet, 'id' | 'name' | 'is_active'>>;
  menuTimeSlots: MenuTimeSlot[];
  availabilityMatrixLabels: MenuAvailabilityMatrixLabels;
  choiceGroups: MenuChoiceGroup[];
  categories: MenuCategory[];
  items: MenuItem[];
  notePresetEditorGroups: ReturnType<typeof buildMenuNotePresetEditorGroups>;
  printStations: PrintStation[];
  inheritStationNameForForm: (categoryId: string) => string | null;
  onManageChoiceGroups: () => void;
  onManageNotePresets: () => void;
}

export function MenuItemEditorModal({
  open,
  onClose,
  onSave,
  editingItem,
  itemForm,
  setItemForm,
  itemSaving,
  itemError,
  setItemError,
  isImageError,
  photoDraft,
  setPhotoDraft,
  photoFieldKey,
  itemEditorTab,
  setItemEditorTab,
  itemEditorLang,
  setItemEditorLang,
  defaultScheduleExpanded,
  setDefaultScheduleExpanded,
  emojiPickerExpanded,
  setEmojiPickerExpanded,
  buffetPriceErrorsShown,
  lang,
  t,
  proBadgeLabel,
  canManageDishVideo,
  dishVideoPro,
  flavorHintsEnabled,
  takeawayOrderingEnabled,
  groupedCategoryOptions,
  getCategoryLabel,
  buffets,
  menuTimeSlots,
  availabilityMatrixLabels,
  choiceGroups,
  categories,
  items,
  notePresetEditorGroups,
  printStations,
  inheritStationNameForForm,
  onManageChoiceGroups,
  onManageNotePresets,
}: MenuItemEditorModalProps) {
  const noteUi = NOTE_UI_TEXT[lang];
  const allergenUi = ALLERGEN_SECTION_UI[lang];
  const flavorUi = FLAVOR_SECTION_UI[lang];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingItem ? t.modalEdit : t.modalAdd}
      size="2xl"
      footer={
        <div className="w-full space-y-2">
          {photoDraft.busy ? (
            <p className="text-xs text-brand-text-muted">{t.dishVideoSaveWaiting}</p>
          ) : null}
          <ModalConfirmActions
            cancelLabel={t.cancel}
            confirmLabel={editingItem ? t.saveEdit : t.addItem}
            onCancel={onClose}
            onConfirm={onSave}
            busy={itemSaving}
            confirmDisabled={photoDraft.busy}
            confirmVariant="gold"
          />
        </div>
      }
    >
      <div className="flex flex-col gap-5 lg:h-[min(36rem,68vh)]">
        {/* Segmented 4-tab bar — single swipeable row on mobile, pinned above scroll on desktop */}
        <div
          role="tablist"
          className="flex shrink-0 flex-nowrap gap-1 overflow-x-auto rounded-xl border border-brand-border/80 bg-brand-bg/60 p-1 [scrollbar-width:none]"
        >
          {(['basic', 'pricing', 'options', 'kitchen'] as const).map((tabId) => {
            const active = itemEditorTab === tabId;
            const hasErrorDot =
              tabId === 'pricing' &&
              buffetPriceErrorsShown &&
              itemForm.buffet_prices.some((row) => !isValidBuffetPriceDraft(row.price));
            return (
              <button
                key={tabId}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setItemEditorTab(tabId)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-brand-card text-brand-ink shadow-sm ring-1 ring-brand-border'
                    : 'text-brand-text-muted hover:text-brand-text'
                }`}
              >
                <span>{DISH_EDITOR_TAB_LABELS[lang][tabId]}</span>
                {hasErrorDot ? (
                  <span className="h-2 w-2 rounded-full bg-red-500" aria-hidden />
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 gap-6 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_18rem] lg:overflow-y-auto lg:pr-1 items-start">
          {/* Left column: active tab content */}
          <div className="min-w-0 space-y-4">
            {itemError && !isImageError ? (
              <p className="mesa-alert-danger text-sm px-4 py-2">{itemError}</p>
            ) : null}

            {itemEditorTab === 'basic' ? (
              <div className="space-y-4">
                {/* Single-field PT / EN / ZH switcher replaces 6 stacked inputs */}
                <div className="rounded-xl border border-brand-border bg-brand-bg/30 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex rounded-lg border border-brand-border/80 bg-brand-bg/80 p-0.5 gap-0.5">
                      {DISH_EDITOR_LANGS.map(({ id, label }) => {
                        const active = itemEditorLang === id;
                        const filled = Boolean(itemForm[`name_${id}`].trim());
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setItemEditorLang(id)}
                            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                              active
                                ? 'bg-brand-card text-brand-ink shadow-sm'
                                : 'text-brand-text-muted hover:text-brand-text'
                            }`}
                          >
                            <span>{label}</span>
                            {filled ? (
                              <span
                                className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                                aria-hidden
                              />
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                    <span className="text-[12px] text-brand-text-muted">
                      {itemEditorLang === 'pt'
                        ? t.ptNameReq
                        : itemEditorLang === 'en'
                          ? t.enName
                          : t.zhName}
                    </span>
                  </div>
                  {itemEditorLang === 'pt' ? (
                    <>
                      <Input
                        label={t.ptNameReq}
                        value={itemForm.name_pt}
                        onChange={(e) => setItemForm((f) => ({ ...f, name_pt: e.target.value }))}
                        placeholder="Bacalhau à Brás"
                      />
                      <Input
                        label={t.ptDesc}
                        value={itemForm.description_pt}
                        onChange={(e) =>
                          setItemForm((f) => ({ ...f, description_pt: e.target.value }))
                        }
                        placeholder="简短描述..."
                      />
                    </>
                  ) : itemEditorLang === 'en' ? (
                    <>
                      <Input
                        label={t.enName}
                        value={itemForm.name_en}
                        onChange={(e) => setItemForm((f) => ({ ...f, name_en: e.target.value }))}
                        placeholder="Codfish à Brás"
                      />
                      <Input
                        label={t.enDesc}
                        value={itemForm.description_en}
                        onChange={(e) =>
                          setItemForm((f) => ({ ...f, description_en: e.target.value }))
                        }
                        placeholder="Short description..."
                      />
                    </>
                  ) : (
                    <>
                      <Input
                        label={t.zhName}
                        value={itemForm.name_zh}
                        onChange={(e) => setItemForm((f) => ({ ...f, name_zh: e.target.value }))}
                        placeholder="碎蛋鳕鱼"
                      />
                      <Input
                        label={t.zhDesc}
                        value={itemForm.description_zh}
                        onChange={(e) =>
                          setItemForm((f) => ({ ...f, description_zh: e.target.value }))
                        }
                        placeholder="中文描述..."
                      />
                    </>
                  )}
                </div>

                {/* Category + Price + VAT in one balanced row */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="text-sm text-brand-text-muted font-medium block mb-1.5">
                      {t.category}
                    </label>
                    <NativeSelect
                      value={itemForm.category_id}
                      onChange={(e) =>
                        setItemForm((f) => ({ ...f, category_id: e.target.value }))
                      }
                    >
                      <option value="">{t.category}</option>
                      {groupedCategoryOptions.map(({ top, children }) => (
                        <optgroup key={top.id} label={getCategoryLabel(top)}>
                          <option value={top.id}>{getCategoryLabel(top)}</option>
                          {children.map((c) => (
                            <option key={c.id} value={c.id}>
                              {`${'\u00A0\u00A0'.repeat(Math.max(0, c.depth - 1))}${c.depth > 0 ? '▸ ' : ''}${getCategoryLabel(c)}`}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </NativeSelect>
                  </div>
                  <Input
                    label={t.price}
                    {...DECIMAL_INPUT_HTML_PROPS}
                    value={itemForm.price}
                    onChange={(e) =>
                      setItemForm((f) => ({ ...f, price: normalizeDecimalInput(e.target.value) }))
                    }
                    placeholder="12.50"
                  />
                  <div>
                    <label className="text-sm text-brand-text-muted font-medium block mb-1.5">
                      {t.vatRate}
                    </label>
                    <NativeSelect
                      value={itemForm.vat_rate}
                      onChange={(e) => setItemForm((f) => ({ ...f, vat_rate: e.target.value }))}
                    >
                      {MENU_VAT_RATE_OPTIONS.map((rate) => (
                        <option key={rate} value={String(rate)}>
                          {t.vatRateOption.replace('{rate}', String(rate))}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                </div>

                {/* Item code + Vegetarian switch — matched label / control / hint baselines */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-start">
                  <div>
                    <Input
                      label={t.itemCode}
                      value={itemForm.item_code}
                      maxLength={MENU_ITEM_CODE_MAX_LENGTH}
                      onChange={(e) =>
                        setItemForm((f) => ({
                          ...f,
                          item_code: e.target.value.slice(0, MENU_ITEM_CODE_MAX_LENGTH),
                        }))
                      }
                      placeholder={t.itemCodePlaceholder}
                    />
                    <p className="text-[12px] text-brand-text-muted mt-1">{t.itemCodeHint}</p>
                  </div>
                  <div>
                    <span className="mb-1.5 block text-sm font-medium text-brand-text-muted">
                      {t.vegetarianLabel}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={itemForm.is_vegetarian}
                      onClick={() =>
                        setItemForm((f) => ({ ...f, is_vegetarian: !f.is_vegetarian }))
                      }
                      className={`flex h-[42px] w-full items-center justify-between rounded-xl border px-3.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold/40 ${
                        itemForm.is_vegetarian
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800'
                          : 'border-brand-border bg-brand-card text-brand-text-muted hover:text-brand-text'
                      }`}
                    >
                      <span>{t.vegetarianLabel}</span>
                      <span
                        aria-hidden="true"
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 ${
                          itemForm.is_vegetarian ? 'bg-emerald-500' : 'bg-brand-border'
                        }`}
                      >
                        <span
                          className={`block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-200 motion-reduce:transition-none ${
                            itemForm.is_vegetarian ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </span>
                    </button>
                    <p className="text-[12px] text-brand-text-muted mt-1">{t.vegetarianHint}</p>
                  </div>
                </div>
              </div>
            ) : null}

            {itemEditorTab === 'pricing' ? (
              <div className="space-y-4">
                {takeawayOrderingEnabled ? (
                  <div className="rounded-xl border border-brand-border/80 bg-brand-bg/40 p-3.5 space-y-3">
                    <p className="text-sm font-medium text-brand-text">{t.salesModeLabel}</p>
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          ['dine_in', t.salesModeDineIn, itemForm.sales_dine_in],
                          ['takeaway', t.salesModeSellable, itemForm.sales_takeaway],
                          ['packaging', t.salesModePackaging, itemForm.sales_packaging],
                        ] as const
                      ).map(([chip, label, selected]) => (
                        <button
                          key={chip}
                          type="button"
                          onClick={() =>
                            setItemForm((f) => {
                              if (chip === 'packaging') {
                                return {
                                  ...f,
                                  sales_packaging: true,
                                  sales_dine_in: false,
                                  sales_takeaway: false,
                                  takeaway_price: '',
                                };
                              }
                              let dineIn = f.sales_dine_in;
                              let takeaway = f.sales_takeaway;
                              if (f.sales_packaging) {
                                dineIn = chip === 'dine_in';
                                takeaway = chip === 'takeaway';
                              } else if (chip === 'dine_in') {
                                dineIn = !dineIn;
                              } else {
                                takeaway = !takeaway;
                              }
                              if (!dineIn && !takeaway) dineIn = true;
                              return {
                                ...f,
                                sales_packaging: false,
                                sales_dine_in: dineIn,
                                sales_takeaway: takeaway,
                                takeaway_price: takeaway ? f.takeaway_price : '',
                              };
                            })
                          }
                          className={`rounded-lg border px-3 py-1.5 text-sm ${
                            selected
                              ? 'border-brand-gold bg-brand-gold/10 text-brand-text'
                              : 'border-brand-border text-brand-text-muted'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    {itemForm.sales_takeaway ? (
                      <Input
                        label={t.takeawayPrice}
                        {...DECIMAL_INPUT_HTML_PROPS}
                        value={itemForm.takeaway_price}
                        onChange={(e) =>
                          setItemForm((f) => ({
                            ...f,
                            takeaway_price: normalizeDecimalInput(e.target.value),
                          }))
                        }
                        placeholder="12.50"
                      />
                    ) : null}
                    {itemForm.sales_packaging ? (
                      <p className="text-[12px] text-brand-text-muted">
                        {t.salesModePackagingHint}
                      </p>
                    ) : null}
                  </div>
                ) : null}

                {buffets.length > 0 && !itemForm.sales_packaging && itemForm.sales_dine_in ? (
                  <MenuItemBuffetPricesField
                    buffets={buffets}
                    rows={itemForm.buffet_prices}
                    onChange={(rows) => setItemForm((f) => ({ ...f, buffet_prices: rows }))}
                    dishDefaultBlocked={itemForm.blocked_availability}
                    menuTimeSlots={menuTimeSlots}
                    showErrors={buffetPriceErrorsShown}
                    labels={{
                      title: t.buffetPricesTitle,
                      hint: t.buffetPricesHint,
                      guestMenuHint: t.buffetPricesGuestMenuHint,
                      buffetLabel: t.buffetPriceBuffetLabel,
                      add: t.buffetPriceAdd,
                      remove: t.buffetPriceRemove,
                      invalid: t.buffetPriceInvalid,
                      inactiveSuffix: t.buffetPriceInactiveSuffix,
                      availabilityLabel: t.buffetAvailabilityLabel,
                      availabilityInherit: t.buffetAvailabilityInherit,
                      availabilityCustom: t.buffetAvailabilityCustom,
                      availabilityInheritBadge: t.buffetAvailabilityInheritBadge,
                      availabilityCustomBadge: t.buffetAvailabilityCustomBadge,
                      availabilityInheritHint: t.buffetAvailabilityInheritHint,
                      availabilityExpand: t.itemAvailabilityExpand,
                      availabilityCollapse: t.itemAvailabilityCollapse,
                      matrix: availabilityMatrixLabels,
                    }}
                  />
                ) : null}

                <div className="rounded-xl border border-brand-border/80 bg-brand-bg/40 p-3.5 space-y-3">
                  <p className="text-[12px] text-brand-text-muted leading-snug">
                    {t.sushiLimitHint}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input
                      label={t.perPersonQtyLimit}
                      inputMode="numeric"
                      value={itemForm.per_person_qty_limit}
                      onChange={(e) =>
                        setItemForm((f) => ({
                          ...f,
                          per_person_qty_limit: e.target.value.replace(/[^\d]/g, ''),
                        }))
                      }
                      placeholder={t.perPersonQtyLimitPlaceholder}
                    />
                    <Input
                      label={t.overLimitUnitPrice}
                      {...DECIMAL_INPUT_HTML_PROPS}
                      value={itemForm.over_limit_unit_price}
                      onChange={(e) =>
                        setItemForm((f) => ({
                          ...f,
                          over_limit_unit_price: normalizeDecimalInput(e.target.value),
                        }))
                      }
                      placeholder="0.00"
                    />
                  </div>
                </div>

                {menuTimeSlots.length > 0
                  ? (() => {
                      const defaultSummary = summarizeMenuBlockedAvailability(
                        itemForm.blocked_availability,
                        menuTimeSlots,
                        availabilityMatrixLabels,
                      );
                      return (
                        <div className="rounded-xl border border-brand-border/80 bg-brand-bg/40 overflow-hidden">
                          <button
                            type="button"
                            aria-expanded={defaultScheduleExpanded}
                            onClick={() => setDefaultScheduleExpanded((v) => !v)}
                            className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left hover:bg-brand-bg/70 transition-colors"
                          >
                            <span className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
                              <span className="font-medium text-brand-text shrink-0">
                                {t.itemTimeSlot}
                              </span>
                              <span
                                className={`text-[12px] font-medium ${
                                  defaultSummary.kind === 'restricted'
                                    ? 'text-brand-gold'
                                    : defaultSummary.kind === 'none'
                                      ? 'text-red-400'
                                      : 'text-brand-text-muted'
                                }`}
                              >
                                {defaultSummary.text}
                              </span>
                            </span>
                            <span className="inline-flex shrink-0 items-center gap-1 text-[12px] font-medium text-brand-gold">
                              <span>
                                {defaultScheduleExpanded
                                  ? t.itemAvailabilityCollapse
                                  : t.itemAvailabilityExpand}
                              </span>
                              <svg
                                width="12"
                                height="12"
                                viewBox="0 0 16 16"
                                fill="none"
                                aria-hidden
                                className={`transition-transform duration-150 ${
                                  defaultScheduleExpanded ? 'rotate-180' : ''
                                }`}
                              >
                                <path
                                  d="M4 6l4 4 4-4"
                                  stroke="currentColor"
                                  strokeWidth="1.5"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                              </svg>
                            </span>
                          </button>
                          {defaultScheduleExpanded ? (
                            <div className="border-t border-brand-border/60 bg-brand-card p-3 space-y-2.5">
                              <p className="text-[12px] text-brand-text-muted leading-snug">
                                {t.itemTimeSlotHint}
                              </p>
                              <MenuAvailabilityMatrixField
                                slots={menuTimeSlots}
                                blocked={itemForm.blocked_availability}
                                onChange={(next) =>
                                  setItemForm((f) => ({ ...f, blocked_availability: next }))
                                }
                                labels={availabilityMatrixLabels}
                              />
                            </div>
                          ) : null}
                        </div>
                      );
                    })()
                  : null}
              </div>
            ) : null}

            {itemEditorTab === 'options' ? (
              <div className="space-y-4">
                <MenuItemOrderConfigFields
                  lang={lang}
                  groups={choiceGroups}
                  categories={categories}
                  items={items}
                  editingItemId={editingItem?.id ?? null}
                  choiceBindings={itemForm.choice_bindings}
                  toppingBinding={itemForm.topping_binding}
                  onChoiceBindingsChange={(choice_bindings) =>
                    setItemForm((f) => ({ ...f, choice_bindings }))
                  }
                  onToppingBindingChange={(topping_binding) =>
                    setItemForm((f) => ({ ...f, topping_binding }))
                  }
                  onManageChoiceGroups={onManageChoiceGroups}
                  labels={{
                    choiceTitle: t.itemChoiceTitle,
                    choiceHint: t.itemChoiceHint,
                    choiceManageLink: t.itemChoiceManageLink,
                    choiceEmpty: t.itemChoiceEmpty,
                    toppingTitle: t.itemToppingTitle,
                    toppingHint: t.itemToppingHint,
                    toppingEnable: t.itemToppingEnable,
                    toppingCategory: t.itemToppingCategory,
                    toppingCategoryPlaceholder: t.itemToppingCategoryPlaceholder,
                    toppingAllInCategory: t.itemToppingAllInCategory,
                    toppingRequired: t.itemToppingRequired,
                    toppingPickItems: t.itemToppingPickItems,
                    toppingAdd: t.itemToppingAdd,
                    toppingAddSearch: t.itemToppingAddSearch,
                    toppingAddEmpty: t.itemToppingAddEmpty,
                    toppingNoItems: t.itemToppingNoItems,
                  }}
                />

                <div className="rounded-xl border border-brand-border bg-brand-bg/40 p-4">
                  <div className="flex flex-wrap items-baseline gap-3">
                    <p className="text-sm font-medium text-brand-text">{noteUi.title}</p>
                    <button
                      type="button"
                      className="text-xs sm:text-sm text-brand-gold hover:underline underline-offset-2"
                      onClick={onManageNotePresets}
                    >
                      {t.notePresetManageLink}
                    </button>
                  </div>
                  <p className="text-[13px] text-brand-text-muted mt-1 mb-3">{noteUi.hint}</p>
                  {notePresetEditorGroups.length === 0 ? (
                    <p className="text-[13px] text-brand-text-muted">{t.notePresetNoOptions}</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {notePresetEditorGroups.map((group) => {
                        const checked = itemForm.note_preset_group_ids.includes(group.id);
                        return (
                          <button
                            key={group.id}
                            type="button"
                            onClick={() =>
                              setItemForm((prev) => ({
                                ...prev,
                                note_preset_group_ids: checked
                                  ? prev.note_preset_group_ids.filter((k) => k !== group.id)
                                  : [...prev.note_preset_group_ids, group.id],
                              }))
                            }
                            className={`text-[13px] px-2.5 py-1 ${mesaSelectionChipShellClass} ${mesaSelectionChipSoftClass(checked)} ${!group.active || group.presets.length === 0 ? 'opacity-60' : ''}`}
                          >
                            {menuNotePresetLocalizedName(group, lang)}
                            {!group.active ? ` (${t.unavailableBadge})` : ''}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-brand-border bg-brand-bg/40 p-4">
                  <p className="text-sm font-medium text-brand-text">{allergenUi.title}</p>
                  <p className="text-[13px] text-brand-text-muted mt-1 mb-3">{allergenUi.hint}</p>
                  <div className="flex flex-wrap gap-2">
                    {ALLERGENS.map((allergen) => {
                      const checked = itemForm.allergen_codes.includes(allergen.code);
                      return (
                        <button
                          key={allergen.code}
                          type="button"
                          onClick={() =>
                            setItemForm((prev) => ({
                              ...prev,
                              allergen_codes: checked
                                ? prev.allergen_codes.filter((c) => c !== allergen.code)
                                : [...prev.allergen_codes, allergen.code],
                            }))
                          }
                          className={`text-[13px] px-2.5 py-1 ${mesaSelectionChipShellClass} ${mesaSelectionChipSoftClass(checked)}`}
                        >
                          {allergen.labels[lang]}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {flavorHintsEnabled ? (
                  <div className="rounded-xl border border-brand-border bg-brand-bg/40 p-4">
                    <p className="text-sm font-medium text-brand-text">{flavorUi.title}</p>
                    <p className="text-[13px] text-brand-text-muted mt-1 mb-3">{flavorUi.hint}</p>
                    <div className="flex flex-wrap gap-2">
                      {FLAVORS.map((flavor) => {
                        const checked = itemForm.flavor_codes.includes(flavor.code);
                        const blocked = flavorDraftPickBlocked(itemForm.flavor_codes, flavor.code);
                        return (
                          <button
                            key={flavor.code}
                            type="button"
                            disabled={blocked}
                            onClick={() =>
                              setItemForm((prev) => ({
                                ...prev,
                                flavor_codes: toggleFlavorCodeInDraft(
                                  prev.flavor_codes,
                                  flavor.code,
                                ),
                              }))
                            }
                            className={`text-[13px] px-2.5 py-1 ${mesaSelectionChipShellClass} ${mesaSelectionChipSoftClass(checked)} ${
                              blocked ? 'opacity-40 cursor-not-allowed' : ''
                            }`}
                          >
                            {flavor.labels[lang]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {itemEditorTab === 'kitchen' ? (
              <div className="space-y-4">
                <MenuItemPrintStationPicker
                  stations={printStations}
                  selectedIds={itemForm.print_station_ids}
                  onChange={(ids) => setItemForm((f) => ({ ...f, print_station_ids: ids }))}
                  inheritLabel={t.printStationItemInherit}
                  inheritStationName={inheritStationNameForForm(itemForm.category_id)}
                  searchPlaceholder={t.itemPrintStationSearch}
                  addLabel={t.itemPrintStationAdd}
                  emptyStationsHint={t.itemPrintStationEmpty}
                  lang={lang}
                  hint={t.itemPrintStationHint}
                  label={t.itemPrintStation}
                />

                <div className="overflow-hidden rounded-xl border border-brand-border bg-brand-card">
                  <div className="border-b border-brand-border/60 bg-brand-bg/40 px-4 py-2.5">
                    <p className="text-sm font-medium text-brand-text">{t.stationPrintCheckbox}</p>
                  </div>
                  <div className="divide-y divide-brand-border/60">
                    {(
                      [
                        ['pt', 'PT', itemForm.name_pt, itemForm.station_print_pt],
                        ['en', 'EN', itemForm.name_en, itemForm.station_print_en],
                        ['zh', 'ZH', itemForm.name_zh, itemForm.station_print_zh],
                      ] as const
                    ).map(([code, badge, nameVal, checkedVal]) => {
                      const trimmed = nameVal.trim();
                      const enabled = checkedVal && !!trimmed;
                      const disabled = !trimmed;
                      return (
                        <div
                          key={code}
                          className="flex items-center justify-between gap-3 px-4 py-3"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span className="inline-flex h-6 w-8 shrink-0 items-center justify-center rounded-md border border-brand-border/80 bg-brand-bg/70 text-[11px] font-semibold text-brand-text-muted">
                              {badge}
                            </span>
                            <span
                              className={`truncate text-sm ${
                                disabled ? 'text-brand-text-muted/60' : 'font-medium text-brand-ink'
                              }`}
                            >
                              {trimmed || '—'}
                            </span>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={enabled}
                            aria-label={`${badge} ${t.stationPrintCheckbox}`}
                            disabled={disabled}
                            onClick={() =>
                              setItemForm((f) => ({
                                ...f,
                                [`station_print_${code}`]: !enabled,
                              }))
                            }
                            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold/40 ${
                              disabled
                                ? 'cursor-not-allowed bg-brand-border/50 opacity-50'
                                : enabled
                                  ? 'cursor-pointer bg-emerald-500'
                                  : 'cursor-pointer bg-brand-border'
                            }`}
                          >
                            <span
                              className={`block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-200 motion-reduce:transition-none ${
                                enabled ? 'translate-x-4' : 'translate-x-0'
                              }`}
                            />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          {/* Right column: unified WYSIWYG cover card (always mounted; shown only on Basic tab on mobile) */}
          <aside
            className={`order-first lg:order-none lg:sticky lg:top-0 ${
              itemEditorTab === 'basic' ? 'block' : 'hidden lg:block'
            }`}
          >
            <MenuItemPhotoField
              key={photoFieldKey}
              t={t}
              proBadgeLabel={proBadgeLabel}
              existing={editingItem}
              canManageDishVideo={canManageDishVideo}
              dishVideoPro={dishVideoPro}
              imageError={isImageError ? itemError : null}
              onImageError={setItemError}
              onDraftChange={setPhotoDraft}
              fallbackEmoji={itemForm.emoji}
              cardFooter={
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-brand-ink">
                        {(itemForm[`name_${itemEditorLang}`] || itemForm.name_pt || '—').trim()}
                      </p>
                      {itemForm.item_code.trim() ? (
                        <p className="mt-0.5 font-mono text-[11px] text-brand-text-muted">
                          #{itemForm.item_code.trim()}
                        </p>
                      ) : null}
                    </div>
                    <span className="shrink-0 text-sm font-bold tabular-nums text-brand-gold">
                      {itemForm.price.trim() ? `€${itemForm.price.trim()}` : '—'}
                    </span>
                  </div>
                  {itemForm.is_vegetarian || itemForm.sales_packaging ? (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {itemForm.is_vegetarian ? (
                        <span className="mesa-badge-success text-[11px]">{t.vegetarianLabel}</span>
                      ) : null}
                      {itemForm.sales_packaging ? (
                        <span className="mesa-badge-warning text-[11px]">
                          {t.salesModePackaging}
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              }
              fallbackControls={
                <div className="rounded-xl border border-brand-border/70 bg-brand-bg/40">
                  <button
                    type="button"
                    aria-expanded={emojiPickerExpanded}
                    onClick={() => setEmojiPickerExpanded((v) => !v)}
                    className="flex w-full items-center justify-between px-3 py-2 text-xs text-brand-text-muted hover:text-brand-text transition-colors"
                  >
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <span className="text-sm leading-none" aria-hidden>
                        {itemForm.emoji}
                      </span>
                      <span>{t.icon}</span>
                    </span>
                    <span className="text-[11px] font-medium text-brand-gold">
                      {emojiPickerExpanded ? '−' : '+'}
                    </span>
                  </button>
                  {emojiPickerExpanded ? (
                    <div className="flex flex-wrap gap-1 border-t border-brand-border/60 p-2">
                      {FOOD_EMOJIS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => {
                            setItemForm((f) => ({ ...f, emoji }));
                            setEmojiPickerExpanded(false);
                          }}
                          className={`rounded-lg p-1.5 text-lg transition-all ${
                            itemForm.emoji === emoji
                              ? 'bg-brand-gold/20 ring-2 ring-brand-gold'
                              : 'hover:bg-brand-border'
                          }`}
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              }
            />
          </aside>
        </div>
      </div>
    </Modal>
  );
}
