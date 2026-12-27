import { NextResponse } from 'next/server';
import { releaseBlockReason } from '@/lib/fleet-release-target';
import { requirePlatformAdmin } from '@/lib/platform-auth';
import { writePlatformAudit } from '@/lib/platform-audit';
import {
  advanceRollout,
  bumpFleetUpgradeSignal,
  loadReleases,
  loadStoresBehindRelease,
  type FleetRolloutRing,
  type FleetRolloutStatus,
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

const ROLLOUT_ACTIONS: Record<
  'pause' | 'resume' | 'abort',
  { from: FleetRolloutStatus[]; to: FleetRolloutStatus; pauseReason: string | null }
> = {
  pause: { from: ['active'], to: 'paused', pauseReason: '管理员手动暂停' },
  resume: { from: ['paused'], to: 'active', pauseReason: null },
  abort: { from: ['active', 'paused'], to: 'aborted', pauseReason: null },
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

  const release = (await loadReleases(admin, [targetReleaseId])).get(targetReleaseId);
  const blocked = release ? releaseBlockReason(release) : `未登记的版本：${targetReleaseId}`;
  if (blocked) {
    return NextResponse.json({ error: 'release_blocked', detail: blocked }, { status: 409 });
  }
  const behind = await loadStoresBehindRelease(admin, [...pilotIds, ...restIds], targetReleaseId);
  if (behind.length === 0) {
    return NextResponse.json(
      { error: 'nothing_to_upgrade', detail: '没有需要升级的门店：都已是该版本或更新的版本，或已暂停升级' },
      { status: 409 },
    );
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

  const enqueued = await advanceRollout(admin, rollout.id);

  await writePlatformAudit(admin, {
    actorUserId: ctx.userId,
    action: 'fleet_rollout.create',
    targetType: 'fleet_rollout',
    targetId: rollout.id,
    metadata: {
      targetReleaseId,
      pilotCount: pilotIds.length,
      restCount: restIds.length,
      enqueued,
    },
  });

  await bumpFleetUpgradeSignal(admin);

  return NextResponse.json({ ok: true, rollout }, { status: 201 });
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

  const { from, to, pauseReason } = ROLLOUT_ACTIONS[action];
  const { data: rollout, error: updErr } = await admin
    .from('fleet_rollouts')
    .update({ status: to, pause_reason: pauseReason, updated_at: new Date().toISOString() })
    .eq('id', rolloutId)
    .in('status', from)
    .select('id')
    .maybeSingle();
  if (updErr) {
    return NextResponse.json({ error: 'update_failed', detail: updErr.message }, { status: 500 });
  }
  if (!rollout) {
    return NextResponse.json(
      { error: 'rollout_state_changed', detail: '这次发布的状态已变化，请刷新后重试' },
      { status: 409 },
    );
  }

  if (action === 'resume') await advanceRollout(admin, rolloutId);

  await writePlatformAudit(admin, {
    actorUserId: ctx.userId,
    action: `fleet_rollout.${action}`,
    targetType: 'fleet_rollout',
    targetId: rolloutId,
  });

  await bumpFleetUpgradeSignal(admin);

  return NextResponse.json({ ok: true, status: to });
}
