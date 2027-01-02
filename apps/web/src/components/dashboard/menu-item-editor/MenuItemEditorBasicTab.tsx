'use client';

import type { Dispatch, SetStateAction } from 'react';
import { DECIMAL_INPUT_HTML_PROPS, normalizeDecimalInput } from '@mesa/shared';
import { Input } from '@/components/ui/Input';
import { NativeSelect } from '@/components/ui/NativeSelect';
import { MENU_ITEM_CODE_MAX_LENGTH } from '@/lib/menu-print-label';
import { MENU_VAT_RATE_OPTIONS } from '@/lib/menu-vat-rate';
import type { MenuCategory } from '@/types';
import {
  DISH_EDITOR_LANGS,
  MENU_ITEM_FIELD_META,
  type DishEditorLang,
  type ItemForm,
  type MenuItemEditorFieldKey,
  type MenuItemValidationErrors,
  type MenuManagerMessages,
} from './menu-item-editor-form';

type Props = {
  form: ItemForm;
  setForm: Dispatch<SetStateAction<ItemForm>>;
  activeLang: DishEditorLang;
  setActiveLang: (lang: DishEditorLang) => void;
  groupedCategoryOptions: Array<{
    top: MenuCategory;
    children: Array<MenuCategory & { depth: number }>;
  }>;
  getCategoryLabel: (c: MenuCategory) => string;
  visibleErrors: MenuItemValidationErrors;
  onFieldBlur: (field: MenuItemEditorFieldKey) => void;
  onFieldChange: (field: MenuItemEditorFieldKey) => void;
  t: MenuManagerMessages;
};

