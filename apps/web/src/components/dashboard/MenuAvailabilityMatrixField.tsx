'use client';

import {
  MENU_AVAILABILITY_CALENDAR_KINDS,
  menuAvailabilityCellKey,
  toggleBlockedAvailabilityCell,
  toggleBlockedAvailabilityColumn,
  toggleBlockedAvailabilityRow,
  type MenuAvailabilityCalendarKind,
  type MenuBlockedAvailabilityEntry,
  type MenuTimeSlot,
} from '@/lib/menu-time-slot';
import {
  mesaSelectionChipShellClass,
  mesaSelectionChipSoftClass,
} from '@/lib/mesa-selection-chip';

export type MenuAvailabilityMatrixLabels = {
  slotColumn: string;
  weekday: string;
  weekend: string;
  holiday: string;
  served: string;
  notServed: string;
  allServed: string;
  noneServed: string;
  resetAllServed: string;
  notServedSuffix: string;
  onlyServedPrefix: string;
  onlyServedSuffix: string;
  allDaySuffix: string;
  matrixHint: string;
};

function formatSlotRange(start?: string | null, end?: string | null): string {
  const s = start?.slice(0, 5) ?? '—';
  const e = end?.slice(0, 5) ?? '—';
  return `${s}–${e}`;
}

export function calendarKindLabel(
  kind: MenuAvailabilityCalendarKind,
  labels: Pick<MenuAvailabilityMatrixLabels, 'weekday' | 'weekend' | 'holiday'>,
): string {
  if (kind === 'weekday') return labels.weekday;
  if (kind === 'weekend') return labels.weekend;
  return labels.holiday;
}

/** Sole concise summary formatter for dish form bars and dish list meta tags. */
export function summarizeMenuBlockedAvailability(
  blocked: readonly MenuBlockedAvailabilityEntry[],
  slots: readonly MenuTimeSlot[],
  labels: MenuAvailabilityMatrixLabels,
): { kind: 'all' | 'restricted' | 'none'; text: string } {
  if (slots.length === 0) return { kind: 'all', text: labels.allServed };
  const validSlotIds = new Set(slots.map((s) => s.id));
  const blockedSet = new Set(
    blocked
      .filter((e) => validSlotIds.has(e.time_slot_id))
      .map((e) => menuAvailabilityCellKey(e.calendar_kind, e.time_slot_id)),
  );
  const total = MENU_AVAILABILITY_CALENDAR_KINDS.length * slots.length;
  if (blockedSet.size === 0) return { kind: 'all', text: labels.allServed };
  if (blockedSet.size >= total) return { kind: 'none', text: labels.noneServed };

  if (blockedSet.size <= 2) {
    const excluded: string[] = [];
    for (const kind of MENU_AVAILABILITY_CALENDAR_KINDS) {
      const kindText = calendarKindLabel(kind, labels);
      if (slots.every((s) => blockedSet.has(menuAvailabilityCellKey(kind, s.id)))) {
        excluded.push(`${kindText}${labels.allDaySuffix}`);
      } else {
        for (const s of slots) {
          if (blockedSet.has(menuAvailabilityCellKey(kind, s.id))) {
            excluded.push(`${kindText}${s.name}`);
          }
        }
      }
    }
    return { kind: 'restricted', text: `${excluded.join('、')}${labels.notServedSuffix}` };
  }

  const served: string[] = [];
  for (const kind of MENU_AVAILABILITY_CALENDAR_KINDS) {
    const kindText = calendarKindLabel(kind, labels);
    if (slots.every((s) => !blockedSet.has(menuAvailabilityCellKey(kind, s.id)))) {
      served.push(`${kindText}${labels.allDaySuffix}`);
    } else {
      for (const s of slots) {
        if (!blockedSet.has(menuAvailabilityCellKey(kind, s.id))) {
          served.push(`${kindText}${s.name}`);
        }
      }
    }
  }
  return {
    kind: 'restricted',
    text: `${labels.onlyServedPrefix}${served.join(' · ')}${labels.onlyServedSuffix}`,
  };
}

