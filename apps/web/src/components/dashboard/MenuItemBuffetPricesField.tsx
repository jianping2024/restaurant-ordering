'use client';

import { useState } from 'react';
import {
  MenuAvailabilityMatrixField,
  summarizeMenuBlockedAvailability,
  type MenuAvailabilityMatrixLabels,
} from '@/components/dashboard/MenuAvailabilityMatrixField';
import { RowRemoveIconButton } from '@/components/menu/RowRemoveIconButton';
import { NativeSelect } from '@/components/ui/NativeSelect';
import {
  mesaSelectionChipShellClass,
  mesaSelectionChipSoftClass,
} from '@/lib/mesa-selection-chip';
import { isValidBuffetPriceDraft } from '@/components/dashboard/menu-item-editor/menu-item-editor-form';
import { DECIMAL_INPUT_HTML_PROPS, normalizeDecimalInput } from '@mesa/shared';
import type { MenuBlockedAvailabilityEntry, MenuTimeSlot } from '@/lib/menu-time-slot';
import type { Buffet } from '@/types';

/**
 * Dish form draft row:
 * - `price` kept as typed text until save
 * - `blocked_availability`: `null` = inherit dish default; array = explicit per-buffet override
 */
export type MenuItemBuffetPriceDraftRow = {
  buffet_id: string;
  price: string;
  blocked_availability: MenuBlockedAvailabilityEntry[] | null;
};

type Labels = {
  title: string;
  hint: string;
  /** Guest QR menu narrowing notice (staff ordering unaffected). */
  guestMenuHint: string;
  buffetLabel: string;
  add: string;
  remove: string;
  invalid: string;
  inactiveSuffix: string;
  availabilityLabel: string;
  availabilityInherit: string;
  availabilityCustom: string;
  availabilityInheritBadge: string;
  availabilityCustomBadge: string;
  availabilityInheritHint: string;
  availabilityExpand: string;
  availabilityCollapse: string;
  matrix: MenuAvailabilityMatrixLabels;
};

type Props = {
  buffets: Array<Pick<Buffet, 'id' | 'name' | 'is_active'>>;
  rows: MenuItemBuffetPriceDraftRow[];
  onChange: (rows: MenuItemBuffetPriceDraftRow[]) => void;
  /** Dish default blocked schedule (shown when a buffet row inherits default). */
  dishDefaultBlocked: readonly MenuBlockedAvailabilityEntry[];
  /** Restaurant time slots; when empty, per-buffet availability bar is hidden. */
  menuTimeSlots: readonly MenuTimeSlot[];
  /** Show the「价格须 ≥ 0」state on rows that fail {@link isValidBuffetPriceDraft}. */
  showErrors: boolean;
  /** Called when any buffet price input loses focus (for immediate inline validation). */
  onPriceBlur?: () => void;
  labels: Labels;
};

/**
 * Sole dish-form editor for「Buffet 价格与供应时段」: one card per buffet
 * (NativeSelect + € price + RowRemoveIconButton + optional collapsible availability override).
 */
