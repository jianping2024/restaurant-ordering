import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/platform-auth';
import { writePlatformAudit } from '@/lib/platform-audit';
import { bumpFleetUpgradeSignal } from '@/lib/fleet-upgrades';

/** Let a store be upgraded again after a rollback put its upgrades on hold. */
export async function PATCH(req: Request) {
  const { ctx, error, admin } = await requirePlatformAdmin();
  if (error || !ctx || !admin) return error!;

  const body = (await req.json().catch(() => null)) as { restaurantId?: unknown; action?: unknown } | null;
  const restaurantId = typeof body?.restaurantId === 'string' ? body.restaurantId.trim() : '';
  if (!restaurantId || body?.action !== 'release_hold') {
    return NextResponse.json({ error: 'invalid_request' }, { status: 400 });
  }

  const { data: released, error: updErr } = await admin
    .from('restaurant_installations')
    .update({ upgrades_held_at: null })
    .eq('restaurant_id', restaurantId)
    .eq('status', 'claimed')
    .not('upgrades_held_at', 'is', null)
    .select('id, current_release_id')
    .maybeSingle();
  if (updErr) {
    return NextResponse.json({ error: 'update_failed', detail: updErr.message }, { status: 500 });
  }
  if (!released) {
    return NextResponse.json({ error: 'not_held', detail: '门店没有暂停升级' }, { status: 409 });
  }

  await writePlatformAudit(admin, {
    actorUserId: ctx.userId,
    action: 'fleet_upgrade.release_hold',
    targetType: 'restaurant_installation',
    targetId: released.id,
    restaurantId,
    metadata: { currentReleaseId: released.current_release_id },
  });
  await bumpFleetUpgradeSignal(admin);
  return NextResponse.json({ ok: true });
}
