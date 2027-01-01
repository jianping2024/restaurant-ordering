import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { KitchenScreensHome } from '@/components/kitchen/KitchenScreensHome';
import { requireStaffSlugPagePermission } from '@/lib/staff-page-gate';
import { toCapabilitiesPayload } from '@/lib/permissions/can';
import { loadStoreSwitchData } from '@/lib/store-switch-server';
import { loadCustomersNavVisible } from '@/lib/customers/customers-server';
import { createAdminClient } from '@/lib/supabase/admin';
import { listKitchenScreens } from '@/lib/kitchen-screens-server';
import type { KitchenScreen } from '@/types';

interface Props {
  params: Promise<{ slug: string }>;
}

export default async function KitchenPage({ params }: Props) {
  const { slug } = await params;
  const supabase = await createClient();

  const access = await requireStaffSlugPagePermission(slug, 'floor.kitchen_board.view');

  const { data: restaurant } = await supabase
    .from('restaurants_public')
    .select('id, name, slug')
    .eq('slug', slug)
    .single();

  if (!restaurant) notFound();

  let feature_flags: Record<string, unknown> | null = null;
  let screens: KitchenScreen[] = [];
  let customersVisible = false;
  try {
    const admin = createAdminClient();
    const [{ data: flagsRow }, listed, navVisible] = await Promise.all([
      admin
        .from('restaurants')
        .select('feature_flags')
        .eq('id', access.restaurant_id)
        .maybeSingle(),
      listKitchenScreens(admin, access.restaurant_id),
      loadCustomersNavVisible(admin, access.restaurant_id, access.capabilities),
    ]);
    feature_flags = (flagsRow?.feature_flags as Record<string, unknown> | null) ?? null;
    customersVisible = navVisible;
    if (Array.isArray(listed)) {
      screens = listed;
    }
  } catch {
    feature_flags = null;
    screens = [];
  }

  const capabilities = toCapabilitiesPayload(access.capabilities);
  const storeSwitch = await loadStoreSwitchData({
    kind: access.as_owner ? 'owner' : 'staff',
    userId: access.user_id,
  });

  return (
    <KitchenScreensHome
      restaurant={{ ...restaurant, feature_flags }}
      capabilities={capabilities}
      asOwner={access.as_owner}
      screens={screens}
      showSwitchStore={storeSwitch != null}
      customersVisible={customersVisible}
    />
  );
}
