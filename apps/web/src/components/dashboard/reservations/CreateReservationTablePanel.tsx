'use client';

import { useState } from 'react';
import { fillTemplate } from '@/lib/i18n/fill-template';
import type { ReservationMessages } from '@/lib/i18n/reservation-messages';
import type {
  AssignableTable,
  TableSuggestion,
} from '@/lib/reservations/reservation-table-assignment';

type Props = {
  t: ReservationMessages['staff'];
  tables: AssignableTable[];
  slotTime: string;
  endTimeLabel: string;
  suggestions: TableSuggestion[];
  conflictsByTableId: Map<string, unknown>;
  selectedTableIds: string[];
  onSelectSuggestion: (ids: string[]) => void;
  onToggleTable: (id: string) => void;
};

/**
 * Right-hand live table picker panel for `CreateReservationModal`.
 * Uses a tonal surface (no heavy nested border boxes) with suggested combos front and center
 * and the full floor grid tucked behind an expandable toggle when there are many tables.
 */
export function CreateReservationTablePanel({
  t,
  tables,
  slotTime,
  endTimeLabel,
  suggestions,
  conflictsByTableId,
  selectedTableIds,
  onSelectSuggestion,
  onToggleTable,
}: Props) {
  const [showAll, setShowAll] = useState(tables.length <= 12);

  const selectedNames = tables
    .filter((tb) => selectedTableIds.includes(tb.id))
    .map((tb) => tb.displayName);

  const freeCount = tables.filter((tb) => !conflictsByTableId.has(tb.id)).length;

  return (
    <section className="flex h-full flex-col gap-3 rounded-2xl bg-brand-bg/60 p-4 lg:h-[440px]">
      <div className="flex shrink-0 items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-brand-text">{t.createTablesOptional}</h3>
          <p className="mt-0.5 text-xs text-brand-text-muted tabular-nums">
            {slotTime}–{endTimeLabel} · {freeCount}/{tables.length}
          </p>
        </div>
        {selectedNames.length > 0 ? (
          <button
            type="button"
            onClick={() => onSelectSuggestion([])}
            className="shrink-0 text-xs font-medium text-brand-text-muted underline-offset-2 hover:text-brand-text hover:underline"
          >
            {t.pickerClear}
          </button>
        ) : null}
      </div>

      {/* Reserve 3 suggestion rows so changing party size never shifts the table grid or modal. */}
      <div className="shrink-0 space-y-1.5">
        <p className="text-[11px] font-medium text-brand-text-muted">{t.pickerSuggested}</p>
        <div className="grid min-h-[120px] grid-cols-1 content-start gap-1.5">
          {suggestions.length > 0 ? (
            suggestions.map((s) => {
              const key = s.tableIds.join('+');
              const active =
                selectedTableIds.length === s.tableIds.length &&
                s.tableIds.every((id) => selectedTableIds.includes(id));
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onSelectSuggestion(active ? [] : s.tableIds)}
                  className={`flex h-9 items-center justify-between rounded-xl px-3 text-left text-xs transition ${
                    active
                      ? 'bg-emerald-500/15 font-semibold text-emerald-700 ring-1 ring-emerald-500/50 dark:text-emerald-300'
                      : 'bg-brand-card text-brand-text hover:bg-brand-card/80 hover:ring-1 hover:ring-brand-gold/50'
                  }`}
                >
                  <span className="truncate">{s.displayNames.join(' + ')}</span>
                  <span className="ml-2 shrink-0 text-[11px] opacity-80">
                    {s.waste === 0
                      ? t.suggestionExact
                      : fillTemplate(t.suggestionWaste, { waste: s.waste })}
                  </span>
                </button>
              );
            })
          ) : (
            <div className="flex h-full min-h-[120px] items-center justify-center rounded-xl bg-brand-card/40 text-xs text-brand-text-muted">
              —
            </div>
          )}
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-2 pt-1">
        <button
          type="button"
          onClick={() => setShowAll((prev) => !prev)}
          className="flex shrink-0 w-full items-center justify-between text-[11px] font-medium text-brand-text-muted transition hover:text-brand-text"
        >
          <span>
            {t.pickerAllTables} ({tables.length})
          </span>
          <span>{showAll ? '−' : '+'}</span>
        </button>

        {showAll ? (
          <div className="grid max-h-[220px] min-h-0 content-start grid-cols-3 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-4 lg:max-h-none lg:flex-1">
            {tables.map((tb) => {
              const isBusy = conflictsByTableId.has(tb.id);
              const isSelected = selectedTableIds.includes(tb.id);
              return (
                <button
                  key={tb.id}
                  type="button"
                  disabled={isBusy && !isSelected}
                  onClick={() => onToggleTable(tb.id)}
                  className={`flex flex-col items-center justify-center rounded-lg px-2 py-1.5 text-xs transition ${
                    isSelected
                      ? 'bg-emerald-500/15 font-semibold text-emerald-700 ring-1 ring-emerald-500/50 dark:text-emerald-300'
                      : isBusy
                        ? 'cursor-not-allowed bg-brand-card/40 text-brand-text-muted/50 line-through'
                        : 'bg-brand-card text-brand-text hover:ring-1 hover:ring-brand-gold/50'
                  }`}
                >
                  <span className="truncate">{tb.displayName}</span>
                  <span className="text-[10px] tabular-nums opacity-70">
                    {tb.seatMin}–{tb.seatMax}
                  </span>
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      <div className="flex h-5 shrink-0 items-center">
        {selectedNames.length > 0 ? (
          <p className="truncate text-xs font-medium text-emerald-700 dark:text-emerald-300">
            {t.assignedTablesLabel}: {selectedNames.join(', ')}
          </p>
        ) : null}
      </div>
    </section>
  );
}
