'use client';

import type { LicenseExtendPeriod } from '@mesa/shared';
import { DatePicker } from '@mesa/ui';
import { Button } from '@/components/ui/Button';

/** Sole Ops quick-extend actions for Lisbon calendar entitlements (license + Pro). */
export const OPS_CALENDAR_EXTEND_ACTIONS = [
  { period: '1d' as const satisfies LicenseExtendPeriod, label: '+1 天' },
  { period: '1m' as const satisfies LicenseExtendPeriod, label: '+1 月' },
  { period: '1y' as const satisfies LicenseExtendPeriod, label: '+1 年' },
] as const;

export type OpsCalendarActiveAction = 'update' | LicenseExtendPeriod | null;

type Props = {
  title: string;
  description: string;
  dateLabel: string;
  /** Lisbon YYYY-MM-DD for the DatePicker. */
  dateValue: string;
  minDate?: string;
  /** True when another action on the page locks this editor. */
  busy: boolean;
  /** Single source of truth for which calendar button is currently in flight. */
  activeAction: OpsCalendarActiveAction;
  disabled?: boolean;
  footerNote?: string;
  onDateChange: (ymd: string) => void;
  onUpdate: () => void | Promise<void>;
  onExtend: (period: LicenseExtendPeriod) => void | Promise<void>;
};

/**
 * Shared Ops calendar valid-until editor: DatePicker + +1d/+1m/+1y.
 * Used by license and Pro membership — one IA for the same calendar fact.
 */
export function OpsCalendarValidUntilEditor({
  title,
  description,
  dateLabel,
  dateValue,
  minDate,
  busy,
  activeAction,
  disabled = false,
  footerNote,
  onDateChange,
  onUpdate,
  onExtend,
}: Props) {
  const locked = disabled || busy || activeAction !== null;

  return (
    <section className="rounded-lg border border-ops-border bg-ops-surface p-5">
      <h2 className="text-lg font-medium">{title}</h2>
      <p className="mt-2 text-sm text-ops-muted">{description}</p>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label className="block text-sm text-ops-muted">
          {dateLabel}
          <DatePicker
            variant="zinc"
            lang="zh"
            value={dateValue}
            min={minDate}
            onChange={onDateChange}
            placeholder="选择截止日"
            className="mt-1 block min-w-[200px]"
            disabled={locked}
          />
        </label>
        {!disabled ? (
          <Button
            type="button"
            loading={activeAction === 'update'}
            disabled={locked || !dateValue}
            onClick={() => void onUpdate()}
          >
            更新
          </Button>
        ) : null}
      </div>
      {!disabled ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {OPS_CALENDAR_EXTEND_ACTIONS.map((action) => (
            <Button
              key={action.period}
              type="button"
              variant="amber-outline"
              loading={activeAction === action.period}
              disabled={locked}
              onClick={() => void onExtend(action.period)}
            >
              {action.label}
            </Button>
          ))}
        </div>
      ) : null}
      {footerNote ? <p className="mt-2 text-xs text-ops-subtle">{footerNote}</p> : null}
    </section>
  );
}
