'use client';

import type { Dispatch, SetStateAction } from 'react';
import { MenuItemPrintStationPicker } from '@/components/dashboard/MenuItemPrintStationPicker';
import type { UILanguage } from '@/lib/i18n';
import type { PrintStation } from '@/types';
import type { ItemForm, MenuManagerMessages } from './menu-item-editor-form';

type Props = {
  form: ItemForm;
  setForm: Dispatch<SetStateAction<ItemForm>>;
  printStations: PrintStation[];
  inheritStationName: string | null;
  lang: UILanguage;
  t: MenuManagerMessages;
};

export function MenuItemEditorKitchenTab({
  form,
  setForm,
  printStations,
  inheritStationName,
  lang,
  t,
}: Props) {
  return (
    <div className="space-y-4">
      <MenuItemPrintStationPicker
        stations={printStations}
        selectedIds={form.print_station_ids}
        onChange={(ids) => setForm((f) => ({ ...f, print_station_ids: ids }))}
        inheritLabel={t.printStationItemInherit}
        inheritStationName={inheritStationName}
        searchPlaceholder={t.itemPrintStationSearch}
        addLabel={t.itemPrintStationAdd}
        emptyStationsHint={t.itemPrintStationEmpty}
        lang={lang}
        hint={t.itemPrintStationHint}
        label={t.itemPrintStation}
      />

      <div className="overflow-hidden rounded-xl border border-brand-border bg-brand-card">
        <div className="border-b border-brand-border/60 bg-brand-bg/40 px-4 py-2.5">
          <p className="text-sm font-medium text-brand-text">{t.stationPrintCheckbox}</p>
        </div>
        <div className="divide-y divide-brand-border/60">
          {(
            [
              ['pt', 'PT', form.name_pt, form.station_print_pt],
              ['en', 'EN', form.name_en, form.station_print_en],
              ['zh', 'ZH', form.name_zh, form.station_print_zh],
            ] as const
          ).map(([code, badge, nameVal, checkedVal]) => {
            const trimmed = nameVal.trim();
            const enabled = checkedVal && !!trimmed;
            const disabled = !trimmed;
            return (
              <div key={code} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="inline-flex h-6 w-8 shrink-0 items-center justify-center rounded-md border border-brand-border/80 bg-brand-bg/70 text-[11px] font-semibold text-brand-text-muted">
                    {badge}
                  </span>
                  <span
                    className={`truncate text-sm ${
                      disabled ? 'text-brand-text-muted/60' : 'font-medium text-brand-ink'
                    }`}
                  >
                    {trimmed || '—'}
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  aria-label={`${badge} ${t.stationPrintCheckbox}`}
                  disabled={disabled}
                  onClick={() =>
                    setForm((f) => ({
                      ...f,
                      [`station_print_${code}`]: !enabled,
                    }))
                  }
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold/40 ${
                    disabled
                      ? 'cursor-not-allowed bg-brand-border/50 opacity-50'
                      : enabled
                        ? 'cursor-pointer bg-emerald-500'
                        : 'cursor-pointer bg-brand-border'
                  }`}
                >
                  <span
                    className={`block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-200 motion-reduce:transition-none ${
                      enabled ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
