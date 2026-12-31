'use client';

import Image from 'next/image';
import { AppearanceChromeGroup } from '@/components/ui/AppearanceChromeGroup';
import { Button } from '@/components/ui/Button';
import {
  defaultGuestWelcomeConfig,
  GUEST_WELCOME_LANGS,
  pickGuestWelcomeText,
  resolveGuestWelcomeDisplayName,
  resolveGuestWelcomePosterUrl,
  sampleGuestWelcomeBuffetCards,
  type GuestWelcomeBuffetCard,
  type GuestWelcomeColumnCalendar,
  type GuestWelcomeConfig,
  type GuestWelcomeLang,
  type GuestWelcomeSlotIcon,
} from '@/lib/guest-welcome';
import { MENU_IMAGE_UNOPTIMIZED, resolveMenuImageDisplayUrl } from '@/lib/menu-image';
import {
  mesaSelectionChipShellClass,
  mesaSelectionChipStrongClass,
} from '@/lib/mesa-selection-chip';

type Props = {
  config: GuestWelcomeConfig;
  buffetCards: readonly GuestWelcomeBuffetCard[];
  restaurantName: string;
  restaurantLogoUrl?: string | null;
  tableName: string;
  lang: GuestWelcomeLang;
  onChangeLang?: (lang: GuestWelcomeLang) => void;
  onStartOrdering: () => void;
  /** True inside dashboard live preview (shows sample fallbacks & language preview pills). */
  isPreview?: boolean;
};

type UiCopy = {
  now: string;
  allDay: string;
  adult: string;
  child: string;
  childRulePrefix: string;
  supNight: string;
  supHoliday: string;
  calendarLabels: Record<GuestWelcomeColumnCalendar, string>;
  emptyBuffetsHint: string;
  emptyPosterHint: string;
};

const UI_COPY: Record<GuestWelcomeLang, UiCopy> = {
  pt: {
    now: 'Agora',
    allDay: 'Todo o dia',
    adult: 'Adulto',
    child: 'Infantil',
    childRulePrefix: 'Infantil',
    supNight: 'JANTAR',
    supHoliday: 'FERIADO',
    calendarLabels: {
      weekday: 'Dias úteis',
      weekend: 'Fim de semana',
      holiday: 'Feriados',
      weekend_holiday: 'Fim de sem. / Feriados',
    },
    emptyBuffetsHint:
      'Configure os planos e regras de preço em Definições → Buffet para os exibir aqui automaticamente.',
    emptyPosterHint: 'Ainda não foi carregado nenhum cartaz para este idioma.',
  },
  en: {
    now: 'Now',
    allDay: 'All day',
    adult: 'Adult',
    child: 'Child',
    childRulePrefix: 'Kids',
    supNight: 'DINNER',
    supHoliday: 'HOLIDAY',
    calendarLabels: {
      weekday: 'Weekdays',
      weekend: 'Weekends',
      holiday: 'Holidays',
      weekend_holiday: 'Weekends & Holidays',
    },
    emptyBuffetsHint:
      'Configure buffet plans and price rules under Settings → Buffet to display them here automatically.',
    emptyPosterHint: 'No poster uploaded yet for this language.',
  },
  zh: {
    now: '当前',
    allDay: '全天通用',
    adult: '成人',
    child: '儿童',
    childRulePrefix: '儿童标准',
    supNight: '晚餐',
    supHoliday: '节假日',
    calendarLabels: {
      weekday: '平日',
      weekend: '周末',
      holiday: '节假日',
      weekend_holiday: '周末及节假日',
    },
    emptyBuffetsHint: '请先在「设置 → 自助餐定价」中配置启用中的套餐与价格规则，此处将自动同步显示。',
    emptyPosterHint: '尚未上传海报图片，请在左侧上传。',
  },
};

const LANG_BUTTON_LABELS: Record<GuestWelcomeLang, string> = {
  pt: 'PT',
  en: 'EN',
  zh: '中文',
};

