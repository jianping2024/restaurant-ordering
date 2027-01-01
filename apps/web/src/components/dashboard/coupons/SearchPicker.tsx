'use client';

import { useEffect, useState } from 'react';
import { Input } from '@/components/ui/Input';

export type PickerOption = { id: string; label: string; hint: string };

const SEARCH_DELAY_MS = 300;

/** Type to find one member or dish; picking clears the box. */
export function SearchPicker({
  label,
  placeholder,
  emptyText,
  search,
  onPick,
}: {
  label: string;
  placeholder: string;
  emptyText: string;
  /** Null = the search failed (already reported). Keep the reference stable. */
  search: (q: string, signal: AbortSignal) => Promise<PickerOption[] | null>;
  onPick: (option: PickerOption) => void;
}) {
  const [q, setQ] = useState('');
  const [options, setOptions] = useState<PickerOption[] | null>(null);

  useEffect(() => {
    setOptions(null);
    const term = q.trim();
    if (!term) return;
    const ac = new AbortController();
    const timer = setTimeout(async () => {
      const found = await search(term, ac.signal);
      if (!ac.signal.aborted) setOptions(found);
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      ac.abort();
    };
  }, [q, search]);

  return (
    <div className="space-y-1">
      <Input
        aria-label={label}
        placeholder={placeholder}
        autoComplete="off"
        value={q}
        onChange={(event) => setQ(event.target.value)}
      />
      {options ? (
        options.length === 0 ? (
          <p className="px-1 text-brand-text-muted">{emptyText}</p>
        ) : (
          <ul className="max-h-48 overflow-y-auto rounded-lg border border-brand-border">
            {options.map((option) => (
              <li key={option.id} className="border-b border-brand-border/60 last:border-b-0">
                <button
                  type="button"
                  className="flex w-full flex-wrap justify-between gap-x-3 px-3 py-2 text-left hover:bg-brand-bg"
                  onClick={() => {
                    setQ('');
                    onPick(option);
                  }}
                >
                  <span className="font-medium">{option.label}</span>
                  <span className="text-brand-text-muted">{option.hint}</span>
                </button>
              </li>
            ))}
          </ul>
        )
      ) : null}
    </div>
  );
}
