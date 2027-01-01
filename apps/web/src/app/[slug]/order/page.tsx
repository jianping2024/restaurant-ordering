import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { RestaurantMaintenancePage } from '@/components/customer/RestaurantMaintenancePage';
import { OnlineTakeawayGuestPage } from '@/components/online-takeaway/OnlineTakeawayGuestPage';
import { showsMemberEntry } from '@/lib/customers/customers-server';
import { loadCustomerMenuCatalogForDisplay } from '@/lib/customer-menu-catalog-display';
import { loadCustomerRestaurantGate } from '@/lib/customer-restaurant-gate';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getOnlineTakeawayMessages } from '@/lib/i18n/online-takeaway-messages';
import { getServerLanguage } from '@/lib/i18n.server';
import { filterMenuItemsForOrderingChannel } from '@/lib/instore-takeaway';
import { parseOnlineTakeawaySource } from '@/lib/online-takeaway/online-takeaway-rules';
import {
  loadOnlineTakeawayStore,
  resolveGuestOnlineTakeawayOpen,
} from '@/lib/online-takeaway/online-takeaway-server';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

interface Props {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ src?: string; track?: string; token?: string }>;
}

/** Guest online takeaway & delivery page (no login): link from Google Business Profile / IG / website. */
export default async function OnlineTakeawayPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const { src, track, token } = await searchParams;

  const admin = createAdminClient();

  const gate = await loadCustomerRestaurantGate(admin, slug);
  if (gate.kind === 'not_found') notFound();
  if (gate.kind === 'suspended') {
    return <RestaurantMaintenancePage restaurantName={gate.name} reason={gate.reason} />;
  }

  const restaurant = gate.restaurant;
  const [store, catalog, memberEntry] = await Promise.all([
    loadOnlineTakeawayStore(admin, restaurant.id),
    loadCustomerMenuCatalogForDisplay(restaurant.id),
    showsMemberEntry(admin, restaurant.id),
  ]);
  if (!store) notFound();

  const openGate = await resolveGuestOnlineTakeawayOpen(store);
  const takeawayItems = filterMenuItemsForOrderingChannel(catalog.menuItems, 'takeaway').filter(
    (item) => item.available,
  );

  return (
    <OnlineTakeawayGuestPage
      slug={restaurant.slug}
      memberEntry={memberEntry}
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
      openGate={openGate}
      hours={store.hours}
      settings={store.settings}
      categories={catalog.menuCategories}
      items={takeawayItems}
      recommendedItemIds={catalog.recommendedItemIds ?? []}
      listMotionEnabled={catalog.guestListMotionEnabled === true}
      source={parseOnlineTakeawaySource(src)}
      initialTrackId={track ?? null}
      initialTrackToken={token ?? null}
    />
  );
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  try {
    const gate = await loadCustomerRestaurantGate(createAdminClient(), slug);
    if (gate.kind !== 'found') return { title: '' };
    const t = getOnlineTakeawayMessages(getServerLanguage()).guest;
    return { title: fillTemplate(t.metaTitle, { store: gate.restaurant.name }) };
  } catch {
    return { title: '' };
  }
}
