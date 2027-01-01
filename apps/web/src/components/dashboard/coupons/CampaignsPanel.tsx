'use client';

import { useState } from 'react';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import {
  CouponField,
  CouponRewardFields,
  NEW_REWARD_DRAFT,
  rewardDraftBody,
  rewardDraftFrom,
  type RewardDraft,
} from '@/components/dashboard/coupons/CouponRewardFields';
import { IssueCouponsDialog } from '@/components/dashboard/coupons/IssueCouponsDialog';
import { ActionDialog, useRequest } from '@/components/dashboard/customers/ActionDialog';
import { LoadPlaceholder } from '@/components/dashboard/customers/LoadPlaceholder';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { NativeSelect } from '@/components/ui/NativeSelect';
import { showToast } from '@/components/ui/Toast';
import { mintBrowserUuid } from '@/lib/browser-uuid';
import {
  CAMPAIGN_NAME_MAX_LENGTH,
  campaignPhase,
  type CouponCampaign,
  type SaveCampaignResult,
} from '@/lib/coupons/coupon-rules';
import { campaignFromTheme, COUPON_THEMES } from '@/lib/coupons/coupon-themes';
import { customerApi } from '@/lib/customers/client-api';
import { useCustomerData } from '@/lib/customers/use-customer-data';
import {
  couponRewardLabel,
  couponText,
  couponTotal,
  getCouponMessages,
  type CouponMessages,
} from '@/lib/i18n/coupon-messages';
import { customerErrorText, getCustomerMessages } from '@/lib/i18n/customer-messages';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { calendarDateInTimezone } from '@/lib/zoned-time';

type Open =
  | { kind: 'edit'; campaign: CouponCampaign | null }
  | { kind: 'issue'; campaign: CouponCampaign };

