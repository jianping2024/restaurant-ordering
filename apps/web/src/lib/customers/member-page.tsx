import 'server-only';

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactElement } from 'react';
import { RestaurantMaintenancePage } from '@/components/customer/RestaurantMaintenancePage';
import type { CustomerStorefrontRestaurantFields } from '@/lib/customer-storefront-model';
import { loadCustomerRestaurantGate } from '@/lib/customer-restaurant-gate';
import { isCustomerProgramEnabled } from '@/lib/customers/customers-server';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getMemberMessages } from '@/lib/i18n/member-messages';
import { getServerLanguage } from '@/lib/i18n.server';
import { createAdminClient } from '@/lib/supabase/admin';

/** Both guest membership pages: maintenance notice when suspended, 404 while the Ops switch is off. */
export async function renderMemberPage(
  slug: string,
  render: (store: { slug: string; restaurant: CustomerStorefrontRestaurantFields }) => ReactElement,
): Promise<ReactElement> {
  const admin = createAdminClient();
  const gate = await loadCustomerRestaurantGate(admin, slug);
  if (gate.kind === 'not_found') notFound();
  if (gate.kind === 'suspended') {
    return <RestaurantMaintenancePage restaurantName={gate.name} reason={gate.reason} />;
  }
  const { restaurant } = gate;
  if (!(await isCustomerProgramEnabled(admin, restaurant.id))) notFound();
  return render({
    slug: restaurant.slug,
    restaurant: {
      name: restaurant.name,
      logo_url: restaurant.logo_url,
      cover_url: restaurant.cover_url,
      address: restaurant.address,
      phone: restaurant.phone,
      geo_latitude: restaurant.geo_latitude,
      geo_longitude: restaurant.geo_longitude,
      timezone: restaurant.timezone,
      business_hours: restaurant.business_hours,
      storefront_intro: restaurant.storefront_intro,
    },
  });
}

export async function memberPageMetadata(slug: string): Promise<Metadata> {
  const robots = { index: false };
  try {
    const gate = await loadCustomerRestaurantGate(createAdminClient(), slug);
    if (gate.kind !== 'found') return { title: '', robots };
    const t = getMemberMessages(getServerLanguage());
    return { title: fillTemplate(t.metaTitle, { store: gate.restaurant.name }), robots };
  } catch {
    return { title: '', robots };
  }
}
