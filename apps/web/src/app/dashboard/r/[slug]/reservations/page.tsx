import { ReservationsInbox } from '@/components/dashboard/reservations/ReservationsInbox';
import { requireDashboardStore } from '@/lib/dashboard-access-cached';
import { can } from '@/lib/permissions/can';
import { redirectForLoaderError } from '@/lib/premium/page-gate';
import { loadReservationStaffContext } from '@/lib/reservations/staff-context';

export default async function ReservationsPage({ params }: { params: { slug: string } }) {
  const store = await requireDashboardStore(params.slug);
  const ctx = await loadReservationStaffContext(store.restaurant.id, 'dashboard.reservations.view');
  if ('error' in ctx) {
    redirectForLoaderError(ctx, store.restaurant.slug);
  }
  const capabilities = store.loaded.capabilities;

  return (
    <ReservationsInbox
      restaurantName={store.restaurant.name}
      canManage={can(capabilities, 'dashboard.reservations.manage')}
      canToggleOnline={can(capabilities, 'dashboard.reservations.online.manage')}
    />
  );
}
