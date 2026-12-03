'use client';

import type { ComponentProps, ReactNode } from 'react';
import Link from 'next/link';
import { Button, ButtonLink, buttonIcon, type ButtonVariant } from '@/components/ui/Button';
import { waiterUi } from '@/components/waiter/waiter-ui';
import { waiterStaffStickyChrome } from '@/lib/waiter-staff-sticky-chrome';

/**
 * Floor typography roles — one tier for dish names and buffet package names.
 * Controls use Button size="action"; prices/guest labels stay brand-text (not muted).
 */
export const waiterFloorType = {
  /** Ordered dish name, buffet package name, section entity titles. */
  listBody: 'text-lg font-semibold text-brand-text leading-snug',
  listBodyTruncate: 'min-w-0 truncate text-lg font-semibold text-brand-text',
  /** Ordered dish item code — same tier as listBody, gold for scanability. */
  listCode: 'text-lg font-semibold text-brand-gold tabular-nums leading-snug',
  listQty: 'shrink-0 text-lg font-semibold text-brand-text tabular-nums',
  /** Adult/child rate lines under a buffet package. */
  priceLine: 'mt-1 text-[15px] font-medium leading-snug text-brand-text tabular-nums',
  priceLineLoading: 'mt-1 text-sm font-medium text-brand-text',
  guestLabel: 'text-[15px] font-medium text-brand-text min-w-[2rem]',
  estimatedTotal: 'text-lg font-semibold text-brand-gold-dark tabular-nums',
} as const;

/** Shared horizontal gutter for buffet / toolbar / ordered-items cards. */
export const WAITER_DETAIL_GUTTER_PX = 'px-4';

/** Table-detail buffet rows: package name | adult stepper | child stepper. */
export const buffetDetailPackageGrid =
  'grid gap-3 sm:grid-cols-[minmax(0,1.2fr)_repeat(2,minmax(0,0.8fr))] sm:items-center';

/** Card surface for one buffet package row on table detail. */
export const buffetDetailPackageRow =
  'rounded-xl border border-brand-border/70 bg-brand-bg/40 p-3';

/**
 * Layout tokens for the occupied-table detail flow:
 * page identity → buffet guest counts → session toolbar → ordered items list.
 */
