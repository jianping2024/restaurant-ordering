'use client';

import { useCallback } from 'react';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import {
  ClearExpiredGuestInfoButton,
  ClearGuestInfoButton,
} from '@/components/dashboard/customers/GuestInfoButtons';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { ListPaginationBar } from '@/components/ui/ListPaginationBar';
import { showToast } from '@/components/ui/Toast';
import { customerApi } from '@/lib/customers/client-api';
import { isReservationGuestInfoClearable } from '@/lib/customers/customer-rules';
import { getCustomerMessages } from '@/lib/i18n/customer-messages';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getReservationMessages } from '@/lib/i18n/reservation-messages';
import type { ListPageSize } from '@/lib/paginate-list';
import type { PastReservationsResult } from '@/lib/reservations/reservation-rules';
import { useDashboardListQuery } from '@/lib/use-dashboard-list-query';
import { calendarDateInTimezone } from '@/lib/zoned-time';

const NO_FILTERS = {};

/** 「过去的订座」: bookings before today, paged on demand; where staff clear guest info. */
export function ReservationsHistoryView() {
  const { api, timeZone } = useDashboardStore();
  const { lang } = useLanguage();
  const t = getCustomerMessages(lang);
  const reservationT = getReservationMessages(lang).staff;
  const today = calendarDateInTimezone(new Date(), timeZone);

  const fetchList = useCallback(
    ({ page, pageSize, signal }: { page: number; pageSize: ListPageSize; signal: AbortSignal }) =>
      customerApi<PastReservationsResult>(
        api(`/reservations/history?page=${page}&page_size=${pageSize}`),
        { signal },
      ),
    [api],
  );
  const { query, data, loading, setPage, setPageSize, refresh } = useDashboardListQuery<
    typeof NO_FILTERS,
    PastReservationsResult
  >({
    initialFilters: NO_FILTERS,
    fetchList,
    onFetchError: () => showToast(t.loadFailed, 'error'),
  });
  const rows = data?.items ?? [];

  return (
    <div className="mt-4 space-y-3">
      <div className="flex justify-end">
        <ClearExpiredGuestInfoButton onCleared={refresh} />
      </div>
      <div
        className={`overflow-x-auto rounded-lg border border-brand-border ${loading && data ? 'opacity-60' : ''}`}
        aria-busy={loading || undefined}
      >
        <table className="min-w-full text-left text-sm">
          <thead className="bg-brand-bg/60 text-brand-text-muted">
            <tr>
              <th className="whitespace-nowrap px-3 py-2 font-medium">{t.historyDate}</th>
              <th className="whitespace-nowrap px-3 py-2 font-medium">{t.colName}</th>
              <th className="whitespace-nowrap px-3 py-2 font-medium">{t.colPhone}</th>
              <th className="whitespace-nowrap px-3 py-2 font-medium">{t.historyStatus}</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-brand-text-muted">
                  {loading ? t.loading : t.historyEmpty}
                </td>
              </tr>
            ) : null}
            {rows.map((row) => (
              <tr
                key={row.id}
                className="border-t border-brand-border/60"
                data-testid="past-reservation-row"
              >
                <td className="whitespace-nowrap px-3 py-2 tabular-nums">
                  {row.reservation_date} {row.slot_time} ·{' '}
                  {fillTemplate(t.partySize, { count: row.party_size })}
                </td>
                <td className="whitespace-nowrap px-3 py-2">
                  {row.guest_name ?? <span className="text-brand-text-muted">{t.cleared}</span>}
                </td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums">
                  {row.guest_phone ?? '—'}
                </td>
                <td className="whitespace-nowrap px-3 py-2">{reservationT.status[row.status]}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right">
                  {isReservationGuestInfoClearable(row, today) ? (
                    <ClearGuestInfoButton kind="reservation" id={row.id} onCleared={refresh} />
                  ) : null}
                </td>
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
    </div>
  );
}
