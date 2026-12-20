import { NextRequest, NextResponse } from 'next/server';
import { loadCustomerRestaurantGate } from '@/lib/customer-restaurant-gate';
import {
  loadOnlineTakeawayStore,
  resolveGuestOnlineTakeawayOpen,
} from '@/lib/online-takeaway/online-takeaway-server';
import { quoteBestDelivery } from '@/lib/online-takeaway/providers/delivery-adapter';
import { createAdminClient } from '@/lib/supabase/admin';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return NextResponse.json({ error: 'server_misconfigured' }, { status: 503 });
  }

  const gate = await loadCustomerRestaurantGate(admin, slug);
  if (gate.kind !== 'found') {
    return NextResponse.json({ error: 'store_unavailable' }, { status: 404 });
  }

  const store = await loadOnlineTakeawayStore(admin, gate.restaurant.id);
  if (!store) return NextResponse.json({ error: 'store_unavailable' }, { status: 404 });

  const openGate = await resolveGuestOnlineTakeawayOpen(store);
  if (!openGate.open || !store.settings.deliveryEnabled) {
    return NextResponse.json({ error: 'delivery_unavailable' }, { status: 409 });
  }

  let body: {
    address?: { formatted?: string; postalCode?: string; city?: string; instructions?: string };
    subtotalEur?: number;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  const formatted = body.address?.formatted?.trim() ?? '';
  if (formatted.length < 4) {
    return NextResponse.json({ error: 'delivery_address_required' }, { status: 422 });
  }

  const quote = await quoteBestDelivery(
    {
      restaurantId: store.restaurantId,
      pickupAddress: store.address ?? store.name,
      pickupLat: store.geoLatitude,
      pickupLng: store.geoLongitude,
      dropoffAddress: {
        formatted,
        postalCode: body.address?.postalCode?.trim() || null,
        city: body.address?.city?.trim() || null,
        instructions: body.address?.instructions?.trim() || null,
      },
      orderSubtotalEur: Number(body.subtotalEur ?? 0),
    },
    store.settings.deliveryProviderPreference,
  );

  return NextResponse.json({ quote });
}
