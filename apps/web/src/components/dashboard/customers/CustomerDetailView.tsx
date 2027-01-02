'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { CouponList } from '@/components/dashboard/coupons/CouponList';
import { IssueCouponsDialog } from '@/components/dashboard/coupons/IssueCouponsDialog';
import { AnonymizeCustomerDialog } from '@/components/dashboard/customers/AnonymizeCustomerDialog';
import { CustomerLoyaltySection } from '@/components/dashboard/customers/CustomerLoyaltySection';
import { LoadPlaceholder } from '@/components/dashboard/customers/LoadPlaceholder';
import { MemberActions } from '@/components/dashboard/customers/MemberActions';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { showToast } from '@/components/ui/Toast';
import { customerApi } from '@/lib/customers/client-api';
import { useCustomerData } from '@/lib/customers/use-customer-data';
import {
  CUSTOMER_NOTE_MAX_LENGTH,
  CUSTOMER_TAG_MAX_LENGTH,
  CUSTOMER_TAGS_MAX,
  type CustomerDetail,
} from '@/lib/customers/customer-rules';
import { FORM_CONTROL_PLACEHOLDER_CLASS, FORM_CONTROL_TEXT_CLASS } from '@/lib/form-control-text';
import { formatCollectedPaymentTime } from '@/lib/format-dashboard-date';
import { getCouponMessages } from '@/lib/i18n/coupon-messages';
import { getCustomerMessages, type CustomerMessages } from '@/lib/i18n/customer-messages';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getOnlineTakeawayMessages } from '@/lib/i18n/online-takeaway-messages';
import { getReservationMessages } from '@/lib/i18n/reservation-messages';
import { formatOperationLogDetail, operationLogActionLabel } from '@/lib/operation-logs/detail-text';
import type { OperationLogRow } from '@/lib/operation-logs/types';
import { calendarDateInTimezone } from '@/lib/zoned-time';

type DetailResponse = { customer: CustomerDetail; logs: OperationLogRow[] };

