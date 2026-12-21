'use client';

import Link from 'next/link';
import { LandingFooter } from '@/components/landing/LandingFooter';
import { LandingNav } from '@/components/landing/LandingNav';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { getLegalCopy, LEGAL_ENTITY, LEGAL_LINKS } from '@/lib/landing/legal';

type LegalPageViewProps = {
  doc: 'terms' | 'privacy';
};

export function LegalPageView({ doc }: LegalPageViewProps) {
  const { lang } = useLanguage();
  const copy = getLegalCopy(lang);
  const content = doc === 'terms' ? copy.terms : copy.privacy;

  return (
    <div className="min-h-screen bg-brand-bg">
      <LandingNav />
      <main className="mx-auto max-w-3xl px-5 py-12 sm:px-8 sm:py-16">
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <Link href="/" className="text-brand-text-muted transition-colors hover:text-brand-gold">
            {copy.backHome}
          </Link>
          <div className="flex items-center gap-4">
            <Link
              href={LEGAL_LINKS.termsPath}
              className={
                doc === 'terms'
                  ? 'font-medium text-brand-gold'
                  : 'text-brand-text-muted transition-colors hover:text-brand-gold'
              }
            >
              {copy.switchToTerms}
            </Link>
            <Link
              href={LEGAL_LINKS.privacyPath}
              className={
                doc === 'privacy'
                  ? 'font-medium text-brand-gold'
                  : 'text-brand-text-muted transition-colors hover:text-brand-gold'
              }
            >
              {copy.switchToPrivacy}
            </Link>
          </div>
        </div>

        <header className="mt-8 border-b border-brand-border pb-6">
          <h1 className="font-heading text-2xl font-bold tracking-tight text-brand-text sm:text-3xl">
            {content.title}
          </h1>
          <p className="mt-3 text-[15px] leading-relaxed text-brand-text-muted">{content.subtitle}</p>
          <p className="mt-2 text-xs text-brand-muted">{content.updatedLabel}</p>
        </header>

        <section
          aria-labelledby="seller-identification"
          className="mt-8 rounded-2xl border border-brand-border bg-brand-card p-5 sm:p-6"
        >
          <h2 id="seller-identification" className="text-sm font-semibold uppercase tracking-wider text-brand-gold">
            {copy.sellerHeading}
          </h2>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-brand-muted">{copy.labels.legalName}</dt>
              <dd className="mt-0.5 font-medium text-brand-text">{LEGAL_ENTITY.legalName}</dd>
            </div>
            <div>
              <dt className="text-brand-muted">{copy.labels.nif}</dt>
              <dd className="mt-0.5 font-medium text-brand-text">{LEGAL_ENTITY.nif}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-brand-muted">{copy.labels.address}</dt>
              <dd className="mt-0.5 font-medium text-brand-text">{LEGAL_ENTITY.address}</dd>
            </div>
            <div>
              <dt className="text-brand-muted">{copy.labels.phone}</dt>
              <dd className="mt-0.5">
                <a href={LEGAL_ENTITY.phoneHref} className="font-medium text-brand-text hover:text-brand-gold">
                  {LEGAL_ENTITY.phone}
                </a>
              </dd>
            </div>
            <div>
              <dt className="text-brand-muted">{copy.labels.email}</dt>
              <dd className="mt-0.5">
                <a href={LEGAL_ENTITY.emailHref} className="font-medium text-brand-text hover:text-brand-gold">
                  {LEGAL_ENTITY.email}
                </a>
              </dd>
            </div>
          </dl>
        </section>

        <div className="mt-10 space-y-9">
          {content.sections.map((section) => (
            <section key={section.id} id={section.id} className="scroll-mt-24">
              <h2 className="font-heading text-lg font-semibold text-brand-text">{section.heading}</h2>
              <div className="mt-3 space-y-3 text-[15px] leading-relaxed text-brand-text-muted">
                {section.paragraphs.map((paragraph) => (
                  <p key={paragraph}>{paragraph}</p>
                ))}
                {section.bullets ? (
                  <ul className="list-disc space-y-1.5 pl-5">
                    {section.bullets.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                ) : null}
                {section.links ? (
                  <div className="flex flex-wrap gap-4 pt-1">
                    {section.links.map((link) =>
                      link.external ? (
                        <a
                          key={link.href}
                          href={link.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium text-brand-gold underline underline-offset-4 hover:opacity-80"
                        >
                          {link.label} ↗
                        </a>
                      ) : (
                        <Link
                          key={link.href}
                          href={link.href}
                          className="font-medium text-brand-gold underline underline-offset-4 hover:opacity-80"
                        >
                          {link.label}
                        </Link>
                      ),
                    )}
                  </div>
                ) : null}
              </div>
            </section>
          ))}
        </div>
      </main>
      <LandingFooter />
    </div>
  );
}