export const waiterDetailLayout = {
  cardBody: `${WAITER_DETAIL_GUTTER_PX} py-4`,
  /** Ordered dish rows — list title sits at top of this block, flush above first row. */
  sectionBody: `space-y-2 ${WAITER_DETAIL_GUTTER_PX} pt-2 pb-3`,
  /** Confirm open / continue ordering / close table — same action footprint. */
  primaryAction: 'w-full justify-center sm:w-auto whitespace-nowrap sm:max-w-none xl:w-auto',
  /** Transfer, merge, call bill. */
  secondaryAction: 'w-full justify-center sm:w-auto',
  buffetStrip:
    'grid w-full grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-4 xl:grid-cols-5 xl:items-stretch xl:gap-0',
  /** Cold-open confirm — aligns under guest stepper columns on the package grid. */
  buffetDetailSummaryRow: `mt-4 ${buffetDetailPackageGrid}`,
  buffetDetailSummaryActions: 'flex flex-wrap items-center justify-end gap-3 sm:col-span-2',
  /** Occupied-table actions — one centered row; buttons wrap on narrow viewports. */
  occupiedToolbarRow: 'flex flex-wrap items-center justify-center gap-2',
  /** Page exit — filled by footer slot (`pageFooterSlot`). */
  pageFooter: 'flex justify-center',
  /**
   * Single detail shell slots — stable height so cold→chrome→ready does not jump the page.
   * Body min-height ≈ buffet card + ordered header block (not full order list).
   */
  pageBodySlot: 'min-h-[18rem]',
  pageFooterSlot: 'mt-4 flex min-h-12 justify-center',
  pageFooterPlaceholder: 'invisible h-11 w-full max-w-xs',
  /**
   * Page identity chrome — sticks under staff top bars.
   * Opaque page bg; fixed `h-14` so ordered-items offset stays aligned (`belowPageHeading`).
   */
  pageHeading: `sticky ${waiterStaffStickyChrome.belowStaffTopBar} z-[25] mb-6 flex h-14 items-center bg-brand-bg`,
  pageHeadingRow:
    'flex w-full min-w-0 items-center justify-between gap-x-3',
  pageHeadingTitle:
    'min-w-0 truncate font-heading text-2xl leading-none text-brand-gold sm:text-3xl',
  pageHeadingMeta:
    'inline-flex shrink-0 items-center gap-1.5 text-[13px] text-brand-text-muted tabular-nums',
  /**
   * Session money chrome — sticky under page identity; meals/total/pre_bill only (not the list title).
   * Mobile: three centered rows; sm+: inline amounts + pre_bill on one row.
   * Opaque card bg so list rows never show through while scrolling.
   */
  orderedItemsMoneyChrome: `sticky ${waiterStaffStickyChrome.belowPageHeading} z-20 flex flex-col items-center gap-1.5 border-b border-brand-border/40 bg-brand-card ${WAITER_DETAIL_GUTTER_PX} py-3 sm:flex-row sm:items-center sm:justify-end sm:gap-2`,
  orderedItemsTitleRow: 'flex min-w-0 shrink-0 items-center gap-2',
  orderedItemsTitle: `${waiterFloorType.listBody} shrink-0 whitespace-nowrap`,
  /** Buffet package after「已点菜品」; sole `buffetOrderedTitle` (not a list row). */
  orderedItemsBuffetTitle: `${waiterFloorType.listBody} min-w-0 truncate text-brand-text-muted`,
  orderedItemsMoneyLine:
    'w-full text-center text-lg font-semibold text-brand-gold-dark tabular-nums sm:w-auto sm:text-right',
  orderedItemsPreBillAction: 'shrink-0 whitespace-nowrap',
  /**
   * Ordered dishes = one receipt grid for the whole list (unique shape). `orderedItemsList` owns
   * the tracks; each dish is one `orderedItemLine` (`col-span-full` subgrid), so every line shares
   * the same columns:
   * Narrow (below sm): [code | name+dots 1fr | mid auto] — mid flush right (more room for name).
   * sm+: [code | name+dots 1fr | mid auto | balance 1fr] — mid near center.
   * Code track = `max-content` → as wide as the longest code in this list; names start one
   * `gap-x-1.5` (≈ one space at `text-lg`) after it. Code as stored (≤ `MENU_ITEM_CODE_MAX_LENGTH`),
   * no zero-pad, never truncated. Never a fixed `ch` code track or a per-line grid template.
   * Unit price is sole `orderedItemUnitPrice` from `WaiterOrderLine.unitPrice` (not in label).
   * Secondary lines (full line width under the dish): wire `note` (choice + presets + free text),
   * then rare chargeable hint.
   */
  orderedItemsList:
    'grid min-w-0 grid-cols-[max-content_minmax(0,1fr)_auto] gap-x-1.5 gap-y-2 sm:grid-cols-[max-content_minmax(0,1fr)_auto_minmax(0,1fr)]',
  orderedItemLine: 'col-span-full grid min-w-0 grid-cols-subgrid items-center',
  orderedItemCode: `col-start-1 text-left ${waiterFloorType.listCode}`,
  orderedItemNameLeader: 'col-start-2 flex min-w-0 items-baseline gap-1.5',
  orderedItemLabel: waiterFloorType.listBodyTruncate,
  orderedItemLeader:
    'min-w-[0.75rem] flex-1 translate-y-[-0.35em] border-b border-dotted border-brand-border/70',
  orderedItemMid: 'col-start-3 flex shrink-0 items-center gap-2',
  orderedItemBalance: 'col-start-4 hidden min-w-0 sm:block',
  orderedItemUnitPrice:
    'shrink-0 text-lg font-semibold tabular-nums text-brand-gold leading-snug',
  orderedItemStatus:
    'shrink-0 rounded-md bg-amber-100 px-2 py-0.5 text-[13px] font-medium text-amber-950',
  orderedItemNote: 'col-span-full mt-0.5 text-sm leading-snug text-brand-text-muted',
  orderedItemChargeableHint: 'col-span-full mt-0.5 text-sm text-brand-text-muted',
  orderedItemQty: waiterFloorType.listQty,
  orderedItemActions: 'flex shrink-0 items-center gap-2',
} as const;

/**
 * Narrow modal layout for dashboard open-table sheet (viewport breakpoints not used).
 * `actionRow` / `actionButton` belong in `Modal.footer` only — equal-width fill + table icon on confirm.
 */
export const openTableSheetLayout = {
  stack: 'flex flex-col gap-4',
  buffetHeader: 'space-y-1',
  guestBlock:
    'space-y-3 rounded-xl border border-brand-border/50 bg-brand-bg/40 px-3 py-3',
  total: waiterFloorType.estimatedTotal,
  actionRow: 'flex w-full flex-col-reverse gap-2 sm:flex-row',
  actionButton: 'w-full sm:flex-1 justify-center',
} as const;

/** One radio card in the single-select buffet package list (checked = gold border). */
export function buffetPackageOptionClass(checked: boolean): string {
  // Always `border-2` so select/unselect only changes color — never 1px↔2px layout shift.
  return [
    'flex min-h-[60px] cursor-pointer items-center gap-3 rounded-xl border-2 px-3 py-2.5 bg-brand-bg/40',
    checked ? 'border-brand-gold' : 'border-brand-border/70',
  ].join(' ');
}

export type BuffetStripEdge = 'start' | 'mid' | 'end';