function formatEuroParts(amount: number): { whole: string; frac: string } {
  const fixed = amount.toFixed(2);
  const [whole, dec] = fixed.split('.');
  return { whole, frac: `,${dec}€` };
}

function SlotIconSvg({ icon }: { icon: GuestWelcomeSlotIcon }) {
  if (icon === 'sun') {
    return (
      <svg viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor" aria-hidden>
        <circle cx="12" cy="12" r="5" />
        <g stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
          <line x1="12" y1="2.5" x2="12" y2="4.8" />
          <line x1="12" y1="19.2" x2="12" y2="21.5" />
          <line x1="2.5" y1="12" x2="4.8" y2="12" />
          <line x1="19.2" y1="12" x2="21.5" y2="12" />
          <line x1="5.3" y1="5.3" x2="6.9" y2="6.9" />
          <line x1="17.1" y1="17.1" x2="18.7" y2="18.7" />
          <line x1="18.7" y1="5.3" x2="17.1" y2="6.9" />
          <line x1="6.9" y1="17.1" x2="5.3" y2="18.7" />
        </g>
      </svg>
    );
  }
  if (icon === 'moon') {
    return (
      <svg
        viewBox="0 0 24 24"
        className="h-6 w-6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <path
          d="M16.5 14.8A6.5 6.5 0 0 1 9.2 7.5a6.5 6.5 0 1 0 7.3 7.3Z"
          fill="currentColor"
          stroke="none"
        />
        <path d="M16 5v3M14.5 6.5h3" strokeWidth="1.6" />
        <path d="M19 9v2M18 10h2" strokeWidth="1.4" />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-6 w-6"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      aria-hidden
    >
      <polygon
        points="12,8.5 13.1,10.8 15.6,11.1 13.8,12.8 14.2,15.3 12,14.1 9.8,15.3 10.2,12.8 8.4,11.1 10.9,10.8"
        fill="currentColor"
        stroke="none"
      />
      <line x1="12" y1="2.5" x2="12" y2="5.5" />
      <line x1="12" y1="18.5" x2="12" y2="21.5" />
      <line x1="2.5" y1="12" x2="5.5" y2="12" />
      <line x1="18.5" y1="12" x2="21.5" y2="12" />
      <line x1="5.3" y1="5.3" x2="7.5" y2="7.5" />
      <line x1="16.5" y1="16.5" x2="18.7" y2="18.7" />
      <line x1="18.7" y1="5.3" x2="16.5" y2="7.5" />
      <line x1="7.5" y1="16.5" x2="5.3" y2="18.7" />
    </svg>
  );
}

function ChildIconSvg() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <circle cx="12" cy="12.5" r="7" />
      <path d="M9.5 5.8c.8-1.4 2.5-1.8 3.6-.8.6.5.6 1.3 0 1.8" />
      <circle cx="9.6" cy="12" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="14.4" cy="12" r="0.9" fill="currentColor" stroke="none" />
      <path d="M9.5 15.2c.8.9 1.6 1.3 2.5 1.3s1.7-.4 2.5-1.3" />
    </svg>
  );
}

/**
 * Sole visual renderer for the guest QR welcome screen (poster mode + live-buffet template mode).
 * Follows the app's unified dark/light brand theme tokens and AppearanceChromeGroup.
 */
