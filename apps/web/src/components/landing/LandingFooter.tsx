'use client';

import Link from 'next/link';
import { LANDING_WRAP_CLASS } from '@/components/landing/landing-chrome';
import { LEGAL_ENTITY, LEGAL_LINKS } from '@/lib/landing/legal';
import { useLandingCopy } from '@/lib/landing/use-landing-copy';
import { PRODUCT_NAME } from '@mesa/shared';

const FOOTER_LINK_CLASS =
  'text-[13px] text-brand-text-muted transition-colors hover:text-brand-gold';

export function LandingFooter() {
  const copy = useLandingCopy().footer;
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-brand-border py-10 text-center">
      <div className={`${LANDING_WRAP_CLASS} space-y-4`}>
        <p className="text-sm text-brand-muted">
          © {year} {PRODUCT_NAME} · {copy.copyright}
        </p>

        <p className="text-xs leading-relaxed text-brand-text-muted">
          <span className="font-medium text-brand-text">{LEGAL_ENTITY.legalName}</span>
          {' · '}NIF {LEGAL_ENTITY.nif}
          {' · '}
          {LEGAL_ENTITY.address}
          {' · '}
          <a href={LEGAL_ENTITY.phoneHref} className="hover:text-brand-gold">
            {LEGAL_ENTITY.phone}
          </a>
          {' · '}
          <a href={LEGAL_ENTITY.emailHref} className="hover:text-brand-gold">
            {LEGAL_ENTITY.email}
          </a>
        </p>

        <nav
          aria-label="Legal"
          className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 pt-1"
        >
          <Link href={LEGAL_LINKS.termsPath} className={FOOTER_LINK_CLASS}>
            {copy.terms}
          </Link>
          <Link href={LEGAL_LINKS.privacyPath} className={FOOTER_LINK_CLASS}>
            {copy.privacy}
          </Link>
          <Link href={LEGAL_LINKS.ralSectionHref} className={FOOTER_LINK_CLASS}>
            {copy.ral}
          </Link>
          <a
            href={LEGAL_LINKS.livroReclamacoes}
            target="_blank"
            rel="noopener noreferrer"
            className={FOOTER_LINK_CLASS}
          >
            {copy.complaintsBook} ↗
          </a>
          <Link href="/auth/login" className={FOOTER_LINK_CLASS}>
            {copy.login}
          </Link>
        </nav>
      </div>
    </footer>
  );
}
