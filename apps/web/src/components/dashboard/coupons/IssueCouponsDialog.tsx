'use client';

import { useCallback, useState } from 'react';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import {
  COUPON_FIELD_CLASS,
  CouponField,
  CouponRewardFields,
  NEW_REWARD_DRAFT,
  rewardDraftBody,
  type RewardDraft,
} from '@/components/dashboard/coupons/CouponRewardFields';
import { SearchPicker, type PickerOption } from '@/components/dashboard/coupons/SearchPicker';
import { ActionDialog, useRequest } from '@/components/dashboard/customers/ActionDialog';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { DecimalInput } from '@/components/ui/DecimalInput';
import { NativeSelect } from '@/components/ui/NativeSelect';
import { showToast } from '@/components/ui/Toast';
import { mintBrowserUuid } from '@/lib/browser-uuid';
import type {
  CouponCampaign,
  CouponRecipient,
  CouponRewardType,
  IssueCouponsResult,
} from '@/lib/coupons/coupon-rules';
import { customerApi } from '@/lib/customers/client-api';
import {
  couponRewardLabel,
  couponText,
  couponTotal,
  getCouponMessages,
} from '@/lib/i18n/coupon-messages';
import { customerErrorText, getCustomerMessages } from '@/lib/i18n/customer-messages';
import { fillTemplate } from '@/lib/i18n/fill-template';

type Recipient = { id: string; label: string };
type Form = {
  all: boolean;
  picked: Recipient[];
  reward: RewardDraft;
  /** 0 = no limit. */
  totalLimit: number;
};
type Preview = { requestId: string; result: Exclude<IssueCouponsResult, { status: 'done' }> };