export function CustomerWelcomeSurface({
  config,
  buffetCards,
  restaurantName,
  restaurantLogoUrl,
  tableName,
  lang,
  onChangeLang,
  onStartOrdering,
  isPreview = false,
}: Props) {
  const ui = UI_COPY[lang];
  const ctaText = pickGuestWelcomeText(config.cta, lang) || 'Começar a Pedir';
  const logoDisplayUrl = resolveMenuImageDisplayUrl(restaurantLogoUrl);

  const topBar = (
    <div
      className={
        config.mode === 'poster'
          ? 'absolute inset-x-0 top-0 z-10 flex items-center justify-between bg-gradient-to-b from-black/65 to-transparent px-3.5 py-3'
          : 'flex shrink-0 items-center justify-between px-3.5 pb-2 pt-3'
      }
    >
      <div className="inline-flex items-center gap-1.5 rounded-full border border-brand-border bg-brand-card/90 px-2.5 py-1 text-xs font-bold text-brand-gold backdrop-blur-sm">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden />
        <span>{tableName}</span>
      </div>

      {isPreview && onChangeLang ? (
        <div className="inline-flex items-center gap-1">
          {GUEST_WELCOME_LANGS.map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => onChangeLang(code)}
              className={`${mesaSelectionChipShellClass} px-2 py-1 text-[11px] ${mesaSelectionChipStrongClass(code === lang)}`}
            >
              {LANG_BUTTON_LABELS[code]}
            </button>
          ))}
        </div>
      ) : (
        <AppearanceChromeGroup />
      )}
    </div>
  );

  const footer = (
    <div className="shrink-0 border-t border-brand-border bg-brand-bg/95 px-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] pt-3 backdrop-blur-sm">
      <Button
        type="button"
        variant="gold"
        size="lg"
        className="w-full"
        onClick={onStartOrdering}
      >
        <span>{ctaText}</span>
        <span className="ml-1.5" aria-hidden>
          →
        </span>
      </Button>
    </div>
  );

  // MODE A: POSTER IMAGE
  if (config.mode === 'poster') {
    const posterUrl = resolveGuestWelcomePosterUrl(config, lang);
    return (
      <div className="relative flex h-full w-full flex-col overflow-hidden bg-brand-bg text-brand-text">
        {topBar}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {posterUrl ? (
            <Image
              src={posterUrl}
              alt={restaurantName}
              width={1080}
              height={1920}
              unoptimized={MENU_IMAGE_UNOPTIMIZED}
              className="block h-auto w-full object-contain"
              sizes="(max-width: 440px) 100vw, 440px"
            />
          ) : (
            <div className="flex min-h-[360px] flex-col items-center justify-center px-6 pt-16 text-center">
              <div className="text-4xl" aria-hidden>
                🖼️
              </div>
              <p className="mt-3 max-w-xs text-sm text-brand-text-muted">
                {isPreview ? ui.emptyPosterHint : restaurantName}
              </p>
            </div>
          )}
        </div>
        {footer}
      </div>
    );
  }

  // MODE B: CUSTOMIZABLE LIVE-BUFFET TEMPLATE (follows app dark/light brand theme)
  const defaults = defaultGuestWelcomeConfig();
  const resolveField = (
    field:
      | 'title'
      | 'subtitle'
      | 'intro'
      | 'child_rule'
      | 'child_free'
      | 'legend_title'
      | 'legend_body'
      | 'footnote',
  ) => {
    const val = pickGuestWelcomeText(config[field], lang);
    if (val) return val;
    return isPreview ? pickGuestWelcomeText(defaults[field], lang) : '';
  };

  const titleText = resolveField('title') || restaurantName;
  const subtitleText = resolveField('subtitle');
  const introText = resolveField('intro');
  const childRuleText = resolveField('child_rule');
  const childFreeText = resolveField('child_free');
  const legendTitleText = resolveField('legend_title');
  const legendBodyText = resolveField('legend_body');
  const footnoteText = resolveField('footnote');
  const effectiveBuffetCards =
    buffetCards.length > 0
      ? buffetCards
      : isPreview
        ? sampleGuestWelcomeBuffetCards(lang)
        : [];

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-brand-bg text-brand-text">
      {topBar}

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 pt-1">
        {/* Brand Hero */}
        <div className="pb-4 pt-1 text-center">
          {logoDisplayUrl ? (
            <div className="relative mx-auto mb-2.5 h-16 w-16 overflow-hidden rounded-2xl border border-brand-gold/40 bg-brand-card shadow-md">
              <Image
                src={logoDisplayUrl}
                alt={restaurantName}
                fill
                unoptimized={MENU_IMAGE_UNOPTIMIZED}
                className="object-cover"
                sizes="64px"
              />
            </div>
          ) : null}

          <h2 className="font-heading text-2xl font-extrabold uppercase tracking-[0.12em] text-brand-gold">
            {titleText}
          </h2>

          {subtitleText ? (
            <p className="mt-0.5 -rotate-2 font-serif text-xl font-bold italic text-[#d94432]">
              {subtitleText}
            </p>
          ) : null}

          {introText ? (
            <p className="mx-auto mt-2 max-w-xs text-xs leading-relaxed text-brand-text-muted">
              {introText}
            </p>
          ) : null}
        </div>

        {/* Live Buffet Pricing Cards */}
        {effectiveBuffetCards.length === 0 ? (
          <div className="mb-3.5 rounded-2xl border border-brand-border bg-brand-card p-4 text-center text-xs text-brand-text-muted">
            {ui.emptyBuffetsHint}
          </div>
        ) : (
          <div className="space-y-3.5">
            {effectiveBuffetCards.map((card) => {
              const gridColsClass =
                card.columns.length === 1
                  ? 'grid-cols-1'
                  : card.columns.length === 2
                    ? 'grid-cols-2'
                    : 'grid-cols-3';

              return (
                <section
                  key={card.id}
                  className="rounded-2xl border border-brand-border bg-brand-card p-3.5 shadow-sm"
                >
                  <div className="mb-3 border-b border-brand-border/80 pb-2">
                    <h3 className="font-heading text-[15px] font-bold tracking-wide text-brand-gold">
                      {resolveGuestWelcomeDisplayName(card.name, card.names, lang)}
                    </h3>
                  </div>

                  <div className={`grid ${gridColsClass} items-stretch gap-2`}>
                    {card.columns.map((col) => {
                      const adultParts =
                        col.adultPrice != null ? formatEuroParts(col.adultPrice) : null;
                      const childParts =
                        col.childPrice != null ? formatEuroParts(col.childPrice) : null;
                      const solidIcon = col.icon === 'sun';
                      const colLabel = col.isAllDay
                        ? ui.calendarLabels[col.calendar]
                        : resolveGuestWelcomeDisplayName(col.slotName, col.slotNames, lang);

                      return (
                        <div
                          key={col.key}
                          className="flex h-full min-w-0 flex-col items-center px-0.5 text-center"
                        >
                          <div className="mb-1 flex h-4 items-center justify-center">
                            {col.isNow ? (
                              <span className="whitespace-nowrap rounded-full bg-emerald-500 px-2 py-0.5 text-[9px] font-extrabold leading-none text-white shadow-sm">
                                {ui.now}
                              </span>
                            ) : null}
                          </div>

                          <div
                            className={`mb-2 flex h-12 w-12 shrink-0 items-center justify-center rounded-full border ${
                              solidIcon
                                ? 'border-transparent bg-brand-gold text-brand-ink shadow-md'
                                : 'border-brand-gold/60 bg-brand-gold/10 text-brand-gold'
                            }`}
                          >
                            <SlotIconSvg icon={col.icon} />
                          </div>

                          <div
                            className="mb-1.5 w-full truncate border-b border-brand-border pb-1 text-[11px] font-extrabold tracking-wide text-brand-text"
                            title={colLabel}
                          >
                            {colLabel}
                          </div>

                          <div className="mb-2 flex min-h-[30px] w-full flex-col items-center justify-center">
                            <div className="w-full truncate text-[10px] font-medium leading-tight text-brand-gold">
                              {col.isAllDay ? ui.allDay : ui.calendarLabels[col.calendar]}
                            </div>
                            {col.isAllDay ? null : (
                              <div className="mt-0.5 text-[9.5px] leading-tight tabular-nums text-brand-text-muted">
                                {col.startTime}–{col.endTime}
                              </div>
                            )}
                          </div>

                          {/* Unified Adult + Child pricing locked to the same horizontal baseline */}
                          <div className="mt-auto flex w-full flex-col gap-1.5 border-t border-dashed border-brand-border pt-2.5">
                            {adultParts ? (
                              <div className="flex flex-col items-center leading-tight">
                                <span className="text-[9.5px] font-semibold uppercase tracking-wider text-brand-text-muted">
                                  {ui.adult}
                                </span>
                                <span className="mt-0.5 text-[18px] font-extrabold tabular-nums text-brand-gold">
                                  {adultParts.whole}
                                  <small className="text-[11px] font-bold">
                                    {adultParts.frac}
                                  </small>
                                </span>
                              </div>
                            ) : null}

                            {childParts ? (
                              <div className="flex flex-col items-center leading-tight">
                                <span className="text-[9.5px] font-semibold uppercase tracking-wider text-brand-text-muted">
                                  {ui.child}
                                </span>
                                <span className="mt-0.5 text-[15px] font-extrabold tabular-nums text-brand-text">
                                  {childParts.whole}
                                  <small className="text-[10.5px] font-bold">
                                    {childParts.frac}
                                  </small>
                                </span>
                              </div>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Compact single-line child rule bar (no repeated prices) */}
                  {card.hasChildPricing && (childRuleText || childFreeText) ? (
                    <div className="mt-3 flex items-center gap-2.5 rounded-xl border border-brand-border/80 bg-brand-bg/60 px-2.5 py-2">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-brand-gold/60 text-brand-gold">
                        <ChildIconSvg />
                      </div>
                      <p className="text-[11px] leading-snug text-brand-text-muted">
                        <strong className="text-brand-text">{ui.childRulePrefix}</strong>
                        {childRuleText ? ` · ${childRuleText}` : ''}
                        {childFreeText ? (
                          <>
                            {' · '}
                            <span className="font-bold text-brand-gold">{childFreeText}</span>
                          </>
                        ) : null}
                      </p>
                    </div>
                  ) : null}
                </section>
              );
            })}
          </div>
        )}

        {/* Dashed Supplement Icon Legend Box */}
        {config.show_legend && (legendTitleText || legendBodyText) ? (
          <div className="mt-3.5 flex items-center gap-3 rounded-2xl border border-dashed border-brand-gold/45 bg-brand-card p-3">
            <div className="flex shrink-0 gap-1.5" aria-hidden>
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-gold text-[11px] font-extrabold text-brand-ink">
                +1€
              </div>
              <div className="flex h-9 w-9 flex-col items-center justify-center rounded-full border border-brand-gold/60 bg-brand-bg text-[9px] font-bold leading-none text-brand-gold">
                <span className="text-[6.5px]">{ui.supNight}</span>
                <span>🌙</span>
              </div>
              <div className="flex h-9 w-9 flex-col items-center justify-center rounded-full border border-brand-gold/60 bg-brand-bg text-[9px] font-bold leading-none text-brand-gold">
                <span className="text-[6.5px]">{ui.supHoliday}</span>
                <span>🎆</span>
              </div>
            </div>
            <div className="min-w-0 flex-1">
              {legendTitleText ? (
                <h4 className="text-[11px] font-extrabold uppercase tracking-wide text-brand-text">
                  {legendTitleText}
                </h4>
              ) : null}
              {legendBodyText ? (
                <p className="mt-0.5 text-[10.5px] leading-snug text-brand-text-muted">
                  {legendBodyText}
                </p>
              ) : null}
            </div>
          </div>
        ) : null}

        {footnoteText ? (
          <p className="mt-3 text-center text-[10.5px] leading-relaxed text-brand-text-muted">
            {footnoteText}
          </p>
        ) : null}
      </div>

      {footer}
    </div>
  );
}
