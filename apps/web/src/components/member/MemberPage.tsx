'use client';

import { useState } from 'react';
import { GUEST_PAGE_SECTION_CLASS, GuestStorePage } from '@/components/customer/GuestStorePage';
import { MemberCardView } from '@/components/member/MemberCardView';
import { MemberJoinForm } from '@/components/member/MemberJoinForm';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import type { CustomerStorefrontRestaurantFields } from '@/lib/customer-storefront-model';
import type { MemberState } from '@/lib/customers/member-rules';
import { useCustomerData } from '@/lib/customers/use-customer-data';
import { getMemberMessages } from '@/lib/i18n/member-messages';
import { restaurantApiPath } from '@/lib/dashboard-store-routes';

/** Guest `/{slug}/member`: get a card, find it again, or show it. */
export function MemberPage({
  slug,
  restaurant,
  source,
}: {
  slug: string;
  restaurant: CustomerStorefrontRestaurantFields;
  source: string | null;
}) {
  const { lang } = useLanguage();
  const t = getMemberMessages(lang);
  const url = restaurantApiPath(slug, '/customer/member');
  const { data: state, setData: setState, failed, reload } = useCustomerData<MemberState>(url);
  const [leftNotice, setLeftNotice] = useState<string | null>(null);

  return (
    <GuestStorePage restaurant={restaurant}>
      {state?.state === 'member' ? (
        <MemberCardView
          url={url}
          member={state.member}
          onChanged={reload}
          onLeft={(text) => {
            setLeftNotice(text);
            setState({ state: 'anonymous' });
          }}
        />
      ) : state?.state === 'anonymous' ? (
        <section className={GUEST_PAGE_SECTION_CLASS}>
          <MemberJoinForm
            url={url}
            source={source}
            leftNotice={leftNotice}
            onJoined={reload}
          />
        </section>
      ) : state?.state === 'disabled' ? (
        <section className={GUEST_PAGE_SECTION_CLASS} data-testid="member-disabled">
          <p className="py-4 text-center text-sm text-brand-text">{t.disabled}</p>
        </section>
      ) : failed ? (
        <section className={`${GUEST_PAGE_SECTION_CLASS} space-y-3 text-center`}>
          <p className="text-sm mesa-text-danger">{t.loadFailed}</p>
          <Button type="button" variant="outline" onClick={() => void reload()}>
            {t.retry}
          </Button>
        </section>
      ) : (
        <div className={`${GUEST_PAGE_SECTION_CLASS} h-40 animate-pulse`} />
      )}
    </GuestStorePage>
  );
}
