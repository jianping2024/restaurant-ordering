import type { ReservationMessages } from '@/lib/i18n/reservation-messages';

/** One card of the guest reservation page (form sections, done, paused). */
export const RESERVATION_SECTION_CLASS =
  'mx-3 mt-3.5 rounded-2xl border border-brand-border/80 bg-brand-card p-4 shadow-sm';

/**
 * Not bookable now (paused, not enabled, nothing bookable in the window): the store card above
 * carries the phone and weekly hours.
 */
export function ReservationPausedView({ t }: { t: ReservationMessages['guest'] }) {
  return (
    <section className={`${RESERVATION_SECTION_CLASS} py-7 text-center`} data-testid="reservation-paused">
      <div
        aria-hidden
        className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-brand-text-muted/60 text-2xl text-white"
      >
        ⏸
      </div>
      <h2 className="mt-3 text-lg font-semibold text-brand-text">{t.pausedTitle}</h2>
      <p className="mt-1 text-sm leading-relaxed text-brand-text-muted">{t.pausedBody}</p>
    </section>
  );
}
