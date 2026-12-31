'use client';

import { useEffect, useState } from 'react';
import { CustomerFullscreenNotice } from '@/components/customer/CustomerFullscreenNotice';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { scheduleGuestLoadRetry } from '@/lib/guest-load-retry';
import { getMessages } from '@/lib/i18n/messages';

/** Sole guest page for "could not load" — a missing store or table stays a 404. */
export function GuestLoadErrorPage() {
  const { lang } = useLanguage();
  const t = getMessages(lang).customer;
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    const cancel = scheduleGuestLoadRetry();
    setRetrying(cancel != null);
    return cancel ?? undefined;
  }, []);

  return (
    <CustomerFullscreenNotice
      title={t.loadFailedTitle}
      body={t.loadFailedBody}
      detail={retrying ? t.loadFailedRetrying : null}
      action={
        <Button type="button" onClick={() => window.location.reload()}>
          {t.loadFailedRetry}
        </Button>
      }
    />
  );
}
