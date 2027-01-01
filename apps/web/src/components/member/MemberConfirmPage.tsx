'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { GUEST_PAGE_SECTION_CLASS, GuestStorePage } from '@/components/customer/GuestStorePage';
import { MarketingOptIn } from '@/components/member/MarketingOptIn';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import type { CustomerStorefrontRestaurantFields } from '@/lib/customer-storefront-model';
import { customerApi } from '@/lib/customers/client-api';
import {
  MEMBER_NAME_MAX_LENGTH,
  parseMemberName,
  type MemberLinkPreview,
} from '@/lib/customers/member-rules';
import { getMemberMessages, memberErrorText } from '@/lib/i18n/member-messages';
import { reservationGuestLocale } from '@/lib/reservations/reservation-rules';
import { restaurantApiPath } from '@/lib/dashboard-store-routes';

/**
 * Opened from the e-mail link. Mail scanners open links too, so opening only shows the store and
 * the address; nothing happens until 「确认」 is pressed.
 */
export function MemberConfirmPage({
  slug,
  restaurant,
}: {
  slug: string;
  restaurant: CustomerStorefrontRestaurantFields;
}) {
  const { lang } = useLanguage();
  const t = getMemberMessages(lang);
  const router = useRouter();
  const url = restaurantApiPath(slug, '/customer/member');
  const memberHref = `/${encodeURIComponent(slug)}/member`;
  const tokenRef = useRef('');
  const [preview, setPreview] = useState<MemberLinkPreview | null>(null);
  const [name, setName] = useState('');
  const [optIn, setOptIn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ac = new AbortController();
    tokenRef.current = window.location.hash.slice(1);
    void customerApi<MemberLinkPreview>(`${url}/link`, {
      method: 'POST',
      body: { token: tokenRef.current },
      signal: ac.signal,
    }).then((result) => {
      if (ac.signal.aborted) return;
      if (!result.ok) return setError(result.error);
      setPreview(result.data);
      setName(result.data.name ?? '');
    });
    return () => ac.abort();
  }, [url]);

  const confirm = async () => {
    if (!preview) return;
    if (preview.kind === 'join' && !parseMemberName(name)) return setError('name');
    setBusy(true);
    setError(null);
    const result = await customerApi(`${url}/verify`, {
      method: 'POST',
      body: {
        token: tokenRef.current,
        email: preview.email,
        name,
        marketing_opt_in: optIn,
        locale: reservationGuestLocale(lang),
      },
    });
    if (result.ok) return router.replace(memberHref);
    setBusy(false);
    setError(result.error === 'code_invalid' ? 'link_invalid' : result.error);
  };

  const errorText = error
    ? error === 'link_invalid'
      ? t.linkInvalid
      : memberErrorText(t, error)
    : null;

  return (
    <GuestStorePage restaurant={restaurant}>
      <section className={`${GUEST_PAGE_SECTION_CLASS} space-y-3.5`} data-testid="member-confirm">
        {preview ? (
          <>
            <div>
              <h2 className="text-[17px] font-bold tracking-tight text-brand-text">
                {
                  { join: t.linkTitleJoin, find: t.linkTitleFind, email_change: t.linkTitleChange }[
                    preview.kind
                  ]
                }
              </h2>
              <p className="mt-1 break-words text-sm text-brand-text">
                {restaurant.name} · {preview.email}
              </p>
            </div>
            {preview.kind === 'join' ? (
              <>
                <Input
                  label={t.name}
                  autoComplete="name"
                  maxLength={MEMBER_NAME_MAX_LENGTH}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
                <MarketingOptIn checked={optIn} onChange={setOptIn} t={t} />
              </>
            ) : null}
            <Button
              type="button"
              size="action"
              className="w-full"
              loading={busy}
              onClick={() => void confirm()}
            >
              {t.confirm}
            </Button>
          </>
        ) : error ? null : (
          <div className="h-24 animate-pulse" />
        )}
        {errorText ? (
          <p role="alert" className="text-sm font-medium mesa-text-danger">
            {errorText}
          </p>
        ) : null}
        {error && error !== 'name' && !busy ? (
          <Link href={memberHref} className="block text-sm font-medium text-brand-ink hover:underline">
            {t.toMemberPage}
          </Link>
        ) : null}
      </section>
    </GuestStorePage>
  );
}
