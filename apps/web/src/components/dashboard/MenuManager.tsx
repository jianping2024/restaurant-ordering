'use client';


import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DragDropContext, Droppable, Draggable, type DropResult } from '@hello-pangea/dnd';
import { Button, buttonClasses } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { Modal } from '@/components/ui/Modal';
import { ModalConfirmActions } from '@/components/ui/ModalConfirmActions';
import { Input } from '@/components/ui/Input';
import { NativeSelect } from '@/components/ui/NativeSelect';
import { MenuItemListThumb } from '@/components/dashboard/MenuItemListThumb';
import {
  isValidBuffetPriceDraft,
  MenuItemBuffetPricesField,
  type MenuItemBuffetPriceDraftRow,
} from '@/components/dashboard/MenuItemBuffetPricesField';
import {
  MenuAvailabilityMatrixField,
  summarizeMenuBlockedAvailability,
  type MenuAvailabilityMatrixLabels,
} from '@/components/dashboard/MenuAvailabilityMatrixField';
import type { MenuItemBuffetPriceMap } from '@/lib/instore-takeaway';
import {
  CATEGORY_TREE_LEAD,
  MenuCategorySortTree,
} from '@/components/dashboard/MenuCategorySortTree';
import { formatMenuCatalogItemLabel } from '@/lib/menu-item-display';
import { FORM_CONTROL_PLACEHOLDER_CLASS } from '@/lib/form-control-text';
import { DECIMAL_INPUT_HTML_PROPS, normalizeDecimalInput } from '@mesa/shared';
import type { Buffet, MenuCategory, MenuItem, PrintStation } from '@/types';
import type {
  MenuBlockedAvailabilityEntry,
  MenuItemBuffetAvailabilityMap,
  MenuTimeSlot,
} from '@/lib/menu-time-slot';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { getMessages } from '@/lib/i18n/messages';
import {
  DISH_VIDEO_EFFECT_MESSAGE_KEYS,
  menuItemDishVideoListEffectLabelKey,
  menuItemEligibleForDishVideoBatch,
  splitDishVideoBatchRunningTemplate,
  type DishVideoEffect,
} from '@/lib/menu-dish-video';
import { dishVideoEncodingSupported, encodeDishVideos } from '@/lib/menu-dish-video-encode';
import { resolveMenuImageDisplayUrl } from '@/lib/menu-image';
import {
  EMPTY_MENU_ITEM_PHOTO_DRAFT,
  MenuItemPhotoField,
  type MenuItemPhotoDraft,
} from '@/components/dashboard/MenuItemPhotoField';
import { DishVideoBatchModal } from '@/components/dashboard/DishVideoBatchModal';
import {
  buildMenuNotePresetEditorGroups,
  menuNotePresetLocalizedName,
  type MenuNotePreset,
  type MenuNotePresetGroup,
} from '@/lib/menu-note-presets';
import { ALLERGENS, ALLERGEN_SECTION_UI } from '@/lib/allergens';
import {
  FLAVORS,
  FLAVOR_SECTION_UI,
  flavorDraftPickBlocked,
  toggleFlavorCodeInDraft,
} from '@/lib/flavors';
import {
  mesaSelectionChipShellClass,
  mesaSelectionChipSoftClass,
} from '@/lib/mesa-selection-chip';
import { NotePresetsManager } from '@/components/dashboard/NotePresetsManager';
import { ChoiceGroupsManager } from '@/components/dashboard/ChoiceGroupsManager';
import { MenuItemOrderConfigFields } from '@/components/dashboard/MenuItemOrderConfigFields';
import {
  choiceBindingsForDishForm,
  type MenuChoiceBinding,
  type MenuChoiceGroup,
  type MenuChoiceOption,
} from '@/lib/menu-choice-options';
import type { MenuToppingBinding } from '@/lib/menu-topping-binding';
import {
  menuItemHasDuplicateCode,
  siblingCategoryHasDuplicateCode,
} from '@/lib/menu-code-uniqueness';
import {
  DEFAULT_MENU_VAT_RATE,
  isAllowedMenuVatRate,
  MENU_VAT_RATE_OPTIONS,
  normalizeMenuVatRate,
  parseMenuVatRate,
} from '@/lib/menu-vat-rate';
import {
  collectCategorySubtreeIds,
  getMenuCategoryLabel,
  itemMatchesSearch,
  MAX_MENU_CATEGORY_DEPTH,
} from '@/lib/menu-admin';
import { getPrintStationDisplayName } from '@/lib/print-station-admin';
import {
  canReorderVisibleMenuItems,
  compareMenuItemsForDisplay,
} from '@/lib/menu-item-order';
import { menuCategorySiblingsInScope } from '@/lib/menu-category-order';
import { applyOrderedSortOrders, moveIdInOrderedList } from '@/lib/sort-order';
import {
  categoryCodePathFromLeaf,
  MENU_ITEM_CODE_MAX_LENGTH,
  normalizeMenuItemCode,
} from '@/lib/menu-print-label';
import {
  normalizePrintStationIds,
  resolveEffectivePrintStationIds,
} from '@/lib/print-station-resolve';
import { MenuItemPrintStationPicker } from '@/components/dashboard/MenuItemPrintStationPicker';
import { PrintStationsManager } from '@/components/dashboard/PrintStationsManager';
import { RecommendedMenuItemsManager } from '@/components/dashboard/RecommendedMenuItemsManager';
import { SortOrderDragHandle } from '@/components/dashboard/SortOrderDragHandle';
import { SettingsPageHelp } from '@/components/dashboard/settings/SettingsPageHelp';
import {
  normalizeTakeawayRole,
  salesChannelsFromTakeawayRole,
  takeawayRoleFromSalesChannels,
  takeawayRoleNeedsTakeawayPrice,
} from '@/lib/instore-takeaway';
import {
  loadSavedMenuManagerTab,
  MENU_MANAGER_DEFAULT_TAB,
  menuManagerPath,
  resolveAllowedMenuManagerTab,
  saveMenuManagerTab,
  type MenuManagerTab,
} from '@/lib/menu-manager-tab-preference';
import { dashboardStickyToolbarShellClass } from '@/lib/waiter-staff-sticky-chrome';
import {
  batchSetMenuItemsAvailableClient,
  createMenuCategoryClient,
  createMenuItemClient,
  deleteMenuCategoryClient,
  deleteMenuItemClient,
  mapMenuCategoryApiError,
  mapMenuItemApiError,
  setMenuItemImageClient,
  reorderMenuCategoriesClient,
  reorderMenuItemsClient,
  updateMenuCategoryClient,
  updateMenuItemClient,
} from '@/lib/dashboard-menu-client';
import type { DishCouponUsage } from '@/lib/coupons/coupon-rules';
import { fillTemplate } from '@/lib/i18n/fill-template';

const FOOD_EMOJIS = ['🍽️', '🍞', '🥗', '🥣', '🐟', '🥚', '🍗', '🐙', '🥩', '🦆', '🫒', '🍷', '🍺', '💧', '☕', '🥧', '🍮', '🫕', '🥘', '🍲'];

/** Shared height/padding for dish-list search + category filter (matches form selects). */
const MENU_TOOLBAR_CONTROL =
  `w-full h-11 rounded-lg border border-brand-border bg-brand-card px-4 text-base text-brand-text ${FORM_CONTROL_PLACEHOLDER_CLASS} focus:outline-none focus:ring-2 focus:ring-brand-gold/50`;

interface MenuManagerProps {
  restaurantId: string;
  initialItems: MenuItem[];
  initialCategories: MenuCategory[];
  initialPrintStations: PrintStation[];
  initialRecommendedItemIds: string[];
  initialNotePresetGroups: MenuNotePresetGroup[];
  initialNotePresets: MenuNotePreset[];
  initialChoiceGroups: MenuChoiceGroup[];
  initialChoiceOptions: MenuChoiceOption[];
  initialTab?: MenuManagerTab;
  /** 出品档口 Tab + station CRUD; binding dropdowns stay with menu.view. */
  canManagePrintStations?: boolean;
  /** Pro `menu_dish_video` + `dashboard.menu.video.manage`. */
  canManageDishVideo?: boolean;
  /** Pro `menu_dish_video` effective (list ▶ badge, photo-change loss warning). */
  dishVideoPro?: boolean;
  /** Store feature menu_flavor_hints_enabled (default false). */
  flavorHintsEnabled?: boolean;
  /** Store feature takeaway_ordering (default false). */
  takeawayOrderingEnabled?: boolean;
  /** Slot choices for the dish form availability matrix; empty → no availability section. */
  menuTimeSlots: MenuTimeSlot[];
  /** Per-buffet dish prices (dish id → buffet id → price). */
  initialMenuItemBuffetPrices: MenuItemBuffetPriceMap;
  /** Per-buffet dish availability overrides (`null` = inherit dish default). */
  initialMenuItemBuffetAvailability: MenuItemBuffetAvailabilityMap;
  /** Buffets for the dish form「Buffet 价格」picker. */
  buffets: Array<Pick<Buffet, 'id' | 'name' | 'is_active'>>;
}

import type { UILanguage } from '@/lib/i18n';
type DishEditorTab = 'basic' | 'pricing' | 'options' | 'kitchen';
type DishEditorLang = 'pt' | 'en' | 'zh';

const DISH_EDITOR_TAB_LABELS: Record<UILanguage, Record<DishEditorTab, string>> = {
  zh: { basic: '基本信息', pricing: '销售与定价', options: '口味与加料', kitchen: '厨房与打印' },
  en: { basic: 'Basic Info', pricing: 'Sales & Pricing', options: 'Options & Tags', kitchen: 'Kitchen & Print' },
  pt: { basic: 'Info básica', pricing: 'Vendas e preços', options: 'Opções e notas', kitchen: 'Cozinha e impressão' },
  es: { basic: 'Info básica', pricing: 'Ventas y precios', options: 'Opciones y notas', kitchen: 'Cocina e impresión' },
  fr: { basic: 'Infos de base', pricing: 'Ventes et prix', options: 'Options et notes', kitchen: 'Cuisine et impression' },
  de: { basic: 'Basisinfos', pricing: 'Verkauf & Preise', options: 'Optionen & Notizen', kitchen: 'Küche & Druck' },
};

