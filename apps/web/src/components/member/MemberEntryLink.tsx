'use client';

import Link from 'next/link';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { appearanceChromeGroupClass } from '@/lib/appearance-chrome';
import { getMemberMessages } from '@/lib/i18n/member-messages';

/** Always-there membership entry beside language + theme on the guest menu and takeaway pages. */
export function MemberEntryLink({ slug, source }: { slug: string; source: string }) {
  const { lang } = useLanguage();
  return (
    <Link
      href={`/${slug}/member?src=${source}`}
      data-testid="member-entry"
      className={`${appearanceChromeGroupClass} flex min-h-11 items-center whitespace-nowrap px-3 text-sm font-semibold text-brand-ink`}
    >
      {getMemberMessages(lang).entry}
    </Link>
  );
}
