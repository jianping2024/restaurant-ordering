'use client';

import { useCallback, useRef, type ReactNode } from 'react';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { SearchPicker, type PickerOption } from '@/components/dashboard/coupons/SearchPicker';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { DecimalInput } from '@/components/ui/DecimalInput';
import { IntegerInput } from '@/components/ui/IntegerInput';
import { NativeSelect } from '@/components/ui/NativeSelect';
import { showToast } from '@/components/ui/Toast';
import {
  COUPON_AMOUNT_MAX,
  COUPON_QTY_MAX,
  COUPON_VALID_DAYS_MAX,
  type CouponDish,
  type CouponReward,
  type CouponRewardType,
} from '@/lib/coupons/coupon-rules';
import { customerApi } from '@/lib/customers/client-api';
import { couponText, getCouponMessages } from '@/lib/i18n/coupon-messages';
import { customerErrorText, getCustomerMessages } from '@/lib/i18n/customer-messages';
import { resolveMenuItemLocalizedName } from '@/lib/menu-item-display';
import type { Language } from '@/types';

export const COUPON_FIELD_CLASS =
  'mt-1 w-full rounded-lg border border-brand-border bg-brand-card px-3 py-2.5 text-brand-text focus:outline-none focus:ring-2 focus:ring-brand-gold/40';

/** What the fields hold while editing; each type keeps its own values when switching. */
export type RewardDraft = {
  type: CouponRewardType;
  amount: number;
  /** 0 = no minimum. */
  minSpend: number;
  dish: { id: string; label: string } | null;
  qty: number;
  side: 'adult' | 'child';
  headcount: number;
  validDays: number;
};

export const NEW_REWARD_DRAFT: RewardDraft = {
  type: 'cash',
  amount: 5,
  minSpend: 0,
  dish: null,
  qty: 1,
  side: 'adult',
  headcount: 1,
  validDays: 30,
};

export function rewardDraftFrom(
  lang: Language,
  reward: CouponReward & { valid_days: number },
): RewardDraft {
  const draft: RewardDraft = {
    ...NEW_REWARD_DRAFT,
    type: reward.reward_type,
    validDays: reward.valid_days,
  };
  switch (reward.reward_type) {
    case 'cash':
      return { ...draft, amount: reward.amount, minSpend: reward.reward_payload.min_spend_eur ?? 0 };
    case 'menu_item':
      return {
        ...draft,
        dish: {
          id: reward.reward_payload.menu_item_id,
          label: couponText(lang, reward.reward_payload.name_snapshot),
        },
        qty: reward.reward_payload.qty,
      };
    case 'buffet_headcount':
      return { ...draft, side: reward.reward_payload.side, headcount: reward.reward_payload.count };
  }
}

/** Request fields of a draft (`parseCouponReward` checks them on the server). */
export function rewardDraftBody(draft: RewardDraft) {
  const common = { reward_type: draft.type, valid_days: draft.validDays };
  switch (draft.type) {
    case 'cash':
      return {
        ...common,
        amount: draft.amount,
        reward_payload: draft.minSpend > 0 ? { min_spend_eur: draft.minSpend } : {},
      };
    case 'menu_item':
      return { ...common, reward_payload: { menu_item_id: draft.dish?.id, qty: draft.qty } };
    case 'buffet_headcount':
      return { ...common, reward_payload: { side: draft.side, count: draft.headcount } };
  }
}

