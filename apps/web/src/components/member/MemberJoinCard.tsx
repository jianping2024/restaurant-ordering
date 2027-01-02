'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { MemberJoinForm } from '@/components/member/MemberJoinForm';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { customerApi } from '@/lib/customers/client-api';
import type { MemberState } from '@/lib/customers/member-rules';
import { useCustomerData } from '@/lib/customers/use-customer-data';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getMemberMessages } from '@/lib/i18n/member-messages';
import { restaurantApiPath } from '@/lib/dashboard-store-routes';

const CARD_CLASS = 'rounded-xl border border-brand-border bg-brand-card p-4 text-left';

/**
 * 「加入会员」 inside another page (checkout, booking sent, takeaway sent): opens in place, never a
 * dialog, and can be closed. Once this phone is a member it greets them and shows `children`.
 */
export function MemberJoinCard({
  slug,
  source,
  member: { data, reload },
  dismissKey,
  contact,
  children,
}: {
  slug: string;
  source: string;
  member: Pick<ReturnType<typeof useCustomerData<MemberState>>, 'data' | 'reload'>;
  /** Closing the card is remembered on this phone under this key. */
  dismissKey: string;
  /** Just typed on this page: fills name/email, and the phone goes on the new card. */
  contact?: { name: string; phone: string; email?: string };
  children?: ReactNode;
}) {
  const { lang } = useLanguage();
  const t = getMemberMessages(lang);
  const url = restaurantApiPath(slug, '/customer/member');
  const storageKey = `mesa-member-card-closed:${dismissKey}`;
  const [closed, setClosed] = useState(true);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      setClosed(window.sessionStorage.getItem(storageKey) === '1');
    } catch {
      setClosed(false);
    }
  }, [storageKey]);

  if (!data) return null;
  if (data.state === 'disabled') {
    return <p className={`${CARD_CLASS} text-sm text-brand-text`}>{t.disabled}</p>;
  }
  if (data.state === 'member') {
    return (
      <section className={`${CARD_CLASS} space-y-3`} data-testid="member-greeting">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="min-w-0 break-words text-base font-semibold text-brand-text">
            {fillTemplate(t.greeting, { name: data.member.name })}
          </h2>
          <Link
            href={`/${slug}/member`}
            className="shrink-0 text-sm font-medium text-brand-ink hover:underline"
          >
            {t.myCard}
          </Link>
        </div>
        {!children ? (
          <p className="text-sm leading-relaxed text-brand-text-muted">{t.cardUsageHint}</p>
        ) : null}
        {children}
      </section>
    );
  }
  if (closed) return null;

  const joined = async () => {
    if (contact?.phone) {
      const state = await customerApi<MemberState>(url);
      // A card found again keeps its own number.
      if (state.ok && state.data.state === 'member' && !state.data.member.phone) {
        const { name, birthday, marketing_opt_in } = state.data.member;
        await customerApi(url, {
          method: 'PATCH',
          body: { name, phone: contact.phone, birthday, marketing_opt_in },
        });
      }
    }
    await reload();
  };
  const close = () => {
    try {
      window.sessionStorage.setItem(storageKey, '1');
    } catch {
      // Private mode: closed until the page is opened again.
    }
    setClosed(true);
  };

  return (
    <section className={`relative ${CARD_CLASS}`} data-testid="member-join-card">
      <button
        type="button"
        aria-label={t.close}
        onClick={close}
        className="absolute right-1 top-1 flex h-11 w-11 items-center justify-center text-brand-text-muted hover:text-brand-text"
      >
        ✕
      </button>
      {open ? (
        <MemberJoinForm
            url={url}
            source={source}
            leftNotice={null}
            initialName={contact?.name}
            initialEmail={contact?.email}
            onJoined={joined}
          />
      ) : (
        <div className="space-y-3">
          <div className="pr-10">
            <h2 className="text-base font-semibold text-brand-text">{t.joinCardTitle}</h2>
            <p className="mt-1 text-sm leading-relaxed text-brand-text-muted">{t.joinCardLead}</p>
          </div>
          <Button type="button" variant="outline" className="w-full" onClick={() => setOpen(true)}>
            {t.joinCardAction}
          </Button>
        </div>
      )}
    </section>
  );
}

/** The card where the page has no other use for the member: after a booking or a takeaway order. */
export function MemberJoinAfterOrder(
  props: Omit<Parameters<typeof MemberJoinCard>[0], 'member' | 'children'>,
) {
  const member = useCustomerData<MemberState>(restaurantApiPath(props.slug, '/customer/member'));
  return <MemberJoinCard {...props} member={member} />;
}
