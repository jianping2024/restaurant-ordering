'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { CouponChoiceList } from '@/components/coupons/CouponChoiceList';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { ModalConfirmActions } from '@/components/ui/ModalConfirmActions';
import { showToast } from '@/components/ui/Toast';
import { buildCouponBillLines } from '@/lib/checkout-invoice-ticket';
import { couponChoices } from '@/lib/coupons/bill-coupon-choices';
import type { BillCoupon } from '@/lib/coupons/bill-coupons';
import type { MemberCoupons } from '@/lib/coupons/coupon-rules';
import { customerApi } from '@/lib/customers/client-api';
import { restaurantApiPath } from '@/lib/dashboard-store-routes';
import {
  couponCheckoutErrorText,
  couponRewardLabel,
  getCouponMessages,
} from '@/lib/i18n/coupon-messages';
import { fillTemplate } from '@/lib/i18n/fill-template';
import type { BillSplit, Order } from '@/types';

/** How the till got to these coupons: what the guest showed, or a member already on this bill. */
type Owner = { shown: string } | { customer_id: string };
type Found = MemberCoupons & { owner: Owner; customer: { id: string; name: string | null } };

/** Coupons on a whole-table bill: what is on it, take one off, add or swap with the member's card. */
export function CheckoutCouponPanel({
  restaurantSlug,
  request,
  sessionOrders,
  canChange,
  disabled,
  onBeforeAdd,
  onChanged,
}: {
  restaurantSlug: string;
  request: BillSplit;
  sessionOrders: Order[];
  /** False after a payment, or for staff who do not collect. */
  canChange: boolean;
  disabled: boolean;
  /** Save a switch back to 「整桌一起付」 first; false = it failed. */
  onBeforeAdd: () => Promise<boolean>;
  /** Reload the bill; resolves when the new amount is on screen. */
  onChanged: () => Promise<void>;
}) {
  const { lang } = useLanguage();
  const t = getCouponMessages(lang);
  const coupons = request.coupons ?? [];
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const change = async (body: {
    add: string[];
    remove: string[];
    replace_discount?: boolean;
  } & Partial<{ shown: string; customer_id: string }>) => {
    setBusy(true);
    const result = await customerApi(restaurantApiPath(restaurantSlug, '/checkout/coupons'), {
      method: 'POST',
      body: { bill_split_id: request.id, ...body },
    });
    if (!result.ok) showToast(couponCheckoutErrorText(t, result.error), 'error');
    await onChanged();
    setBusy(false);
    return result.ok;
  };

  if (coupons.length === 0 && !canChange) return null;
  return (
    <section
      className="rounded-lg border border-brand-border bg-brand-card px-3 py-2.5"
      data-testid="checkout-coupons"
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-brand-text">{t.billCoupon}</h3>
        {canChange ? (
          <Button
            type="button"
            variant="outline"
            loading={busy}
            disabled={disabled}
            onClick={async () => {
              if (await onBeforeAdd()) setOpen(true);
            }}
          >
            {coupons.length > 0 ? t.tillChange : t.tillUse}
          </Button>
        ) : null}
      </div>
      {coupons.length > 0 ? (
        <ul className="mt-2 space-y-1.5">
          {coupons.map((coupon) => (
            <li key={coupon.coupon_id} className="flex items-center gap-3 text-sm">
              <span className="min-w-0 flex-1 break-words text-brand-text">
                {couponRewardLabel(lang, coupon)}
                {coupon.customer_name ? (
                  <span className="text-brand-text-muted"> · {coupon.customer_name}</span>
                ) : null}
                {coupon.discount_eur <= 0 ? (
                  <span className="block text-xs mesa-text-danger">{t.tillNotSatisfied}</span>
                ) : null}
              </span>
              <span className="shrink-0 font-medium tabular-nums text-brand-text">
                −€{coupon.discount_eur.toFixed(2)}
              </span>
              {canChange ? (
                <button
                  type="button"
                  aria-label={t.tillRemove}
                  title={t.tillRemove}
                  disabled={disabled || busy}
                  onClick={() => void change({ add: [], remove: [coupon.coupon_id] })}
                  className="flex h-11 w-11 shrink-0 items-center justify-center text-brand-text-muted hover:text-brand-text disabled:opacity-40"
                >
                  ✕
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {open ? (
        <CouponPickerModal
          restaurantSlug={restaurantSlug}
          request={request}
          coupons={coupons}
          sessionOrders={sessionOrders}
          busy={busy}
          onClose={() => setOpen(false)}
          onConfirm={async (body) => {
            if (await change(body)) setOpen(false);
          }}
        />
      ) : null}
    </section>
  );
}

function CouponPickerModal({
  restaurantSlug,
  request,
  coupons,
  sessionOrders,
  busy,
  onClose,
  onConfirm,
}: {
  restaurantSlug: string;
  request: BillSplit;
  coupons: BillCoupon[];
  sessionOrders: Order[];
  busy: boolean;
  onClose: () => void;
  onConfirm: (
    body: { add: string[]; remove: string[]; replace_discount: boolean } & Owner,
  ) => Promise<void>;
}) {
  const { lang } = useLanguage();
  const t = getCouponMessages(lang);
  const [input, setInput] = useState('');
  const [finding, setFinding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const membersOnBill = Array.from(
    new Map(coupons.map((coupon) => [coupon.customer_id, coupon.customer_name])),
  );
  const find = async (owner: Owner) => {
    if (finding) return;
    setFinding(true);
    const result = await customerApi<Omit<Found, 'owner'>>(
      restaurantApiPath(restaurantSlug, '/checkout/coupons/member'),
      { method: 'POST', body: { bill_split_id: request.id, ...owner } },
    );
    setFinding(false);
    setInput('');
    setError(result.ok ? null : couponCheckoutErrorText(t, result.error));
    setFound(result.ok ? { ...result.data, owner } : null);
    if (result.ok) {
      const { id } = result.data.customer;
      setSelectedIds(
        coupons.filter((coupon) => coupon.customer_id === id).map((coupon) => coupon.coupon_id),
      );
    }
  };

  const ownOnBill = coupons
    .filter((coupon) => coupon.customer_id === found?.customer.id)
    .map((coupon) => coupon.coupon_id);
  const choices = useMemo(
    () =>
      found
        ? couponChoices({
            lines: buildCouponBillLines(sessionOrders),
            limits: found.limits,
            kept: coupons.filter((coupon) => coupon.customer_id !== found.customer.id),
            coupons: found.items,
            selectedIds,
            inUseIds: found.on_bill_ids.filter(
              (id) => !coupons.some((coupon) => coupon.coupon_id === id),
            ),
          })
        : [],
    [coupons, found, selectedIds, sessionOrders],
  );
  const chosen = choices
    .filter((choice) => choice.state === 'selected')
    .map((choice) => choice.coupon.id);
  const add = chosen.filter((id) => !ownOnBill.includes(id));
  const remove = ownOnBill.filter((id) => !chosen.includes(id));
  const discountRate = request.discount_rate ?? 0;

  return (
    <Modal
      open
      onClose={() => {
        if (!busy) onClose();
      }}
      title={t.tillTitle}
      dismissOnBackdrop={false}
      footer={
        <ModalConfirmActions
          cancelLabel={t.tillCancel}
          confirmLabel={t.tillConfirm}
          onCancel={onClose}
          onConfirm={() => {
            if (!found) return;
            void onConfirm({ add, remove, replace_discount: discountRate > 0, ...found.owner });
          }}
          busy={busy}
          confirmDisabled={add.length + remove.length === 0}
        />
      }
    >
      <div className="space-y-4">
        <form
          className="flex items-end gap-2"
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            void find({ shown: input });
          }}
        >
          <div className="min-w-0 flex-1">
            <Input
              label={t.tillShown}
              autoFocus
              autoComplete="off"
              maxLength={64}
              value={input}
              onChange={(event) => setInput(event.target.value)}
            />
          </div>
          <Button type="submit" variant="gold" loading={finding}>
            {t.tillFind}
          </Button>
        </form>
        {membersOnBill.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {membersOnBill.map(([customerId, name]) =>
              customerId ? (
                <Button
                  key={customerId}
                  type="button"
                  variant="outline"
                  loading={finding}
                  onClick={() => void find({ customer_id: customerId })}
                >
                  {fillTemplate(t.tillMemberOnBill, { name: name ?? '—' })}
                </Button>
              ) : null,
            )}
          </div>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm font-medium mesa-text-danger">
            {error}
          </p>
        ) : null}
        {found ? (
          <div className="space-y-2" data-testid="till-coupon-choice">
            <p className="text-base font-semibold text-brand-text">{found.customer.name}</p>
            {choices.length > 0 ? (
              <CouponChoiceList
                choices={choices}
                limits={found.limits}
                disabled={busy}
                onToggle={(id, selected) =>
                  setSelectedIds((ids) => [
                    ...ids.filter((other) => other !== id),
                    ...(selected ? [id] : []),
                  ])
                }
              />
            ) : (
              <p className="text-sm text-brand-text-muted">{t.tillNone}</p>
            )}
            {discountRate > 0 && add.length > 0 ? (
              <p className="text-sm font-medium text-brand-text">
                {fillTemplate(t.tillReplacesDiscount, { rate: discountRate })}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
