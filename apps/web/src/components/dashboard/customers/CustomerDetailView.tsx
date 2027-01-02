'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { CouponList } from '@/components/dashboard/coupons/CouponList';
import { IssueCouponsDialog } from '@/components/dashboard/coupons/IssueCouponsDialog';
import { AnonymizeCustomerDialog } from '@/components/dashboard/customers/AnonymizeCustomerDialog';
import { CustomerLoyaltySection } from '@/components/dashboard/customers/CustomerLoyaltySection';
import { CustomerNotesSection } from '@/components/dashboard/customers/CustomerNotesSection';
import { LoadPlaceholder } from '@/components/dashboard/customers/LoadPlaceholder';
import { MemberActions } from '@/components/dashboard/customers/MemberActions';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { SegmentedTabs } from '@/components/ui/SegmentedTabs';
import type { CustomerDetail } from '@/lib/customers/customer-rules';
import { useCustomerData } from '@/lib/customers/use-customer-data';
import { formatCollectedPaymentTime } from '@/lib/format-dashboard-date';
import { getCouponMessages } from '@/lib/i18n/coupon-messages';
import { getCustomerMessages } from '@/lib/i18n/customer-messages';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getLoyaltyMessages } from '@/lib/i18n/loyalty-messages';
import { getOnlineTakeawayMessages } from '@/lib/i18n/online-takeaway-messages';
import { getReservationMessages } from '@/lib/i18n/reservation-messages';
import type { CustomerLoyaltySummary } from '@/lib/loyalty/loyalty-rules';
import { formatOperationLogDetail, operationLogActionLabel } from '@/lib/operation-logs/detail-text';
import type { OperationLogRow } from '@/lib/operation-logs/types';
import { calendarDateInTimezone } from '@/lib/zoned-time';

type DetailResponse = { customer: CustomerDetail; logs: OperationLogRow[] };
type DetailTab = 'coupons' | 'loyalty' | 'orders' | 'logs';

