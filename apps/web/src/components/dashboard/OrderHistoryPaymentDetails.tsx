'use client';

import { useState } from 'react';
import { CorrectPaymentMemberModal } from '@/components/dashboard/CorrectPaymentMemberModal';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { Button } from '@/components/ui/Button';
import type { BillSyncPaymentMethod } from '@/lib/bill-sync-payload';
import type { SessionCollectedPayment } from '@/lib/checkout-session-payments';
import type { UILanguage } from '@/lib/i18n';
import { getCustomerMessages } from '@/lib/i18n/customer-messages';
import { getLoyaltyMessages } from '@/lib/i18n/loyalty-messages';
import type { getMessages } from '@/lib/i18n/messages';
import { calendarDateInTimezone } from '@/lib/zoned-time';

type CheckoutT = ReturnType<typeof getMessages>['checkout'];

function formatPaymentMethod(method: BillSyncPaymentMethod, checkoutT: CheckoutT): string {
  if (method === 'CASH') return checkoutT.paymentMethodCash;
  if (method === 'MULTIBANCO') return checkoutT.paymentMethodMultibanco;
  return checkoutT.paymentMethodMixed;
}

/** Shows tender method, linked member, and same-day member reassignment for collected payments. */
export function OrderHistoryPaymentDetails({
  payments,
  lang,
  checkoutT,
  canCorrectLoyalty,
}: {
  payments: readonly SessionCollectedPayment[];
  lang: UILanguage;
  checkoutT: CheckoutT;
  canCorrectLoyalty: boolean;
}) {
  const { timeZone } = useDashboardStore();
  const loyaltyT = getLoyaltyMessages(lang);
  const [target, setTarget] = useState<SessionCollectedPayment | null>(null);
  const [reassigned, setReassigned] = useState<Record<string, { id: string; name: string }>>({});

  const visible = payments.filter((p) => p.payment_method != null || p.customer_id != null);
  if (visible.length === 0) return null;

  const today = calendarDateInTimezone(new Date(), timeZone);

  return (
    <div className="rounded-lg border border-brand-border/60 bg-brand-card/50 px-3 py-2.5 space-y-2">
      {visible.map((payment) => {
        const current = reassigned[payment.id];
        const customerId = current?.id ?? payment.customer_id ?? null;
        const customerName = current?.name ?? payment.customer_name ?? null;
        const isSameDay =
          calendarDateInTimezone(new Date(payment.created_at), timeZone) === today;
        const couponLocked = payment.coupon_amount > 0;
        const canReassign = canCorrectLoyalty && Boolean(customerId) && isSameDay && !couponLocked;

        return (
          <div
            key={payment.id}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm"
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
              {payment.payment_method ? (
                <span className="text-brand-text-muted">
                  {loyaltyT.paymentMethodLabel}:{' '}
                  <span className="text-brand-text font-medium">
                    {formatPaymentMethod(payment.payment_method, checkoutT)}
                  </span>
                </span>
              ) : null}
              {customerId ? (
                <span className="text-brand-text-muted">
                  {loyaltyT.paymentMemberLabel}:{' '}
                  <span className="text-brand-text font-medium">
                    {customerName ?? getCustomerMessages(lang).anonymizedName}
                  </span>
                </span>
              ) : null}
              <span className="tabular-nums text-brand-text-muted">
                €{payment.amount.toFixed(2)}
              </span>
            </div>

            {canCorrectLoyalty && customerId ? (
              canReassign ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setTarget({ ...payment, customer_id: customerId })}
                >
                  {loyaltyT.correctMember}
                </Button>
              ) : (
                <span className="text-xs text-brand-text-muted">
                  {couponLocked
                    ? loyaltyT.errors.coupon_payment_locked
                    : loyaltyT.errors.correction_expired}
                </span>
              )
            ) : null}
          </div>
        );
      })}

      {target ? (
        <CorrectPaymentMemberModal
          payment={target}
          lang={lang}
          onClose={() => setTarget(null)}
          onDone={(member) => {
            setReassigned((prev) => ({ ...prev, [target.id]: member }));
            setTarget(null);
          }}
        />
      ) : null}
    </div>
  );
}