/** Coupon type, value and validity: shared by issuing by hand and by campaigns. */
export function CouponRewardFields({
  draft,
  onChange,
}: {
  draft: RewardDraft;
  onChange: (draft: RewardDraft) => void;
}) {
  const { api } = useDashboardStore();
  const { lang } = useLanguage();
  const t = getCouponMessages(lang);
  const customerT = getCustomerMessages(lang);
  const dishes = useRef<Promise<CouponDish[] | null> | null>(null);
  const patch = (change: Partial<RewardDraft>) => onChange({ ...draft, ...change });

  const searchDishes = useCallback(
    async (q: string): Promise<PickerOption[] | null> => {
      dishes.current ??= customerApi<{ items: CouponDish[] }>(api('/coupons/dishes')).then(
        (result) => (result.ok ? result.data.items : null),
      );
      const all = await dishes.current;
      if (!all) {
        dishes.current = null;
        showToast(customerErrorText(customerT, 'dishes_load_failed'), 'error');
        return null;
      }
      const term = q.toLowerCase();
      return all
        .filter((dish) =>
          [dish.item_code, dish.name_pt, dish.name_en, dish.name_zh].some((text) =>
            text?.toLowerCase().includes(term),
          ),
        )
        .slice(0, 20)
        .map((dish) => ({
          id: dish.id,
          label: resolveMenuItemLocalizedName(dish, lang),
          hint: dish.item_code,
        }));
    },
    [api, customerT, lang],
  );

  return (
    <div className="grid gap-3 sm:grid-cols-2" data-testid="coupon-reward-fields">
      <CouponField label={t.rewardType}>
        <NativeSelect
          variant="field"
          wrapperClassName="mt-1 w-full"
          value={draft.type}
          onChange={(event) => patch({ type: event.target.value as CouponRewardType })}
        >
          <option value="cash">{t.typeCash}</option>
          <option value="menu_item">{t.typeDish}</option>
          <option value="buffet_headcount">{t.typeHeadcount}</option>
        </NativeSelect>
      </CouponField>
      <CouponField label={t.validDays}>
        <IntegerInput
          className={COUPON_FIELD_CLASS}
          value={draft.validDays}
          min={1}
          max={COUPON_VALID_DAYS_MAX}
          onChange={(validDays) => patch({ validDays })}
        />
      </CouponField>
      {draft.type === 'cash' ? (
        <>
          <CouponField label={t.amount}>
            <DecimalInput
              className={COUPON_FIELD_CLASS}
              value={draft.amount}
              max={COUPON_AMOUNT_MAX}
              onChange={(amount) => patch({ amount })}
            />
          </CouponField>
          <CouponField label={t.minSpend}>
            <DecimalInput
              className={COUPON_FIELD_CLASS}
              value={draft.minSpend}
              max={COUPON_AMOUNT_MAX}
              onChange={(minSpend) => patch({ minSpend })}
            />
          </CouponField>
        </>
      ) : null}
      {draft.type === 'menu_item' ? (
        <>
          <div className="text-brand-text-muted sm:col-span-2">
            <span>{t.dish}</span>
            {draft.dish ? (
              <p className="mt-1 flex items-center justify-between gap-3 text-brand-text">
                <span className="font-medium">{draft.dish.label}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => patch({ dish: null })}
                >
                  {t.change}
                </Button>
              </p>
            ) : (
              <div className="mt-1 text-brand-text">
                <SearchPicker
                  label={t.dish}
                  placeholder={t.dishPlaceholder}
                  emptyText={t.dishNone}
                  search={searchDishes}
                  onPick={(dish) => patch({ dish })}
                />
              </div>
            )}
          </div>
          <CouponField label={t.qty}>
            <IntegerInput
              className={COUPON_FIELD_CLASS}
              value={draft.qty}
              min={1}
              max={COUPON_QTY_MAX}
              onChange={(qty) => patch({ qty })}
            />
          </CouponField>
        </>
      ) : null}
      {draft.type === 'buffet_headcount' ? (
        <>
          <CouponField label={t.side}>
            <NativeSelect
              variant="field"
              wrapperClassName="mt-1 w-full"
              value={draft.side}
              onChange={(event) => patch({ side: event.target.value as RewardDraft['side'] })}
            >
              <option value="adult">{t.adult}</option>
              <option value="child">{t.child}</option>
            </NativeSelect>
          </CouponField>
          <CouponField label={t.headcount}>
            <IntegerInput
              className={COUPON_FIELD_CLASS}
              value={draft.headcount}
              min={1}
              max={COUPON_QTY_MAX}
              onChange={(headcount) => patch({ headcount })}
            />
          </CouponField>
        </>
      ) : null}
    </div>
  );
}

export function CouponField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-brand-text-muted">
      {label}
      {children}
    </label>
  );
}
