import { NextResponse } from 'next/server';
import { authenticateOnPremInstallation } from '@/lib/license-control';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  ACTIVE_TASK_STATUSES,
  FLEET_IDLE_SIGNAL_INTERVAL_MS,
  bumpFleetUpgradeSignal,
  isTerminalTaskStatus,
  isUpgradeTransitionAllowed,
  reconcileRolloutsAfterTask,
  type UpgradeTaskStatus,
} from '@/lib/fleet-upgrades';

type HeartbeatBody = {
  hostLabel?: string | null;
  currentReleaseId?: string | null;
  migrationsHead?: string | null;
  supabaseVendorCommit?: string | null;
  diskFreeMb?: number | null;
  agentUtc?: string | null;
  backupVerifiedAt?: string | null;
  backupOk?: boolean | null;
  /** From the store's `rollback.sh --check`; absent from agents that do not know it. */
  rollback?: { releaseId: string | null; block: string | null };
  taskReport?: {
    taskId: string;
    attemptId?: string;
    seq: number;
    status: UpgradeTaskStatus;
    phase?: string | null;
    migrationsApplied?: boolean;
    errorCode?: string | null;
    errorDetail?: string | null;
  } | null;
};

/**
 * Store-machine heartbeat & task progress reporter (Reconciler Agent → Ops).
 * Reuses authenticateOnPremInstallation (sole verifier on restaurant_installations).
 * Enforces L3 monotonic seq + state transitions so late/reordered packets cannot regress status.
 */
export async function POST(req: Request) {
  const auth = req.headers.get('authorization') || '';
  const bearer = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';

  let body: HeartbeatBody = {};
  try {
    body = (await req.json()) as HeartbeatBody;
  } catch {
    // empty body still updates last_seen_at
  }

  const admin = createAdminClient();
  const authRes = await authenticateOnPremInstallation(admin, bearer);
  if (!authRes.ok) {
    return NextResponse.json({ error: authRes.error, detail: authRes.detail }, { status: authRes.status });
  }

  const now = new Date();
  const nowIso = now.toISOString();

  let clockSkewSeconds: number | null = null;
  if (body.agentUtc) {
    const agentMs = Date.parse(body.agentUtc);
    if (Number.isFinite(agentMs)) {
      clockSkewSeconds = Math.round((agentMs - now.getTime()) / 1000);
    }
  }

  const instPatch: Record<string, unknown> = {
    last_seen_at: nowIso,
  };
  if (body.hostLabel !== undefined) instPatch.host_label = body.hostLabel?.trim() || null;
  if (body.currentReleaseId !== undefined) instPatch.current_release_id = body.currentReleaseId?.trim() || null;
  if (body.migrationsHead !== undefined) instPatch.migrations_head = body.migrationsHead?.trim() || null;
  if (body.supabaseVendorCommit !== undefined) instPatch.supabase_vendor_commit = body.supabaseVendorCommit?.trim() || null;
  if (typeof body.diskFreeMb === 'number' && Number.isFinite(body.diskFreeMb)) {
    instPatch.disk_free_mb = Math.max(0, Math.round(body.diskFreeMb));
  }
  if (clockSkewSeconds !== null) instPatch.clock_skew_seconds = clockSkewSeconds;
  if (body.backupVerifiedAt !== undefined) instPatch.backup_verified_at = body.backupVerifiedAt || null;
  if (typeof body.backupOk === 'boolean') instPatch.backup_ok = body.backupOk;

  if (body.rollback) {
    instPatch.previous_release_id = body.rollback.releaseId;
    instPatch.rollback_block = body.rollback.block;
  }

  await admin
    .from('restaurant_installations')
    .update(instPatch)
    .eq('id', authRes.installationId);

  let taskUpdateAccepted = false;
  const tr = body.taskReport;
  if (tr && tr.taskId && typeof tr.seq === 'number' && tr.status) {
    const { data: task } = await admin
      .from('store_upgrade_tasks')
      .select('id, kind, status, seq, attempt_id, target_release_id, claimed_at, staged_at, applying_at')
      .eq('id', tr.taskId)
      .eq('restaurant_id', authRes.restaurantId)
      .maybeSingle();

    if (task) {
      const attemptMatches = !tr.attemptId || tr.attemptId === task.attempt_id;
      const seqValid = tr.seq > (task.seq ?? 0);
      const transitionValid =
        !isTerminalTaskStatus(task.status) &&
        isUpgradeTransitionAllowed(task.status as UpgradeTaskStatus, tr.status);

      if (attemptMatches && seqValid && transitionValid) {
        // Conditional on what was read above: a cancel in between wins, and the store is told so.
        const { data: updated } = await admin
          .from('store_upgrade_tasks')
          .update({
            status: tr.status,
            phase: tr.phase ?? tr.status,
            seq: tr.seq,
            // The first report of each step counts; a repeated one does not restart its clock.
            ...(tr.status === 'downloading' && { claimed_at: task.claimed_at ?? nowIso }),
            ...(tr.status === 'staged' && { staged_at: task.staged_at ?? nowIso }),
            ...(tr.status === 'applying' && { applying_at: task.applying_at ?? nowIso }),
            migrations_applied: Boolean(tr.migrationsApplied),
            error_code: tr.errorCode ?? null,
            error_detail: tr.errorDetail ?? null,
            last_report_at: nowIso,
            updated_at: nowIso,
          })
          .eq('id', task.id)
          .eq('seq', task.seq ?? 0)
          .eq('status', task.status)
          .select('id')
          .maybeSingle();
        taskUpdateAccepted = updated !== null;
      }

      if (taskUpdateAccepted) {
        // After an automatic rollback the store still runs the version it reported above.
        if (tr.status === 'committed') {
          await admin
            .from('restaurant_installations')
            .update({
              current_release_id: task.target_release_id,
              // Described the version before; the store reports it anew with its next heartbeat.
              previous_release_id: null,
              rollback_block: null,
              ...(task.kind === 'rollback' && { upgrades_held_at: nowIso }),
            })
            .eq('id', authRes.installationId);
        }

        if (isTerminalTaskStatus(tr.status)) {
          await reconcileRolloutsAfterTask(admin, {
            restaurantId: authRes.restaurantId,
            kind: task.kind,
            status: tr.status,
          });
        }
      }
    }
  }

  const [{ data: inst }, { data: activeTask }] = await Promise.all([
    admin
      .from('restaurant_installations')
      .select('desired_release_id, current_release_id')
      .eq('id', authRes.installationId)
      .maybeSingle(),
    admin
      .from('store_upgrade_tasks')
      .select('id, kind, target_release_id, status, force_apply, attempt_id, seq')
      .eq('restaurant_id', authRes.restaurantId)
      .in('status', [...ACTIVE_TASK_STATUSES])
      .maybeSingle(),
  ]);

  // Most heartbeats only say "still here"; those refresh open Ops pages at a slower pace.
  await bumpFleetUpgradeSignal(admin, taskUpdateAccepted ? 0 : FLEET_IDLE_SIGNAL_INTERVAL_MS);

  return NextResponse.json({
    ok: true,
    serverUtc: nowIso,
    desiredReleaseId: inst?.desired_release_id ?? null,
    activeTask: activeTask ?? null,
    taskUpdateAccepted,
  });
}