/** 客户 360: compact identity header, KPI strip, tabbed history, and sticky notes rail on desktop. */
export function CustomerDetailView({ customerId }: { customerId: string }) {
  const { api, href, timeZone, canManageCustomers, canIssueCoupons } = useDashboardStore();
  const { lang } = useLanguage();
  const t = getCustomerMessages(lang);
  const couponT = getCouponMessages(lang);
  const loyaltyT = getLoyaltyMessages(lang);
  const reservationT = getReservationMessages(lang).staff;
  const takeawayT = getOnlineTakeawayMessages(lang).staff;
  const url = api(`/customers/${customerId}`);
  const { data, failed, reload } = useCustomerData<DetailResponse>(url);
  const isMember = data?.customer.enrollment_status === 'member';
  const loyalty = useCustomerData<CustomerLoyaltySummary>(
    isMember ? api(`/customers/${customerId}/loyalty`) : null,
  );
  const [activeTab, setActiveTab] = useState<DetailTab>('coupons');
  const [anonymizing, setAnonymizing] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const [issuedCount, setIssuedCount] = useState(0);

  const backLink = (
    <Link href={href('/customers')} className="text-sm text-brand-text-muted hover:text-brand-text">
      ← {t.back}
    </Link>
  );
  if (!data) {
    return (
      <div className="space-y-4">
        {backLink}
        <LoadPlaceholder failed={failed} onRetry={reload} />
      </div>
    );
  }

  const { customer, logs } = data;
  const erased = customer.status === 'anonymized';
  const tabs = isMember
    ? [
        { id: 'coupons', label: couponT.title },
        { id: 'loyalty', label: loyaltyT.ledgerTitle },
        { id: 'orders', label: t.tabOrders },
        { id: 'logs', label: t.tabLogs },
      ]
    : [
        { id: 'orders', label: t.tabOrders },
        { id: 'logs', label: t.tabLogs },
      ];
  const currentTab: DetailTab = isMember ? activeTab : activeTab === 'logs' ? 'logs' : 'orders';

  const onCouponVoided = () => {
    void loyalty.reload();
    void reload();
  };

  return (
    <div className="space-y-4">
      {backLink}

      {/* Compact Identity & Action Header */}
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-heading text-2xl text-brand-gold">
              {erased ? t.anonymizedName : customer.name}
            </h1>
            {customer.status === 'disabled' ? (
              <span className="mesa-text-danger rounded-full border border-current/30 px-2 py-0.5 text-xs font-semibold">
                {t.statusDisabled}
              </span>
            ) : null}
            {!erased &&
              customer.tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full border border-brand-border bg-brand-card px-2.5 py-0.5 text-xs font-medium text-brand-text"
                >
                  {tag}
                </span>
              ))}
          </div>
          <p className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-brand-text">
            {customer.phone ? (
              <a href={`tel:${customer.phone}`} className="tabular-nums hover:underline">
                {customer.phone}
              </a>
            ) : null}
            {customer.phone && isMember ? (
              <span className="text-brand-text-muted">
                ({customer.phone_verified_at ? t.phoneVerified : t.phoneUnverified})
              </span>
            ) : null}
            {customer.email ? <span className="break-all">{customer.email}</span> : null}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {isMember && canIssueCoupons && customer.status === 'active' ? (
            <Button type="button" size="sm" onClick={() => setIssuing(true)}>
              {couponT.issue}
            </Button>
          ) : null}
          {isMember && !erased ? (
            <MemberActions
              variant="menu"
              customer={customer}
              url={url}
              onChanged={reload}
              onAnonymize={canManageCustomers ? () => setAnonymizing(true) : undefined}
            />
          ) : canManageCustomers && !erased ? (
            <Button type="button" variant="danger" size="sm" onClick={() => setAnonymizing(true)}>
              {t.anonymize}
            </Button>
          ) : null}
        </div>
      </header>

      {/* Responsive 2-column body: Right KPI+Tabs first on mobile, Left sticky profile rail on desktop */}
      <div className="grid gap-5 lg:grid-cols-[minmax(270px,310px)_1fr] lg:items-start">
        <div className="order-1 min-w-0 space-y-4 lg:order-2">
          <dl
            className={`grid gap-3 ${
              isMember ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2 sm:max-w-md'
            }`}
          >
            {isMember ? (
              <>
                <Stat
                  label={loyaltyT.pointsBalance}
                  value={loyalty.data ? `${loyalty.data.balance} ${loyaltyT.pointsUnit}` : '—'}
                  highlight
                  onClick={() => setActiveTab('loyalty')}
                />
                <Stat
                  label={loyaltyT.earnCount30d}
                  value={loyalty.data ? loyalty.data.earn_count_30d : '—'}
                  onClick={() => setActiveTab('loyalty')}
                />
              </>
            ) : null}
            <Stat
              label={t.statReservations}
              value={customer.reservation_count}
              onClick={() => setActiveTab('orders')}
            />
            <Stat
              label={t.statTakeaways}
              value={customer.takeaway_count}
              onClick={() => setActiveTab('orders')}
            />
          </dl>

          <div className="max-w-full overflow-x-auto pb-0.5">
            <SegmentedTabs
              label={t.back}
              tabs={tabs}
              activeId={currentTab}
              onChange={(id) => setActiveTab(id as DetailTab)}
            />
          </div>

          <div className="min-w-0 min-h-[24rem]">
            {isMember ? (
              <section
                className={
                  currentTab === 'coupons'
                    ? 'min-w-0 space-y-3 rounded-xl border border-brand-border bg-brand-card p-4'
                    : 'hidden'
                }
                aria-hidden={currentTab !== 'coupons'}
                data-testid="customer-coupons"
              >
                <CouponList key={issuedCount} customerId={customer.id} onVoided={onCouponVoided} />
              </section>
            ) : null}

            {isMember ? (
              <div
                className={currentTab === 'loyalty' ? undefined : 'hidden'}
                aria-hidden={currentTab !== 'loyalty'}
              >
                <CustomerLoyaltySection
                  customerId={customer.id}
                  active={customer.status === 'active'}
                  data={loyalty.data}
                  failed={loyalty.failed}
                  onReload={loyalty.reload}
                  onChanged={reload}
                />
              </div>
            ) : null}

          {currentTab === 'orders' ? (
            <div className="space-y-4">
              <Section
                title={t.reservationsTitle}
                empty={t.reservationsEmpty}
                testId="customer-reservations"
              >
                {customer.reservations.map((row) => (
                  <li key={row.id} className="flex flex-wrap justify-between gap-2 py-2">
                    <span className="tabular-nums">
                      {row.reservation_date} {row.slot_time} ·{' '}
                      {fillTemplate(t.partySize, { count: row.party_size })}
                    </span>
                    <span className="text-brand-text-muted">{reservationT.status[row.status]}</span>
                  </li>
                ))}
              </Section>
              <Section
                title={t.takeawaysTitle}
                empty={t.takeawaysEmpty}
                testId="customer-takeaways"
              >
                {customer.takeaways.map((row) => (
                  <li key={row.id} className="flex flex-wrap justify-between gap-2 py-2">
                    <span className="tabular-nums">
                      #{row.order_code} ·{' '}
                      {calendarDateInTimezone(new Date(row.created_at), timeZone)} · €
                      {Number(row.total_eur).toFixed(2)}
                    </span>
                    <span className="text-brand-text-muted">
                      {takeawayT.orderStatusLabels[row.status]}
                    </span>
                  </li>
                ))}
              </Section>
            </div>
          ) : null}

            {currentTab === 'logs' ? (
              <Section title={t.logsTitle} empty={t.logsEmpty} testId="customer-logs">
                {logs.map((row) => (
                  <li key={row.id} className="flex flex-wrap justify-between gap-2 py-2">
                    <span>
                      {operationLogActionLabel(lang, row.action_type)}
                      <span className="text-brand-text-muted">
                        {[formatOperationLogDetail(lang, row), row.operator_name]
                          .filter(Boolean)
                          .map((part) => ` · ${part}`)}
                      </span>
                    </span>
                    <span className="text-brand-text-muted">
                      {calendarDateInTimezone(new Date(row.created_at), timeZone)}{' '}
                      {formatCollectedPaymentTime(lang, row.created_at, timeZone, new Date(row.created_at))}
                    </span>
                  </li>
                ))}
              </Section>
            ) : null}
          </div>
        </div>

        {/* Sticky left rail on desktop, clean footer cards on mobile */}
        <aside className="order-2 min-w-0 space-y-4 lg:sticky lg:top-4 lg:order-1">
          <section className="space-y-2 rounded-xl border border-brand-border bg-brand-card p-4 text-sm">
            <dl className="space-y-1.5 text-xs">
              <MetaRow label={t.colType} value={isMember ? t.typeMember : t.typeGuest} />
              {customer.birthday ? <MetaRow label={t.birthdayLabel} value={customer.birthday} /> : null}
              <MetaRow
                label={t.createdAt.replace('{date}', '').trim()}
                value={calendarDateInTimezone(new Date(customer.created_at), timeZone)}
              />
              {customer.acquisition_source ? (
                <MetaRow
                  label={t.source.replace('{source}', '').trim()}
                  value={t.sourceNames[customer.acquisition_source] ?? customer.acquisition_source}
                />
              ) : null}
            </dl>
            {isMember && customer.phone_has_guest_file ? (
              <p className="border-t border-brand-border/60 pt-2 text-xs text-brand-text-muted">
                {t.phoneGuestFile}
              </p>
            ) : null}
          </section>

          {erased ? null : (
            <CustomerNotesSection
              key={`${customer.tags.join('\n')}|${customer.preference_note ?? ''}`}
              customer={customer}
              url={url}
              canEdit={canManageCustomers}
              onSaved={reload}
              t={t}
            />
          )}
        </aside>
      </div>

      {issuing ? (
        <IssueCouponsDialog
          customer={{ id: customer.id, label: customer.name ?? '—' }}
          onClose={() => setIssuing(false)}
          onIssued={() => {
            setIssuing(false);
            setIssuedCount((count) => count + 1);
            setActiveTab('coupons');
            void reload();
          }}
        />
      ) : null}

      {anonymizing ? (
        <AnonymizeCustomerDialog
          customer={customer}
          onClose={() => setAnonymizing(false)}
          onAnonymized={() => {
            setAnonymizing(false);
            void reload();
          }}
        />
      ) : null}
    </div>
  );
}

function MetaRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-brand-text-muted">{label}</dt>
      <dd className="text-right font-medium text-brand-text">{value}</dd>
    </div>
  );
}

function Stat({ label, value, highlight, onClick }: { label: string; value: string | number; highlight?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="rounded-xl border border-brand-border bg-brand-card px-4 py-3 text-left transition-colors hover:border-brand-gold/50">
      <dt className="text-xs text-brand-text-muted">{label}</dt>
      <dd className={`mt-1 text-lg font-semibold tabular-nums ${highlight ? 'text-brand-gold' : 'text-brand-text'}`}>{value}</dd>
    </button>
  );
}

function Section({ title, empty, testId, children }: { title: string; empty: string; testId: string; children: ReactNode[] }) {
  return (
    <section className="rounded-xl border border-brand-border bg-brand-card p-4" data-testid={testId}>
      <h2 className="text-base font-semibold text-brand-text">{title}</h2>
      {children.length > 0 ? <ul className="mt-2 divide-y divide-brand-border/60 text-sm">{children}</ul> : <p className="mt-2 text-sm text-brand-text-muted">{empty}</p>}
    </section>
  );
}

