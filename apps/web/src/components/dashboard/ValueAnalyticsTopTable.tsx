import type { ReactNode } from 'react';

type Column<T> = {
  key: keyof T;
  header: string;
  align?: 'left' | 'right';
  widthClass?: string;
  render?: (row: T) => ReactNode;
  /** When set, header is a button (e.g. rank sort toggle). */
  onHeaderClick?: () => void;
  headerSuffix?: string;
};

type Props<T extends { rank: number }> = {
  title: string;
  rows: T[];
  columns: Column<T>[];
  emptyText?: string;
  footer?: ReactNode;
  /** Full-bleed bottom bar inside the card (e.g. `ListPaginationBar` with its own `border-t`). */
  bottomSlot?: ReactNode;
  headerExtra?: ReactNode;
  dense?: boolean;
};

export function ValueAnalyticsTopTable<T extends { rank: number }>({
  title,
  rows,
  columns,
  emptyText = '—',
  footer,
  bottomSlot,
  headerExtra,
  dense = false,
}: Props<T>) {
  const cellPad = dense ? 'py-1.5' : 'py-3';
  const headPad = dense ? 'py-1.5' : 'py-2.5';
  const tableText = dense ? 'text-[13px]' : 'text-sm';
  return (
    <section className="bg-brand-card border border-brand-border rounded-2xl overflow-hidden shadow-sm h-full flex flex-col">
      <div className="px-5 sm:px-6 py-4 border-b border-brand-border flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-heading text-lg font-semibold text-brand-text">{title}</h2>
        {headerExtra ? <div className="flex flex-wrap items-center gap-2.5">{headerExtra}</div> : null}
      </div>
      <div className="overflow-x-auto">
        <table className={`w-full ${tableText}`}>
          <thead>
            <tr className="text-brand-text-muted border-b border-brand-border bg-brand-bg/35">
              {columns.map((col) => (
                <th
                  key={String(col.key)}
                  className={`px-4 sm:px-5 ${headPad} font-medium whitespace-nowrap ${col.widthClass ?? ''} ${col.align === 'right' ? 'text-right' : 'text-left'}`}
                >
                  {col.onHeaderClick ? (
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 hover:text-brand-text transition-colors"
                      onClick={col.onHeaderClick}
                    >
                      <span>{col.header}</span>
                      {col.headerSuffix ? (
                        <span className="text-brand-gold tabular-nums" aria-hidden>
                          {col.headerSuffix}
                        </span>
                      ) : null}
                    </button>
                  ) : (
                    col.header
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length}
                  className="px-5 py-10 text-center text-[13px] text-brand-text-muted"
                >
                  {emptyText}
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr
                  key={row.rank}
                  className="border-b border-brand-border/60 last:border-0 hover:bg-brand-bg/40 transition-colors"
                >
                  {columns.map((col) => (
                    <td
                      key={String(col.key)}
                      className={`px-4 sm:px-5 ${cellPad} text-brand-text ${col.widthClass ?? ''} ${col.align === 'right' ? 'text-right' : 'text-left'}`}
                    >
                      {col.render ? col.render(row) : String(row[col.key] ?? '')}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {footer ? <div className="px-5 sm:px-6 py-3 border-t border-brand-border mt-auto">{footer}</div> : null}
      {bottomSlot ? <div className="mt-auto">{bottomSlot}</div> : null}
    </section>
  );
}