export function MenuItemEditorBasicTab({
  form,
  setForm,
  activeLang,
  setActiveLang,
  groupedCategoryOptions,
  getCategoryLabel,
  visibleErrors,
  onFieldBlur,
  onFieldChange,
  t,
}: Props) {
  const handleLangSwitch = (nextLang: DishEditorLang) => {
    if (activeLang === 'pt' && nextLang !== 'pt') {
      onFieldBlur('name_pt');
    }
    setActiveLang(nextLang);
  };

  return (
    <div className="space-y-4">
      {/* Single-field PT / EN / ZH switcher replaces 6 stacked inputs */}
      <div className="rounded-xl border border-brand-border bg-brand-bg/30 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-lg border border-brand-border/80 bg-brand-bg/80 p-0.5 gap-0.5">
            {DISH_EDITOR_LANGS.map(({ id, label }) => {
              const active = activeLang === id;
              const filled = Boolean(form[`name_${id}`].trim());
              const hasPtError = id === 'pt' && Boolean(visibleErrors.name_pt);
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleLangSwitch(id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-brand-card text-brand-ink shadow-sm'
                      : 'text-brand-text-muted hover:text-brand-text'
                  }`}
                >
                  <span>{label}</span>
                  {hasPtError ? (
                    <span className="h-1.5 w-1.5 rounded-full bg-red-500" aria-hidden />
                  ) : filled ? (
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden />
                  ) : null}
                </button>
              );
            })}
          </div>
          <span className="text-[12px] text-brand-text-muted">
            {activeLang === 'pt' ? t.ptNameReq : activeLang === 'en' ? t.enName : t.zhName}
          </span>
        </div>
        {activeLang === 'pt' ? (
          <>
            <Input
              id={MENU_ITEM_FIELD_META.name_pt.domId}
              label={t.ptNameReq}
              value={form.name_pt}
              aria-invalid={Boolean(visibleErrors.name_pt) || undefined}
              error={visibleErrors.name_pt}
              onBlur={() => onFieldBlur('name_pt')}
              onChange={(e) => {
                setForm((f) => ({ ...f, name_pt: e.target.value }));
                onFieldChange('name_pt');
              }}
              placeholder="Bacalhau à Brás"
            />
            <Input
              label={t.ptDesc}
              value={form.description_pt}
              onChange={(e) => setForm((f) => ({ ...f, description_pt: e.target.value }))}
              placeholder="简短描述..."
            />
          </>
        ) : activeLang === 'en' ? (
          <>
            <Input
              label={t.enName}
              value={form.name_en}
              onChange={(e) => setForm((f) => ({ ...f, name_en: e.target.value }))}
              placeholder="Codfish à Brás"
            />
            <Input
              label={t.enDesc}
              value={form.description_en}
              onChange={(e) => setForm((f) => ({ ...f, description_en: e.target.value }))}
              placeholder="Short description..."
            />
          </>
        ) : (
          <>
            <Input
              label={t.zhName}
              value={form.name_zh}
              onChange={(e) => setForm((f) => ({ ...f, name_zh: e.target.value }))}
              placeholder="碎蛋鳕鱼"
            />
            <Input
              label={t.zhDesc}
              value={form.description_zh}
              onChange={(e) => setForm((f) => ({ ...f, description_zh: e.target.value }))}
              placeholder="中文描述..."
            />
          </>
        )}
      </div>

      {/* Category + Price + VAT in one balanced row */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 items-start">
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor={MENU_ITEM_FIELD_META.category_id.domId}
            className="text-sm text-brand-text-muted font-medium"
          >
            {t.category}
          </label>
          <NativeSelect
            id={MENU_ITEM_FIELD_META.category_id.domId}
            value={form.category_id}
            aria-invalid={Boolean(visibleErrors.category_id) || undefined}
            className={visibleErrors.category_id ? 'border-red-500' : undefined}
            onChange={(e) => {
              setForm((f) => ({ ...f, category_id: e.target.value }));
              onFieldBlur('category_id');
              onFieldChange('category_id');
            }}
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
          {visibleErrors.category_id ? (
            <p className="mesa-text-danger text-[13px]">{visibleErrors.category_id}</p>
          ) : null}
        </div>
        <Input
          id={MENU_ITEM_FIELD_META.price.domId}
          label={t.price}
          {...DECIMAL_INPUT_HTML_PROPS}
          value={form.price}
          aria-invalid={Boolean(visibleErrors.price) || undefined}
          error={visibleErrors.price}
          onBlur={() => onFieldBlur('price')}
          onChange={(e) => {
            setForm((f) => ({ ...f, price: normalizeDecimalInput(e.target.value) }));
            onFieldChange('price');
          }}
          placeholder="12.50"
        />
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor={MENU_ITEM_FIELD_META.vat_rate.domId}
            className="text-sm text-brand-text-muted font-medium"
          >
            {t.vatRate}
          </label>
          <NativeSelect
            id={MENU_ITEM_FIELD_META.vat_rate.domId}
            value={form.vat_rate}
            aria-invalid={Boolean(visibleErrors.vat_rate) || undefined}
            className={visibleErrors.vat_rate ? 'border-red-500' : undefined}
            onChange={(e) => {
              setForm((f) => ({ ...f, vat_rate: e.target.value }));
              onFieldBlur('vat_rate');
              onFieldChange('vat_rate');
            }}
          >
            {MENU_VAT_RATE_OPTIONS.map((rate) => (
              <option key={rate} value={String(rate)}>
                {t.vatRateOption.replace('{rate}', String(rate))}
              </option>
            ))}
          </NativeSelect>
          {visibleErrors.vat_rate ? (
            <p className="mesa-text-danger text-[13px]">{visibleErrors.vat_rate}</p>
          ) : null}
        </div>
      </div>

      {/* Item code + Vegetarian switch — matched label / control / hint baselines */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-start">
        <div>
          <Input
            id={MENU_ITEM_FIELD_META.item_code.domId}
            label={t.itemCode}
            value={form.item_code}
            maxLength={MENU_ITEM_CODE_MAX_LENGTH}
            aria-invalid={Boolean(visibleErrors.item_code) || undefined}
            error={visibleErrors.item_code}
            onBlur={() => onFieldBlur('item_code')}
            onChange={(e) => {
              setForm((f) => ({
                ...f,
                item_code: e.target.value.slice(0, MENU_ITEM_CODE_MAX_LENGTH),
              }));
              onFieldChange('item_code');
            }}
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
            aria-checked={form.is_vegetarian}
            onClick={() => setForm((f) => ({ ...f, is_vegetarian: !f.is_vegetarian }))}
            className={`flex h-[42px] w-full items-center justify-between rounded-xl border px-3.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold/40 ${
              form.is_vegetarian
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800'
                : 'border-brand-border bg-brand-card text-brand-text-muted hover:text-brand-text'
            }`}
          >
            <span>{t.vegetarianLabel}</span>
            <span
              aria-hidden="true"
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 ${
                form.is_vegetarian ? 'bg-emerald-500' : 'bg-brand-border'
              }`}
            >
              <span
                className={`block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-200 motion-reduce:transition-none ${
                  form.is_vegetarian ? 'translate-x-4' : 'translate-x-0'
                }`}
              />
            </span>
          </button>
          <p className="text-[12px] text-brand-text-muted mt-1">{t.vegetarianHint}</p>
        </div>
      </div>
    </div>
  );
}
