'use client';

import Link from 'next/link';
import { useCallback, useState } from 'react';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { ActionDialog, useRequest } from '@/components/dashboard/customers/ActionDialog';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { ListPaginationBar } from '@/components/ui/ListPaginationBar';
import { NativeSelect } from '@/components/ui/NativeSelect';
import { showToast } from '@/components/ui/Toast';
import {
  COUPON_VOID_REASON_MAX_LENGTH,
  type CouponFilter,
  type CouponListItem,
  type CouponListResult,
} from '@/lib/coupons/coupon-rules';
import { customerApi } from '@/lib/customers/client-api';
import { CUSTOMER_SEARCH_MAX_LENGTH } from '@/lib/customers/customer-rules';
import { DASHBOARD_COMPACT_SEARCH_CLASS } from '@/lib/form-control-text';
import { couponRewardLabel, couponText, getCouponMessages } from '@/lib/i18n/coupon-messages';
import { getCustomerMessages } from '@/lib/i18n/customer-messages';
import { fillTemplate } from '@/lib/i18n/fill-template';
import type { DashboardListQuery } from '@/lib/use-dashboard-list-query';
import { useDashboardListQuery } from '@/lib/use-dashboard-list-query';
import { calendarDateInTimezone } from '@/lib/zoned-time';

type Filters = { q: string; filter: CouponFilter | '' };

