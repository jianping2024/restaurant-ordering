'use client';

import { useState } from 'react';
import type { LicenseExtendPeriod } from '@mesa/shared';
import { DatePicker } from '@mesa/ui';
import { Button } from '@/components/ui/Button';

/** Sole Ops quick-extend actions for Lisbon calendar entitlements (license + Pro). */
export const OPS_CALENDAR_EXTEND_ACTIONS = [
  { period: '1d' as const satisfies LicenseExtendPeriod, label: '+1 天' },
  { period: '1m' as const satisfies LicenseExtendPeriod, label: '+1 月' },
  { period: '1y' as const satisfies LicenseExtendPeriod, label: '+1 年' },
] as const;

type Props = {
  title: string;
  description: string;
  dateLabel: string;
  /** Lisbon YYYY-MM-DD for the DatePicker. */
  dateValue: string;
  minDate?: string;
  busy: boolean;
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
  disabled = false,
  footerNote,
  onDateChange,
  onUpdate,
  onExtend,
}: Props) {
  const [pendingAction, setPendingAction] = useState<'update' | LicenseExtendPeriod | null>(null);
  const locked = disabled || busy || pendingAction !== null;

  const runUpdate = async () => {
    if (locked || !dateValue) return;
    setPendingAction('update');
    try {
      await onUpdate();
    } finally {
      setPendingAction(null);
    }
  };

  const runExtend = async (period: LicenseExtendPeriod) => {
    if (locked) return;
    setPendingAction(period);
    try {
      await onExtend(period);
    } finally {
      setPendingAction(null);
    }
  };

  return (
    <section className="rounded-lg border border-zinc-800 bg-zinc-900 p-5">
      <h2 className="text-lg font-medium">{title}</h2>
      <p className="mt-2 text-sm text-zinc-400">{description}</p>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label className="block text-sm text-zinc-400">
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
            loading={pendingAction === 'update'}
            disabled={locked || !dateValue}
            onClick={() => void runUpdate()}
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
              loading={pendingAction === action.period}
              disabled={locked}
              onClick={() => void runExtend(action.period)}
            >
              {action.label}
            </Button>
          ))}
        </div>
      ) : null}
      {footerNote ? <p className="mt-2 text-xs text-zinc-500">{footerNote}</p> : null}
    </section>
  );
}
