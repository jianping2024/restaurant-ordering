'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Modal } from '@/components/ui/Modal';
import { ModalConfirmActions } from '@/components/ui/ModalConfirmActions';
import {
  EMPTY_MENU_ITEM_PHOTO_DRAFT,
  MenuItemPhotoField,
  type MenuItemPhotoDraft,
} from '@/components/dashboard/MenuItemPhotoField';
import { useLanguage } from '@/components/providers/LanguageProvider';
import {
  createMenuItemClient,
  mapMenuItemApiError,
  setMenuItemImageClient,
  updateMenuItemClient,
} from '@/lib/dashboard-menu-client';
import { getMessages } from '@/lib/i18n/messages';
import { getMenuCategoryLabel } from '@/lib/menu-admin';
import type { MenuChoiceGroup } from '@/lib/menu-choice-options';
import {
  buildMenuNotePresetEditorGroups,
  type MenuNotePreset,
  type MenuNotePresetGroup,
} from '@/lib/menu-note-presets';
import type { MenuBlockedAvailabilityEntry, MenuTimeSlot } from '@/lib/menu-time-slot';
import { getPrintStationDisplayName } from '@/lib/print-station-admin';
import { resolveEffectivePrintStationIds } from '@/lib/print-station-resolve';
import type { Buffet, MenuCategory, MenuItem, PrintStation } from '@/types';
import {
  buildItemFormFromMenuItem,
  buildMenuAvailabilityMatrixLabels,
  buildMenuItemSavePayload,
  defaultItemForm,
  DISH_EDITOR_TAB_LABELS,
  FOOD_EMOJIS,
  MENU_ITEM_FIELD_META,
  MENU_ITEM_VALIDATION_ORDER,
  validateMenuItemForm,
  type DishEditorLang,
  type DishEditorTab,
  type ItemForm,
  type MenuItemEditorFieldKey,
  type MenuItemValidationErrors,
} from './menu-item-editor/menu-item-editor-form';
import { MenuItemEditorBasicTab } from './menu-item-editor/MenuItemEditorBasicTab';
import { MenuItemEditorKitchenTab } from './menu-item-editor/MenuItemEditorKitchenTab';
import { MenuItemEditorOptionsTab } from './menu-item-editor/MenuItemEditorOptionsTab';
import { MenuItemEditorPricingTab } from './menu-item-editor/MenuItemEditorPricingTab';

const FORM_ELEMENT_ID = 'menu-item-editor-form';

export interface MenuItemEditorSavedResult {
  item: MenuItem;
  buffetPrices: Record<string, number>;
  buffetAvailability: Readonly<Record<string, readonly MenuBlockedAvailabilityEntry[] | null>>;
  isEdit: boolean;
}

interface MenuItemEditorModalProps {
  open: boolean;
  onClose: () => void;
  editingItem: MenuItem | null;
  defaultCategoryId: string;
  storeSlug: string;
  initialBuffetPrices: Record<string, number>;
  initialBuffetAvailability: Readonly<
    Record<string, readonly MenuBlockedAvailabilityEntry[] | null>
  >;
  canManageDishVideo: boolean;
  dishVideoPro: boolean;
  flavorHintsEnabled: boolean;
  takeawayOrderingEnabled: boolean;
  categories: MenuCategory[];
  items: MenuItem[];
  buffets: Array<Pick<Buffet, 'id' | 'name' | 'is_active'>>;
  menuTimeSlots: MenuTimeSlot[];
  choiceGroups: MenuChoiceGroup[];
  notePresetGroups: MenuNotePresetGroup[];
  notePresets: MenuNotePreset[];
  printStations: PrintStation[];
  onSaved: (result: MenuItemEditorSavedResult) => void;
  onManageChoiceGroups: () => void;
  onManageNotePresets: () => void;
}

