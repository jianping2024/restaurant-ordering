'use client';

import type { Dispatch, SetStateAction } from 'react';
import { DECIMAL_INPUT_HTML_PROPS, normalizeDecimalInput } from '@mesa/shared';
import { Input } from '@/components/ui/Input';
import {
  MenuAvailabilityMatrixField,
  summarizeMenuBlockedAvailability,
  type MenuAvailabilityMatrixLabels,
} from '@/components/dashboard/MenuAvailabilityMatrixField';
import { MenuItemBuffetPricesField } from '@/components/dashboard/MenuItemBuffetPricesField';
import type { MenuTimeSlot } from '@/lib/menu-time-slot';
import type { Buffet } from '@/types';
import {
  MENU_ITEM_FIELD_META,
  type ItemForm,
  type MenuItemEditorFieldKey,
  type MenuItemValidationErrors,
  type MenuManagerMessages,
} from './menu-item-editor-form';

type Props = {
  form: ItemForm;
  setForm: Dispatch<SetStateAction<ItemForm>>;
  takeawayOrderingEnabled: boolean;
  buffets: Array<Pick<Buffet, 'id' | 'name' | 'is_active'>>;
  menuTimeSlots: MenuTimeSlot[];
  availabilityMatrixLabels: MenuAvailabilityMatrixLabels;
  defaultScheduleExpanded: boolean;
  setDefaultScheduleExpanded: Dispatch<SetStateAction<boolean>>;
  visibleErrors: MenuItemValidationErrors;
  onFieldBlur: (field: MenuItemEditorFieldKey) => void;
  onFieldChange: (field: MenuItemEditorFieldKey) => void;
  t: MenuManagerMessages;
};

export function MenuItemEditorPricingTab({
  form,
  setForm,
  takeawayOrderingEnabled,
  buffets,
  menuTimeSlots,
  availabilityMatrixLabels,
  defaultScheduleExpanded,
  setDefaultScheduleExpanded,
  visibleErrors,
  onFieldBlur,
  onFieldChange,
  t,
}: Props) {
  return (
    <div className="space-y-4">
      {takeawayOrderingEnabled ? (
        <div className="rounded-xl border border-brand-border/80 bg-brand-bg/40 p-3.5 space-y-3">
          <p className="text-sm font-medium text-brand-text">{t.salesModeLabel}</p>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['dine_in', t.salesModeDineIn, form.sales_dine_in],
                ['takeaway', t.salesModeSellable, form.sales_takeaway],
                ['packaging', t.salesModePackaging, form.sales_packaging],
              ] as const
            ).map(([chip, label, selected]) => (
              <button
                key={chip}
                type="button"
                onClick={() => {
                  setForm((f) => {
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
                  });
                  onFieldChange('takeaway_price');
                  onFieldChange('buffet_prices');
                }}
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
          {form.sales_takeaway ? (
            <Input
              id={MENU_ITEM_FIELD_META.takeaway_price.domId}
              label={t.takeawayPrice}
              {...DECIMAL_INPUT_HTML_PROPS}
              value={form.takeaway_price}
              aria-invalid={Boolean(visibleErrors.takeaway_price) || undefined}
              error={visibleErrors.takeaway_price}
              onBlur={() => onFieldBlur('takeaway_price')}
              onChange={(e) => {
                setForm((f) => ({
                  ...f,
                  takeaway_price: normalizeDecimalInput(e.target.value),
                }));
                onFieldChange('takeaway_price');
              }}
              placeholder="12.50"
            />
          ) : null}
          {form.sales_packaging ? (
            <p className="text-[12px] text-brand-text-muted">{t.salesModePackagingHint}</p>
          ) : null}
        </div>
      ) : null}

      {buffets.length > 0 && !form.sales_packaging && form.sales_dine_in ? (
        <div id={MENU_ITEM_FIELD_META.buffet_prices.domId}>
          <MenuItemBuffetPricesField
            buffets={buffets}
            rows={form.buffet_prices}
            onChange={(rows) => {
              setForm((f) => ({ ...f, buffet_prices: rows }));
              onFieldChange('buffet_prices');
            }}
            onPriceBlur={() => onFieldBlur('buffet_prices')}
            dishDefaultBlocked={form.blocked_availability}
            menuTimeSlots={menuTimeSlots}
            showErrors={Boolean(visibleErrors.buffet_prices)}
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
        </div>
      ) : null}

      <div className="rounded-xl border border-brand-border/80 bg-brand-bg/40 p-3.5 space-y-3">
        <p className="text-[12px] text-brand-text-muted leading-snug">{t.sushiLimitHint}</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
          <Input
            id={MENU_ITEM_FIELD_META.per_person_qty_limit.domId}
            label={t.perPersonQtyLimit}
            inputMode="numeric"
            value={form.per_person_qty_limit}
            aria-invalid={Boolean(visibleErrors.per_person_qty_limit) || undefined}
            error={visibleErrors.per_person_qty_limit}
            onBlur={() => onFieldBlur('per_person_qty_limit')}
            onChange={(e) => {
              setForm((f) => ({
                ...f,
                per_person_qty_limit: e.target.value.replace(/[^\d]/g, ''),
              }));
              onFieldChange('per_person_qty_limit');
              onFieldChange('over_limit_unit_price');
            }}
            placeholder={t.perPersonQtyLimitPlaceholder}
          />
          <Input
            id={MENU_ITEM_FIELD_META.over_limit_unit_price.domId}
            label={t.overLimitUnitPrice}
            {...DECIMAL_INPUT_HTML_PROPS}
            value={form.over_limit_unit_price}
            aria-invalid={Boolean(visibleErrors.over_limit_unit_price) || undefined}
            error={visibleErrors.over_limit_unit_price}
            onBlur={() => onFieldBlur('over_limit_unit_price')}
            onChange={(e) => {
              setForm((f) => ({
                ...f,
                over_limit_unit_price: normalizeDecimalInput(e.target.value),
              }));
              onFieldChange('over_limit_unit_price');
              onFieldChange('per_person_qty_limit');
            }}
            placeholder="0.00"
          />
        </div>
      </div>

      {menuTimeSlots.length > 0
        ? (() => {
            const defaultSummary = summarizeMenuBlockedAvailability(
              form.blocked_availability,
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
                    <span className="font-medium text-brand-text shrink-0">{t.itemTimeSlot}</span>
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
                      blocked={form.blocked_availability}
                      onChange={(next) => setForm((f) => ({ ...f, blocked_availability: next }))}
                      labels={availabilityMatrixLabels}
                    />
                  </div>
                ) : null}
              </div>
            );
          })()
        : null}
    </div>
  );
}
