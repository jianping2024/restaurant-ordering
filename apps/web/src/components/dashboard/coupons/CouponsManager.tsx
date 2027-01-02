'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { CampaignsPanel } from '@/components/dashboard/coupons/CampaignsPanel';
import { CouponList } from '@/components/dashboard/coupons/CouponList';
import { CouponSettingsPanel } from '@/components/dashboard/coupons/CouponSettingsPanel';
import { IssueCouponsDialog } from '@/components/dashboard/coupons/IssueCouponsDialog';
import { LoyaltySettingsPanel } from '@/components/dashboard/coupons/LoyaltySettingsPanel';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { SegmentedTabs } from '@/components/ui/SegmentedTabs';
import { getCouponMessages } from '@/lib/i18n/coupon-messages';
import { getLoyaltyMessages } from '@/lib/i18n/loyalty-messages';

type Tab = 'coupons' | 'campaigns' | 'loyalty' | 'settings';

/** 「客户 → 优惠券」: issued coupons, theme campaigns, limits. */
export function CouponsManager() {
  const { href, canIssueCoupons, canChangeCouponSettings } = useDashboardStore();
  const { lang } = useLanguage();
  const t = getCouponMessages(lang);
  const [tab, setTab] = useState<Tab>('coupons');
  const [issuing, setIssuing] = useState(false);
  /** Remounts the list after new coupons were issued. */
  const [issuedCount, setIssuedCount] = useState(0);

  return (
    <div className="space-y-4">
      <Link href={href('/customers')} className="text-sm text-brand-text-muted hover:text-brand-text">
        ← {t.back}
      </Link>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl text-brand-gold">{t.title}</h1>
          <p className="mt-1 text-sm text-brand-text-muted">{t.subtitle}</p>
        </div>
        {canIssueCoupons ? (
          <Button type="button" onClick={() => setIssuing(true)}>
            {t.issue}
          </Button>
        ) : null}
      </header>
      <SegmentedTabs
        label={t.title}
        tabs={[
          { id: 'coupons', label: t.tabCoupons },
          { id: 'campaigns', label: t.tabCampaigns },
          ...(canChangeCouponSettings
            ? [
                { id: 'loyalty', label: getLoyaltyMessages(lang).tabLoyalty },
                { id: 'settings', label: t.tabSettings },
              ]
            : []),
        ]}
        activeId={tab}
        onChange={(id) => setTab(id as Tab)}
      />
      {tab === 'coupons' ? <CouponList key={issuedCount} /> : null}
      {tab === 'campaigns' ? <CampaignsPanel /> : null}
      {tab === 'loyalty' ? <LoyaltySettingsPanel /> : null}
      {tab === 'settings' ? <CouponSettingsPanel /> : null}
      {issuing ? (
        <IssueCouponsDialog
          onClose={() => setIssuing(false)}
          onIssued={() => {
            setIssuing(false);
            setIssuedCount((count) => count + 1);
          }}
        />
      ) : null}
    </div>
  );
}
