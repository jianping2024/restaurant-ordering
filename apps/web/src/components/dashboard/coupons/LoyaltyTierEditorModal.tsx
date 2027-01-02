'use client';

import { useState } from 'react';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import {
  COUPON_FIELD_CLASS,
  CouponField,
  CouponRewardFields,
  NEW_REWARD_DRAFT,
  rewardDraftBody,
  rewardDraftFrom,
  type RewardDraft,
} from '@/components/dashboard/coupons/CouponRewardFields';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Input } from '@/components/ui/Input';
import { IntegerInput } from '@/components/ui/IntegerInput';
import { Modal } from '@/components/ui/Modal';
import { ModalConfirmActions } from '@/components/ui/ModalConfirmActions';
import { showToast } from '@/components/ui/Toast';
import { customerApi } from '@/lib/customers/client-api';
import { couponText } from '@/lib/i18n/coupon-messages';
import { getCustomerMessages } from '@/lib/i18n/customer-messages';
import { getLoyaltyMessages, loyaltyErrorText } from '@/lib/i18n/loyalty-messages';
import type { LoyaltyRewardTier } from '@/lib/loyalty/loyalty-rules';

export function LoyaltyTierEditorModal({
  tier,
  onClose,
  onSaved,
}: {
  tier: LoyaltyRewardTier | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { api } = useDashboardStore();
  const { lang } = useLanguage();
  const t = getLoyaltyMessages(lang);
  const customerT = getCustomerMessages(lang);
  const [name, setName] = useState(
    tier ? (couponText(lang, tier.name) || tier.name.zh || tier.name.pt || tier.name.en || '') : '',
  );
  const [thresholdPoints, setThresholdPoints] = useState(tier?.threshold_points ?? 100);
  const [draft, setDraft] = useState<RewardDraft>(() =>
    tier ? rewardDraftFrom(lang, tier) : NEW_REWARD_DRAFT,
  );
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    const body = {
      id: tier?.id ?? null,
      name: {
        ...(tier?.name ?? {}),
        [lang === 'zh' || lang === 'pt' || lang === 'en' ? lang : 'en']: name.trim(),
      },
      threshold_points: thresholdPoints,
      sort_order: tier?.sort_order ?? 0,
      ...rewardDraftBody(draft),
    };
    const result = await customerApi(api('/loyalty/tiers'), { method: 'POST', body });
    setSaving(false);
    if (result.ok) {
      showToast(customerT.saved, 'success');
      onSaved();
    } else {
      showToast(loyaltyErrorText(t, result.error), 'error');
    }
  };

  return (
    <Modal
      open
      onClose={() => {
        if (!saving) onClose();
      }}
      title={tier ? t.editTier : t.addTier}
      footer={
        <ModalConfirmActions
          cancelLabel={customerT.cancel}
          confirmLabel={customerT.save}
          busy={saving}
          onCancel={onClose}
          onConfirm={() => void save()}
        />
      }
    >
      <div className="space-y-4 text-sm">
        <Input label={t.tierName} value={name} onChange={(e) => setName(e.target.value)} />
        <CouponField label={t.tierThreshold}>
          <IntegerInput
            className={COUPON_FIELD_CLASS}
            min={1}
            value={thresholdPoints}
            onChange={setThresholdPoints}
          />
        </CouponField>
        <CouponRewardFields draft={draft} onChange={setDraft} />
      </div>
    </Modal>
  );
}