/** Fill in → see who gets what in total → issue. Any edit asks for a new preview. */
export function IssueCouponsDialog({
  customer,
  campaign,
  onClose,
  onIssued,
}: {
  /** Fixed recipient (customer page). */
  customer?: Recipient;
  /** Issue this campaign instead of typing a reward. */
  campaign?: CouponCampaign;
  onClose: () => void;
  onIssued: () => void;
}) {
  const { api } = useDashboardStore();
  const { lang } = useLanguage();
  const t = getCouponMessages(lang);
  const customerT = getCustomerMessages(lang);
  const request = useRequest();
  const [form, setForm] = useState<Form>({
    all: false,
    picked: customer ? [customer] : [],
    reward: NEW_REWARD_DRAFT,
    totalLimit: 0,
  });
  const [preview, setPreview] = useState<Preview | null>(null);
  const patch = (change: Partial<Form>) => {
    setPreview(null);
    request.clearError();
    setForm((prev) => ({ ...prev, ...change }));
  };
  const rewardType = campaign?.reward_type ?? form.reward.type;

  const submit = async () => {
    const ready = preview?.result.status === 'ready' ? preview : null;
    const requestId = ready?.requestId ?? mintBrowserUuid();
    const result = await request.run(
      customerApi<IssueCouponsResult>(api('/coupons'), {
        method: 'POST',
        body: {
          request_id: requestId,
          execute: ready !== null,
          customer_ids: form.all ? null : form.picked.map((item) => item.id),
          total_limit: form.totalLimit > 0 ? form.totalLimit : null,
          ...(campaign ? { campaign_id: campaign.id } : rewardDraftBody(form.reward)),
        },
      }),
    );
    if (result?.status === 'done') {
      showToast(fillTemplate(t.issued, { count: result.count }), 'success');
      onIssued();
    } else if (result) {
      setPreview({ requestId, result });
    }
  };

  const searchRecipients = useCallback(
    async (q: string, signal: AbortSignal): Promise<PickerOption[] | null> => {
      const result = await customerApi<{ items: CouponRecipient[] }>(
        api(`/coupons/recipients?${new URLSearchParams({ q })}`),
        { signal },
      );
      if (!result.ok) {
        if (!signal.aborted) showToast(customerErrorText(customerT, result.error), 'error');
        return null;
      }
      return result.data.items.map((item) => ({
        id: item.id,
        label: item.name ?? '—',
        hint: [item.phone, item.email].filter(Boolean).join(' · '),
      }));
    },
    [api, customerT],
  );

  return (
    <ActionDialog
      title={
        campaign
          ? fillTemplate(t.issueCampaignTitle, { name: couponText(lang, campaign.name) })
          : t.issueTitle
      }
      confirmLabel={preview?.result.status === 'ready' ? t.confirmIssue : t.next}
      request={request}
      onClose={onClose}
      onConfirm={() => void submit()}
    >
      {customer ? (
        <p>
          {t.colCustomer}：<span className="font-medium">{customer.label}</span>
        </p>
      ) : (
        <div className="space-y-2">
          <CouponField label={t.recipients}>
            <NativeSelect
              variant="field"
              wrapperClassName="mt-1 w-full"
              value={form.all ? 'all' : 'selected'}
              onChange={(event) => patch({ all: event.target.value === 'all' })}
            >
              <option value="selected">{t.recipientsSelected}</option>
              <option value="all">{t.recipientsAll}</option>
            </NativeSelect>
          </CouponField>
          {form.all ? null : (
            <>
              <SearchPicker
                label={t.recipients}
                placeholder={t.recipientPlaceholder}
                emptyText={t.recipientNone}
                search={searchRecipients}
                onPick={({ id, label }) =>
                  patch({ picked: [...form.picked.filter((item) => item.id !== id), { id, label }] })
                }
              />
              <ul className="flex flex-wrap gap-2" data-testid="coupon-recipients">
                {form.picked.map((item) => (
                  <li
                    key={item.id}
                    className="inline-flex items-center gap-1 rounded-full border border-brand-border bg-brand-bg px-2.5 py-1"
                  >
                    {item.label}
                    <button
                      type="button"
                      aria-label={fillTemplate(t.remove, { name: item.label })}
                      className="text-brand-text-muted hover:text-brand-text"
                      onClick={() =>
                        patch({ picked: form.picked.filter((other) => other.id !== item.id) })
                      }
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      {campaign ? (
        <p className="font-medium">{couponRewardLabel(lang, campaign)}</p>
      ) : (
        <CouponRewardFields draft={form.reward} onChange={(reward) => patch({ reward })} />
      )}
      {customer ? null : (
        <CouponField label={rewardType === 'cash' ? t.totalLimitCash : t.totalLimitCount}>
          <DecimalInput
            className={COUPON_FIELD_CLASS}
            value={form.totalLimit}
            onChange={(totalLimit) => patch({ totalLimit })}
          />
        </CouponField>
      )}
      {preview ? (
        <PreviewText
          result={preview.result}
          fromCampaign={campaign !== undefined}
          rewardType={rewardType}
          totalLimit={form.totalLimit}
        />
      ) : null}
    </ActionDialog>
  );
}

function PreviewText({
  result,
  fromCampaign,
  rewardType,
  totalLimit,
}: {
  result: Preview['result'];
  fromCampaign: boolean;
  rewardType: CouponRewardType;
  totalLimit: number;
}) {
  const { lang } = useLanguage();
  const t = getCouponMessages(lang);
  const text = (() => {
    switch (result.status) {
      case 'over_coupon_limit':
        return [fillTemplate(t.overCouponLimit, { limit: couponTotal(rewardType, result.limit) })];
      case 'over_total_limit':
        return [
          fillTemplate(t.overTotalLimit, {
            total: couponTotal(rewardType, result.total),
            limit: couponTotal(rewardType, totalLimit),
          }),
        ];
      case 'no_recipients':
        return [fromCampaign ? t.noRecipientsCampaign : t.noRecipients];
      case 'ready':
        return [
          fillTemplate(result.reward_type === 'cash' ? t.previewCash : t.previewCount, {
            count: result.count,
            reward: couponRewardLabel(lang, result),
            total: couponTotal(result.reward_type, result.total),
          }),
          fillTemplate(t.previewValidUntil, { date: result.valid_until }),
          ...(result.skipped > 0
            ? [fillTemplate(t.previewSkipped, { count: result.skipped })]
            : []),
        ];
    }
  })();
  return (
    <div
      role="status"
      data-testid="coupon-preview"
      className={`space-y-1 rounded-lg border border-brand-border bg-brand-bg px-3 py-2 ${
        result.status === 'ready' ? 'font-medium' : 'mesa-text-danger'
      }`}
    >
      {text.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  );
}
