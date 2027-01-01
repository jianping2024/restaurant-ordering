'use client';

import { useCallback, useEffect, useState } from 'react';
import { GUEST_PAGE_SECTION_CLASS, GuestStorePage } from '@/components/customer/GuestStorePage';
import { MemberCardView } from '@/components/member/MemberCardView';
import { MemberJoinForm } from '@/components/member/MemberJoinForm';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import type { CustomerStorefrontRestaurantFields } from '@/lib/customer-storefront-model';
import { customerApi } from '@/lib/customers/client-api';
import type { MemberState } from '@/lib/customers/member-rules';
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
  const [state, setState] = useState<MemberState | null>(null);
  const [failed, setFailed] = useState(false);
  const [leftNotice, setLeftNotice] = useState<string | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      const result = await customerApi<MemberState>(url, { signal });
      if (signal?.aborted) return;
      setFailed(!result.ok);
      if (result.ok) setState(result.data);
    },
    [url],
  );
  useEffect(() => {
    const ac = new AbortController();
    void load(ac.signal);
    return () => ac.abort();
  }, [load]);

  return (
    <GuestStorePage restaurant={restaurant}>
      {state?.state === 'member' ? (
        <MemberCardView
          url={url}
          member={state.member}
          onChanged={() => load()}
          onLeft={(text) => {
            setLeftNotice(text);
            setState({ state: 'anonymous' });
          }}
        />
      ) : state?.state === 'anonymous' ? (
        <MemberJoinForm
          url={url}
          source={source}
          leftNotice={leftNotice}
          onJoined={() => load()}
        />
      ) : state?.state === 'disabled' ? (
        <section className={GUEST_PAGE_SECTION_CLASS} data-testid="member-disabled">
          <p className="py-4 text-center text-sm text-brand-text">{t.disabled}</p>
        </section>
      ) : failed ? (
        <section className={`${GUEST_PAGE_SECTION_CLASS} space-y-3 text-center`}>
          <p className="text-sm mesa-text-danger">{t.loadFailed}</p>
          <Button type="button" variant="outline" onClick={() => void load()}>
            {t.retry}
          </Button>
        </section>
      ) : (
        <div className={`${GUEST_PAGE_SECTION_CLASS} h-40 animate-pulse`} />
      )}
    </GuestStorePage>
  );
}
