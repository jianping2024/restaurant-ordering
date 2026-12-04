import { NextResponse } from 'next/server';
import {
  applyKitchenPrint,
  formatKitchenServerTimingHeader,
  parseKitchenLineSelections,
} from '@/lib/kitchen-prep-serve';
import { staffAuthFromRequest } from '@/lib/staff-api-auth';
import { createAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';

export async function POST(req: Request, { params }: { params: { slug: string } }) {
  const tStart = performance.now();
  const slug = params.slug;
  if (!slug) {
    return NextResponse.json({ error: 'missing_slug' }, { status: 400 });
  }

  const tAuthStart = performance.now();
  const ctx = await staffAuthFromRequest(req, slug, 'orders.kitchen_update');
  const authMs = performance.now() - tAuthStart;
  if (!ctx) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }

  const printStationId = (body as { print_station_id?: unknown }).print_station_id;
  if (typeof printStationId !== 'string' || !printStationId.trim()) {
    return NextResponse.json({ error: 'invalid_print_station_id' }, { status: 400 });
  }

  const selections = parseKitchenLineSelections(body);
  if (!selections) {
    return NextResponse.json({ error: 'invalid_selections' }, { status: 400 });
  }

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return NextResponse.json({ error: 'server_misconfigured' }, { status: 503 });
  }

  const result = await applyKitchenPrint({
    admin,
    restaurantId: ctx.restaurant_id,
    printStationId,
    selections,
    actor: {
      userId: ctx.user_id,
      role: ctx.role,
      fallbackEmail: ctx.user_email,
    },
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, ...(result.message ? { message: result.message } : {}) },
      { status: result.status },
    );
  }

  const serverTiming = formatKitchenServerTimingHeader({
    authMs,
    queryMs: result.timings.queryMs,
    enqueueMs: result.timings.enqueueMs,
    totalMs: performance.now() - tStart,
  });

  return NextResponse.json(
    {
      ok: true,
      printed_tables: result.printed_tables,
      ...(result.errors ? { errors: result.errors } : {}),
    },
    { headers: { 'Server-Timing': serverTiming } },
  );
}
