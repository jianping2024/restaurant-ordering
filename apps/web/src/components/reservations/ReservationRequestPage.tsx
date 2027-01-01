'use client';

import dynamic from 'next/dynamic';
import { GUEST_PAGE_SECTION_CLASS, GuestStorePage } from '@/components/customer/GuestStorePage';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { ReservationPausedView } from '@/components/reservations/ReservationPausedView';
import type { CustomerStorefrontRestaurantFields } from '@/lib/customer-storefront-model';
import { getReservationMessages } from '@/lib/i18n/reservation-messages';
import type { RestaurantBusinessHours } from '@/lib/restaurant-business-hours';
import type { ReservationSettings } from '@/lib/reservations/reservation-rules';

/** Client-only: dates and times come from the guest's clock in the store zone (no SSR time). */
const ReservationForm = dynamic(
  () => import('@/components/reservations/ReservationForm').then((m) => m.ReservationForm),
  { ssr: false, loading: () => <div className={`${GUEST_PAGE_SECTION_CLASS} h-40 animate-pulse`} /> },
);

type Props = {
  slug: string;
  restaurant: CustomerStorefrontRestaurantFields;
  /** Not paused + Pro `online_reservation` + some bookable day (server-resolved). */
  open: boolean;
  /** Store has the membership program. */
  memberEntry: boolean;
  hours: RestaurantBusinessHours;
  settings: ReservationSettings;
  source: string | null;
};

/**
 * Guest `/{slug}/reserve`: the store's storefront band (phone, hours, map), then the booking
 * form — or the «暂停在线订座，请致电餐厅» card when not bookable.
 */
export function ReservationRequestPage({ slug, restaurant, open, memberEntry, hours, settings, source }: Props) {
  const { lang } = useLanguage();
  const t = getReservationMessages(lang).guest;

  return (
    <GuestStorePage restaurant={restaurant}>
      {open ? (
        <ReservationForm
          slug={slug}
          memberEntry={memberEntry}
          timeZone={restaurant.timezone}
          hours={hours}
          settings={settings}
          source={source}
        />
      ) : (
        <ReservationPausedView t={t} />
      )}
    </GuestStorePage>
  );
}