const DISH_EDITOR_LANGS: Array<{ id: DishEditorLang; label: string }> = [
  { id: 'pt', label: 'PT' },
  { id: 'en', label: 'EN' },
  { id: 'zh', label: 'ZH' },
];

type ItemForm = {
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

const defaultItemForm: ItemForm = {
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

type CategoryDraft = {
  name_pt: string;
  name_en: string;
  name_zh: string;
  item_code: string;
  print_station_id: string;
};

const defaultCategoryDraft: CategoryDraft = {
  name_pt: '',
  name_en: '',
  name_zh: '',
  item_code: '',
  print_station_id: '',
};

type ConfirmDialogState =
  | { open: false }
  | {
      open: true;
      title: string;
      message: string;
      intent: 'delete_item' | 'delete_category' | 'batch_available' | 'ack';
      itemId?: string;
      categoryId?: string;
      batchAvailable?: boolean;
      batchCount?: number;
      /** The message already names the coupons and campaigns for these dishes. */
      couponsConfirmed?: boolean;
    };

const NOTE_UI_TEXT: Record<
  import('@/lib/i18n').UILanguage,
  { title: string; hint: string }
> = {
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

export function MenuManager({
  restaurantId,
  initialItems,
  initialCategories,
  initialPrintStations,
  initialRecommendedItemIds,
  initialNotePresetGroups,
  initialNotePresets,
  initialChoiceGroups,
  initialChoiceOptions,
  initialTab = MENU_MANAGER_DEFAULT_TAB,
  canManagePrintStations = false,
  canManageDishVideo = false,
  dishVideoPro = false,
  flavorHintsEnabled = false,
  takeawayOrderingEnabled = false,
  menuTimeSlots,
  initialMenuItemBuffetPrices,
  initialMenuItemBuffetAvailability,
  buffets,
}: MenuManagerProps) {
  const { slug: storeSlug } = useDashboardStore();
  const { lang } = useLanguage();
  const t = getMessages(lang).menuManager;
  const hub = getMessages(lang).settingsHub;
  const ps = getMessages(lang).printStations;
  const router = useRouter();

  const [activeTab, setActiveTab] = useState<MenuManagerTab>(() =>
    resolveAllowedMenuManagerTab(initialTab, canManagePrintStations),
  );

  useEffect(() => {
    const urlTab = new URLSearchParams(window.location.search).get('tab');
    const preferred = urlTab ?? loadSavedMenuManagerTab(restaurantId) ?? MENU_MANAGER_DEFAULT_TAB;
    const allowed = resolveAllowedMenuManagerTab(preferred, canManagePrintStations);
    setActiveTab(allowed);
    saveMenuManagerTab(restaurantId, allowed);
    const path = menuManagerPath(storeSlug, allowed);
    const current = `${window.location.pathname}${window.location.search}`;
    if (current !== path) {
      router.replace(path, { scroll: false });
    }
  }, [restaurantId, router, canManagePrintStations, storeSlug]);

  const switchTab = (tab: MenuManagerTab) => {
    const allowed = resolveAllowedMenuManagerTab(tab, canManagePrintStations);
    setActiveTab(allowed);
    saveMenuManagerTab(restaurantId, allowed);
    router.replace(menuManagerPath(storeSlug, allowed), { scroll: false });
  };
  const [dishSearch, setDishSearch] = useState('');
  const [dishListError, setDishListError] = useState('');
  const [dishReorderBusy, setDishReorderBusy] = useState(false);
  const [deleteMigrateTargetId, setDeleteMigrateTargetId] = useState('');
  const [items, setItems] = useState<MenuItem[]>(initialItems);
  const [buffetPricesByItemId, setBuffetPricesByItemId] =
    useState<MenuItemBuffetPriceMap>(initialMenuItemBuffetPrices);
  const [buffetAvailabilityByItemId, setBuffetAvailabilityByItemId] =
    useState<MenuItemBuffetAvailabilityMap>(initialMenuItemBuffetAvailability);
  const [buffetPriceErrorsShown, setBuffetPriceErrorsShown] = useState(false);
  const [defaultScheduleExpanded, setDefaultScheduleExpanded] = useState(false);
  const availabilityMatrixLabels: MenuAvailabilityMatrixLabels = useMemo(
    () => ({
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
    }),
    [t],
  );
  const [categories, setCategories] = useState<MenuCategory[]>(initialCategories);
  const [printStations, setPrintStations] = useState<PrintStation[]>(initialPrintStations);
  const [recommendedItemIds, setRecommendedItemIds] = useState<string[]>(initialRecommendedItemIds);
  const [notePresetGroups, setNotePresetGroups] =
    useState<MenuNotePresetGroup[]>(initialNotePresetGroups);
  const [notePresets, setNotePresets] = useState<MenuNotePreset[]>(initialNotePresets);
  const [choiceGroups, setChoiceGroups] = useState<MenuChoiceGroup[]>(initialChoiceGroups);
  const [choiceOptions, setChoiceOptions] = useState<MenuChoiceOption[]>(initialChoiceOptions);

  const notePresetEditorGroups = useMemo(
    () => buildMenuNotePresetEditorGroups(notePresetGroups, notePresets),
    [notePresetGroups, notePresets],
  );

  useEffect(() => {
    setPrintStations(initialPrintStations);
  }, [initialPrintStations]);

  const [selectedTopCategoryId, setSelectedTopCategoryId] = useState('');
  const [selectedSubCategoryId, setSelectedSubCategoryId] = useState('');
  const [showAllMenuItemTypes, setShowAllMenuItemTypes] = useState(false);
  const [showUncategorizedOnly, setShowUncategorizedOnly] = useState(false);

  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [expandedCategoryKeys, setExpandedCategoryKeys] = useState<string[]>([]);
  const [categoryDraft, setCategoryDraft] = useState<CategoryDraft>(defaultCategoryDraft);
  const [categorySaving, setCategorySaving] = useState(false);
  const [categoryError, setCategoryError] = useState('');
  const [categoryReorderBusy, setCategoryReorderBusy] = useState(false);
  const [categoryPanelMode, setCategoryPanelMode] = useState<'none' | 'edit' | 'create-child' | 'create-root'>('none');

  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [itemEditorTab, setItemEditorTab] = useState<DishEditorTab>('basic');
  const [itemEditorLang, setItemEditorLang] = useState<DishEditorLang>('pt');
  const [emojiPickerExpanded, setEmojiPickerExpanded] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [itemForm, setItemForm] = useState<ItemForm>(defaultItemForm);
  const [itemSaving, setItemSaving] = useState(false);
  const [itemError, setItemError] = useState('');
  const [photoDraft, setPhotoDraft] = useState<MenuItemPhotoDraft>(EMPTY_MENU_ITEM_PHOTO_DRAFT);
  /** Remounts MenuItemPhotoField per modal open (fresh pick / effect / encode state). */
  const [photoFieldKey, setPhotoFieldKey] = useState(0);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState>({ open: false });
  const [confirmLoading, setConfirmLoading] = useState(false);
  const MAX_CATEGORY_DEPTH = MAX_MENU_CATEGORY_DEPTH;

  const noteUi = NOTE_UI_TEXT[lang];
  const allergenUi = ALLERGEN_SECTION_UI[lang];
  const flavorUi = FLAVOR_SECTION_UI[lang];

  const topCategories = useMemo(
    () => categories.filter((c) => !c.parent_id && c.active).sort((a, b) => a.sort_order - b.sort_order),
    [categories],
  );
  const selectedTopId = topCategories.some((c) => c.id === selectedTopCategoryId)
    ? selectedTopCategoryId
    : (topCategories[0]?.id || '');
  const descendantCategories = useMemo(() => {
    if (!selectedTopId) return [] as Array<MenuCategory & { depth: number }>;
    const collect = (parentId: string, depth: number): Array<MenuCategory & { depth: number }> =>
      categories
        .filter((c) => c.parent_id === parentId && c.active)
        .sort((a, b) => a.sort_order - b.sort_order)
        .flatMap((child) => [{ ...child, depth }, ...collect(child.id, depth + 1)]);
    return collect(selectedTopId, 1);
  }, [categories, selectedTopId]);
  const selectedSubId = selectedSubCategoryId && descendantCategories.some((c) => c.id === selectedSubCategoryId)
    ? selectedSubCategoryId
    : '';

  const itemListFilterValue = useMemo(() => {
    if (showUncategorizedOnly) return 'uncategorized';
    if (showAllMenuItemTypes) return 'all:menu';
    if (!selectedTopId) return '';
    return selectedSubId ? `cat:${selectedSubId}` : `top:${selectedTopId}`;
  }, [showUncategorizedOnly, showAllMenuItemTypes, selectedTopId, selectedSubId]);

  const handleItemListFilterChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      const v = e.target.value;
      if (!v) return;
      if (v === 'uncategorized') {
        setShowUncategorizedOnly(true);
        setShowAllMenuItemTypes(false);
        setSelectedSubCategoryId('');
        setSelectedTopCategoryId('');
        return;
      }
      if (v === 'all:menu') {
        setShowUncategorizedOnly(false);
        setShowAllMenuItemTypes(true);
        setSelectedSubCategoryId('');
        setSelectedTopCategoryId('');
        return;
      }
      if (v.startsWith('top:')) {
        setShowUncategorizedOnly(false);
        setShowAllMenuItemTypes(false);
        setSelectedTopCategoryId(v.slice(4));
        setSelectedSubCategoryId('');
        return;
      }
      if (v.startsWith('cat:')) {
        setShowUncategorizedOnly(false);
        setShowAllMenuItemTypes(false);
        const catId = v.slice(4);
        let topId = '';
        let cur: MenuCategory | undefined = categories.find((c) => c.id === catId);
        while (cur) {
          if (!cur.parent_id) {
            topId = cur.id;
            break;
          }
          const parentId = cur.parent_id;
          cur = categories.find((c) => c.id === parentId);
        }
        setSelectedTopCategoryId(topId);
        setSelectedSubCategoryId(catId);
      }
    },
    [categories],
  );

  const selectedCategory = categories.find((c) => c.id === selectedCategoryId) || null;

  const groupedCategoryOptions = useMemo(() => {
    const collectOptions = (parentId: string, depth: number): Array<MenuCategory & { depth: number }> =>
      categories
        .filter((c) => c.parent_id === parentId && c.active)
        .sort((a, b) => a.sort_order - b.sort_order)
        .flatMap((child) => [{ ...child, depth }, ...collectOptions(child.id, depth + 1)]);

    return topCategories.map((top) => ({
      top,
      children: collectOptions(top.id, 1),
    }));
  }, [categories, topCategories]);

  const categoryDepthMap = useMemo(() => {
    const depthMap = new Map<string, number>();
    const categoryById = new Map(categories.map((c) => [c.id, c]));
    const resolveDepth = (categoryId: string): number => {
      if (depthMap.has(categoryId)) return depthMap.get(categoryId)!;
      const category = categoryById.get(categoryId);
      if (!category) return 1;
      if (!category.parent_id) {
        depthMap.set(categoryId, 1);
        return 1;
      }
      const depth = resolveDepth(category.parent_id) + 1;
      depthMap.set(categoryId, depth);
      return depth;
    };
    categories.forEach((c) => {
      resolveDepth(c.id);
    });
    return depthMap;
  }, [categories]);

  useEffect(() => {
    if (!selectedCategoryId && topCategories[0]) setSelectedCategoryId(topCategories[0].id);
  }, [selectedCategoryId, topCategories]);

  useEffect(() => {
    setExpandedCategoryKeys((prev) => {
      const ids = topCategories.map((c) => c.id);
      if (ids.length === 0) return prev;
      const merged = new Set([...prev, ...ids]);
      return Array.from(merged);
    });
  }, [topCategories]);

  useEffect(() => {
    if (selectedCategory && categoryPanelMode === 'edit') {
      setCategoryDraft(categoryDraftFromRow(selectedCategory));
      setCategoryError('');
    } else if (!selectedCategory) {
      setCategoryDraft(defaultCategoryDraft);
    }
  }, [selectedCategory, categoryPanelMode]);

  useEffect(() => {
    if (categoryPanelMode === 'none') setCategoryError('');
  }, [categoryPanelMode]);

  const categoryDraftFromRow = (category: MenuCategory): CategoryDraft => ({
    name_pt: category.name_pt || '',
    name_en: category.name_en || '',
    name_zh: category.name_zh || '',
    item_code: category.item_code ?? '',
    print_station_id: category.print_station_id ?? '',
  });

  const getCategoryLabel = (c: MenuCategory) => getMenuCategoryLabel(c, lang);

  const getItemCategoryLine = (item: MenuItem): string => {
    const id = item.category_id;
    if (!id) return item.category?.trim() || t.uncategorized;
    const chain: MenuCategory[] = [];
    let cur: MenuCategory | undefined = categories.find((c) => c.id === id);
    while (cur) {
      chain.unshift(cur);
      const parentId = cur.parent_id;
      cur = parentId ? categories.find((c) => c.id === parentId) : undefined;
    }
    if (chain.length === 0) return item.category?.trim() || t.uncategorized;
    return chain
      .map((c) => {
        const label = getCategoryLabel(c);
        const code = c.item_code?.trim();
        return code ? `${label} [${code}]` : label;
      })
      .join(' · ');
  };

  const getEffectiveStationName = (item: MenuItem): string | null => {
    const eff = resolveEffectivePrintStationIds(
      item.print_station_ids,
      item.category_id ?? null,
      categories,
    );
    if (eff.length === 0) return null;
    return eff
      .map((id) => {
        const st = printStations.find((p) => p.id === id);
        return st ? getPrintStationDisplayName(st, lang) : id;
      })
      .join(' · ');
  };

  const inheritStationNameForForm = (categoryId: string): string | null => {
    const eff = resolveEffectivePrintStationIds([], categoryId || null, categories);
    if (eff.length === 0) return null;
    const st = printStations.find((p) => p.id === eff[0]);
    return st ? getPrintStationDisplayName(st, lang) : eff[0]!;
  };

  const filteredItems = useMemo(() => {
    const collectDescendants = (rootId: string): string[] => {
      const acc: string[] = [];
      const walk = (id: string) => {
        categories
          .filter((c) => c.parent_id === id && c.active)
          .forEach((child) => {
            acc.push(child.id);
            walk(child.id);
          });
      };
      walk(rootId);
      return acc;
    };

    return items.filter((item) => {
      if (itemListFilterValue === 'uncategorized') return !item.category_id;
      if (showAllMenuItemTypes) return true;
      if (!selectedTopId) return true;
      if (!item.category_id) return false;
      if (selectedSubId) return item.category_id === selectedSubId;
      if (item.category_id === selectedTopId) return true;
      const descendants = collectDescendants(selectedTopId);
      return descendants.includes(item.category_id);
    });
  }, [items, categories, selectedTopId, selectedSubId, showAllMenuItemTypes, itemListFilterValue]);

  const scopedDishItems = useMemo(
    () => filteredItems.filter((item) => itemMatchesSearch(item, dishSearch)),
    [filteredItems, dishSearch],
  );

  const canReorderDishes = useMemo(
    () => canReorderVisibleMenuItems(scopedDishItems, dishSearch),
    [scopedDishItems, dishSearch],
  );

  const visibleItems = useMemo(() => {
    if (canReorderDishes) {
      return [...scopedDishItems].sort(compareMenuItemsForDisplay);
    }
    return scopedDishItems;
  }, [scopedDishItems, canReorderDishes]);

  useEffect(() => {
    setDishListError('');
  }, [itemListFilterValue, dishSearch]);

  const resetImageUi = () => {
    setPhotoDraft(EMPTY_MENU_ITEM_PHOTO_DRAFT);
    setPhotoFieldKey((k) => k + 1);
  };

  const closeItemModal = () => {
    setItemModalOpen(false);
    setEditingItem(null);
    resetImageUi();
    setItemError('');
  };

  const openItemCreateModal = () => {
    const defaultCategoryId =
      showAllMenuItemTypes
        ? (topCategories[0]?.id || '')
        : (selectedSubId || selectedTopId || topCategories[0]?.id || '');
    setEditingItem(null);
    setItemForm({ ...defaultItemForm, category_id: defaultCategoryId });
    setBuffetPriceErrorsShown(false);
    setDefaultScheduleExpanded(false);
    setItemEditorTab('basic');
    setItemEditorLang('pt');
    setEmojiPickerExpanded(false);
    setItemError('');
    resetImageUi();
    setItemModalOpen(true);
  };

  const openItemEditModal = (item: MenuItem) => {
    setEditingItem(item);
    setItemForm({
      name_pt: item.name_pt,
      name_en: item.name_en || '',
      name_zh: item.name_zh || '',
      description_pt: item.description_pt || '',
      description_en: item.description_en || '',
      description_zh: item.description_zh || '',
      price: String(item.price),
      vat_rate: String(normalizeMenuVatRate(item.vat_rate)),
      category_id: item.category_id || '',
      item_code: item.item_code || '',
      print_station_ids: normalizePrintStationIds(item.print_station_ids),
      emoji: item.emoji,
      available: item.available,
      is_vegetarian: item.is_vegetarian === true,
      station_print_pt: item.station_print_pt !== false,
      station_print_en: item.station_print_en === true,
      station_print_zh: item.station_print_zh === true,
      note_preset_group_ids: item.note_preset_group_ids || [],
      allergen_codes: item.allergen_codes || [],
      flavor_codes: item.flavor_codes || [],
      choice_bindings: choiceBindingsForDishForm(item.choice_bindings || []),
      topping_binding: item.topping_binding ?? null,
      per_person_qty_limit:
        item.per_person_qty_limit != null ? String(item.per_person_qty_limit) : '',
      over_limit_unit_price:
        item.over_limit_unit_price != null ? String(item.over_limit_unit_price) : '',
      blocked_availability: [...(item.blocked_availability ?? [])],
      ...(() => {
        const channels = salesChannelsFromTakeawayRole(item.takeaway_role);
        return {
          sales_dine_in: channels.dineIn,
          sales_takeaway: channels.takeaway,
          sales_packaging: channels.packaging,
        };
      })(),
      takeaway_price:
        item.takeaway_price != null ? String(item.takeaway_price) : '',
      buffet_prices: Object.entries(buffetPricesByItemId[item.id] ?? {}).map(
        ([buffetId, price]) => {
          const override = buffetAvailabilityByItemId[item.id]?.[buffetId] ?? null;
          return {
            buffet_id: buffetId,
            price: String(price),
            blocked_availability: override ? [...override] : null,
          };
        },
      ),
    });
    setBuffetPriceErrorsShown(false);
    setDefaultScheduleExpanded((item.blocked_availability?.length ?? 0) > 0);
    setItemEditorTab('basic');
    setItemEditorLang('pt');
    setEmojiPickerExpanded(false);
    setItemError('');
    resetImageUi();
    setItemModalOpen(true);
  };

  /** Current filtered/searched list: has photo, no video yet (existing motion never enters batch). */
  const itemsEligibleDishVideoBatch = useMemo(
    () => (canManageDishVideo ? visibleItems.filter(menuItemEligibleForDishVideoBatch) : []),
    [canManageDishVideo, visibleItems],
  );
  const [dishVideoBatchOpen, setDishVideoBatchOpen] = useState(false);
  const [dishVideoBatchSnapshot, setDishVideoBatchSnapshot] = useState<MenuItem[]>([]);
  const [dishVideoBatch, setDishVideoBatch] = useState<{ done: number; total: number } | null>(null);
  const [dishVideoBatchNote, setDishVideoBatchNote] = useState('');
  /** Client-only probe (SSR has no WebCodecs) — avoids a hydration mismatch on the toolbar. */
  const [dishVideoEncodeReady, setDishVideoEncodeReady] = useState(false);
  useEffect(() => {
    setDishVideoEncodeReady(dishVideoEncodingSupported());
  }, []);

  const openDishVideoBatchModal = () => {
    if (dishVideoBatch || itemsEligibleDishVideoBatch.length === 0) return;
    setDishVideoBatchNote('');
    setDishVideoBatchSnapshot(itemsEligibleDishVideoBatch);
    setDishVideoBatchOpen(true);
  };

  /** Sequential encode + same save API; ids must be subset of the open-time snapshot. */
  const runDishVideoBatch = async (ids: string[], effect: DishVideoEffect) => {
    if (dishVideoBatch || ids.length === 0) return;
    const byId = new Map(dishVideoBatchSnapshot.map((item) => [item.id, item]));
    const todo = ids.map((id) => byId.get(id)).filter((item): item is MenuItem => Boolean(item));
    if (todo.length === 0) return;
    setDishVideoBatchOpen(false);
    setDishVideoBatchNote('');
    let ok = 0;
    let failed = 0;
    const effectLabel = t[DISH_VIDEO_EFFECT_MESSAGE_KEYS[effect].label];
    setDishVideoBatch({ done: 0, total: todo.length });
    for (let i = 0; i < todo.length; i++) {
      const item = todo[i];
      try {
        const photoUrl = resolveMenuImageDisplayUrl(item.image_url);
        if (!photoUrl) throw new Error('no_photo');
        const photo = await (await fetch(photoUrl)).blob();
        const encoded = await encodeDishVideos(photo, effect);
        const result = await setMenuItemImageClient(storeSlug, item.id, {
          video: { ...encoded, effect },
        });
        if (!result.ok) throw new Error(result.error);
        const row = result.data.item;
        setItems((prev) => prev.map((x) => (x.id === row.id ? row : x)));
        ok++;
      } catch {
        failed++;
      }
      setDishVideoBatch({ done: ok + failed, total: todo.length });
    }
    setDishVideoBatch(null);
    setDishVideoBatchSnapshot([]);
    setDishVideoBatchNote(
      failed === 0
        ? t.dishVideoBatchDone.replace('{n}', String(ok)).replace('{effect}', effectLabel)
        : t.dishVideoBatchPartial.replace('{ok}', String(ok)).replace('{failed}', String(failed)),
    );
  };

  const dishVideoBatchRunningParts = dishVideoBatch
    ? splitDishVideoBatchRunningTemplate(
        t.dishVideoBatchRunning,
        dishVideoBatch.done,
        dishVideoBatch.total,
      )
    : null;

  const isImageError = itemError === t.imageTooLarge || itemError === t.imageTypeInvalid;

  const saveItem = async () => {
    if (photoDraft.busy) return;
    if (!itemForm.name_pt.trim()) {
      setItemEditorTab('basic');
      setItemEditorLang('pt');
      return setItemError(t.ptNameRequired);
    }
    if (!itemForm.price || Number.isNaN(Number(itemForm.price))) {
      setItemEditorTab('basic');
      return setItemError(t.validPrice);
    }
    const vatRate = parseMenuVatRate(itemForm.vat_rate);
    if (vatRate === null || !isAllowedMenuVatRate(vatRate)) {
      setItemEditorTab('basic');
      return setItemError(t.vatRateRequired);
    }
    if (!itemForm.category_id) {
      setItemEditorTab('basic');
      return setItemError(t.categoryRequired);
    }
    const selectedCategoryRow = categories.find((c) => c.id === itemForm.category_id);
    if (!selectedCategoryRow) {
      setItemEditorTab('basic');
      return setItemError(t.categoryRequired);
    }

    const normalizedItemCode = normalizeMenuItemCode(itemForm.item_code);
    if (!normalizedItemCode) {
      setItemEditorTab('basic');
      setItemError(t.errItemCodeRequired);
      return;
    }
    if (menuItemHasDuplicateCode(items, normalizedItemCode, editingItem?.id)) {
      setItemEditorTab('basic');
      setItemError(t.errItemCodeDuplicate);
      return;
    }
    const salesRole = takeawayOrderingEnabled
      ? takeawayRoleFromSalesChannels({
          dineIn: itemForm.sales_dine_in,
          takeaway: itemForm.sales_takeaway,
          packaging: itemForm.sales_packaging,
        })
      : editingItem
        ? normalizeTakeawayRole(editingItem.takeaway_role)
        : ('none' as const);
    if (
      takeawayOrderingEnabled &&
      takeawayRoleNeedsTakeawayPrice(salesRole) &&
      (!itemForm.takeaway_price.trim() ||
        Number.isNaN(Number(itemForm.takeaway_price)) ||
        Number(itemForm.takeaway_price) < 0)
    ) {
      setItemEditorTab('pricing');
      return setItemError(t.validTakeawayPrice);
    }
    const sellsDineIn = salesRole === 'none' || salesRole === 'sellable';
    const buffetPriceRows = sellsDineIn ? itemForm.buffet_prices : [];
    if (buffetPriceRows.some((row) => !isValidBuffetPriceDraft(row.price))) {
      setBuffetPriceErrorsShown(true);
      setItemEditorTab('pricing');
      return setItemError(t.buffetPriceInvalid);
    }

    setItemSaving(true);
    setItemError('');
    const itemInput = {
      name_pt: itemForm.name_pt.trim(),
      name_en: itemForm.name_en.trim() || null,
      name_zh: itemForm.name_zh.trim() || null,
      description_pt: itemForm.description_pt.trim() || null,
      description_en: itemForm.description_en.trim() || null,
      description_zh: itemForm.description_zh.trim() || null,
      price: Number(itemForm.price),
      vat_rate: vatRate,
      category_id: selectedCategoryRow.id,
      emoji: itemForm.emoji,
      available: itemForm.available,
      is_vegetarian: itemForm.is_vegetarian,
      station_print_pt: itemForm.station_print_pt,
      station_print_en: itemForm.station_print_en && !!itemForm.name_en.trim(),
      station_print_zh: itemForm.station_print_zh && !!itemForm.name_zh.trim(),
      note_preset_group_ids: itemForm.note_preset_group_ids,
      allergen_codes: itemForm.allergen_codes,
      flavor_codes: itemForm.flavor_codes,
      choice_bindings: itemForm.choice_bindings,
      topping_binding: itemForm.topping_binding,
      print_station_ids: normalizePrintStationIds(itemForm.print_station_ids),
      item_code: normalizedItemCode,
      per_person_qty_limit: itemForm.per_person_qty_limit.trim()
        ? Number(itemForm.per_person_qty_limit)
        : null,
      over_limit_unit_price: itemForm.over_limit_unit_price.trim()
        ? Number(itemForm.over_limit_unit_price)
        : null,
      blocked_availability: itemForm.blocked_availability,
      takeaway_role: salesRole,
      takeaway_price: takeawayRoleNeedsTakeawayPrice(salesRole)
        ? Number(
            takeawayOrderingEnabled
              ? itemForm.takeaway_price
              // ui-guard-ignore: no-raw-takeaway-price editing raw form field, not channel display
              : (editingItem?.takeaway_price ?? itemForm.takeaway_price),
          )
        : null,
      buffet_prices: buffetPriceRows.map((row) => ({
        buffet_id: row.buffet_id,
        price: Number(row.price),
        blocked_availability: row.blocked_availability,
      })),
    };

    try {
      const saved = editingItem
        ? await updateMenuItemClient(storeSlug, editingItem.id, itemInput)
        : await createMenuItemClient(storeSlug, itemInput);
      if (!saved.ok) {
        setItemError(mapMenuItemApiError(saved.error, saved.message, t));
        return;
      }

      let row = saved.data.item;
      const savedBuffetPrices = saved.data.buffet_prices;
      const savedBuffetAvailability = saved.data.buffet_availability;
      setBuffetPricesByItemId((prev) => ({ ...prev, [row.id]: savedBuffetPrices }));
      setBuffetAvailabilityByItemId((prev) => ({ ...prev, [row.id]: savedBuffetAvailability }));
      const { file, stripImage, video, stripVideo } = photoDraft;
      if (file || stripImage || video || stripVideo) {
        const imageResult = await setMenuItemImageClient(storeSlug, row.id, { file, stripImage, video, stripVideo });
        if (!imageResult.ok) {
          setItemError(mapMenuItemApiError(imageResult.error, imageResult.message, t));
          return;
        }
        row = imageResult.data.item;
      }

      if (editingItem) setItems((prev) => prev.map((i) => (i.id === editingItem.id ? row : i)));
      else setItems((prev) => [...prev, row]);
      closeItemModal();
    } catch {
      setItemError(t.saveFail);
    } finally {
      setItemSaving(false);
    }
  };

  const deleteItem = async (item: MenuItem, couponsConfirmed: boolean) => {
    const result = await deleteMenuItemClient(storeSlug, item.id, couponsConfirmed);
    if (result.ok) {
      setItems((prev) => prev.filter((i) => i.id !== item.id));
      setRecommendedItemIds((prev) => prev.filter((id) => id !== item.id));
    }
    return result;
  };

  /** Dishes with live coupons: the same dialog asks once more, now naming them. */
  const askDeleteWithCoupons = (usage: DishCouponUsage) =>
    setConfirmDialog((prev) =>
      prev.open
        ? {
            ...prev,
            message: fillTemplate(t.deleteDishesWithCoupons, usage),
            couponsConfirmed: true,
          }
        : prev,
    );

  const setItemsAvailable = async (ids: string[], available: boolean) => {
    if (ids.length === 0) return;
    const result = await batchSetMenuItemsAvailableClient(storeSlug, ids, available);
    if (result.ok) {
      setItems((prev) => prev.map((i) => (ids.includes(i.id) ? { ...i, available } : i)));
    }
  };

  const toggleItemAvailable = async (item: MenuItem) => {
    await setItemsAvailable([item.id], !item.available);
  };

  const batchAvailable = async (available: boolean) => {
    await setItemsAvailable(
      visibleItems.map((i) => i.id),
      available,
    );
  };

  const openBatchConfirm = (available: boolean) => {
    if (visibleItems.length === 0) return;
    setConfirmDialog({
      open: true,
      intent: 'batch_available',
      title: available ? t.batchConfirmOnTitle : t.batchConfirmOffTitle,
      message: t.batchConfirmBody.replace('{count}', String(visibleItems.length)),
      batchAvailable: available,
      batchCount: visibleItems.length,
    });
  };

  const commitDishReorder = async (fromIndex: number, toIndex: number) => {
    const orderedIds = moveIdInOrderedList(
      visibleItems.map((row) => row.id),
      fromIndex,
      toIndex,
    );
    if (!orderedIds || dishReorderBusy) return;

    const previous = items;
    setDishListError('');
    setItems((prev) => applyOrderedSortOrders(prev, orderedIds));
    setDishReorderBusy(true);
    const result = await reorderMenuItemsClient(storeSlug, orderedIds);
    setDishReorderBusy(false);
    if (!result.ok) {
      setItems(previous);
      setDishListError(mapMenuItemApiError(result.error, result.message, t));
    }
  };

  const onDishDragEnd = (result: DropResult) => {
    if (!canReorderDishes || dishReorderBusy) return;
    if (!result.destination) return;
    if (result.source.index === result.destination.index) return;
    void commitDishReorder(result.source.index, result.destination.index);
  };

  const commitCategoryReorder = async (
    parentId: string | null,
    fromIndex: number,
    toIndex: number,
  ) => {
    const siblingIds = menuCategorySiblingsInScope(categories, parentId).map((row) => row.id);
    const orderedIds = moveIdInOrderedList(siblingIds, fromIndex, toIndex);
    if (!orderedIds || categoryReorderBusy) return;

    const previous = categories;
    setCategoryError('');
    setCategories((prev) => applyOrderedSortOrders(prev, orderedIds));
    setCategoryReorderBusy(true);
    const result = await reorderMenuCategoriesClient(storeSlug, parentId, orderedIds);
    setCategoryReorderBusy(false);
    if (!result.ok) {
      setCategories(previous);
      setCategoryError(mapMenuCategoryApiError(result.error, result.message, t));
    }
  };

  const createCategory = async (parentId: string | null) => {
    if (!categoryDraft.name_pt.trim()) {
      setCategoryError(t.ptNameRequired);
      return;
    }
    if (parentId) {
      const parentDepth = categoryDepthMap.get(parentId) || 1;
      if (parentDepth >= MAX_CATEGORY_DEPTH) {
        setCategoryError(
          t.depthExceeded.replace('{max}', String(MAX_CATEGORY_DEPTH)).replace('{depth}', String(parentDepth)),
        );
        return;
      }
    }
    const normalizedCode = normalizeMenuItemCode(categoryDraft.item_code);
    if (!normalizedCode) {
      setCategoryError(t.errCategoryCodeRequired);
      return;
    }
    if (siblingCategoryHasDuplicateCode(categories, parentId, normalizedCode)) {
      setCategoryError(t.errCategoryCodeDuplicate);
      return;
    }

    setCategorySaving(true);
    setCategoryError('');
    const result = await createMenuCategoryClient(storeSlug, {
      parent_id: parentId,
      name_pt: categoryDraft.name_pt.trim(),
      name_en: categoryDraft.name_en.trim() || null,
      name_zh: categoryDraft.name_zh.trim() || null,
      item_code: normalizedCode,
      print_station_id: categoryDraft.print_station_id || null,
    });
    setCategorySaving(false);
    if (!result.ok) {
      return setCategoryError(mapMenuCategoryApiError(result.error, result.message, t));
    }
    const data = result.data.category;
    setCategories((prev) => [...prev, data]);
    setSelectedCategoryId(data.id);
    if (parentId) {
      setExpandedCategoryKeys((prev) => {
        const merged = new Set([...prev, parentId]);
        return Array.from(merged);
      });
    }
    setCategoryDraft(defaultCategoryDraft);
    if (parentId) setCategoryPanelMode('none');
  };

  const updateSelectedCategory = async () => {
    if (!selectedCategory) return;
    if (!categoryDraft.name_pt.trim()) {
      setCategoryError(t.ptNameRequired);
      return;
    }
    const normalizedCode = normalizeMenuItemCode(categoryDraft.item_code);
    if (!normalizedCode) {
      setCategoryError(t.errCategoryCodeRequired);
      return;
    }
    const parentId = selectedCategory.parent_id ?? null;
    if (siblingCategoryHasDuplicateCode(categories, parentId, normalizedCode, selectedCategory.id)) {
      setCategoryError(t.errCategoryCodeDuplicate);
      return;
    }

    setCategorySaving(true);
    setCategoryError('');
    const result = await updateMenuCategoryClient(storeSlug, {
      category_id: selectedCategory.id,
      name_pt: categoryDraft.name_pt.trim(),
      name_en: categoryDraft.name_en.trim() || null,
      name_zh: categoryDraft.name_zh.trim() || null,
      item_code: normalizedCode,
      print_station_id: categoryDraft.print_station_id || null,
    });
    setCategorySaving(false);
    if (!result.ok) {
      return setCategoryError(mapMenuCategoryApiError(result.error, result.message, t));
    }
    const row = result.data.category;
    setCategories((prev) => prev.map((c) => (c.id === selectedCategory.id ? row : c)));
    setCategoryDraft(categoryDraftFromRow(row));
    setCategoryPanelMode('edit');
  };

  const deleteCategoryById = async (categoryId: string) => {
    const category = categories.find((c) => c.id === categoryId);
    if (!category) return;
    const subtreeIds = collectCategorySubtreeIds(category.id, categories);
    const childCategoryCount = subtreeIds.length - 1;
    const linkedItemCount = items.filter(
      (item) => item.category_id && subtreeIds.includes(item.category_id),
    ).length;

    const label = getCategoryLabel(category);
    const migrateCandidates = categories.filter(
      (c) => c.active && !subtreeIds.includes(c.id),
    );
    if (linkedItemCount > 0) {
      setDeleteMigrateTargetId(migrateCandidates[0]?.id ?? '');
      setConfirmDialog({
        open: true,
        intent: 'delete_category',
        title: t.deleteCategoryTitle,
        message: t.deleteCategoryWithDishes
          .replace('{name}', label)
          .replace('{count}', String(linkedItemCount))
          .replace('{childCount}', String(childCategoryCount)),
        categoryId: category.id,
      });
      return;
    }

    const emptyMsg =
      childCategoryCount > 0
        ? t.deleteCategoryNoDishesWithChildren
            .replace('{name}', label)
            .replace('{childCount}', String(childCategoryCount))
        : t.deleteCategoryNoDishes.replace('{name}', label);
    setConfirmDialog({
      open: true,
      intent: 'delete_category',
      title: t.deleteCategoryTitle,
      message: emptyMsg,
      categoryId: category.id,
    });
  };

  const confirmDeleteCategory = async (
    categoryId: string,
    mode: 'migrate' | 'delete_all',
    couponsConfirmed: boolean,
  ) => {
    const category = categories.find((c) => c.id === categoryId);
    if (!category) return { ok: false as const, error: 'category_not_found' };
    const subtreeIds = collectCategorySubtreeIds(category.id, categories);
    const subtreeSet = new Set(subtreeIds);
    const linkedInSubtree = items.filter(
      (item) => item.category_id && subtreeSet.has(item.category_id),
    );

    if (mode === 'migrate' && deleteMigrateTargetId) {
      if (subtreeSet.has(deleteMigrateTargetId)) {
        setCategoryError(t.errMigrateTargetInSubtree);
        return { ok: false as const, error: 'migrate_target_in_subtree' };
      }
    }

    const apiMode = linkedInSubtree.length === 0 ? 'empty' : mode;
    const result = await deleteMenuCategoryClient(storeSlug, {
      category_id: categoryId,
      mode: apiMode,
      migrate_target_id: apiMode === 'migrate' ? deleteMigrateTargetId : null,
      confirm_coupons: couponsConfirmed,
    });
    if (!result.ok) return result;

    if (apiMode === 'migrate' && deleteMigrateTargetId) {
      const target = categories.find((c) => c.id === deleteMigrateTargetId);
      if (target) {
        setItems((prev) =>
          prev.map((item) =>
            item.category_id && subtreeSet.has(item.category_id)
              ? {
                  ...item,
                  category_id: target.id,
                  category: target.name_pt,
                  category_en: target.name_en || target.name_pt,
                  category_zh: target.name_zh || target.name_pt,
                }
              : item,
          ),
        );
      }
    } else if (linkedInSubtree.length > 0) {
      setItems((prev) =>
        prev.filter((item) => !item.category_id || !subtreeSet.has(item.category_id)),
      );
    }

    setCategories((prev) => prev.filter((c) => !subtreeSet.has(c.id)));
    setSelectedCategoryId((prev) => (subtreeSet.has(prev) ? '' : prev));
    setCategoryPanelMode('none');
    return result;
  };

  const runConfirmAction = async () => {
    if (!confirmDialog.open) return;
    if (confirmDialog.intent === 'ack') {
      setConfirmDialog({ open: false });
      return;
    }
    setConfirmLoading(true);
    try {
      if (confirmDialog.intent === 'delete_item' && confirmDialog.itemId) {
        const item = items.find((i) => i.id === confirmDialog.itemId);
        if (!item) {
          setConfirmDialog({ open: false });
          return;
        }
        const result = await deleteItem(item, confirmDialog.couponsConfirmed === true);
        if (!result.ok) {
          if (result.coupon_usage) {
            askDeleteWithCoupons(result.coupon_usage);
            return;
          }
          setConfirmDialog({
            open: true,
            intent: 'ack',
            title: t.deleteBlockedTitle,
            message: mapMenuItemApiError(result.error, result.message, t),
          });
          return;
        }
        setConfirmDialog({ open: false });
        return;
      }
      if (confirmDialog.intent === 'batch_available' && confirmDialog.batchAvailable != null) {
        await batchAvailable(confirmDialog.batchAvailable);
      }
      setConfirmDialog({ open: false });
    } finally {
      setConfirmLoading(false);
    }
  };

  const runDeleteCategoryConfirm = async (mode: 'migrate' | 'delete_all') => {
    if (!confirmDialog.open || confirmDialog.intent !== 'delete_category' || !confirmDialog.categoryId) return;
    setConfirmLoading(true);
    try {
      const result = await confirmDeleteCategory(
        confirmDialog.categoryId,
        mode,
        confirmDialog.couponsConfirmed === true,
      );
      if (!result.ok) {
        if ('coupon_usage' in result && result.coupon_usage) {
          askDeleteWithCoupons(result.coupon_usage);
          return;
        }
        setConfirmDialog({
          open: true,
          intent: 'ack',
          title: t.deleteBlockedTitle,
          message: mapMenuCategoryApiError(result.error, result.message, t),
        });
        return;
      }
      setConfirmDialog({ open: false });
    } finally {
      setConfirmLoading(false);
    }
  };

  const deleteCategorySubtreeIds =
    confirmDialog.open && confirmDialog.intent === 'delete_category' && confirmDialog.categoryId
      ? collectCategorySubtreeIds(confirmDialog.categoryId, categories)
      : [];

  const deleteCategoryLinkedCount =
    confirmDialog.open && confirmDialog.intent === 'delete_category'
      ? items.filter(
          (i) => i.category_id && deleteCategorySubtreeIds.includes(i.category_id),
        ).length
      : 0;

  const deleteCategoryMigrateOptions =
    confirmDialog.open && confirmDialog.intent === 'delete_category' && confirmDialog.categoryId
      ? categories.filter(
          (c) => c.active && !deleteCategorySubtreeIds.includes(c.id),
        )
      : [];

  const openCategoryEdit = (category: MenuCategory) => {
    setSelectedCategoryId(category.id);
    setCategoryDraft(categoryDraftFromRow(category));
    setCategoryError('');
    setCategoryPanelMode('edit');
  };

  const categoryPreviewId =
    categoryPanelMode === 'edit' && selectedCategory
      ? selectedCategory.id
      : categoryPanelMode === 'create-child' && selectedCategory
        ? selectedCategory.id
        : null;

  const categoryCodePreview = useMemo(() => {
    if (!categoryPreviewId) return '';
    const path = categoryCodePathFromLeaf(categoryPreviewId, categories);
    const draftCode = normalizeMenuItemCode(categoryDraft.item_code);
    const withDraft = [...path];
    if (draftCode && categoryPanelMode === 'create-child') {
      withDraft.push(draftCode);
    } else if (draftCode && categoryPanelMode === 'edit' && selectedCategory) {
      const idx = withDraft.length - 1;
      if (idx >= 0) withDraft[idx] = draftCode;
      else withDraft.push(draftCode);
    }
    if (withDraft.length === 0) return '';
    return withDraft.join('-');
  }, [categoryPreviewId, categories, categoryDraft.item_code, categoryPanelMode, selectedCategory]);

  const hasRootCategories = menuCategorySiblingsInScope(categories, null).length > 0;

  return (
    <div className="w-full min-w-0 max-w-full">
      <div className="mb-6">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <p className="text-brand-text-muted text-sm">
            {t.total} {items.length} {t.items}
          </p>
          <SettingsPageHelp title={t.guideTitle} triggerLabel={hub.helpLabel}>
            <ol className="space-y-3 list-decimal list-outside pl-4 text-brand-text">
              <li>{t.guideStep1}</li>
              <li>{t.guideStep2}</li>
              <li>{t.guideStep3}</li>
              <li>{t.guideStep4}</li>
              <li>{t.guideStep5}</li>
            </ol>
          </SettingsPageHelp>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 mb-6">
        {canManagePrintStations ? (
          <button
            type="button"
            onClick={() => switchTab('stations')}
            className={`px-3 py-2 rounded-lg text-sm border transition-colors ${
              activeTab === 'stations'
                ? 'bg-brand-gold/15 border-brand-gold/40 text-brand-gold font-medium'
                : 'border-brand-border text-brand-text-muted hover:text-brand-text'
            }`}
          >
            {t.tabStations}
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => switchTab('categories')}
          className={`px-3 py-2 rounded-lg text-sm border transition-colors ${
            activeTab === 'categories'
              ? 'bg-brand-gold/15 border-brand-gold/40 text-brand-gold font-medium'
              : 'border-brand-border text-brand-text-muted hover:text-brand-text'
          }`}
        >
          {t.tabCategories}
        </button>
        <button
          type="button"
          onClick={() => switchTab('items')}
          className={`px-3 py-2 rounded-lg text-sm border transition-colors ${
            activeTab === 'items'
              ? 'bg-brand-gold/15 border-brand-gold/40 text-brand-gold font-medium'
              : 'border-brand-border text-brand-text-muted hover:text-brand-text'
          }`}
        >
          {t.tabItems}
        </button>
        <button
          type="button"
          onClick={() => switchTab('choice_groups')}
          className={`px-3 py-2 rounded-lg text-sm border transition-colors ${
            activeTab === 'choice_groups'
              ? 'bg-brand-gold/15 border-brand-gold/40 text-brand-gold font-medium'
              : 'border-brand-border text-brand-text-muted hover:text-brand-text'
          }`}
        >
          {t.tabChoiceGroups}
        </button>
        <button
          type="button"
          onClick={() => switchTab('note_presets')}
          className={`px-3 py-2 rounded-lg text-sm border transition-colors ${
            activeTab === 'note_presets'
              ? 'bg-brand-gold/15 border-brand-gold/40 text-brand-gold font-medium'
              : 'border-brand-border text-brand-text-muted hover:text-brand-text'
          }`}
        >
          {t.tabNotePresets}
        </button>
        <button
          type="button"
          onClick={() => switchTab('recommended')}
          className={`px-3 py-2 rounded-lg text-sm border transition-colors ${
            activeTab === 'recommended'
              ? 'bg-brand-gold/15 border-brand-gold/40 text-brand-gold font-medium'
              : 'border-brand-border text-brand-text-muted hover:text-brand-text'
          }`}
        >
          {t.tabRecommended}
        </button>
      </div>

      {canManagePrintStations && activeTab === 'stations' ? (
        <div>
          <div className="mb-4">
            <p className="text-[13px] text-brand-text-muted">{ps.hintShort}</p>
          </div>
          <PrintStationsManager
            restaurantId={restaurantId}
            initialStations={printStations}
            initialCategories={categories}
            initialItems={items}
            onStationsChange={setPrintStations}
          />
        </div>
      ) : activeTab === 'categories' ? (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(260px,360px)_minmax(0,1fr)] gap-4 min-w-0">
          <div className="bg-brand-card border border-brand-border rounded-2xl p-4 min-w-0">
            {categoryError ? (
              <p className="mesa-alert-danger text-sm px-3 py-2 mb-3">{categoryError}</p>
            ) : null}
            {!hasRootCategories ? (
              <p className="text-sm text-brand-text-muted">{t.pickNode}</p>
            ) : (
              <>
                <MenuCategorySortTree
                  categories={categories}
                  selectedCategoryId={selectedCategoryId}
                  expandedKeys={expandedCategoryKeys}
                  onExpandedKeysChange={setExpandedCategoryKeys}
                  depthById={categoryDepthMap}
                  maxDepth={MAX_CATEGORY_DEPTH}
                  reorderBusy={categoryReorderBusy}
                  getLabel={getCategoryLabel}
                  labels={{
                    sameLevelSort: t.categorySameLevelSort,
                    addChild: t.addChild,
                    edit: t.edit,
                    remove: t.remove,
                    addChildAction: t.addChildAction,
                    editAction: t.editAction,
                    deleteAction: t.deleteAction,
                    maxDepthTitle: t.maxDepthTitle,
                  }}
                  onSelect={openCategoryEdit}
                  onAddChild={(category) => {
                    setSelectedCategoryId(category.id);
                    setCategoryDraft(defaultCategoryDraft);
                    setCategoryPanelMode('create-child');
                  }}
                  onEdit={openCategoryEdit}
                  onDelete={(categoryId) => {
                    setSelectedCategoryId(categoryId);
                    void deleteCategoryById(categoryId);
                  }}
                  onReorder={(parentId, fromIndex, toIndex) => {
                    void commitCategoryReorder(parentId, fromIndex, toIndex);
                  }}
                />
                <button
                  type="button"
                  onClick={() => {
                    setCategoryDraft(defaultCategoryDraft);
                    setCategoryPanelMode('create-root');
                  }}
                  className="mt-2 flex w-full items-center text-left text-sm text-brand-text-muted hover:text-brand-gold transition-colors"
                  style={{ gap: CATEGORY_TREE_LEAD.gapPx }}
                >
                  <span
                    className="shrink-0"
                    style={{ width: CATEGORY_TREE_LEAD.expandPx }}
                    aria-hidden
                  />
                  <span
                    className="inline-flex shrink-0 items-center justify-center"
                    style={{ width: CATEGORY_TREE_LEAD.handlePx }}
                    aria-hidden
                  >
                    +
                  </span>
                  <span>{t.addRootShort}</span>
                </button>
              </>
            )}
          </div>

          <div className="bg-brand-card border border-brand-border rounded-2xl p-4 min-h-[min(320px,50vh)] min-w-0 max-w-full">
            {categoryPanelMode === 'none' || (categoryPanelMode !== 'create-root' && !selectedCategory) ? (
              <div className="flex flex-col items-center justify-center h-full min-h-[min(280px,45vh)] text-center px-2 py-8">
                <p className="text-sm text-brand-text-muted mb-5 max-w-sm">{t.panelEmpty}</p>
                <div className="flex flex-wrap gap-2 justify-center">
                  <Button
                    type="button"
                    onClick={() => {
                      setCategoryDraft(defaultCategoryDraft);
                      setCategoryPanelMode('create-root');
                    }}
                  >
                    {t.panelEmptyAddRoot}
                  </Button>
                  {canManagePrintStations ? (
                    <Button type="button" variant="outline" onClick={() => switchTab('stations')}>
                      {t.linkPrintStations}
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-brand-text font-medium">
                    {categoryPanelMode === 'edit'
                      ? t.editCategoryTitle
                      : categoryPanelMode === 'create-root'
                        ? t.addRootTitle
                        : t.addChildTitle}
                  </h3>
                  <Button variant="outline" size="sm" onClick={() => setCategoryPanelMode('none')}>
                    {t.close}
                  </Button>
                </div>
                {categoryPanelMode === 'create-child' && selectedCategory && (
                  <p className="text-[13px] text-brand-text-muted">
                    {t.parentCategory}：{getCategoryLabel(selectedCategory)}
                  </p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <Input
                    label="PT"
                    value={categoryDraft.name_pt}
                    onChange={(e) => setCategoryDraft((prev) => ({ ...prev, name_pt: e.target.value }))}
                    placeholder={categoryPanelMode === 'edit' || categoryPanelMode === 'create-root' ? 'Pratos' : 'Peixe'}
                  />
                  <Input
                    label="EN"
                    value={categoryDraft.name_en}
                    onChange={(e) => setCategoryDraft((prev) => ({ ...prev, name_en: e.target.value }))}
                    placeholder={categoryPanelMode === 'edit' || categoryPanelMode === 'create-root' ? 'Mains' : 'Fish'}
                  />
                  <Input
                    label="ZH"
                    value={categoryDraft.name_zh}
                    onChange={(e) => setCategoryDraft((prev) => ({ ...prev, name_zh: e.target.value }))}
                    placeholder={categoryPanelMode === 'edit' || categoryPanelMode === 'create-root' ? '主菜' : '鱼类'}
                  />
                </div>
                <div>
                  <Input
                    label={t.categoryCode}
                    value={categoryDraft.item_code}
                    maxLength={MENU_ITEM_CODE_MAX_LENGTH}
                    onChange={(e) =>
                      setCategoryDraft((prev) => ({
                        ...prev,
                        item_code: e.target.value.slice(0, MENU_ITEM_CODE_MAX_LENGTH),
                      }))
                    }
                    placeholder={t.categoryCodePlaceholder}
                  />
                  <p className="text-[12px] text-brand-text-muted mt-1">{t.categoryCodeHint}</p>
                  <p className="text-[12px] mt-2">
                    <span className="text-brand-text-muted">{t.categoryCodePrintPreview}: </span>
                    <span className="font-mono text-brand-gold">
                      {categoryCodePreview || t.categoryCodePrintPreviewEmpty}
                    </span>
                  </p>
                </div>
                <div>
                  <label className="text-sm text-brand-text-muted font-medium block mb-1.5">{t.categoryPrintStation}</label>
                  <NativeSelect
                    variant="field"
                    wrapperClassName="w-full max-w-md"
                    value={categoryDraft.print_station_id}
                    onChange={(e) =>
                      setCategoryDraft((prev) => ({ ...prev, print_station_id: e.target.value }))
                    }
                  >
                    <option value="">{t.printStationCategoryNone}</option>
                    {printStations.map((ps) => (
                      <option key={ps.id} value={ps.id}>
                        {getPrintStationDisplayName(ps, lang)}
                      </option>
                    ))}
                  </NativeSelect>
                  <p className="text-[12px] text-brand-text-muted mt-1">{t.categoryPrintStationHint}</p>
                </div>
                {categoryError && (
                  <p className="mesa-alert-danger text-sm px-4 py-2">{categoryError}</p>
                )}
                <div className="flex gap-2">
                  {categoryPanelMode === 'edit' ? (
                    <Button onClick={updateSelectedCategory} loading={categorySaving}>{t.saveEdit}</Button>
                  ) : categoryPanelMode === 'create-root' ? (
                    <Button onClick={() => createCategory(null)} loading={categorySaving}>{t.save}</Button>
                  ) : (
                    <Button onClick={() => selectedCategory && createCategory(selectedCategory.id)} loading={categorySaving}>{t.save}</Button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : activeTab === 'choice_groups' ? (
        <ChoiceGroupsManager
          groups={choiceGroups}
          options={choiceOptions}
          onChange={({ groups, options }) => {
            setChoiceGroups(groups);
            setChoiceOptions(options);
          }}
        />
      ) : activeTab === 'note_presets' ? (
        <NotePresetsManager
          groups={notePresetGroups}
          presets={notePresets}
          onChange={({ groups, presets }) => {
            setNotePresetGroups(groups);
            setNotePresets(presets);
          }}
        />
      ) : activeTab === 'recommended' ? (
        <RecommendedMenuItemsManager
          items={items}
          categories={categories}
          recommendedItemIds={recommendedItemIds}
          onRecommendedItemIdsChange={setRecommendedItemIds}
        />
      ) : (
        <>
          <div className={`${dashboardStickyToolbarShellClass} mb-3`}>
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <Button type="button" size="sm" onClick={openItemCreateModal}>
                + {t.addItem}
              </Button>
              {dishVideoBatchRunningParts ? (
                <div className="inline-flex flex-col gap-1 min-w-0">
                  <span
                    className={`${buttonClasses({ variant: 'outline', size: 'sm' })} cursor-wait opacity-90`}
                    aria-busy="true"
                    aria-live="polite"
                    aria-label={t.dishVideoBatchRunning
                      .replace('{done}', String(dishVideoBatchRunningParts.done))
                      .replace('{total}', String(dishVideoBatchRunningParts.total))}
                  >
                    <Spinner className="h-3.5 w-3.5" />
                    <span className="inline-flex items-baseline tabular-nums">
                      {dishVideoBatchRunningParts.before}
                      <span
                        className="inline-block text-right"
                        style={{ minWidth: `${dishVideoBatchRunningParts.digitSlots}ch` }}
                      >
                        {dishVideoBatchRunningParts.done}
                      </span>
                      {dishVideoBatchRunningParts.mid}
                      <span
                        className="inline-block text-right"
                        style={{ minWidth: `${dishVideoBatchRunningParts.digitSlots}ch` }}
                      >
                        {dishVideoBatchRunningParts.total}
                      </span>
                      {dishVideoBatchRunningParts.after}
                    </span>
                  </span>
                  <span
                    className="block h-1 w-full rounded-full bg-brand-border/50 overflow-hidden"
                    aria-hidden
                  >
                    <span
                      className="block h-full rounded-full bg-brand-gold transition-[width] duration-200 ease-out"
                      style={{
                        width: `${
                          dishVideoBatchRunningParts.total > 0
                            ? Math.round(
                                (dishVideoBatchRunningParts.done /
                                  dishVideoBatchRunningParts.total) *
                                  100,
                              )
                            : 0
                        }%`,
                      }}
                    />
                  </span>
                </div>
              ) : itemsEligibleDishVideoBatch.length > 0 && dishVideoEncodeReady ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={openDishVideoBatchModal}
                >
                  {`▶ ${t.dishVideoBatch.replace('{n}', String(itemsEligibleDishVideoBatch.length))}`}
                </Button>
              ) : null}
              {dishVideoBatchNote ? (
                <span className="text-[13px] text-brand-text-muted">{dishVideoBatchNote}</span>
              ) : null}
              {visibleItems.length > 0 ? (
                <>
                  <span className="h-4 w-px bg-brand-border shrink-0" aria-hidden />
                  <button
                    type="button"
                    onClick={() => openBatchConfirm(true)}
                    className="text-[13px] mesa-text-success hover:underline"
                  >
                    {t.allOn}
                  </button>
                  <button
                    type="button"
                    onClick={() => openBatchConfirm(false)}
                    className="text-[13px] mesa-text-danger hover:underline"
                  >
                    {t.allOff}
                  </button>
                </>
              ) : null}
            </div>
          </div>
          <div className="mb-4 flex flex-col gap-2.5">
            <div
              className={`grid gap-3 min-w-0 ${
                topCategories.length > 0 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
              }`}
            >
              <input
                id="menu-dish-search"
                type="search"
                value={dishSearch}
                onChange={(e) => setDishSearch(e.target.value)}
                placeholder={t.searchPlaceholder}
                aria-label={t.searchDishes}
                className={MENU_TOOLBAR_CONTROL}
              />
              {topCategories.length > 0 ? (
                <NativeSelect
                  id="menu-item-list-filter"
                  value={itemListFilterValue}
                  onChange={handleItemListFilterChange}
                  aria-label={t.filterDishList}
                  className={`${MENU_TOOLBAR_CONTROL} appearance-none pr-10 w-full min-w-0`}
                  wrapperClassName="min-w-0 w-full"
                  chevronClassName="right-3 opacity-70"
                >
                  <option value="all:menu">{t.filterAllTypes}</option>
                  <option value="uncategorized">{t.filterUncategorized}</option>
                  {groupedCategoryOptions.map(({ top, children }) => (
                    <optgroup key={top.id} label={getCategoryLabel(top)}>
                      <option value={`top:${top.id}`}>
                        {t.allInTopCategory.replace('{name}', getCategoryLabel(top))}
                      </option>
                      {children.map((c) => (
                        <option key={c.id} value={`cat:${c.id}`}>
                          {`${'\u00A0\u00A0'.repeat(Math.max(0, c.depth - 1))}${c.depth > 1 ? '▸ ' : ''}${getCategoryLabel(c)}`}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </NativeSelect>
              ) : null}
            </div>
            {visibleItems.length > 0 ? (
              <p className="text-[12px] text-brand-text-muted">
                {t.batchScopeHint.replace('{count}', String(visibleItems.length))}
              </p>
            ) : null}
            {dishListError ? <p className="mesa-alert-danger text-sm">{dishListError}</p> : null}
          </div>

          {visibleItems.length === 0 ? (
            <div className="bg-brand-card border border-brand-border rounded-2xl p-10 sm:p-12 text-center">
              <p className="text-brand-text-muted text-sm">
                {dishSearch.trim()
                  ? t.emptySearch
                  : showAllMenuItemTypes
                    ? t.emptyEntireMenu
                    : showUncategorizedOnly
                      ? t.filterUncategorized
                      : t.empty}
              </p>
            </div>
          ) : (
            <DragDropContext onDragEnd={onDishDragEnd}>
              <Droppable droppableId="menu-dish-reorder" isDropDisabled={!canReorderDishes || dishReorderBusy}>
                {(droppableProvided) => (
                  <div
                    ref={droppableProvided.innerRef}
                    {...droppableProvided.droppableProps}
                    className="space-y-1.5"
                  >
                    {visibleItems.map((item, index) => {
                      const catalogLabel = formatMenuCatalogItemLabel(item, lang);
                      const dishVideoEffectLabelKey = dishVideoPro
                        ? menuItemDishVideoListEffectLabelKey(item)
                        : null;
                      const dishVideoEffectLabel = dishVideoEffectLabelKey
                        ? t[dishVideoEffectLabelKey]
                        : undefined;
                      const nameEn = item.name_en?.trim() || t.listNameEmpty;
                      const nameZh = item.name_zh?.trim() || t.listNameEmpty;
                      const categoryLine = getItemCategoryLine(item);
                      const stationName = getEffectiveStationName(item);
                      const hoverTitle = [
                        catalogLabel,
                        `${t.listNamePt}: ${item.name_pt}`,
                        `${t.listNameEn}: ${nameEn}`,
                        `${t.listNameZh}: ${nameZh}`,
                      ].join(' · ');
                      const defaultAvailSummary =
                        menuTimeSlots.length > 0 && (item.blocked_availability?.length ?? 0) > 0
                          ? summarizeMenuBlockedAvailability(
                              item.blocked_availability ?? [],
                              menuTimeSlots,
                              availabilityMatrixLabels,
                            )
                          : null;
                      const timeSlotName =
                        defaultAvailSummary && defaultAvailSummary.kind !== 'all'
                          ? defaultAvailSummary.text
                          : null;
                      const metaTitle = [
                        `${t.itemType}: ${categoryLine}`,
                        stationName ? `${t.effectiveStationPrefix}: ${stationName}` : null,
                        timeSlotName ? `${t.itemTimeSlot}: ${timeSlotName}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ');
                      const dragDisabled = !canReorderDishes || dishReorderBusy;

                      return (
                        <Draggable
                          key={item.id}
                          draggableId={item.id}
                          index={index}
                          isDragDisabled={dragDisabled}
                        >
                          {(draggableProvided, snapshot) => (
                            <div
                              ref={draggableProvided.innerRef}
                              {...draggableProvided.draggableProps}
                              className={`bg-brand-card border rounded-lg px-2.5 py-2 sm:px-4 flex items-center gap-1.5 sm:gap-2 transition-shadow ${
                                item.available
                                  ? 'border-brand-border'
                                  : 'border-brand-border/70 bg-brand-bg/40'
                              } ${
                                snapshot.isDragging
                                  ? 'shadow-lg ring-1 ring-brand-gold/40 z-10'
                                  : ''
                              }`}
                              style={draggableProvided.draggableProps.style}
                            >
                              <div className="flex items-center gap-0.5 shrink-0">
                                {canReorderDishes ? (
                                  <SortOrderDragHandle
                                    label={t.dishSortOrderHint}
                                    disabled={dishReorderBusy}
                                    dragHandleProps={draggableProvided.dragHandleProps}
                                  />
                                ) : null}
                                <MenuItemListThumb
                                  item={item}
                                  videoBadgeLabel={dishVideoEffectLabel}
                                />
                              </div>
                              <div className="flex-1 min-w-0 flex flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-4">
                                <div className="min-w-0 flex-1">
                                  <p
                                    className="min-w-0 text-sm font-medium text-brand-text truncate"
                                    title={hoverTitle}
                                  >
                                    {catalogLabel}
                                  </p>
                                  <p
                                    className="text-[11px] text-brand-text-muted truncate mt-0.5"
                                    title={metaTitle}
                                  >
                                    <span className="text-brand-text-muted/70">{t.itemType}:</span>{' '}
                                    {categoryLine}
                                    {stationName ? (
                                      <>
                                        <span className="mx-1 text-brand-border">·</span>
                                        <span className="text-brand-text-muted/70">
                                          {t.effectiveStationPrefix}:
                                        </span>{' '}
                                        {stationName}
                                      </>
                                    ) : null}
                                    {dishVideoEffectLabel ? (
                                      <span
                                        className="ml-1 inline-flex max-w-[7.5rem] truncate align-middle text-[10px] px-1 py-px rounded border border-brand-border/70 text-brand-text-muted leading-tight"
                                        title={dishVideoEffectLabel}
                                      >
                                        {dishVideoEffectLabel}
                                      </span>
                                    ) : null}
                                    {timeSlotName ? (
                                      <>
                                        <span className="mx-1 text-brand-border">·</span>
                                        <span className="text-brand-text-muted/70">
                                          {t.itemTimeSlot}:
                                        </span>{' '}
                                        {timeSlotName}
                                      </>
                                    ) : null}
                                  </p>
                                </div>
                                <div className="flex items-center gap-3 sm:justify-end shrink-0 pt-0.5 sm:pt-0">
                                  {!item.available ? (
                                    <span className="mesa-badge-danger text-[10px] px-1 py-px rounded shrink-0 leading-tight">
                                      {t.unavailableBadge}
                                    </span>
                                  ) : null}
                                  <span className="mesa-money text-brand-gold font-medium text-sm tabular-nums whitespace-nowrap">
                                    €{item.price.toFixed(2)}
                                  </span>
                                  <span className="text-brand-text-muted text-xs tabular-nums whitespace-nowrap hidden sm:inline">
                                    {t.vatRateShort.replace(
                                      '{rate}',
                                      String(normalizeMenuVatRate(item.vat_rate)),
                                    )}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => toggleItemAvailable(item)}
                                    className={`relative w-7 h-3.5 rounded-full transition-colors shrink-0 mr-1.5 ${item.available ? 'bg-green-500' : 'bg-brand-border'}`}
                                    title={
                                      item.available
                                        ? t.toggleAvailableTitle
                                        : t.toggleUnavailableTitle
                                    }
                                    aria-label={
                                      item.available
                                        ? t.toggleAvailableTitle
                                        : t.toggleUnavailableTitle
                                    }
                                  >
                                    <span
                                      className={`absolute top-0.5 w-2.5 h-2.5 rounded-full bg-brand-card border border-brand-border shadow-sm transition-transform ${
                                        item.available
                                          ? 'translate-x-[14px]'
                                          : 'translate-x-0.5'
                                      }`}
                                    />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openItemEditModal(item)}
                                    className="text-xs sm:text-sm text-brand-text-muted hover:text-brand-gold transition-colors whitespace-nowrap p-0 leading-none"
                                  >
                                    {t.editAction}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setConfirmDialog({
                                        open: true,
                                        intent: 'delete_item',
                                        title: t.deleteConfirm,
                                        message: `${t.deleteConfirm} "${item.name_pt}"?`,
                                        itemId: item.id,
                                      })
                                    }
                                    className="text-xs sm:text-sm text-brand-text-muted hover:text-status-danger transition-colors whitespace-nowrap p-0 leading-none"
                                  >
                                    {t.deleteAction}
                                  </button>
                                </div>
                              </div>
                            </div>
                          )}
                        </Draggable>
                      );
                    })}
                    {droppableProvided.placeholder}
                  </div>
                )}
              </Droppable>
            </DragDropContext>
          )}
          {canReorderDishes && visibleItems.length > 0 ? (
            <p className="text-[12px] text-brand-text-muted mt-2">{t.dishSortOrderHint}</p>
          ) : null}
        </>
      )}

      <Modal
        open={itemModalOpen}
        onClose={closeItemModal}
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
              onCancel={closeItemModal}
              onConfirm={() => void saveItem()}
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
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden />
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
                        onChange={(e) =>
                          setItemForm((f) => ({ ...f, vat_rate: e.target.value }))
                        }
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
                        <p className="text-[12px] text-brand-text-muted">{t.salesModePackagingHint}</p>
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
                    <p className="text-[12px] text-brand-text-muted leading-snug">{t.sushiLimitHint}</p>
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

                  {menuTimeSlots.length > 0 ? (
                    (() => {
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
                  ) : null}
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
                    onManageChoiceGroups={() => {
                      closeItemModal();
                      switchTab('choice_groups');
                    }}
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
                        onClick={() => {
                          closeItemModal();
                          switchTab('note_presets');
                        }}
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
                      <p className="text-sm font-medium text-brand-text">
                        {t.stationPrintCheckbox}
                      </p>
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
                proBadgeLabel={getMessages(lang).premiumUpgrade.proBadge}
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

      <DishVideoBatchModal
        open={dishVideoBatchOpen}
        onClose={() => setDishVideoBatchOpen(false)}
        candidates={dishVideoBatchSnapshot}
        lang={lang}
        t={t}
        onConfirm={(ids, effect) => {
          void runDishVideoBatch(ids, effect);
        }}
      />

      <Modal
        open={confirmDialog.open}
        onClose={() => {
          if (!confirmLoading) setConfirmDialog({ open: false });
        }}
        title={confirmDialog.open ? confirmDialog.title : ''}
        size="md"
      >
        {confirmDialog.open && (
          <div className="space-y-4">
            <p className="text-sm text-brand-text">{confirmDialog.message}</p>
            {confirmDialog.intent === 'delete_category' && deleteCategoryLinkedCount > 0 && (
              <div>
                <label className="text-sm text-brand-text-muted font-medium block mb-1.5">
                  {t.migrateDishesTo}
                </label>
                <NativeSelect
                  value={deleteMigrateTargetId}
                  onChange={(e) => setDeleteMigrateTargetId(e.target.value)}
                >
                  {deleteCategoryMigrateOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {getCategoryLabel(c)}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              {confirmDialog.intent !== 'ack' ? ( // ui-guard-ignore: no-button-disabled-without-loading cancel button locked while confirm action runs
                <Button variant="outline" onClick={() => setConfirmDialog({ open: false })} disabled={confirmLoading}>
                  {t.cancel}
                </Button>
              ) : null}
              {confirmDialog.intent === 'ack' ? (
                <Button onClick={() => setConfirmDialog({ open: false })}>{t.confirm}</Button>
              ) : confirmDialog.intent === 'delete_category' && confirmDialog.categoryId ? (
                <>
                  {deleteCategoryLinkedCount > 0 ? (
                    <>
                      <Button
                        onClick={() => runDeleteCategoryConfirm('migrate')}
                        loading={confirmLoading}
                        disabled={!deleteMigrateTargetId}
                      >
                        {t.deleteCategoryOnly}
                      </Button>
                      <Button variant="danger" onClick={() => runDeleteCategoryConfirm('delete_all')} loading={confirmLoading}>
                        {t.deleteCategoryAndDishes}
                      </Button>
                    </>
                  ) : (
                    <Button variant="danger" onClick={() => runDeleteCategoryConfirm('delete_all')} loading={confirmLoading}>
                      {t.confirm}
                    </Button>
                  )}
                </>
              ) : (
                <Button variant="danger" onClick={runConfirmAction} loading={confirmLoading}>
                  {t.confirm}
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>

    </div>
  );
}