type Props = {
  slots: readonly MenuTimeSlot[];
  blocked: readonly MenuBlockedAvailabilityEntry[];
  onChange: (next: MenuBlockedAvailabilityEntry[]) => void;
  labels: MenuAvailabilityMatrixLabels;
  hint?: string;
};

/**
 * Sole 3-column (weekday / weekend / holiday) × restaurant time-slots availability matrix.
 * Uses project selectable chips (`mesaSelectionChipShellClass` + `mesaSelectionChipSoftClass`).
 */
export function MenuAvailabilityMatrixField({ slots, blocked, onChange, labels, hint }: Props) {
  const blockedKeys = new Set(
    blocked.map((e) => menuAvailabilityCellKey(e.calendar_kind, e.time_slot_id)),
  );
  const slotIds = slots.map((s) => s.id);
  const hasAnyBlocked = blocked.length > 0;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[12px] text-brand-text-muted">{hint ?? labels.matrixHint}</span>
        {hasAnyBlocked ? (
          <button
            type="button"
            onClick={() => onChange([])}
            className={`px-2.5 py-0.5 text-[12px] ${mesaSelectionChipShellClass} ${mesaSelectionChipSoftClass(false)}`}
          >
            {labels.resetAllServed}
          </button>
        ) : null}
      </div>

      <div className="overflow-x-auto -mx-1 px-1">
        <table className="w-full min-w-[320px] border-separate border-spacing-0 text-[13px]">
          <thead>
            <tr>
              <th className="border-b border-brand-border/70 px-1.5 py-1.5 text-left text-[11px] font-semibold text-brand-text-muted w-28">
                {labels.slotColumn}
              </th>
              {MENU_AVAILABILITY_CALENDAR_KINDS.map((kind) => (
                <th
                  key={kind}
                  className="border-b border-brand-border/70 px-1.5 py-1.5 text-center text-[11px] font-semibold text-brand-text-muted"
                >
                  <button
                    type="button"
                    onClick={() => onChange(toggleBlockedAvailabilityColumn(blocked, kind, slotIds))}
                    className="rounded px-1.5 py-0.5 hover:bg-brand-gold/10 hover:text-brand-gold transition-colors"
                  >
                    {calendarKindLabel(kind, labels)}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {slots.map((slot, rowIdx) => {
              const isLast = rowIdx === slots.length - 1;
              return (
                <tr key={slot.id}>
                  <td
                    className={`px-1.5 py-2 align-middle ${
                      isLast ? '' : 'border-b border-brand-border/40'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onChange(toggleBlockedAvailabilityRow(blocked, slot.id))}
                      className="text-left rounded px-1 py-0.5 hover:bg-brand-gold/10 transition-colors"
                    >
                      <span className="block text-[13px] font-medium text-brand-text whitespace-nowrap">
                        {slot.name}
                      </span>
                      <span className="block text-[11px] text-brand-text-muted tabular-nums">
                        {formatSlotRange(slot.start_time, slot.end_time)}
                      </span>
                    </button>
                  </td>
                  {MENU_AVAILABILITY_CALENDAR_KINDS.map((kind) => {
                    const key = menuAvailabilityCellKey(kind, slot.id);
                    const served = !blockedKeys.has(key);
                    return (
                      <td
                        key={kind}
                        className={`px-1.5 py-2 text-center align-middle ${
                          isLast ? '' : 'border-b border-brand-border/40'
                        }`}
                      >
                        <button
                          type="button"
                          aria-pressed={served}
                          onClick={() =>
                            onChange(toggleBlockedAvailabilityCell(blocked, kind, slot.id))
                          }
                          className={`w-full min-h-[34px] px-2 py-1 text-[12px] font-medium ${mesaSelectionChipShellClass} ${mesaSelectionChipSoftClass(served)}`}
                        >
                          {served ? labels.served : labels.notServed}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
