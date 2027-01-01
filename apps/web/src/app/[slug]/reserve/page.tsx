import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { RestaurantMaintenancePage } from '@/components/customer/RestaurantMaintenancePage';
import { ReservationRequestPage } from '@/components/reservations/ReservationRequestPage';
import { loadCustomerRestaurantGate } from '@/lib/customer-restaurant-gate';
import { showsMemberEntry } from '@/lib/customers/customers-server';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getReservationMessages } from '@/lib/i18n/reservation-messages';
import { getServerLanguage } from '@/lib/i18n.server';
import { parseReservationSource } from '@/lib/reservations/reservation-rules';
import {
  loadReservationStore,
  resolveGuestReservationOpen,
} from '@/lib/reservations/reservations-server';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

interface Props {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ src?: string }>;
}

/** Guest reservation request page (no login): link from Google Business Profile / IG / website. */
export default async function ReservePage({ params, searchParams }: Props) {
  const { slug } = await params;
  const { src } = await searchParams;

  const admin = createAdminClient();
  const gate = await loadCustomerRestaurantGate(admin, slug);
  if (gate.kind === 'not_found') notFound();
  if (gate.kind === 'suspended') {
    return <RestaurantMaintenancePage restaurantName={gate.name} reason={gate.reason} />;
  }
  const restaurant = gate.restaurant;
  const store = await loadReservationStore(admin, restaurant.id);
  if (!store) notFound();
  const [open, memberEntry] = await Promise.all([
    resolveGuestReservationOpen(store),
    showsMemberEntry(admin, restaurant.id),
  ]);

  return (
    <ReservationRequestPage
      slug={restaurant.slug}
      restaurant={{
        name: restaurant.name,
        logo_url: restaurant.logo_url,
        cover_url: restaurant.cover_url,
        address: restaurant.address,
        phone: restaurant.phone,
        geo_latitude: restaurant.geo_latitude,
        geo_longitude: restaurant.geo_longitude,
        timezone: store.timeZone,
        business_hours: restaurant.business_hours,
        storefront_intro: restaurant.storefront_intro,
      }}
      open={open}
      memberEntry={memberEntry}
      hours={store.hours}
      settings={store.settings}
      source={parseReservationSource(src)}
    />
  );
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  try {
    const gate = await loadCustomerRestaurantGate(createAdminClient(), slug);
    if (gate.kind !== 'found') return { title: '' };
    const t = getReservationMessages(getServerLanguage()).guest;
    return { title: fillTemplate(t.metaTitle, { store: gate.restaurant.name }) };
  } catch {
    return { title: '' };
  }
}
