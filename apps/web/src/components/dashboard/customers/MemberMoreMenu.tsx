'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';

export type MemberMenuItem = {
  id: string;
  label: string;
  danger?: boolean;
  dividerBefore?: boolean;
  onSelect: () => void;
};

/** Compact `···` dropdown menu grouping low-frequency / destructive member actions. */
export function MemberMoreMenu({
  label,
  items,
}: {
  label: string;
  items: MemberMenuItem[];
}) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  if (items.length === 0) return null;

  return (
    <div className="relative" ref={menuRef} data-testid="member-actions">
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        ···
      </Button>
      {open ? (
        <div
          role="menu"
          className="absolute right-0 z-30 mt-2 w-48 overflow-hidden rounded-xl border border-brand-border bg-brand-card py-1 shadow-lg"
        >
          {items.map((item) => (
            <div key={item.id}>
              {item.dividerBefore ? <div className="my-1 border-t border-brand-border/60" /> : null}
              <button
                type="button"
                role="menuitem"
                className={`block w-full px-3.5 py-2 text-left text-sm transition-colors hover:bg-brand-bg ${
                  item.danger ? 'mesa-text-danger' : 'text-brand-text'
                }`}
                onClick={() => {
                  setOpen(false);
                  item.onSelect();
                }}
              >
                {item.label}
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