function focusFieldControl(field: MenuItemEditorFieldKey) {
  window.requestAnimationFrame(() => {
    if (field === 'buffet_prices') {
      const invalidInput = document.querySelector<HTMLElement>(
        `#${FORM_ELEMENT_ID} [data-buffet-price-invalid="true"]`,
      );
      invalidInput?.focus();
      return;
    }
    const target = document.getElementById(MENU_ITEM_FIELD_META[field].domId);
    target?.focus();
  });
}

export function MenuItemEditorModal({
  open,
  onClose,
  editingItem,
  defaultCategoryId,
  storeSlug,
  initialBuffetPrices,
  initialBuffetAvailability,
  canManageDishVideo,
  dishVideoPro,
  flavorHintsEnabled,
  takeawayOrderingEnabled,
  categories,
  items,
  buffets,
  menuTimeSlots,
  choiceGroups,
  notePresetGroups,
  notePresets,
  printStations,
  onSaved,
  onManageChoiceGroups,
  onManageNotePresets,
}: MenuItemEditorModalProps) {
  const { lang } = useLanguage();
  const messages = getMessages(lang);
  const t = messages.menuManager;
  const proBadgeLabel = messages.premiumUpgrade.proBadge;

  const [form, setForm] = useState<ItemForm>(defaultItemForm);
  const [activeTab, setActiveTab] = useState<DishEditorTab>('basic');
  const [activeLang, setActiveLang] = useState<DishEditorLang>('pt');
  const [defaultScheduleExpanded, setDefaultScheduleExpanded] = useState(false);
  const [emojiPickerExpanded, setEmojiPickerExpanded] = useState(false);
  const [touched, setTouched] = useState<Partial<Record<MenuItemEditorFieldKey, boolean>>>({});
  const [photoDraft, setPhotoDraft] = useState<MenuItemPhotoDraft>(EMPTY_MENU_ITEM_PHOTO_DRAFT);
  const [photoFieldKey, setPhotoFieldKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState('');

  // Reset all modal-owned state cleanly on every open.
  useEffect(() => {
    if (!open) return;
    setForm(
      buildItemFormFromMenuItem({
        editingItem,
        defaultCategoryId,
        buffetPrices: initialBuffetPrices,
        buffetAvailability: initialBuffetAvailability,
      }),
    );
    setActiveTab('basic');
    setActiveLang('pt');
    setDefaultScheduleExpanded((editingItem?.blocked_availability?.length ?? 0) > 0);
    setEmojiPickerExpanded(false);
    setTouched({});
    setPhotoDraft(EMPTY_MENU_ITEM_PHOTO_DRAFT);
    setPhotoFieldKey((k) => k + 1);
    setSubmitError('');
    setSaving(false);
    // Reset only when opening or switching which dish is being edited.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingItem?.id, defaultCategoryId]);

  const availabilityMatrixLabels = useMemo(() => buildMenuAvailabilityMatrixLabels(t), [t]);
  const notePresetEditorGroups = useMemo(
    () => buildMenuNotePresetEditorGroups(notePresetGroups, notePresets),
    [notePresetGroups, notePresets],
  );
  const groupedCategoryOptions = useMemo(() => {
    const topCategories = categories
      .filter((c) => !c.parent_id && c.active)
      .sort((a, b) => a.sort_order - b.sort_order);
    const collectOptions = (
      parentId: string,
      depth: number,
    ): Array<MenuCategory & { depth: number }> =>
      categories
        .filter((c) => c.parent_id === parentId && c.active)
        .sort((a, b) => a.sort_order - b.sort_order)
        .flatMap((child) => [{ ...child, depth }, ...collectOptions(child.id, depth + 1)]);
    return topCategories.map((top) => ({
      top,
      children: collectOptions(top.id, 1),
    }));
  }, [categories]);

  const getCategoryLabel = (c: MenuCategory) => getMenuCategoryLabel(c, lang);
  const inheritStationName = useMemo(() => {
    const eff = resolveEffectivePrintStationIds([], form.category_id || null, categories);
    if (eff.length === 0) return null;
    const st = printStations.find((p) => p.id === eff[0]);
    return st ? getPrintStationDisplayName(st, lang) : eff[0]!;
  }, [form.category_id, categories, printStations, lang]);

  const validation = useMemo(
    () =>
      validateMenuItemForm({
        form,
        categories,
        items,
        editingItem,
        takeawayOrderingEnabled,
        labels: t,
      }),
    [form, categories, items, editingItem, takeawayOrderingEnabled, t],
  );

  const visibleErrors: MenuItemValidationErrors = useMemo(() => {
    const out: MenuItemValidationErrors = {};
    for (const key of MENU_ITEM_VALIDATION_ORDER) {
      if (touched[key] && validation.errors[key]) {
        out[key] = validation.errors[key];
      }
    }
    return out;
  }, [touched, validation.errors]);

  const onFieldBlur = (field: MenuItemEditorFieldKey) => {
    setTouched((prev) => (prev[field] ? prev : { ...prev, [field]: true }));
  };

  // Errors re-compute immediately on every form update; clear banner once form error is resolved.
  const onFieldChange = (field: MenuItemEditorFieldKey) => {
    if (submitError && !isImageError && field !== 'name_pt') {
      setSubmitError('');
    }
  };

  const isImageError = submitError === t.imageTooLarge || submitError === t.imageTypeInvalid;

  const handleSave = async () => {
    if (photoDraft.busy || saving) return;

    const allTouched: Partial<Record<MenuItemEditorFieldKey, boolean>> = {};
    for (const key of MENU_ITEM_VALIDATION_ORDER) {
      allTouched[key] = true;
    }
    setTouched(allTouched);

    if (validation.firstErrorField) {
      const meta = MENU_ITEM_FIELD_META[validation.firstErrorField];
      setActiveTab(meta.tab);
      if (meta.lang) setActiveLang(meta.lang);
      focusFieldControl(validation.firstErrorField);
      return;
    }

    setSaving(true);
    setSubmitError('');
    const itemInput = buildMenuItemSavePayload({
      form,
      editingItem,
      takeawayOrderingEnabled,
    });

    try {
      const saved = editingItem
        ? await updateMenuItemClient(storeSlug, editingItem.id, itemInput)
        : await createMenuItemClient(storeSlug, itemInput);
      if (!saved.ok) {
        setSubmitError(mapMenuItemApiError(saved.error, saved.message, t));
        return;
      }

      let row = saved.data.item;
      const { file, stripImage, video, stripVideo } = photoDraft;
      if (file || stripImage || video || stripVideo) {
        const imageResult = await setMenuItemImageClient(storeSlug, row.id, {
          file,
          stripImage,
          video,
          stripVideo,
        });
        if (!imageResult.ok) {
          setSubmitError(mapMenuItemApiError(imageResult.error, imageResult.message, t));
          return;
        }
        row = imageResult.data.item;
      }

      onSaved({
        item: row,
        buffetPrices: saved.data.buffet_prices,
        buffetAvailability: saved.data.buffet_availability,
        isEdit: Boolean(editingItem),
      });
    } catch {
      setSubmitError(t.saveFail);
    } finally {
      setSaving(false);
    }
  };

  const handleFormSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void handleSave();
  };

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
            onConfirm={() => void handleSave()}
            busy={saving}
            confirmDisabled={photoDraft.busy}
            confirmVariant="gold"
          />
        </div>
      }
    >
      <form
        id={FORM_ELEMENT_ID}
        noValidate
        onSubmit={handleFormSubmit}
        className="flex flex-col gap-5 lg:h-[min(36rem,68vh)]"
      >
        {/* Segmented 4-tab bar — single swipeable row on mobile, pinned above scroll on desktop */}
        <div
          role="tablist"
          className="flex shrink-0 flex-nowrap gap-1 overflow-x-auto rounded-xl border border-brand-border/80 bg-brand-bg/60 p-1 [scrollbar-width:none]"
        >
          {(['basic', 'pricing', 'options', 'kitchen'] as const).map((tabId) => {
            const active = activeTab === tabId;
            const hasErrorDot = MENU_ITEM_VALIDATION_ORDER.some(
              (key) => MENU_ITEM_FIELD_META[key].tab === tabId && Boolean(visibleErrors[key]),
            );
            return (
              <button
                key={tabId}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tabId)}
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
            {submitError && !isImageError ? (
              <p className="mesa-alert-danger text-sm px-4 py-2">{submitError}</p>
            ) : null}

            {activeTab === 'basic' ? (
              <MenuItemEditorBasicTab
                form={form}
                setForm={setForm}
                activeLang={activeLang}
                setActiveLang={setActiveLang}
                groupedCategoryOptions={groupedCategoryOptions}
                getCategoryLabel={getCategoryLabel}
                visibleErrors={visibleErrors}
                onFieldBlur={onFieldBlur}
                onFieldChange={onFieldChange}
                t={t}
              />
            ) : null}

            {activeTab === 'pricing' ? (
              <MenuItemEditorPricingTab
                form={form}
                setForm={setForm}
                takeawayOrderingEnabled={takeawayOrderingEnabled}
                buffets={buffets}
                menuTimeSlots={menuTimeSlots}
                availabilityMatrixLabels={availabilityMatrixLabels}
                defaultScheduleExpanded={defaultScheduleExpanded}
                setDefaultScheduleExpanded={setDefaultScheduleExpanded}
                visibleErrors={visibleErrors}
                onFieldBlur={onFieldBlur}
                onFieldChange={onFieldChange}
                t={t}
              />
            ) : null}

            {activeTab === 'options' ? (
              <MenuItemEditorOptionsTab
                form={form}
                setForm={setForm}
                editingItemId={editingItem?.id ?? null}
                lang={lang}
                t={t}
                choiceGroups={choiceGroups}
                categories={categories}
                items={items}
                notePresetEditorGroups={notePresetEditorGroups}
                flavorHintsEnabled={flavorHintsEnabled}
                onManageChoiceGroups={onManageChoiceGroups}
                onManageNotePresets={onManageNotePresets}
              />
            ) : null}

            {activeTab === 'kitchen' ? (
              <MenuItemEditorKitchenTab
                form={form}
                setForm={setForm}
                printStations={printStations}
                inheritStationName={inheritStationName}
                lang={lang}
                t={t}
              />
            ) : null}
          </div>

          {/* Right column: unified WYSIWYG cover card (always mounted; shown only on Basic tab on mobile) */}
          <aside
            className={`order-first lg:order-none lg:sticky lg:top-0 ${
              activeTab === 'basic' ? 'block' : 'hidden lg:block'
            }`}
          >
            <MenuItemPhotoField
              key={photoFieldKey}
              t={t}
              proBadgeLabel={proBadgeLabel}
              existing={editingItem}
              canManageDishVideo={canManageDishVideo}
              dishVideoPro={dishVideoPro}
              imageError={isImageError ? submitError : null}
              onImageError={setSubmitError}
              onDraftChange={setPhotoDraft}
              fallbackEmoji={form.emoji}
              cardFooter={
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-brand-ink">
                        {(form[`name_${activeLang}`] || form.name_pt || '—').trim()}
                      </p>
                      {form.item_code.trim() ? (
                        <p className="mt-0.5 font-mono text-[11px] text-brand-text-muted">
                          #{form.item_code.trim()}
                        </p>
                      ) : null}
                    </div>
                    <span className="shrink-0 text-sm font-bold tabular-nums text-brand-gold">
                      {form.price.trim() ? `€${form.price.trim()}` : '—'}
                    </span>
                  </div>
                  {form.is_vegetarian || form.sales_packaging ? (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {form.is_vegetarian ? (
                        <span className="mesa-badge-success text-[11px]">{t.vegetarianLabel}</span>
                      ) : null}
                      {form.sales_packaging ? (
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
                        {form.emoji}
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
                            setForm((f) => ({ ...f, emoji }));
                            setEmojiPickerExpanded(false);
                          }}
                          className={`rounded-lg p-1.5 text-lg transition-all ${
                            form.emoji === emoji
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
      </form>
    </Modal>
  );
}