/** Theme campaigns: create / change / start / stop, and issue a running one. */
export function CampaignsPanel() {
  const { api, timeZone, canIssueCoupons } = useDashboardStore();
  const { lang } = useLanguage();
  const t = getCouponMessages(lang);
  const customerT = getCustomerMessages(lang);
  const today = calendarDateInTimezone(new Date(), timeZone);
  const {
    data,
    failed,
    reload: load,
  } = useCustomerData<{ items: CouponCampaign[] }>(api('/coupons/campaigns'));
  const [open, setOpen] = useState<Open | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const toggle = async (campaign: CouponCampaign) => {
    setTogglingId(campaign.id);
    const result = await customerApi<SaveCampaignResult>(api(`/coupons/campaigns/${campaign.id}`), {
      method: 'PATCH',
      body: { enabled: !campaign.enabled },
    });
    if (!result.ok) showToast(customerErrorText(customerT, result.error), 'error');
    else if (result.data.status === 'over_coupon_limit') {
      showToast(fillTemplate(t.overCouponLimit, {
          limit: couponTotal(campaign.reward_type, result.data.limit),
        }), 'error');
    } else await load();
    setTogglingId(null);
  };

  if (!data) return <LoadPlaceholder failed={failed} onRetry={load} />;
  const campaigns = data.items;

  return (
    <div className="space-y-3" data-testid="coupon-campaigns">
      {canIssueCoupons ? (
        <Button type="button" size="sm" onClick={() => setOpen({ kind: 'edit', campaign: null })}>
          {t.campaignNew}
        </Button>
      ) : null}
      {campaigns.length === 0 ? (
        <p className="text-sm text-brand-text-muted">{t.campaignsEmpty}</p>
      ) : null}
      <ul className="space-y-3">
        {campaigns.map((campaign) => {
          const phase = campaignPhase(campaign, today);
          return (
            <li
              key={campaign.id}
              data-testid="coupon-campaign"
              className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-brand-border bg-brand-card p-4 text-sm"
            >
              <div>
                <p className="text-base font-semibold text-brand-text">
                  {couponText(lang, campaign.name)}
                  <span className="ml-2 text-xs font-normal text-brand-text-muted">
                    {t.phase[phase]}
                  </span>
                </p>
                <p className="mt-1 text-brand-text">{couponRewardLabel(lang, campaign)}</p>
                <p className="mt-1 text-brand-text-muted">
                  {campaignWindow(t, campaign)} ·{' '}
                  {fillTemplate(t.validDaysText, { days: campaign.valid_days })}
                </p>
              </div>
              {canIssueCoupons ? (
                <div className="flex flex-wrap gap-2">
                  {phase === 'running' ? (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => setOpen({ kind: 'issue', campaign })}
                    >
                      {t.send}
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setOpen({ kind: 'edit', campaign })}
                  >
                    {t.edit}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    loading={togglingId === campaign.id}
                    onClick={() => void toggle(campaign)}
                  >
                    {campaign.enabled ? t.stop : t.start}
                  </Button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {open?.kind === 'edit' ? (
        <CampaignDialog
          campaign={open.campaign}
          today={today}
          onClose={() => setOpen(null)}
          onSaved={() => {
            setOpen(null);
            void load();
          }}
        />
      ) : null}
      {open?.kind === 'issue' ? (
        <IssueCouponsDialog
          campaign={open.campaign}
          onClose={() => setOpen(null)}
          onIssued={() => setOpen(null)}
        />
      ) : null}
    </div>
  );
}

function campaignWindow(t: CouponMessages, { starts_on: from, ends_on: to }: CouponCampaign): string {
  if (from && to) return fillTemplate(t.windowRange, { from, to });
  if (from) return fillTemplate(t.windowFrom, { from });
  return to ? fillTemplate(t.windowUntil, { to }) : t.windowAny;
}

function CampaignDialog({
  campaign,
  today,
  onClose,
  onSaved,
}: {
  /** Null = new. */
  campaign: CouponCampaign | null;
  today: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { api } = useDashboardStore();
  const { lang } = useLanguage();
  const t = getCouponMessages(lang);
  const customerT = getCustomerMessages(lang);
  const request = useRequest();
  const [id] = useState(() => campaign?.id ?? mintBrowserUuid());
  const [themeKey, setThemeKey] = useState('');
  const [name, setName] = useState(campaign?.name ?? {});
  const [startsOn, setStartsOn] = useState(campaign?.starts_on ?? '');
  const [endsOn, setEndsOn] = useState(campaign?.ends_on ?? '');
  const [reward, setReward] = useState(
    campaign ? rewardDraftFrom(lang, campaign) : NEW_REWARD_DRAFT,
  );
  const [overLimit, setOverLimit] = useState<number | null>(null);

  const applyTheme = (key: string) => {
    setThemeKey(key);
    const theme = COUPON_THEMES.find((item) => item.key === key);
    if (!theme) return;
    const draft = campaignFromTheme(theme, today);
    setName(draft.name);
    setStartsOn(draft.starts_on ?? '');
    setEndsOn(draft.ends_on ?? '');
    editReward(rewardDraftFrom(lang, draft));
  };

  const editReward = (draft: RewardDraft) => {
    request.clearError();
    setOverLimit(null);
    setReward(draft);
  };

  const submit = async () => {
    setOverLimit(null);
    const result = await request.run(
      customerApi<SaveCampaignResult>(api('/coupons/campaigns'), {
        method: 'POST',
        body: {
          id,
          name,
          starts_on: startsOn || null,
          ends_on: endsOn || null,
          ...rewardDraftBody(reward),
        },
      }),
    );
    if (result?.status === 'done') onSaved();
    else if (result) setOverLimit(result.limit);
  };

  return (
    <ActionDialog
      title={campaign ? t.campaignEdit : t.campaignNew}
      confirmLabel={customerT.save}
      request={request}
      onClose={onClose}
      onConfirm={() => void submit()}
    >
      {campaign ? null : (
        <CouponField label={t.template}>
          <NativeSelect
            variant="field"
            wrapperClassName="mt-1 w-full"
            value={themeKey}
            onChange={(event) => applyTheme(event.target.value)}
          >
            <option value="">{t.templateNone}</option>
            {COUPON_THEMES.map((theme) => (
              <option key={theme.key} value={theme.key}>
                {couponText(lang, theme.name)}
              </option>
            ))}
          </NativeSelect>
        </CouponField>
      )}
      <p className="text-brand-text-muted">{t.nameLabel}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {(
          [
            ['pt', t.namePt],
            ['en', t.nameEn],
            ['zh', t.nameZh],
          ] as const
        ).map(([locale, label]) => (
          <Input
            key={locale}
            aria-label={label}
            placeholder={label}
            maxLength={CAMPAIGN_NAME_MAX_LENGTH}
            value={name[locale] ?? ''}
            onChange={(event) => setName((prev) => ({ ...prev, [locale]: event.target.value }))}
          />
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          label={t.startsOn}
          type="date"
          value={startsOn}
          onChange={(event) => setStartsOn(event.target.value)}
        />
        <Input
          label={t.endsOn}
          type="date"
          value={endsOn}
          onChange={(event) => setEndsOn(event.target.value)}
        />
      </div>
      <CouponRewardFields draft={reward} onChange={editReward} />
      {overLimit === null ? null : (
        <p role="alert" className="mesa-text-danger">
          {fillTemplate(t.overCouponLimit, { limit: couponTotal(reward.type, overLimit) })}
        </p>
      )}
    </ActionDialog>
  );
}
