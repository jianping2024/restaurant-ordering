'use client';

import {
  Children,
  Fragment,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';

export type NativeSelectTheme = 'brand' | 'zinc';
export type NativeSelectVariant = 'field' | 'compact';

const THEME_CLASSES: Record<
  NativeSelectTheme,
  {
    field: string;
    compact: string;
    chevron: string;
    triggerOpen: string;
    menu: string;
    optionDisabled: string;
    optionSelected: string;
    optionActive: string;
    optionIdle: string;
    groupLabel: string;
    check: string;
    scrollHint: string;
  }
> = {
  brand: {
    field:
      'w-full rounded-lg border border-brand-border bg-brand-card pl-3.5 pr-9 py-2.5 text-base text-brand-text focus:outline-none focus:ring-2 focus:ring-brand-gold/40 disabled:opacity-50',
    compact:
      'rounded-md border border-brand-border bg-brand-bg pl-2.5 pr-7 py-1 text-base text-brand-text focus:outline-none focus:border-brand-gold/40',
    chevron: 'text-brand-text-muted',
    triggerOpen: 'border-brand-gold/60 ring-2 ring-brand-gold/25',
    menu:
      'fixed z-[80] rounded-xl border border-brand-border bg-brand-card p-1.5 shadow-[0_12px_32px_rgb(0_0_0/0.16),0_2px_6px_rgb(0_0_0/0.08)]',
    optionDisabled: 'opacity-45 cursor-not-allowed text-brand-text-muted',
    optionSelected: 'bg-brand-bg font-medium text-brand-text',
    optionActive: 'bg-brand-bg/75 text-brand-text',
    optionIdle: 'text-brand-text hover:bg-brand-bg/75',
    groupLabel: 'text-brand-text-muted',
    check: 'text-brand-gold',
    scrollHint: 'text-brand-text-muted',
  },
  zinc: {
    field:
      'w-full rounded-lg border border-zinc-700 bg-zinc-950 pl-3 pr-9 py-2 text-sm text-zinc-100 hover:border-zinc-500 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/30 disabled:cursor-not-allowed disabled:opacity-50',
    compact:
      'rounded-lg border border-zinc-700 bg-zinc-950 pl-2.5 pr-7 py-1.5 text-sm text-zinc-100 hover:border-zinc-500 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/30 disabled:cursor-not-allowed disabled:opacity-50',
    chevron: 'text-zinc-400',
    triggerOpen: 'border-amber-500/70 ring-2 ring-amber-500/25',
    menu:
      'fixed z-[80] rounded-xl border border-zinc-700 bg-zinc-900 p-1.5 shadow-[0_12px_32px_rgb(0_0_0/0.45),0_2px_6px_rgb(0_0_0/0.3)]',
    optionDisabled: 'opacity-45 cursor-not-allowed text-zinc-500',
    optionSelected: 'bg-zinc-800 font-medium text-zinc-100',
    optionActive: 'bg-zinc-800/70 text-zinc-100',
    optionIdle: 'text-zinc-200 hover:bg-zinc-800/70',
    groupLabel: 'text-zinc-500',
    check: 'text-amber-400',
    scrollHint: 'text-zinc-500',
  },
};

/**
 * Sole select chevron SVG used by `NativeSelect`.
 */
export function NativeSelectChevron({
  size = 12,
  className = 'right-1.5 opacity-70',
  theme = 'brand',
}: {
  size?: number;
  className?: string;
  theme?: NativeSelectTheme;
}) {
  return (
    <span
      className={`pointer-events-none absolute inset-y-0 flex items-center transition-transform duration-150 ${THEME_CLASSES[theme].chevron} ${className}`}
      aria-hidden
    >
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none">
        <path
          d="M4 6l4 4 4-4"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

/** Dashboard list filter-bar compact select face (abnormal ops, operation logs). */
export const DASHBOARD_COMPACT_SELECT_CLASS = THEME_CLASSES.brand.compact;

/** Standard dashboard/staff form select face (full-width, 16px iOS-safe, 44px touch-friendly). */
export const DASHBOARD_FIELD_SELECT_CLASS = THEME_CLASSES.brand.field;

type ParsedOption = {
  kind: 'option';
  value: string;
  label: ReactNode;
  disabled: boolean;
};

type ParsedEntry =
  | ParsedOption
  | {
      kind: 'group';
      label: string;
      options: ParsedOption[];
    };

function parseOptionElement(el: ReactElement, forceDisabled = false): ParsedOption | null {
  if (el.type !== 'option') return null;
  const props = el.props as {
    value?: string | number;
    disabled?: boolean;
    children?: ReactNode;
  };
  const rawValue =
    props.value !== undefined
      ? String(props.value)
      : typeof props.children === 'string' || typeof props.children === 'number'
        ? String(props.children)
        : '';
  return {
    kind: 'option',
    value: rawValue,
    label: props.children,
    disabled: Boolean(forceDisabled || props.disabled),
  };
}

function parseSelectEntries(children: ReactNode): ParsedEntry[] {
  const entries: ParsedEntry[] = [];
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    if (child.type === Fragment) {
      entries.push(...parseSelectEntries((child.props as { children?: ReactNode }).children));
      return;
    }
    const directOption = parseOptionElement(child);
    if (directOption) {
      entries.push(directOption);
      return;
    }
    if (child.type === 'optgroup') {
      const props = child.props as { label?: string; disabled?: boolean; children?: ReactNode };
      const groupOptions: ParsedOption[] = [];
      Children.forEach(props.children, (nested) => {
        if (!isValidElement(nested)) return;
        const parsed = parseOptionElement(nested, Boolean(props.disabled));
        if (parsed) groupOptions.push(parsed);
      });
      if (groupOptions.length > 0) {
        entries.push({
          kind: 'group',
          label: props.label ?? '',
          options: groupOptions,
        });
      }
    }
  });
  return entries;
}

export type NativeSelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, 'children'> & {
  theme?: NativeSelectTheme;
  variant?: NativeSelectVariant;
  wrapperClassName?: string;
  chevronSize?: number;
  chevronClassName?: string;
  children?: ReactNode;
};

type MenuPosition = {
  left: number;
  top?: number;
  bottom?: number;
  minWidth: number;
  maxHeight: number;
};

/**
 * Sole custom Select control (button trigger + Portal floating listbox).
 * Accepts standard `<option>` / `<optgroup>` children and `value` / `onChange`.
 * Default `theme="brand"` for `apps/web`; `theme="zinc"` for `apps/ops`.
 */
export function NativeSelect({
  theme = 'brand',
  variant,
  className = '',
  wrapperClassName,
  chevronSize,
  chevronClassName,
  value,
  defaultValue,
  onChange,
  disabled = false,
  id,
  name,
  title,
  children,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
}: NativeSelectProps) {
  const tokens = THEME_CLASSES[theme];
  const resolvedVariant: NativeSelectVariant | null = variant
    ? variant
    : !className
      ? 'field'
      : null;

  const faceClass =
    resolvedVariant === 'field'
      ? tokens.field
      : resolvedVariant === 'compact'
        ? tokens.compact
        : '';
  const defaultWrapper = resolvedVariant === 'field' ? 'w-full' : '';
  const defaultChevronSize = resolvedVariant === 'compact' ? 12 : 14;
  const defaultChevronClass =
    resolvedVariant === 'compact' ? 'right-2 opacity-70' : 'right-2.5 opacity-70';

  const triggerClassName = [
    'text-left flex items-center cursor-pointer select-none transition-colors',
    faceClass,
    className,
  ]
    .filter(Boolean)
    .join(' ');
  const resolvedWrapperClassName = wrapperClassName ?? defaultWrapper;
  const resolvedChevronSize = chevronSize ?? defaultChevronSize;
  const resolvedChevronClassName = chevronClassName ?? defaultChevronClass;

  const entries = useMemo(() => parseSelectEntries(children), [children]);
  const flatOptions = useMemo(() => {
    const list: ParsedOption[] = [];
    for (const entry of entries) {
      if (entry.kind === 'option') list.push(entry);
      else list.push(...entry.options);
    }
    return list;
  }, [entries]);

  const isControlled = value !== undefined;
  const [uncontrolledValue, setUncontrolledValue] = useState<string>(() =>
    defaultValue !== undefined ? String(defaultValue) : flatOptions[0]?.value ?? '',
  );
  const currentValue = isControlled ? String(value ?? '') : uncontrolledValue;

  const selectedOption = useMemo(
    () => flatOptions.find((o) => o.value === currentValue) ?? flatOptions[0],
    [flatOptions, currentValue],
  );

  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const [menuPos, setMenuPos] = useState<MenuPosition | null>(null);
  const [hasMoreBelow, setHasMoreBelow] = useState(false);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const listboxId = useId();

  useEffect(() => {
    setMounted(true);
  }, []);

  const updateMenuPosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const gap = 6;
    const margin = 8;
    const minWidth = Math.max(rect.width, 168);
    const maxWidth = window.innerWidth - margin * 2;
    const clampedWidth = Math.min(minWidth, maxWidth);
    const left = Math.max(margin, Math.min(rect.left, window.innerWidth - clampedWidth - margin));

    const spaceBelow = window.innerHeight - rect.bottom - margin - gap;
    const spaceAbove = rect.top - margin - gap;
    const openUpward = spaceBelow < 210 && spaceAbove > spaceBelow;
    const available = openUpward ? spaceAbove : spaceBelow;
    const maxHeight = Math.max(120, Math.min(288, available));

    if (openUpward) {
      setMenuPos({
        left,
        bottom: window.innerHeight - rect.top + gap,
        minWidth: clampedWidth,
        maxHeight,
      });
    } else {
      setMenuPos({
        left,
        top: rect.bottom + gap,
        minWidth: clampedWidth,
        maxHeight,
      });
    }
  }, []);

  const syncScrollHint = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    setHasMoreBelow(el.scrollHeight - el.scrollTop - el.clientHeight > 6);
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updateMenuPosition();
    const selectedIdx = flatOptions.findIndex((o) => o.value === currentValue && !o.disabled);
    const firstEnabledIdx = flatOptions.findIndex((o) => !o.disabled);
    const targetIdx = selectedIdx >= 0 ? selectedIdx : firstEnabledIdx;
    setActiveIndex(targetIdx);

    const raf = window.requestAnimationFrame(() => {
      if (targetIdx >= 0) {
        optionRefs.current[targetIdx]?.scrollIntoView({ block: 'nearest' });
      }
      syncScrollHint();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, flatOptions, currentValue, updateMenuPosition, syncScrollHint]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onResizeOrScroll = (e: Event) => {
      if (e.type === 'scroll' && menuRef.current?.contains(e.target as Node)) return;
      updateMenuPosition();
    };

    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
    };
  }, [open, updateMenuPosition]);

  const commitValue = useCallback(
    (nextValue: string) => {
      if (!isControlled) {
        setUncontrolledValue(nextValue);
      }
      if (onChange && nextValue !== currentValue) {
        const syntheticEvent = {
          target: { value: nextValue, name: name ?? '' },
          currentTarget: { value: nextValue, name: name ?? '' },
        } as ChangeEvent<HTMLSelectElement>;
        onChange(syntheticEvent);
      }
      setOpen(false);
      triggerRef.current?.focus();
    },
    [isControlled, onChange, currentValue, name],
  );

  const moveHighlight = useCallback(
    (delta: 1 | -1) => {
      if (flatOptions.length === 0) return;
      let idx = activeIndex;
      for (let i = 0; i < flatOptions.length; i++) {
        idx = (idx + delta + flatOptions.length) % flatOptions.length;
        if (!flatOptions[idx].disabled) {
          setActiveIndex(idx);
          optionRefs.current[idx]?.scrollIntoView({ block: 'nearest' });
          return;
        }
      }
    },
    [flatOptions, activeIndex],
  );

  const handleTriggerKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
      } else {
        moveHighlight(1);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
      } else {
        moveHighlight(-1);
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
      } else if (activeIndex >= 0 && flatOptions[activeIndex] && !flatOptions[activeIndex].disabled) {
        commitValue(flatOptions[activeIndex].value);
      }
    }
  };

  const renderOption = (opt: ParsedOption, idx: number) => {
    const isSelected = opt.value === currentValue;
    const isActive = idx === activeIndex;
    return (
      <button
        key={`${opt.value}-${idx}`}
        ref={(el) => {
          optionRefs.current[idx] = el;
        }}
        type="button"
        role="option"
        aria-selected={isSelected}
        disabled={opt.disabled}
        onMouseEnter={() => {
          if (!opt.disabled) setActiveIndex(idx);
        }}
        onClick={() => {
          if (!opt.disabled) commitValue(opt.value);
        }}
        className={`w-full text-left rounded-lg px-3 py-2 text-sm leading-snug transition-colors flex items-center justify-between gap-2 ${
          opt.disabled
            ? tokens.optionDisabled
            : isSelected
              ? tokens.optionSelected
              : isActive
                ? tokens.optionActive
                : tokens.optionIdle
        }`}
      >
        <span className="min-w-0 flex-1 truncate">{opt.label}</span>
        {isSelected ? (
          <svg
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
            className={`shrink-0 ${tokens.check}`}
            aria-hidden
          >
            <path
              d="M3.5 8.5l3 3 6-7"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        ) : null}
      </button>
    );
  };

  let flatCursor = 0;

  return (
    <span className={`relative inline-flex shrink-0 ${resolvedWrapperClassName}`.trim()}>
      {name ? <input type="hidden" name={name} value={currentValue} /> : null}
      <button
        ref={triggerRef}
        id={id}
        type="button"
        title={title}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev);
        }}
        onKeyDown={handleTriggerKeyDown}
        className={`${triggerClassName} ${open ? tokens.triggerOpen : ''}`}
      >
        <span className="block min-w-0 flex-1 truncate">{selectedOption?.label ?? ''}</span>
      </button>
      <NativeSelectChevron
        theme={theme}
        size={resolvedChevronSize}
        className={`${resolvedChevronClassName} ${open ? 'rotate-180' : ''}`}
      />

      {open && mounted && menuPos
        ? createPortal(
            <div
              ref={menuRef}
              onClick={(e) => e.stopPropagation()}
              style={{
                left: menuPos.left,
                top: menuPos.top,
                bottom: menuPos.bottom,
                minWidth: menuPos.minWidth,
                maxWidth: 'calc(100vw - 16px)',
              }}
              className={tokens.menu}
            >
              <div
                ref={listRef}
                id={listboxId}
                role="listbox"
                aria-label={ariaLabel}
                onScroll={syncScrollHint}
                style={{ maxHeight: menuPos.maxHeight }}
                className="overflow-y-auto overscroll-contain space-y-0.5"
              >
                {entries.map((entry, entryIdx) => {
                  if (entry.kind === 'option') {
                    return renderOption(entry, flatCursor++);
                  }

                  return (
                    <div key={`group-${entry.label}-${entryIdx}`} className="pt-1 first:pt-0">
                      <div
                        className={`px-3 py-1 text-[11px] font-medium uppercase tracking-wider select-none ${tokens.groupLabel}`}
                      >
                        {entry.label}
                      </div>
                      <div className="space-y-0.5">
                        {entry.options.map((opt) => renderOption(opt, flatCursor++))}
                      </div>
                    </div>
                  );
                })}
              </div>
              {hasMoreBelow ? (
                <div
                  aria-hidden
                  className={`pointer-events-none flex items-center justify-center pt-1 ${tokens.scrollHint}`}
                >
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                    <path
                      d="M4 6l4 4 4-4"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </span>
  );
}
