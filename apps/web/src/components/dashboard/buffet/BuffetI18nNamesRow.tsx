'use client';

import { buffetFieldClass } from '@/components/dashboard/buffet/buffet-field-styles';

type LocalizedPatch = Partial<Record<'name_pt' | 'name_en' | 'name_zh', string | null>>;

type Props = {
  id: string;
  baseName: string;
  namePt?: string | null;
  nameEn?: string | null;
  nameZh?: string | null;
  onSave: (patch: LocalizedPatch) => void;
};

const FIELDS: ReadonlyArray<{ key: 'name_pt' | 'name_en' | 'name_zh'; label: string }> = [
  { key: 'name_pt', label: 'PT' },
  { key: 'name_en', label: 'EN' },
  { key: 'name_zh', label: 'ZH' },
];

/**
 * Shared compact PT / EN / ZH name row for buffet plans and buffet time slots.
 * Empty values persist as `null` and fall back to the required base `name`.
 */
export function BuffetI18nNamesRow({ id, baseName, namePt, nameEn, nameZh, onSave }: Props) {
  const values: Record<'name_pt' | 'name_en' | 'name_zh', string> = {
    name_pt: namePt ?? '',
    name_en: nameEn ?? '',
    name_zh: nameZh ?? '',
  };

  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 pt-1">
      {FIELDS.map(({ key, label }) => {
        const current = values[key];
        return (
          <label key={key} className="flex items-center gap-1.5 min-w-0">
            <span className="w-6 shrink-0 text-[11px] font-semibold text-brand-text-muted">
              {label}
            </span>
            <input
              key={`${id}-${key}-${current}`}
              type="text"
              className={`min-w-0 flex-1 ${buffetFieldClass} py-1.5 text-[13px]`}
              defaultValue={current}
              placeholder={baseName}
              aria-label={`${label} ${baseName}`}
              onBlur={(e) => {
                const next = e.target.value.trim();
                if (next === current.trim()) return;
                onSave({ [key]: next || null });
              }}
            />
          </label>
        );
      })}
    </div>
  );
}