/** Coupons of the store, or of one customer (`customerId`: no search box, no member column). */
export function CouponList({
  customerId,
  onVoided,
}: {
  customerId?: string;
  onVoided?: () => void;
}) {
  const { api, href, timeZone, canVoidCoupons } = useDashboardStore();
  const { lang } = useLanguage();
  const t = getCouponMessages(lang);
  const customerT = getCustomerMessages(lang);
  const [voiding, setVoiding] = useState<CouponListItem | null>(null);

  const fetchList = useCallback(
    ({ filters, page, pageSize, signal }: DashboardListQuery<Filters> & { signal: AbortSignal }) => {
      const search = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
      if (customerId) search.set('customer_id', customerId);
      if (filters.q.trim()) search.set('q', filters.q.trim());
      if (filters.filter) search.set('filter', filters.filter);
      return customerApi<CouponListResult>(api(`/coupons?${search}`), { signal });
    },
    [api, customerId],
  );
  const { draftFilters, patchDraftFilters, query, data, loading, setPage, setPageSize, refresh } =
    useDashboardListQuery<Filters, CouponListResult>({
      initialFilters: { q: '', filter: '' },
      fetchList,
      onFetchError: () => showToast(customerT.loadFailed, 'error'),
    });

  const stateLabels = {
    usable: t.stateUsable,
    redeemed: t.stateRedeemed,
    expired: t.stateExpired,
    voided: t.stateVoided,
  };
  const columns = [
    ...(customerId ? [] : [t.colCustomer]),
    t.colReward,
    t.colSource,
    t.colValidUntil,
    t.colState,
    t.colIssued,
    ...(canVoidCoupons ? [customerT.colAction] : []),
  ];
  const rows = data?.items ?? [];

  return (
    <div className="space-y-3" data-testid="coupon-list">
      <div className="flex flex-wrap items-center gap-3">
        {customerId ? null : (
          <input
            type="search"
            className={DASHBOARD_COMPACT_SEARCH_CLASS}
            value={draftFilters.q}
            maxLength={CUSTOMER_SEARCH_MAX_LENGTH}
            onChange={(event) => patchDraftFilters({ q: event.target.value })}
            placeholder={customerT.searchPlaceholder}
            aria-label={customerT.searchPlaceholder}
            autoComplete="off"
          />
        )}
        <NativeSelect
          variant="compact"
          aria-label={t.colState}
          value={draftFilters.filter}
          onChange={(event) =>
            patchDraftFilters({ filter: event.target.value as Filters['filter'] })
          }
        >
          <option value="">{t.filterAll}</option>
          <option value="usable">{t.stateUsable}</option>
          <option value="expiring">{t.filterExpiring}</option>
          <option value="redeemed">{t.stateRedeemed}</option>
          <option value="expired">{t.stateExpired}</option>
          <option value="voided">{t.stateVoided}</option>
        </NativeSelect>
        {data && data.redeemed_total > 0 ? (
          <p className="text-sm text-brand-text-muted" data-testid="coupon-redeemed-total">
            {t.redeemedTotal}{' '}
            <span className="font-semibold tabular-nums text-brand-text">
              €{data.redeemed_total.toFixed(2)}
            </span>
          </p>
        ) : null}
      </div>
      <div
        className={`overflow-x-auto rounded-lg border border-brand-border ${loading && data ? 'opacity-60' : ''}`}
        aria-busy={loading || undefined}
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
                <td colSpan={columns.length} className="px-3 py-8 text-center text-brand-text-muted">
                  {loading ? customerT.loading : t.empty}
                </td>
              </tr>
            ) : null}
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-brand-border/60" data-testid="coupon-row">
                {customerId ? null : (
                  <td className="whitespace-nowrap px-3 py-2 font-medium">
                    <Link
                      href={href(`/customers/${row.customer_id}`)}
                      className="text-brand-ink underline-offset-2 hover:underline"
                    >
                      {row.customer_name ?? customerT.anonymizedName}
                    </Link>
                  </td>
                )}
                <td className="min-w-[10rem] px-3 py-2">{couponRewardLabel(lang, row)}</td>
                <td className="whitespace-nowrap px-3 py-2">
                  {row.campaign_name
                    ? couponText(lang, row.campaign_name)
                    : row.source === 'loyalty_redeem'
                      ? t.sourceLoyaltyRedeem
                      : t.sourceManual}
                </td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums">{row.valid_until}</td>
                <td className="px-3 py-2">
                  <span className="whitespace-nowrap">{stateLabels[row.state]}</span>
                  {row.redeemed_at ? (
                    <span className="whitespace-nowrap tabular-nums text-brand-text-muted">
                      {' '}
                      · {calendarDateInTimezone(new Date(row.redeemed_at), timeZone)} · −€
                      {Number(row.redeemed_amount_total).toFixed(2)}
                    </span>
                  ) : null}
                  {row.void_reason && row.void_reason !== 'customer_erased' ? (
                    <span className="text-brand-text-muted"> · {row.void_reason}</span>
                  ) : null}
                  {row.dish_missing && row.state === 'usable' ? (
                    <span className="mesa-text-danger"> · {t.dishMissing}</span>
                  ) : null}
                </td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums text-brand-text-muted">
                  {calendarDateInTimezone(new Date(row.created_at), timeZone)}
                </td>
                {canVoidCoupons ? (
                  <td className="whitespace-nowrap px-3 py-2">
                    {row.state === 'usable' ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setVoiding(row)}
                      >
                        {t.void}
                      </Button>
                    ) : null}
                  </td>
                ) : null}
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
        labels={customerT}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
        disabled={loading}
      />
      {voiding ? (
        <VoidCouponDialog
          coupon={voiding}
          onClose={() => setVoiding(null)}
          onVoided={() => {
            setVoiding(null);
            refresh();
            onVoided?.();
          }}
        />
      ) : null}
    </div>
  );
}

function VoidCouponDialog({
  coupon,
  onClose,
  onVoided,
}: {
  coupon: CouponListItem;
  onClose: () => void;
  onVoided: () => void;
}) {
  const { api } = useDashboardStore();
  const { lang } = useLanguage();
  const t = getCouponMessages(lang);
  const request = useRequest();
  const [reason, setReason] = useState('');
  const submit = async () => {
    const url = api(`/coupons/${coupon.id}/void`);
    if (await request.run(customerApi(url, { method: 'POST', body: { reason } }))) onVoided();
  };
  return (
    <ActionDialog
      title={t.voidTitle}
      confirmLabel={t.void}
      danger
      request={request}
      onClose={onClose}
      onConfirm={() => void submit()}
    >
      <p>
        {fillTemplate(t.voidBody, {
          name: coupon.customer_name ?? '—',
          reward: couponRewardLabel(lang, coupon),
        })}
      </p>
      <Input
        label={t.voidReason}
        maxLength={COUPON_VOID_REASON_MAX_LENGTH}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
    </ActionDialog>
  );
}
