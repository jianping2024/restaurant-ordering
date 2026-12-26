import { NextResponse } from 'next/server';
import { releaseBlockReason } from '@/lib/fleet-release-target';
import { requirePlatformAdmin } from '@/lib/platform-auth';
import { writePlatformAudit } from '@/lib/platform-audit';
import {
  bumpFleetUpgradeSignal,
  enqueueRingTasks,
  type FleetRolloutRing,
} from '@/lib/fleet-upgrades';

type CreateRolloutBody = {
  targetReleaseId?: string;
  pilotRestaurantIds?: string[];
  restRestaurantIds?: string[];
};

type PatchRolloutBody = {
  rolloutId?: string;
  action?: 'pause' | 'resume' | 'abort';
};

export async function POST(req: Request) {
  const { ctx, error, admin } = await requirePlatformAdmin();
  if (error || !ctx || !admin) return error!;

  let body: CreateRolloutBody;
  try {
    body = (await req.json()) as CreateRolloutBody;
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  const targetReleaseId = typeof body.targetReleaseId === 'string' ? body.targetReleaseId.trim() : '';
  const pilotIds = Array.isArray(body.pilotRestaurantIds)
    ? Array.from(new Set(body.pilotRestaurantIds.filter((x): x is string => typeof x === 'string' && x.length > 0)))
    : [];
  const restIds = Array.isArray(body.restRestaurantIds)
    ? Array.from(
        new Set(
          body.restRestaurantIds.filter(
            (x): x is string => typeof x === 'string' && x.length > 0 && !pilotIds.includes(x),
          ),
        ),
      )
    : [];

  if (!targetReleaseId || pilotIds.length === 0) {
    return NextResponse.json(
      { error: 'missing_fields', detail: '请至少选择 1 家 Ring 0 样板店与目标版本' },
      { status: 400 },
    );
  }

  const { data: release } = await admin
    .from('fleet_releases')
    .select('release_id, signed, withdrawn_at')
    .eq('release_id', targetReleaseId)
    .maybeSingle();
  const blocked = release
    ? releaseBlockReason({ signed: release.signed, withdrawnAt: release.withdrawn_at })
    : `未登记的版本：${targetReleaseId}`;
  if (blocked) {
    return NextResponse.json({ error: 'release_blocked', detail: blocked }, { status: 409 });
  }

  const rings: FleetRolloutRing[] = [{ ring: 0, label: 'Ring 0 · 样板店', restaurantIds: pilotIds }];
  if (restIds.length > 0) {
    rings.push({ ring: 1, label: 'Ring 1 · 其余门店', restaurantIds: restIds });
  }

  const { data: rollout, error: insErr } = await admin
    .from('fleet_rollouts')
    .insert({
      target_release_id: targetReleaseId,
      status: 'active',
      current_ring: 0,
      rings,
      created_by: ctx.userId,
    })
    .select('*')
    .single();

  if (insErr) {
    return NextResponse.json({ error: 'rollout_create_failed', detail: insErr.message }, { status: 500 });
  }

  const ring0Result = await enqueueRingTasks(admin, {
    rolloutId: rollout.id,
    ringIndex: 0,
    restaurantIds: pilotIds,
    targetReleaseId,
    actorUserId: ctx.userId,
  });

  await writePlatformAudit(admin, {
    actorUserId: ctx.userId,
    action: 'fleet_rollout.create',
    targetType: 'fleet_rollout',
    targetId: rollout.id,
    metadata: {
      targetReleaseId,
      pilotCount: pilotIds.length,
      restCount: restIds.length,
      ring0Enqueued: ring0Result.enqueued,
      ring0Skipped: ring0Result.skipped,
    },
  });

  await bumpFleetUpgradeSignal(admin);

  return NextResponse.json({ ok: true, rollout, ring0Result }, { status: 201 });
}

export async function PATCH(req: Request) {
  const { ctx, error, admin } = await requirePlatformAdmin();
  if (error || !ctx || !admin) return error!;

  let body: PatchRolloutBody;
  try {
    body = (await req.json()) as PatchRolloutBody;
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  const rolloutId = typeof body.rolloutId === 'string' ? body.rolloutId.trim() : '';
  const action = body.action;
  if (!rolloutId || (action !== 'pause' && action !== 'resume' && action !== 'abort')) {
    return NextResponse.json({ error: 'invalid_request' }, { status: 400 });
  }

  const { data: rollout } = await admin
    .from('fleet_rollouts')
    .select('id, status, current_ring, rings, target_release_id')
    .eq('id', rolloutId)
    .maybeSingle();
  if (!rollout) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }

  const nextStatus = action === 'pause' ? 'paused' : action === 'resume' ? 'active' : 'aborted';
  const patch: Record<string, unknown> = {
    status: nextStatus,
    updated_at: new Date().toISOString(),
  };
  if (action === 'resume') patch.pause_reason = null;
  if (action === 'pause') patch.pause_reason = '管理员手动暂停';

  await admin.from('fleet_rollouts').update(patch).eq('id', rolloutId);

  if (action === 'resume') {
    const rings = Array.isArray(rollout.rings) ? (rollout.rings as FleetRolloutRing[]) : [];
    const currentDef = rings.find((r) => r.ring === rollout.current_ring);
    if (currentDef) {
      await enqueueRingTasks(admin, {
        rolloutId,
        ringIndex: currentDef.ring,
        restaurantIds: currentDef.restaurantIds,
        targetReleaseId: rollout.target_release_id,
        actorUserId: ctx.userId,
      });
    }
  }

  await writePlatformAudit(admin, {
    actorUserId: ctx.userId,
    action: `fleet_rollout.${action}`,
    targetType: 'fleet_rollout',
    targetId: rolloutId,
  });

  await bumpFleetUpgradeSignal(admin);

  return NextResponse.json({ ok: true, status: nextStatus });
}
