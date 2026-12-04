import { NextResponse } from 'next/server';
import { backfillMenuListImages } from '@/lib/menu-list-image-backfill';
import { createAdminClient } from '@/lib/supabase/admin';
import { verifyCronSecret } from '@/lib/verify-cron-secret';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Work budget per call; callers re-run while `remaining` is true. */
const RUN_BUDGET_MS = 45_000;

/**
 * Dish list-thumb catch-up (`menu_items.list_image_url`). Idempotent; a no-op once every
 * photo row has its list thumb.
 * - On-prem: `deploy/on-prem/scripts/daily-cutover.sh` (nightly, after the close step).
 * - Cloud: Vercel Cron (`vercel.json`).
 * Optional `?restaurant_id=` limits the run to one store. Auth: CRON_SECRET.
 */
export async function GET(req: Request) {
  if (!process.env.CRON_SECRET) {
    return NextResponse.json({ ok: false, error: 'cron_secret_not_configured' }, { status: 500 });
  }
  if (!verifyCronSecret(req)) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }
  const restaurantId = new URL(req.url).searchParams.get('restaurant_id')?.trim() || undefined;
  try {
    const result = await backfillMenuListImages(createAdminClient(), {
      deadlineAt: Date.now() + RUN_BUDGET_MS,
      restaurantId,
    });
    console.info('[mesa menu-list-images] cron:', result);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error('[mesa menu-list-images] cron failed:', error);
    return NextResponse.json(
      { ok: false, error: 'backfill_failed', message: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }
}
