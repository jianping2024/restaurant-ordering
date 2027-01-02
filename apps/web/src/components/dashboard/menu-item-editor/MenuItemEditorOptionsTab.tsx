'use client';

import type { Dispatch, SetStateAction } from 'react';
import { MenuItemOrderConfigFields } from '@/components/dashboard/MenuItemOrderConfigFields';
import { ALLERGENS, ALLERGEN_SECTION_UI } from '@/lib/allergens';
import {
  FLAVORS,
  FLAVOR_SECTION_UI,
  flavorDraftPickBlocked,
  toggleFlavorCodeInDraft,
} from '@/lib/flavors';
import type { UILanguage } from '@/lib/i18n';
import {
  mesaSelectionChipShellClass,
  mesaSelectionChipSoftClass,
} from '@/lib/mesa-selection-chip';
import type { MenuChoiceGroup } from '@/lib/menu-choice-options';
import {
  menuNotePresetLocalizedName,
  type buildMenuNotePresetEditorGroups,
} from '@/lib/menu-note-presets';
import type { MenuCategory, MenuItem } from '@/types';
import { NOTE_UI_TEXT, type ItemForm, type MenuManagerMessages } from './menu-item-editor-form';

type Props = {
  form: ItemForm;
  setForm: Dispatch<SetStateAction<ItemForm>>;
  editingItemId: string | null;
  lang: UILanguage;
  t: MenuManagerMessages;
  choiceGroups: MenuChoiceGroup[];
  categories: MenuCategory[];
  items: MenuItem[];
  notePresetEditorGroups: ReturnType<typeof buildMenuNotePresetEditorGroups>;
  flavorHintsEnabled: boolean;
  onManageChoiceGroups: () => void;
  onManageNotePresets: () => void;
};

export function MenuItemEditorOptionsTab({
  form,
  setForm,
  editingItemId,
  lang,
  t,
  choiceGroups,
  categories,
  items,
  notePresetEditorGroups,
  flavorHintsEnabled,
  onManageChoiceGroups,
  onManageNotePresets,
}: Props) {
  const noteUi = NOTE_UI_TEXT[lang];
  const allergenUi = ALLERGEN_SECTION_UI[lang];
  const flavorUi = FLAVOR_SECTION_UI[lang];

  return (
    <div className="space-y-4">
      <MenuItemOrderConfigFields
        lang={lang}
        groups={choiceGroups}
        categories={categories}
        items={items}
        editingItemId={editingItemId}
        choiceBindings={form.choice_bindings}
        toppingBinding={form.topping_binding}
        onChoiceBindingsChange={(choice_bindings) => setForm((f) => ({ ...f, choice_bindings }))}
        onToppingBindingChange={(topping_binding) => setForm((f) => ({ ...f, topping_binding }))}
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
              const checked = form.note_preset_group_ids.includes(group.id);
              return (
                <button
                  key={group.id}
                  type="button"
                  onClick={() =>
                    setForm((prev) => ({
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
            const checked = form.allergen_codes.includes(allergen.code);
            return (
              <button
                key={allergen.code}
                type="button"
                onClick={() =>
                  setForm((prev) => ({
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
              const checked = form.flavor_codes.includes(flavor.code);
              const blocked = flavorDraftPickBlocked(form.flavor_codes, flavor.code);
              return (
                <button
                  key={flavor.code}
                  type="button"
                  disabled={blocked}
                  onClick={() =>
                    setForm((prev) => ({
                      ...prev,
                      flavor_codes: toggleFlavorCodeInDraft(prev.flavor_codes, flavor.code),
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
  );
}
