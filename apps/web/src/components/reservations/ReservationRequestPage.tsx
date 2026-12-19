'use client';

import dynamic from 'next/dynamic';
import { CustomerStorefrontBand } from '@/components/menu/CustomerStorefrontBand';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { AppearanceChromeGroup } from '@/components/ui/AppearanceChromeGroup';
import {
  RESERVATION_SECTION_CLASS,
  ReservationPausedView,
} from '@/components/reservations/ReservationPausedView';
import {
  buildCustomerStorefrontBandModel,
  type CustomerStorefrontRestaurantFields,
} from '@/lib/customer-storefront-model';
import { getReservationMessages } from '@/lib/i18n/reservation-messages';
import type { RestaurantBusinessHours } from '@/lib/restaurant-business-hours';
import type { ReservationSettings } from '@/lib/reservations/reservation-rules';

/** Client-only: dates and times come from the guest's clock in the store zone (no SSR time). */
const ReservationForm = dynamic(
  () => import('@/components/reservations/ReservationForm').then((m) => m.ReservationForm),
  { ssr: false, loading: () => <div className={`${RESERVATION_SECTION_CLASS} h-40 animate-pulse`} /> },
);

type Props = {
  slug: string;
  restaurant: CustomerStorefrontRestaurantFields;
  /** Not paused + Pro `online_reservation` + some bookable day (server-resolved). */
  open: boolean;
  hours: RestaurantBusinessHours;
  settings: ReservationSettings;
  source: string | null;
};

/**
 * Guest `/{slug}/reserve`: the store's storefront band (phone, hours, map), then the booking
 * form — or the «暂停在线订座，请致电餐厅» card when not bookable.
 */
export function ReservationRequestPage({ slug, restaurant, open, hours, settings, source }: Props) {
  const { lang } = useLanguage();
  const t = getReservationMessages(lang).guest;
  const model = buildCustomerStorefrontBandModel(restaurant);

  return (
    <main className="mx-auto min-h-dvh w-full max-w-[30rem] bg-brand-bg pb-4">
      <div className="relative">
        <CustomerStorefrontBand model={model} lang={lang} />
        <div className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[2]">
          <AppearanceChromeGroup />
        </div>
      </div>
      {open ? (
        <ReservationForm
          slug={slug}
          timeZone={restaurant.timezone}
          hours={hours}
          settings={settings}
          source={source}
        />
      ) : (
        <ReservationPausedView t={t} />
      )}
    </main>
  );
}
