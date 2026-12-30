import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { ReservationSettingsManager } from '@/components/dashboard/reservations/ReservationSettingsManager';
import { requireDashboardStore } from '@/lib/dashboard-access-cached';
import { dashboardStoreHref } from '@/lib/dashboard-store-routes';
import { redirectForLoaderError } from '@/lib/premium/page-gate';
import {
  buildReservationPublicLink,
  loadReservationStore,
} from '@/lib/reservations/reservations-server';
import { loadReservationStaffContext } from '@/lib/reservations/staff-context';
import { getPublicWebOrigin } from '@/lib/site-origin';
import { calendarDateInTimezone } from '@/lib/zoned-time';

export default async function ReservationSettingsPage({ params }: { params: { slug: string } }) {
  const store = await requireDashboardStore(params.slug);
  const ctx = await loadReservationStaffContext(store.restaurant.id, 'settings.reservations.manage', {
    requireWritable: true,
  });
  if ('error' in ctx) {
    redirectForLoaderError(ctx, store.restaurant.slug);
  }
  const reservationStore = await loadReservationStore(ctx.admin, ctx.restaurantId);
  if (!reservationStore) redirect(dashboardStoreHref(ctx.restaurantSlug));

  // Same origin rule as table QR codes: the host this dashboard was opened on.
  const link = buildReservationPublicLink(getPublicWebOrigin(headers()), ctx.restaurantSlug);

  return (
    <ReservationSettingsManager
      link={link}
      today={calendarDateInTimezone(new Date(), reservationStore.timeZone)}
      hours={reservationStore.hours}
      initialSettings={reservationStore.settings}
      isBuffetStore={reservationStore.isBuffetStore}
    />
  );
}
