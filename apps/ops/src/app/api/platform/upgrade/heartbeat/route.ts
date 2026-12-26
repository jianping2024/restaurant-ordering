import { NextResponse } from 'next/server';
import { authenticateOnPremInstallation } from '@/lib/license-control';
import { releaseBlockReason } from '@/lib/fleet-release-target';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  ACTIVE_TASK_STATUSES,
  bumpFleetUpgradeSignal,
  isTerminalTaskStatus,
  isUpgradeTransitionAllowed,
  reconcileRolloutAfterTaskTerminal,
  type UpgradeTaskStatus,
} from '@/lib/fleet-upgrades';

type HeartbeatBody = {
  hostLabel?: string | null;
  currentReleaseId?: string | null;
  migrationsHead?: string | null;
  supabaseVendorCommit?: string | null;
  lastUpgradeElapsedSeconds?: number | null;
  diskFreeMb?: number | null;
  agentUtc?: string | null;
  backupVerifiedAt?: string | null;
  backupOk?: boolean | null;
  taskReport?: {
    taskId: string;
    attemptId?: string;
    seq: number;
    status: UpgradeTaskStatus;
    phase?: string | null;
    progressPct?: number;
    elapsedSeconds?: number | null;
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
  if (typeof body.lastUpgradeElapsedSeconds === 'number' && Number.isFinite(body.lastUpgradeElapsedSeconds)) {
    instPatch.last_upgrade_elapsed_seconds = Math.max(0, Math.round(body.lastUpgradeElapsedSeconds));
  }
  if (typeof body.diskFreeMb === 'number' && Number.isFinite(body.diskFreeMb)) {
    instPatch.disk_free_mb = Math.max(0, Math.round(body.diskFreeMb));
  }
  if (clockSkewSeconds !== null) instPatch.clock_skew_seconds = clockSkewSeconds;
  if (body.backupVerifiedAt !== undefined) instPatch.backup_verified_at = body.backupVerifiedAt || null;
  if (typeof body.backupOk === 'boolean') instPatch.backup_ok = body.backupOk;

  await admin
    .from('restaurant_installations')
    .update(instPatch)
    .eq('id', authRes.installationId);

  let taskUpdateAccepted: boolean | null = null;
  const tr = body.taskReport;
  if (tr && tr.taskId && typeof tr.seq === 'number' && tr.status) {
    const { data: task } = await admin
      .from('store_upgrade_tasks')
      .select('id, restaurant_id, rollout_id, ring, status, seq, attempt_id, target_release_id')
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
        const pct =
          typeof tr.progressPct === 'number' && Number.isFinite(tr.progressPct)
            ? Math.max(0, Math.min(100, Math.round(tr.progressPct)))
            : tr.status === 'committed' || tr.status === 'rolled_back'
              ? 100
              : 0;

        await admin
          .from('store_upgrade_tasks')
          .update({
            status: tr.status,
            phase: tr.phase ?? tr.status,
            progress_pct: pct,
            seq: tr.seq,
            elapsed_seconds:
              typeof tr.elapsedSeconds === 'number' && Number.isFinite(tr.elapsedSeconds)
                ? Math.max(0, Math.round(tr.elapsedSeconds))
                : null,
            migrations_applied: Boolean(tr.migrationsApplied),
            error_code: tr.errorCode ?? null,
            error_detail: tr.errorDetail ?? null,
            last_report_at: nowIso,
            updated_at: nowIso,
          })
          .eq('id', task.id)
          .eq('seq', task.seq ?? 0);

        if (tr.status === 'committed' || tr.status === 'rolled_back') {
          const donePatch: Record<string, unknown> = {
            current_release_id: task.target_release_id,
          };
          if (typeof tr.elapsedSeconds === 'number' && Number.isFinite(tr.elapsedSeconds)) {
            donePatch.last_upgrade_elapsed_seconds = Math.max(0, Math.round(tr.elapsedSeconds));
          }
          await admin
            .from('restaurant_installations')
            .update(donePatch)
            .eq('id', authRes.installationId);
        }

        if (isTerminalTaskStatus(tr.status)) {
          await reconcileRolloutAfterTaskTerminal(admin, {
            rollout_id: (task.rollout_id as string | null) ?? null,
            ring: (task.ring as number | null) ?? null,
            status: tr.status,
            target_release_id: task.target_release_id,
          });
        }

        taskUpdateAccepted = true;
      } else {
        taskUpdateAccepted = false;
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
      .select('id, kind, target_release_id, from_release_id, status, force_apply, attempt_id, seq')
      .eq('restaurant_id', authRes.restaurantId)
      .in('status', [...ACTIVE_TASK_STATUSES])
      .maybeSingle(),
  ]);

  let rollbackReleaseId: string | null = null;
  if (activeTask?.target_release_id && activeTask.from_release_id) {
    const { data: rels } = await admin
      .from('fleet_releases')
      .select('release_id, rollback_compatible_to, signed, withdrawn_at')
      .in('release_id', [activeTask.target_release_id, activeTask.from_release_id]);
    const targetRel = rels?.find((r) => r.release_id === activeTask.target_release_id);
    const fromRel = rels?.find((r) => r.release_id === activeTask.from_release_id);
    if (
      fromRel &&
      targetRel?.rollback_compatible_to === fromRel.release_id &&
      !releaseBlockReason({ signed: fromRel.signed, withdrawnAt: fromRel.withdrawn_at })
    ) {
      rollbackReleaseId = activeTask.from_release_id;
    }
  }

  await bumpFleetUpgradeSignal(admin);

  return NextResponse.json({
    ok: true,
    serverUtc: nowIso,
    desiredReleaseId: inst?.desired_release_id ?? null,
    activeTask: activeTask ?? null,
    rollbackReleaseId,
    taskUpdateAccepted,
  });
}
