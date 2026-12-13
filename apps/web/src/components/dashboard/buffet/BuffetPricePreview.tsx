'use client';

import { zonedWallTimeToUtcIso } from '@/lib/zoned-time';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import type { Buffet, BuffetTimeSlot } from '@/types';
import type { UILanguage } from '@/lib/i18n';
import type { getMessages } from '@/lib/i18n/messages';
import {
  parseResolvedBuffetPriceRpcRow,
  type ResolvedBuffetPriceRow,
} from '@/lib/buffet-order';
import {
  formatBuffetRulePrices,
  getDayKindForDateTime,
  restaurantNowDateTime,
  type CalendarOverrideRow,
} from '@/lib/buffet-pricing-admin';
import { TimeHmInput } from '@/components/ui/TimeHmInput';
import { DatePicker } from '@mesa/ui';
import { Button } from '@/components/ui/Button';
import { NativeSelect } from '@/components/ui/NativeSelect';

type BuffetAdminMessages = ReturnType<typeof getMessages>['buffetAdmin'];

export type BuffetPricePreviewHandle = {
  scrollIntoView: () => void;
};

type Props = {
  restaurantId: string;
  buffets: Buffet[];
  slots: BuffetTimeSlot[];
  calendarRows: CalendarOverrideRow[];
  fridayWeekendFrom?: string | null;
  t: BuffetAdminMessages;
  lang: UILanguage;
  dayKindLabel: (kind: string) => string;
  /** Collapsed by default; use with controlled `open` from toolbar. */
  collapsible?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

export const BuffetPricePreview = forwardRef<BuffetPricePreviewHandle, Props>(function BuffetPricePreview(
  {
    restaurantId,
    buffets,
    slots,
    calendarRows,
    fridayWeekendFrom,
    t,
    lang,
    dayKindLabel,
    collapsible = false,
    open: openProp,
    onOpenChange,
  },
  ref,
) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [internalOpen, setInternalOpen] = useState(false);
  const open = openProp ?? internalOpen;
  const setOpen = onOpenChange ?? setInternalOpen;

  useImperativeHandle(ref, () => ({
    scrollIntoView: () => {
      rootRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
  }));

  const supabase = createClient();
  const activeBuffets = buffets.filter((b) => b.is_active);

  const [buffetId, setBuffetId] = useState('');
  const { timeZone } = useDashboardStore();
  const [date, setDate] = useState(() => restaurantNowDateTime(timeZone).date);
  const [time, setTime] = useState(() => restaurantNowDateTime(timeZone).time);
  const [loading, setLoading] = useState(false);
  const [resolved, setResolved] = useState<ResolvedBuffetPriceRow | null>(null);
  const [ran, setRan] = useState(false);

  useEffect(() => {
    if (!buffetId && activeBuffets[0]) setBuffetId(activeBuffets[0].id);
  }, [activeBuffets, buffetId]);

  const runPreview = useCallback(
    async (atIso?: string) => {
      if (!buffetId) return;
      setLoading(true);
      setRan(true);
      try {
        const pAt = atIso ?? zonedWallTimeToUtcIso(date, time, timeZone);
        const { data, error } = await supabase.rpc('resolve_buffet_prices', {
          p_restaurant_id: restaurantId,
          p_buffet_id: buffetId,
          p_at: pAt,
        });
        if (error) {
          setResolved(null);
          return;
        }
        setResolved(parseResolvedBuffetPriceRpcRow(data));
      } finally {
        setLoading(false);
      }
    },
    [buffetId, date, time, restaurantId, supabase, timeZone],
  );

  const previewNow = () => {
    const now = new Date();
    const local = restaurantNowDateTime(timeZone, now);
    setDate(local.date);
    setTime(local.time);
    void runPreview(now.toISOString());
  };

  const dayKind = date
    ? getDayKindForDateTime(date, time, calendarRows, { fridayWeekendFrom })
    : null;
  const slotName = resolved?.time_slot_id
    ? slots.find((s) => s.id === resolved.time_slot_id)?.name
    : null;

  if (activeBuffets.length === 0) return null;

  const body = (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-3 items-end text-sm">
        <label className="text-brand-text-muted text-[12px] min-w-[140px]">
          {t.previewBuffet}
          <NativeSelect
            variant="field"
            wrapperClassName="mt-0.5 w-full block"
            className="bg-brand-bg pl-2.5 py-1.5"
            value={buffetId}
            onChange={(e) => setBuffetId(e.target.value)}
          >
            {activeBuffets.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="text-brand-text-muted text-[12px]">
          {t.previewDate}
          <DatePicker
            className="mt-0.5 w-full min-w-[160px]"
            value={date}
            onChange={setDate}
            lang={lang}
            placeholder={t.pickDate}
          />
        </label>
        <label className="text-brand-text-muted text-[12px]">
          {t.previewTime}
          <TimeHmInput className="mt-0.5" value={time} onChange={setTime} />
        </label>
        <Button type="button" size="sm" variant="gold" loading={loading} onClick={() => void runPreview()}>
          {t.previewRun}
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={loading} onClick={previewNow}>
          {t.previewNow}
        </Button>
      </div>

      {dayKind && (
        <p className="text-[13px] text-brand-text-muted">
          {t.previewDayKind}: <span className="text-brand-text">{dayKindLabel(dayKind)}</span>
        </p>
      )}

      {ran && !loading && (
        <div className="rounded-lg border border-brand-border/60 bg-brand-bg/40 px-3 py-2 text-sm">
          {resolved?.adult_price != null && resolved?.child_price != null ? (
            <div className="space-y-1">
              <p className="text-brand-text font-medium">
                {t.previewPrices}:{' '}
                <span className="text-brand-gold">
                  {formatBuffetRulePrices(resolved, {
                    adultOnly: t.rulePriceAdultOnly,
                    childOnly: t.rulePriceChildOnly,
                  })}
                </span>
              </p>
              {slotName && (
                <p className="text-brand-text-muted text-[13px]">
                  {t.previewSlot}: {slotName}
                </p>
              )}
            </div>
          ) : (
            <p className="mesa-alert-warning px-3 py-2 text-[13px] leading-relaxed">{t.previewNoRule}</p>
          )}
        </div>
      )}
      {loading && <p className="text-[13px] text-brand-text-muted">{t.previewLoading}</p>}
    </div>
  );

  if (!collapsible) {
    return (
      <div ref={rootRef} className="rounded-xl border border-brand-border bg-brand-card p-4 space-y-3">
        <div>
          <h2 className="text-sm font-medium text-brand-text">{t.previewTitle}</h2>
          <p className="text-[12px] text-brand-text-muted mt-0.5">{t.previewLocalTimeNote}</p>
        </div>
        {body}
      </div>
    );
  }

  return (
    <div
      ref={rootRef}
      className="rounded-2xl border border-brand-border/80 bg-brand-card shadow-sm scroll-mt-6 overflow-hidden"
    >
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="w-full flex items-center gap-3 px-4 sm:px-5 py-3.5 text-left hover:bg-brand-bg/40 transition-colors"
      >
        <span
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-brand-border/60 bg-brand-bg/60 text-brand-text-muted text-xs transition-transform ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden
        >
          ▼
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-brand-text">{t.previewTitle}</span>
          <span className="block text-[11px] text-brand-text-muted mt-0.5 truncate">{t.previewCollapseHint}</span>
        </span>
      </button>
      {open && (
        <div className="px-4 sm:px-5 pb-5 pt-0 border-t border-brand-border/60 bg-brand-bg/20">
          <p className="text-[11px] text-brand-text-muted pt-3 pb-3">{t.previewLocalTimeNote}</p>
          {body}
        </div>
      )}
    </div>
  );
});
