import { NextResponse } from 'next/server';
import { releaseBlockReason, upgradeBlockReason } from '@/lib/fleet-release-target';
import { requirePlatformAdmin } from '@/lib/platform-auth';
import { writePlatformAudit } from '@/lib/platform-audit';
import {
  ACTIVE_TASK_STATUSES,
  bumpFleetUpgradeSignal,
  loadReleases,
  reconcileRolloutsAfterTask,
  UNSTARTED_TASK_STATUSES,
} from '@/lib/fleet-upgrades';

type ActionBody = {
  restaurantId?: string;
  kind?: 'upgrade' | 'rollback';
  targetReleaseId?: string;
  requestId?: string;
  expectedDesiredReleaseId?: string | null;
  forceApply?: boolean;
};

/**
 * Create an upgrade or rollback task with L1 (single active task per store)
 * and L2 (CAS expectedDesiredReleaseId + idempotent requestId).
 */
export async function POST(req: Request) {
  const { ctx, error, admin } = await requirePlatformAdmin();
  if (error || !ctx || !admin) return error!;

  let body: ActionBody;
  try {
    body = (await req.json()) as ActionBody;
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  const restaurantId = typeof body.restaurantId === 'string' ? body.restaurantId.trim() : '';
  const kind = body.kind === 'rollback' ? 'rollback' : body.kind === 'upgrade' ? 'upgrade' : null;
  const targetReleaseId = typeof body.targetReleaseId === 'string' ? body.targetReleaseId.trim() : '';
  const requestId = typeof body.requestId === 'string' ? body.requestId.trim() : '';

  if (!restaurantId || !kind || !targetReleaseId || !requestId) {
    return NextResponse.json(
      { error: 'missing_fields', detail: 'restaurantId, kind, targetReleaseId, requestId are required' },
      { status: 400 },
    );
  }

  // L2: idempotent request_id — return existing task if retried.
  const { data: existingByReq } = await admin
    .from('store_upgrade_tasks')
    .select('*')
    .eq('request_id', requestId)
    .maybeSingle();
  if (existingByReq) {
    return NextResponse.json({ ok: true, idempotent: true, task: existingByReq });
  }

  const [{ data: inst }, { data: activeTask }] = await Promise.all([
    admin
      .from('restaurant_installations')
      .select('id, status, current_release_id, desired_release_id')
      .eq('restaurant_id', restaurantId)
      .eq('status', 'claimed')
      .maybeSingle(),
    admin
      .from('store_upgrade_tasks')
      .select('id, status, target_release_id')
      .eq('restaurant_id', restaurantId)
      .in('status', [...ACTIVE_TASK_STATUSES])
      .maybeSingle(),
  ]);

  if (!inst) {
    return NextResponse.json(
      { error: 'installation_not_claimed', detail: '该门店尚未完成店机认领' },
      { status: 409 },
    );
  }
  const releases = await loadReleases(admin, [targetReleaseId, inst.current_release_id]);
  const release = releases.get(targetReleaseId);
  if (!release) {
    return NextResponse.json(
      { error: 'release_not_found', detail: `未登记的版本：${targetReleaseId}` },
      { status: 404 },
    );
  }
  const blocked =
    kind === 'upgrade'
      ? upgradeBlockReason(releases.get(inst.current_release_id ?? ''), release)
      : releaseBlockReason(release);
  if (blocked) {
    return NextResponse.json({ error: 'release_blocked', detail: blocked }, { status: 409 });
  }

  // L1: fast conflict message before DB unique index guard.
  if (activeTask) {
    return NextResponse.json(
      {
        error: 'task_already_active',
        detail: `该门店已有进行中的任务（${activeTask.status} → ${activeTask.target_release_id}）`,
        activeTaskId: activeTask.id,
      },
      { status: 409 },
    );
  }

  // L2: optimistic concurrency check (CAS) when caller passes expectedDesiredReleaseId.
  if (body.expectedDesiredReleaseId !== undefined) {
    const currentDesired = inst.desired_release_id ?? null;
    const expected = body.expectedDesiredReleaseId ?? null;
    if (currentDesired !== expected) {
      return NextResponse.json(
        {
          error: 'desired_release_conflict',
          detail: '目标版本已被其他操作修改，请刷新页面后重试',
          currentDesiredReleaseId: currentDesired,
        },
        { status: 409 },
      );
    }
  }

  // Rollback compatibility gate.
  if (kind === 'rollback') {
    const currentId = inst.current_release_id as string | null;
    if (!currentId) {
      return NextResponse.json(
        { error: 'rollback_unavailable', detail: '店机尚未上报当前版本，无法校验兼容窗口' },
        { status: 409 },
      );
    }
    const { data: currentRelease } = await admin
      .from('fleet_releases')
      .select('rollback_compatible_to')
      .eq('release_id', currentId)
      .maybeSingle();
    if (!currentRelease?.rollback_compatible_to || currentRelease.rollback_compatible_to !== targetReleaseId) {
      return NextResponse.json(
        {
          error: 'rollback_incompatible',
          detail: '目标版本超出数据库兼容窗口，建议使用修复版本向前修（fix-forward）',
        },
        { status: 409 },
      );
    }
  }

  const { data: task, error: insertError } = await admin
    .from('store_upgrade_tasks')
    .insert({
      restaurant_id: restaurantId,
      installation_id: inst.id,
      kind,
      target_release_id: targetReleaseId,
      from_release_id: inst.current_release_id ?? null,
      status: 'queued',
      phase: 'queued',
      progress_pct: 0,
      force_apply: Boolean(body.forceApply),
      seq: 0,
      request_id: requestId,
      created_by: ctx.userId,
    })
    .select('*')
    .single();

  if (insertError) {
    if (insertError.code === '23505') {
      return NextResponse.json(
        { error: 'task_already_active', detail: '该门店已有进行中的升级/回滚任务' },
        { status: 409 },
      );
    }
    return NextResponse.json(
      { error: 'task_create_failed', detail: insertError.message },
      { status: 500 },
    );
  }

  await admin
    .from('restaurant_installations')
    .update({ desired_release_id: targetReleaseId })
    .eq('id', inst.id);

  await writePlatformAudit(admin, {
    actorUserId: ctx.userId,
    action: kind === 'rollback' ? 'fleet_upgrade.rollback' : 'fleet_upgrade.upgrade',
    targetType: 'store_upgrade_task',
    targetId: task.id,
    restaurantId,
    metadata: {
      taskId: task.id,
      targetReleaseId,
      fromReleaseId: inst.current_release_id ?? null,
      requestId,
      forceApply: Boolean(body.forceApply),
    },
  });

  await bumpFleetUpgradeSignal(admin);

  return NextResponse.json({ ok: true, task }, { status: 201 });
}

/**
 * Change a task that has not started switching: `promote` stops it waiting for closing time, `cancel`
 * ends it so another can be sent.
 */
export async function PATCH(req: Request) {
  const { ctx, error, admin } = await requirePlatformAdmin();
  if (error || !ctx || !admin) return error!;

  const body = (await req.json().catch(() => null)) as { taskId?: unknown; action?: unknown } | null;
  const taskId = typeof body?.taskId === 'string' ? body.taskId.trim() : '';
  const action = body?.action;
  if (!taskId || (action !== 'promote' && action !== 'cancel')) {
    return NextResponse.json({ error: 'invalid_request' }, { status: 400 });
  }

  const { data: task, error: updErr } = await admin
    .from('store_upgrade_tasks')
    .update({
      ...(action === 'cancel'
        ? { status: 'cancelled', phase: 'cancelled', error_code: 'cancelled_by_operator' }
        : { force_apply: true }),
      updated_at: new Date().toISOString(),
    })
    .eq('id', taskId)
    .in('status', [...UNSTARTED_TASK_STATUSES])
    .select('id, restaurant_id, kind, target_release_id')
    .maybeSingle();
  if (updErr) {
    return NextResponse.json({ error: 'update_failed', detail: updErr.message }, { status: 500 });
  }
  if (!task) {
    return NextResponse.json(
      { error: 'task_already_started', detail: '任务已开始切换或已结束，不能再修改' },
      { status: 409 },
    );
  }

  await writePlatformAudit(admin, {
    actorUserId: ctx.userId,
    action: `fleet_upgrade.${action}`,
    targetType: 'store_upgrade_task',
    targetId: taskId,
    restaurantId: task.restaurant_id,
    metadata: { taskId, targetReleaseId: task.target_release_id },
  });

  if (action === 'cancel') {
    await reconcileRolloutsAfterTask(admin, {
      restaurantId: task.restaurant_id,
      kind: task.kind,
      status: 'cancelled',
    });
  }
  await bumpFleetUpgradeSignal(admin);
  return NextResponse.json({ ok: true });
}
