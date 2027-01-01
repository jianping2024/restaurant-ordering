import { GUEST_PAGE_SECTION_CLASS } from '@/components/customer/GuestStorePage';
import type { ReservationMessages } from '@/lib/i18n/reservation-messages';

/**
 * Not bookable now (paused, not enabled, nothing bookable in the window): the store card above
 * carries the phone and weekly hours.
 */
export function ReservationPausedView({ t }: { t: ReservationMessages['guest'] }) {
  return (
    <section className={`${GUEST_PAGE_SECTION_CLASS} py-7 text-center`} data-testid="reservation-paused">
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
