import { NextRequest, NextResponse } from 'next/server';
import { loadCustomerRestaurantGate } from '@/lib/customer-restaurant-gate';
import { getGuestOnlineTakeawayOrderByToken } from '@/lib/online-takeaway/online-takeaway-server';
import { createAdminClient } from '@/lib/supabase/admin';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string; id: string }> },
) {
  const { slug, id } = await context.params;
  const token = req.nextUrl.searchParams.get('token')?.trim() ?? '';
  if (!token) {
    return NextResponse.json({ error: 'missing_token' }, { status: 400 });
  }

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

  const order = await getGuestOnlineTakeawayOrderByToken(admin, gate.restaurant.id, id, token);
  if (!order) {
    return NextResponse.json({ error: 'order_not_found' }, { status: 404 });
  }

  return NextResponse.json({ order });
}