export function MenuItemBuffetPricesField({
  buffets,
  rows,
  onChange,
  dishDefaultBlocked,
  menuTimeSlots,
  showErrors,
  onPriceBlur,
  labels,
}: Props) {
  const [expandedByBuffetId, setExpandedByBuffetId] = useState<Record<string, boolean>>({});
  const configured = new Set(rows.map((row) => row.buffet_id));
  const addable = buffets.filter((b) => b.is_active && !configured.has(b.id));
  const nameOf = (buffetId: string) => {
    const buffet = buffets.find((b) => b.id === buffetId);
    if (!buffet) return buffetId;
    return buffet.is_active ? buffet.name : `${buffet.name}${labels.inactiveSuffix}`;
  };
  const anyInvalid = showErrors && rows.some((row) => !isValidBuffetPriceDraft(row.price));
  const showAvailability = menuTimeSlots.length > 0;

  return (
    <div className="rounded-xl border border-brand-gold/60 bg-brand-bg/40 p-3 space-y-3">
      <p className="text-sm font-medium text-brand-text">{labels.title}</p>
      <p className="text-[12px] text-brand-text-muted leading-snug">{labels.hint}</p>
      <p className="text-[12px] font-medium text-brand-gold leading-snug">{labels.guestMenuHint}</p>

      {rows.map((row, index) => {
        const invalid = showErrors && !isValidBuffetPriceDraft(row.price);
        const options = buffets.filter(
          (b) => b.id === row.buffet_id || (b.is_active && !configured.has(b.id)),
        );
        const isCustom = row.blocked_availability !== null;
        const effectiveBlocked = isCustom ? row.blocked_availability! : dishDefaultBlocked;
        const summary = summarizeMenuBlockedAvailability(
          effectiveBlocked,
          menuTimeSlots,
          labels.matrix,
        );
        const expanded = Boolean(expandedByBuffetId[row.buffet_id]);

        return (
          <div
            key={row.buffet_id}
            className={`rounded-xl border bg-brand-card overflow-hidden transition-colors ${
              expanded ? 'border-brand-gold/50' : 'border-brand-border'
            }`}
          >
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,9rem)_auto] items-center gap-2 p-2.5">
              <NativeSelect
                aria-label={labels.buffetLabel}
                value={row.buffet_id}
                wrapperClassName="w-full min-w-0"
                chevronClassName="right-2.5 opacity-75"
                onChange={(e) =>
                  onChange(
                    rows.map((r, i) => (i === index ? { ...r, buffet_id: e.target.value } : r)),
                  )
                }
                className="w-full min-w-0 appearance-none bg-brand-card border border-brand-border rounded-lg pl-3 pr-8 py-2.5 text-base text-brand-text focus:outline-none focus:ring-2 focus:ring-brand-gold/50 cursor-pointer"
              >
                {options.map((b) => (
                  <option key={b.id} value={b.id}>
                    {nameOf(b.id)}
                  </option>
                ))}
              </NativeSelect>
              <label
                className={`flex min-w-0 items-center gap-1.5 rounded-lg border bg-brand-card px-3 py-2.5 text-base text-brand-text ${
                  invalid ? 'border-red-500' : 'border-brand-border'
                }`}
              >
                <span aria-hidden>€</span>
                <input
                  aria-label={`${nameOf(row.buffet_id)} €`}
                  aria-invalid={invalid || undefined}
                  data-buffet-price-invalid={invalid ? 'true' : undefined}
                  {...DECIMAL_INPUT_HTML_PROPS}
                  value={row.price}
                  onBlur={onPriceBlur}
                  onChange={(e) =>
                    onChange(
                      rows.map((r, i) =>
                        i === index ? { ...r, price: normalizeDecimalInput(e.target.value) } : r,
                      ),
                    )
                  }
                  placeholder="0.00"
                  className="w-full min-w-0 bg-transparent focus:outline-none"
                />
              </label>
              <RowRemoveIconButton
                removable
                ariaLabel={labels.remove.replace('{name}', nameOf(row.buffet_id))}
                onRemove={() => onChange(rows.filter((_, i) => i !== index))}
              />
            </div>

            {showAvailability ? (
              <>
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() =>
                    setExpandedByBuffetId((prev) => ({
                      ...prev,
                      [row.buffet_id]: !prev[row.buffet_id],
                    }))
                  }
                  className="flex w-full items-center justify-between gap-2 border-t border-brand-border/60 bg-brand-bg/40 px-3 py-2 text-left hover:bg-brand-bg/70 transition-colors"
                >
                  <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-[12px]">
                    <span className="text-brand-text-muted shrink-0">
                      {labels.availabilityLabel}
                    </span>
                    <span
                      className={`font-medium ${
                        isCustom ? 'text-brand-gold' : 'text-brand-text-muted'
                      }`}
                    >
                      {isCustom
                        ? `${labels.availabilityCustomBadge} · ${summary.text}`
                        : `${labels.availabilityInheritBadge} · ${summary.text}`}
                    </span>
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 text-[12px] font-medium text-brand-gold">
                    <span>{expanded ? labels.availabilityCollapse : labels.availabilityExpand}</span>
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 16 16"
                      fill="none"
                      aria-hidden
                      className={`transition-transform duration-150 ${expanded ? 'rotate-180' : ''}`}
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

                {expanded ? (
                  <div className="border-t border-brand-border/60 bg-brand-card p-3 space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        aria-pressed={!isCustom}
                        onClick={() =>
                          onChange(
                            rows.map((r, i) =>
                              i === index ? { ...r, blocked_availability: null } : r,
                            ),
                          )
                        }
                        className={`px-2.5 py-1 text-[12px] ${mesaSelectionChipShellClass} ${mesaSelectionChipSoftClass(!isCustom)}`}
                      >
                        {labels.availabilityInherit}
                      </button>
                      <button
                        type="button"
                        aria-pressed={isCustom}
                        onClick={() =>
                          onChange(
                            rows.map((r, i) =>
                              i === index
                                ? {
                                    ...r,
                                    blocked_availability:
                                      r.blocked_availability ?? [...dishDefaultBlocked],
                                  }
                                : r,
                            ),
                          )
                        }
                        className={`px-2.5 py-1 text-[12px] ${mesaSelectionChipShellClass} ${mesaSelectionChipSoftClass(isCustom)}`}
                      >
                        {labels.availabilityCustom}
                      </button>
                    </div>

                    {isCustom ? (
                      <MenuAvailabilityMatrixField
                        slots={menuTimeSlots}
                        blocked={row.blocked_availability ?? []}
                        onChange={(next) =>
                          onChange(
                            rows.map((r, i) =>
                              i === index ? { ...r, blocked_availability: next } : r,
                            ),
                          )
                        }
                        labels={labels.matrix}
                      />
                    ) : (
                      <p className="rounded-lg border border-dashed border-brand-border/70 bg-brand-bg/30 px-3 py-2 text-[12px] text-brand-text-muted">
                        {labels.availabilityInheritHint.replace('{summary}', summary.text)}
                      </p>
                    )}
                  </div>
                ) : null}
              </>
            ) : null}
          </div>
        );
      })}

      {anyInvalid ? <p className="text-[12px] text-red-500">{labels.invalid}</p> : null}
      {addable.length > 0 ? (
        <button
          type="button"
          onClick={() =>
            onChange([
              ...rows,
              { buffet_id: addable[0]!.id, price: '', blocked_availability: null },
            ])
          }
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-brand-gold/70 px-3 py-2.5 text-sm text-brand-gold hover:bg-brand-gold/10"
        >
          <span aria-hidden>+</span>
          {labels.add}
        </button>
      ) : null}
    </div>
  );
}
