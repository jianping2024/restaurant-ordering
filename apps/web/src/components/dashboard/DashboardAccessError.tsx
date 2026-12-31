'use client';

import Link from 'next/link';
import { dashboardSignOutAndRedirect } from '@/lib/auth/sign-out-client';
import {
  SignOutConfirmModalGate,
  useSignOutConfirmState,
} from '@/lib/auth/sign-out-confirm';
import { Button } from '@/components/ui/Button';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { isDependencyFailure } from '@/lib/dependency-unavailable';
import { getMessages } from '@/lib/i18n/messages';

type Props = {
  message: string;
};

export function DashboardAccessError({ message }: Props) {
  const { lang } = useLanguage();
  const messages = getMessages(lang);
  const t = messages.dashboardAccessError;
  const loadNotice = messages.staffLoadNotice;
  const networkFailure = isDependencyFailure(message);
  const { requestSignOut, modalOpen, modalConfirming, closeModal, confirmSignOut: runSignOut } =
    useSignOutConfirmState(() => dashboardSignOutAndRedirect());

  return (
    <div className="flex-1 flex items-center justify-center p-8">
      <div className="w-full max-w-md text-center">
        <p className="text-5xl mb-4" aria-hidden>
          ⚠️
        </p>
        <h2 className="font-heading text-2xl text-brand-text mb-2">
          {networkFailure ? loadNotice.networkTitle : t.title}
        </h2>
        <p className="text-brand-text-muted text-sm mb-4">
          {networkFailure ? loadNotice.networkBody : t.desc}
        </p>
        {message ? (
          <p className="text-[13px] text-brand-text-muted/80 font-mono bg-brand-card border border-brand-border rounded-lg px-3 py-2 mb-6 break-all">
            {message}
          </p>
        ) : null}
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Button type="button" onClick={() => window.location.reload()}>
            {t.retry}
          </Button>
          <Button type="button" variant="outline" onClick={requestSignOut}>
            {t.signOut}
          </Button>
        </div>
        <p className="text-brand-text-muted text-xs mt-6">
          <Link href="/auth/login" className="text-brand-gold hover:underline">
            {t.backToLogin}
          </Link>
        </p>
      </div>
      <SignOutConfirmModalGate
        enabled
        open={modalOpen}
        onClose={closeModal}
        onConfirm={runSignOut}
        confirming={modalConfirming}
      />
    </div>
  );
}