export function buffetStripSectionClass(edge: BuffetStripEdge, extra = ''): string {
  const base = 'flex min-w-0 flex-col justify-center';
  const edgeClass =
    edge === 'start'
      ? 'xl:pr-4'
      : edge === 'end'
        ? 'xl:border-l xl:border-brand-border/50 xl:pl-4 xl:items-end'
        : 'xl:border-l xl:border-brand-border/50 xl:px-4';
  return [base, edgeClass, extra].filter(Boolean).join(' ');
}

export function WaiterDetailCard({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={`${waiterUi.cardSurface} ${className}`}>{children}</div>;
}

type PrimaryButtonProps = Omit<ComponentProps<typeof Button>, 'size' | 'variant'> & {
  variant?: Extract<ButtonVariant, 'gold' | 'close'>;
  icon?: ReactNode;
};

/** Primary session action (gold fill or close outline). */
export function WaiterTablePrimaryButton({
  variant = 'gold',
  icon,
  className = '',
  children,
  ...props
}: PrimaryButtonProps) {
  return (
    <Button
      variant={variant}
      size="action"
      className={`${waiterDetailLayout.primaryAction}${className ? ` ${className}` : ''}`}
      {...props}
    >
      {icon}
      {children}
    </Button>
  );
}

type PrimaryLinkProps = Omit<ComponentProps<typeof Link>, 'className'> & {
  className?: string;
  disabled?: boolean;
  icon?: ReactNode;
};

export function WaiterTablePrimaryLink({
  icon,
  className = '',
  disabled = false,
  children,
  ...props
}: PrimaryLinkProps) {
  return (
    <ButtonLink
      variant="gold"
      size="action"
      disabled={disabled}
      className={`${waiterDetailLayout.primaryAction}${className ? ` ${className}` : ''}`}
      {...props}
    >
      {icon}
      {children}
    </ButtonLink>
  );
}

type SecondaryButtonProps = Omit<ComponentProps<typeof Button>, 'size' | 'variant'> & {
  icon?: ReactNode;
};

export function WaiterTableSecondaryButton({
  icon,
  className = '',
  children,
  ...props
}: SecondaryButtonProps) {
  return (
    <Button
      variant="soft"
      size="action"
      className={`${waiterDetailLayout.secondaryAction}${className ? ` ${className}` : ''}`}
      {...props}
    >
      {icon}
      {children}
    </Button>
  );
}

type WaiterBoardBackControlBase = {
  label: string;
  className?: string;
  disabled?: boolean;
};

type WaiterBoardBackControlProps =
  | (WaiterBoardBackControlBase & {
      href: string;
      onClick?: never;
    })
  | (WaiterBoardBackControlBase & {
      href?: never;
      onClick: () => void;
    });

/**
 * Sole waiter-board leave-surface back: soft + action + `← {label}`.
 * Link (`href`) for table detail → board; button (`onClick`) for in-board surfaces
 * (e.g. together-group detail → list).
 */
export function WaiterBoardBackControl({
  label,
  className = '',
  disabled = false,
  ...props
}: WaiterBoardBackControlProps) {
  const children = <>← {label}</>;
  if ('href' in props && props.href) {
    return (
      <ButtonLink
        href={props.href}
        variant="soft"
        size="action"
        disabled={disabled}
        className={className}
      >
        {children}
      </ButtonLink>
    );
  }
  return (
    <Button
      type="button"
      variant="soft"
      size="action"
      disabled={disabled}
      onClick={props.onClick}
      className={className}
    >
      {children}
    </Button>
  );
}

export function WaiterTableBackToBoardFooter({
  boardHref,
  label,
}: {
  boardHref: string;
  label: string;
}) {
  return (
    <div className={waiterDetailLayout.pageFooter}>
      <WaiterBoardBackControl
        href={boardHref}
        label={label}
        className={waiterDetailLayout.secondaryAction}
      />
    </div>
  );
}

/** Sole body placeholder — cold slot, chrome ordered wait, and route loading.tsx. */
export function WaiterTableDetailContentSkeleton({
  label,
  /** One card under chrome toolbar; full = two cards for cold / route loading. */
  density = 'full',
}: {
  label: string;
  density?: 'full' | 'ordered';
}) {
  const card = (titleW: string, bodyH: string) => (
    <div className={`${waiterUi.cardSurface} p-6 animate-pulse`}>
      <div className={`mb-4 h-5 ${titleW} rounded bg-brand-border/60`} />
      <div className={`${bodyH} rounded bg-brand-border/40`} />
    </div>
  );
  return (
    <div className="space-y-4" aria-busy="true" aria-label={label || undefined}>
      {card('w-48', 'h-24')}
      {density === 'full' ? card('w-40', 'h-16') : null}
      {label ? <p className="text-sm text-brand-text-muted">{label}</p> : null}
    </div>
  );
}

/** Footer slot filler — same footprint as WaiterTableBackToBoardFooter before ready. */
export function WaiterTableDetailFooterPlaceholder() {
  return <div className={waiterDetailLayout.pageFooterPlaceholder} aria-hidden />;
}

export { buttonIcon };
