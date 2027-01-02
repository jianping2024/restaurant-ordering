'use client';

import Link from 'next/link';
import { useCallback, useState } from 'react';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { AnonymizeCustomerDialog } from '@/components/dashboard/customers/AnonymizeCustomerDialog';
import { CustomerIdentifyBox } from '@/components/dashboard/customers/CustomerIdentifyBox';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { ListPaginationBar } from '@/components/ui/ListPaginationBar';
import { showToast } from '@/components/ui/Toast';
import { customerApi } from '@/lib/customers/client-api';
import {
  CUSTOMER_SEARCH_MAX_LENGTH,
  type CustomerListItem,
  type CustomerListResult,
} from '@/lib/customers/customer-rules';
import { DASHBOARD_COMPACT_SEARCH_CLASS } from '@/lib/form-control-text';
import { getCouponMessages } from '@/lib/i18n/coupon-messages';
import { getCustomerMessages } from '@/lib/i18n/customer-messages';
import { getLoyaltyMessages } from '@/lib/i18n/loyalty-messages';
import type { ListPageSize } from '@/lib/paginate-list';
import { useDashboardListQuery } from '@/lib/use-dashboard-list-query';
import { calendarDateInTimezone } from '@/lib/zoned-time';

/**
 * 「客户」 list. `eraseOnly` = Ops switch off while old files remain: search + anonymize only,
 * no 360 link, tags, counts.
 */
export function CustomersManager({ eraseOnly }: { eraseOnly: boolean }) {
  const { api, href, timeZone } = useDashboardStore();
  const { lang } = useLanguage();
  const t = getCustomerMessages(lang);
  const [target, setTarget] = useState<CustomerListItem | null>(null);

  const fetchList = useCallback(
    ({
      filters,
      page,
      pageSize,
      signal,
    }: {
      filters: { q: string };
      page: number;
      pageSize: ListPageSize;
      signal: AbortSignal;
    }) => {
      const search = new URLSearchParams({
        q: filters.q.trim(),
        page: String(page),
        page_size: String(pageSize),
      });
      return customerApi<CustomerListResult>(api(`/customers?${search}`), { signal });
    },
    [api],
  );
  const { draftFilters, patchDraftFilters, query, data, loading, setPage, setPageSize, refresh } =
    useDashboardListQuery<{ q: string }, CustomerListResult>({
      initialFilters: { q: '' },
      fetchList,
      onFetchError: () => showToast(t.loadFailed, 'error'),
    });

  const columns = eraseOnly
    ? [t.colName, t.colPhone, t.colEmail, t.colAction]
    : [
        t.colName,
        t.colPhone,
        t.colEmail,
        t.colType,
        t.colTags,
        t.colReservations,
        t.colTakeaways,
        getLoyaltyMessages(lang).earnCount30d,
        t.colLastActivity,
      ];
  const rows = data?.items ?? [];
  const searchPending = loading || draftFilters.q.trim() !== query.filters.q.trim();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl text-brand-gold">
            {eraseOnly ? t.eraseOnlyTitle : t.title}
          </h1>
          <p className="mt-1 text-sm text-brand-text-muted">
            {eraseOnly ? t.eraseOnlySubtitle : t.subtitle}
          </p>
        </div>
        {eraseOnly ? null : (
          <Link
            href={href('/customers/coupons')}
            className="rounded-lg border border-brand-border bg-brand-card px-4 py-2 text-sm font-medium text-brand-text hover:border-brand-gold/50"
          >
            {getCouponMessages(lang).title}
          </Link>
        )}
      </div>
      {eraseOnly ? null : <CustomerIdentifyBox />}
      <input
        type="search"
        className={DASHBOARD_COMPACT_SEARCH_CLASS}
        value={draftFilters.q}
        maxLength={CUSTOMER_SEARCH_MAX_LENGTH}
        onChange={(event) => patchDraftFilters({ q: event.target.value })}
        placeholder={t.searchPlaceholder}
        aria-label={t.searchPlaceholder}
        autoComplete="off"
      />
      <div
        className={`overflow-x-auto rounded-lg border border-brand-border ${searchPending && data ? 'opacity-60' : ''}`}
        aria-busy={searchPending || undefined}
      >
        <table className="min-w-full text-left text-sm">
          <thead className="bg-brand-bg/60 text-brand-text-muted">
            <tr>
              {columns.map((label) => (
                <th key={label} className="whitespace-nowrap px-3 py-2 font-medium">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length}
                  className="px-3 py-8 text-center text-brand-text-muted"
                >
                  {loading ? t.loading : t.empty}
                </td>
              </tr>
            ) : null}
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-brand-border/60" data-testid="customer-row">
                <td className="whitespace-nowrap px-3 py-2 font-medium">
                  {eraseOnly ? (
                    row.name
                  ) : (
                    <Link
                      href={href(`/customers/${row.id}`)}
                      className="text-brand-ink underline-offset-2 hover:underline"
                    >
                      {row.name}
                    </Link>
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums">{row.phone ?? '—'}</td>
                <td className="whitespace-nowrap px-3 py-2">{row.email ?? '—'}</td>
                {eraseOnly ? (
                  <td className="whitespace-nowrap px-3 py-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => setTarget(row)}>
                      {t.anonymize}
                    </Button>
                  </td>
                ) : (
                  <>
                    <td className="whitespace-nowrap px-3 py-2">
                      {row.enrollment_status === 'member' ? t.typeMember : t.typeGuest}
                    </td>
                    <td className="min-w-[8rem] px-3 py-2">{row.tags?.join('、') || '—'}</td>
                    <td className="px-3 py-2 tabular-nums">{row.reservation_count}</td>
                    <td className="px-3 py-2 tabular-nums">{row.takeaway_count}</td>
                    <td className="px-3 py-2 tabular-nums">{row.earn_count_30d ?? 0}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-brand-text-muted">
                      {row.last_activity_at
                        ? calendarDateInTimezone(new Date(row.last_activity_at), timeZone)
                        : '—'}
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ListPaginationBar
        page={query.page}
        totalPages={Math.max(1, Math.ceil((data?.total ?? 0) / query.pageSize))}
        total={data?.total ?? 0}
        pageSize={query.pageSize}
        labels={t}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
        disabled={loading}
      />
      {target ? (
        <AnonymizeCustomerDialog
          customer={target}
          onClose={() => setTarget(null)}
          onAnonymized={() => {
            setTarget(null);
            refresh();
          }}
        />
      ) : null}
    </div>
  );
}