/** 客户 360: identity, service stats, staff tags / note, linked records, permanent change log. */
export function CustomerDetailView({ customerId }: { customerId: string }) {
  const { api, href, timeZone, canManageCustomers } = useDashboardStore();
  const { lang } = useLanguage();
  const t = getCustomerMessages(lang);
  const reservationT = getReservationMessages(lang).staff;
  const takeawayT = getOnlineTakeawayMessages(lang).staff;
  const url = api(`/customers/${customerId}`);
  const { data, failed, reload } = useCustomerData<DetailResponse>(url);
  const [anonymizing, setAnonymizing] = useState(false);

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

  return (
    <div className="space-y-5">
      {backLink}
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl text-brand-gold">
            {erased ? t.anonymizedName : customer.name}
          </h1>
          <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm text-brand-text">
            {customer.phone ? (
              <a href={`tel:${customer.phone}`} className="tabular-nums hover:underline">
                {customer.phone}
              </a>
            ) : null}
            {customer.phone && customer.enrollment_status === 'member' ? (
              <span className="text-brand-text-muted">
                ({customer.phone_verified_at ? t.phoneVerified : t.phoneUnverified})
              </span>
            ) : null}
            {customer.email ? <span className="break-all">{customer.email}</span> : null}
          </p>
          <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-brand-text-muted">
            <span>{customer.enrollment_status === 'member' ? t.typeMember : t.typeGuest}</span>
            {customer.status === 'disabled' ? (
              <span className="font-semibold mesa-text-danger">{t.statusDisabled}</span>
            ) : null}
            {customer.birthday ? (
              <span>
                {t.birthdayLabel} {customer.birthday}
              </span>
            ) : null}
            <span>
              {fillTemplate(t.createdAt, {
                date: calendarDateInTimezone(new Date(customer.created_at), timeZone),
              })}
            </span>
            {customer.acquisition_source ? (
              <span>{fillTemplate(t.source, {
                  source: t.sourceNames[customer.acquisition_source] ?? customer.acquisition_source,
                })}</span>
            ) : null}
          </p>
        </div>
        {canManageCustomers && !erased ? (
          <Button type="button" variant="danger" size="sm" onClick={() => setAnonymizing(true)}>
            {t.anonymize}
          </Button>
        ) : null}
      </header>

      {customer.enrollment_status === 'member' && !erased ? (
        <MemberActions customer={customer} url={url} onChanged={reload} />
      ) : null}

      {customer.enrollment_status === 'member' ? (
        <CustomerLoyaltySection
          customerId={customer.id}
          active={customer.status === 'active'}
          onChanged={reload}
        />
      ) : null}

      {customer.enrollment_status === 'member' ? (
        <CouponsSection customer={customer} onChanged={reload} />
      ) : null}

      <dl className="grid grid-cols-2 gap-3 sm:max-w-md">
        <Stat label={t.statReservations} value={customer.reservation_count} />
        <Stat label={t.statTakeaways} value={customer.takeaway_count} />
      </dl>

      {erased ? null : (
        <NotesSection
          key={`${customer.tags.join('\n')}|${customer.preference_note ?? ''}`}
          customer={customer}
          url={url}
          canEdit={canManageCustomers}
          onSaved={reload}
          t={t}
        />
      )}

      <Section title={t.reservationsTitle} empty={t.reservationsEmpty} testId="customer-reservations">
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

      <Section title={t.takeawaysTitle} empty={t.takeawaysEmpty} testId="customer-takeaways">
        {customer.takeaways.map((row) => (
          <li key={row.id} className="flex flex-wrap justify-between gap-2 py-2">
            <span className="tabular-nums">
              #{row.order_code} · {calendarDateInTimezone(new Date(row.created_at), timeZone)} · €
              {Number(row.total_eur).toFixed(2)}
            </span>
            <span className="text-brand-text-muted">{takeawayT.orderStatusLabels[row.status]}</span>
          </li>
        ))}
      </Section>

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

function CouponsSection({
  customer,
  onChanged,
}: {
  customer: CustomerDetail;
  /** Issuing and voiding add a line to the change log. */
  onChanged: () => Promise<void>;
}) {
  const { canIssueCoupons } = useDashboardStore();
  const { lang } = useLanguage();
  const t = getCouponMessages(lang);
  const [issuing, setIssuing] = useState(false);
  /** Remounts the list after a coupon was issued. */
  const [issuedCount, setIssuedCount] = useState(0);
  return (
    <section
      className="space-y-3 rounded-xl border border-brand-border bg-brand-card p-4"
      data-testid="customer-coupons"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-brand-text">{t.title}</h2>
        {canIssueCoupons && customer.status === 'active' ? (
          <Button type="button" size="sm" onClick={() => setIssuing(true)}>
            {t.issue}
          </Button>
        ) : null}
      </div>
      <CouponList key={issuedCount} customerId={customer.id} onVoided={() => void onChanged()} />
      {issuing ? (
        <IssueCouponsDialog
          customer={{ id: customer.id, label: customer.name ?? '—' }}
          onClose={() => setIssuing(false)}
          onIssued={() => {
            setIssuing(false);
            setIssuedCount((count) => count + 1);
            void onChanged();
          }}
        />
      ) : null}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-brand-border bg-brand-card px-4 py-3">
      <dt className="text-xs text-brand-text-muted">{label}</dt>
      <dd className="mt-1 text-xl font-semibold tabular-nums text-brand-text">{value}</dd>
    </div>
  );
}

function Section({
  title,
  empty,
  testId,
  children,
}: {
  title: string;
  empty: string;
  testId: string;
  children: ReactNode[];
}) {
  return (
    <section
      className="rounded-xl border border-brand-border bg-brand-card p-4"
      data-testid={testId}
    >
      <h2 className="text-base font-semibold text-brand-text">{title}</h2>
      {children.length > 0 ? (
        <ul className="mt-2 divide-y divide-brand-border/60 text-sm">{children}</ul>
      ) : (
        <p className="mt-2 text-sm text-brand-text-muted">{empty}</p>
      )}
    </section>
  );
}

function NotesSection({
  customer,
  url,
  canEdit,
  onSaved,
  t,
}: {
  customer: CustomerDetail;
  url: string;
  canEdit: boolean;
  onSaved: () => Promise<void>;
  t: CustomerMessages;
}) {
  const [tags, setTags] = useState(customer.tags);
  const [tagDraft, setTagDraft] = useState('');
  const [note, setNote] = useState(customer.preference_note ?? '');
  const [busy, setBusy] = useState(false);

  const draft = tagDraft.trim();
  const nextTags = draft && !tags.includes(draft) ? [...tags, draft] : tags;
  const dirty =
    nextTags.join('\n') !== customer.tags.join('\n') ||
    note.trim() !== (customer.preference_note ?? '');

  const save = async () => {
    setBusy(true);
    const result = await customerApi(url, {
      method: 'PATCH',
      // A tag typed but not yet added is part of what staff see, so it is saved too.
      body: { tags: nextTags, preference_note: note.trim() || null },
    });
    if (result.ok) await onSaved();
    setBusy(false);
    showToast(result.ok ? t.saved : t.saveFailed, result.ok ? 'success' : 'error');
  };

  return (
    <section className="space-y-3 rounded-xl border border-brand-border bg-brand-card p-4">
      <h2 className="text-base font-semibold text-brand-text">{t.notesTitle}</h2>
      <div>
        <p className="text-xs text-brand-text-muted">{t.tagsLabel}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {tags.length === 0 ? (
            <span className="text-sm text-brand-text-muted">{t.tagsNone}</span>
          ) : null}
          {tags.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center gap-1 rounded-full border border-brand-border bg-brand-bg px-2.5 py-1 text-sm text-brand-text"
            >
              {tag}
              {canEdit ? (
                <button
                  type="button"
                  aria-label={fillTemplate(t.tagRemove, { tag })}
                  className="text-brand-text-muted hover:text-brand-text"
                  onClick={() => setTags((prev) => prev.filter((item) => item !== tag))}
                >
                  ×
                </button>
              ) : null}
            </span>
          ))}
        </div>
        {canEdit && tags.length < CUSTOMER_TAGS_MAX ? (
          <form
            className="mt-2 flex max-w-sm items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              setTags(nextTags);
              setTagDraft('');
            }}
          >
            <Input
              aria-label={t.tagsLabel}
              maxLength={CUSTOMER_TAG_MAX_LENGTH}
              value={tagDraft}
              onChange={(event) => setTagDraft(event.target.value)}
            />
            <Button type="submit" variant="outline" size="sm">
              {t.tagAdd}
            </Button>
          </form>
        ) : null}
      </div>
      {canEdit ? (
        <>
          <label className="block text-xs text-brand-text-muted">
            {t.noteLabel}
            <textarea
              rows={3}
              maxLength={CUSTOMER_NOTE_MAX_LENGTH}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              className={`mt-1 w-full rounded-lg border border-brand-border bg-brand-bg px-3 py-2 ${FORM_CONTROL_TEXT_CLASS} text-brand-text ${FORM_CONTROL_PLACEHOLDER_CLASS} focus:border-brand-gold/50 focus:outline-none focus:ring-1 focus:ring-brand-gold/30`}
            />
          </label>
          {/* ui-guard-ignore: no-button-disabled-without-loading 纯前置条件：没有改动 */}
          <Button
            type="button"
            variant="gold"
            size="sm"
            disabled={!dirty}
            loading={busy}
            onClick={() => void save()}
          >
            {t.save}
          </Button>
        </>
      ) : (
        <p className="whitespace-pre-wrap text-sm text-brand-text">
          <span className="text-brand-text-muted">{t.noteLabel}：</span>
          {customer.preference_note ?? '—'}
        </p>
      )}
    </section>
  );
}
