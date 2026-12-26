import type { SupabaseClient } from '@supabase/supabase-js';

/** Online/offline heartbeat threshold: >=15 minutes without heartbeat => offline (R12). */
export const FLEET_OFFLINE_THRESHOLD_MS = 15 * 60 * 1000;
export const FLEET_CLOCK_SKEW_WARN_SECONDS = 120;
export const FLEET_MIN_DISK_FREE_MB = 10 * 1024;

export const ACTIVE_TASK_STATUSES = ['queued', 'downloading', 'staged', 'applying'] as const;
export type ActiveTaskStatus = (typeof ACTIVE_TASK_STATUSES)[number];
export type TerminalTaskStatus = 'committed' | 'rolled_back' | 'failed' | 'cancelled';
export type UpgradeTaskStatus = ActiveTaskStatus | TerminalTaskStatus;
export type UpgradeTaskKind = 'upgrade' | 'rollback' | 'restore_backup';
export type FleetRolloutStatus = 'active' | 'paused' | 'completed' | 'aborted';

export type FleetRolloutRing = {
  ring: number;
  label: string;
  restaurantIds: string[];
};

export type FleetRolloutRingProgress = FleetRolloutRing & {
  total: number;
  committed: number;
  failed: number;
  active: number;
};

export type FleetRolloutDto = {
  id: string;
  targetReleaseId: string;
  status: FleetRolloutStatus;
  currentRing: number;
  rings: FleetRolloutRingProgress[];
  pauseReason: string | null;
  createdAt: string;
  updatedAt: string;
};

const TERMINAL_STATUS_SET = new Set<string>(['committed', 'rolled_back', 'failed', 'cancelled']);

/** L3: strict monotonic state transitions; terminal states never move backward. */
const ALLOWED_TRANSITIONS: Record<UpgradeTaskStatus, readonly UpgradeTaskStatus[]> = {
  queued: ['queued', 'downloading', 'staged', 'applying', 'failed', 'cancelled'],
  downloading: ['downloading', 'staged', 'applying', 'failed', 'cancelled'],
  staged: ['staged', 'applying', 'failed', 'cancelled'],
  applying: ['applying', 'committed', 'rolled_back', 'failed'],
  committed: [],
  rolled_back: [],
  failed: [],
  cancelled: [],
};

export function isTerminalTaskStatus(status: string): status is TerminalTaskStatus {
  return TERMINAL_STATUS_SET.has(status);
}

export function isUpgradeTransitionAllowed(
  from: UpgradeTaskStatus,
  to: UpgradeTaskStatus,
): boolean {
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export function isInstallationOnline(
  lastSeenAt: string | null | undefined,
  nowMs = Date.now(),
): boolean {
  if (!lastSeenAt) return false;
  const ms = Date.parse(lastSeenAt);
  if (!Number.isFinite(ms)) return false;
  return nowMs - ms < FLEET_OFFLINE_THRESHOLD_MS;
}

/** L4: applying with no report for >=15 min must honestly show lost-contact, still locked. */
export function isTaskStaleApplying(
  task: { status: string; lastReportAt: string | null; updatedAt: string } | null,
  nowMs = Date.now(),
): boolean {
  if (!task || task.status !== 'applying') return false;
  const ref = task.lastReportAt || task.updatedAt;
  const ms = Date.parse(ref);
  if (!Number.isFinite(ms)) return false;
  return nowMs - ms >= FLEET_OFFLINE_THRESHOLD_MS;
}

/** Simple numeric semver compare (e.g. "0.5.82" vs "0.5.79"). Returns <0 / 0 / >0. */
export function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i += 1) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da !== db) return da - db;
  }
  return 0;
}

export type FleetReleaseDto = {
  releaseId: string;
  webDigest: string | null;
  releaseDigest: string | null;
  migrationsHead: string | null;
  rollbackCompatibleTo: string | null;
  printAgentMinVersion: string | null;
  signed: boolean;
  notes: string | null;
  createdAt: string;
};

export type FleetTaskDto = {
  id: string;
  restaurantId: string;
  kind: UpgradeTaskKind;
  targetReleaseId: string;
  fromReleaseId: string | null;
  status: UpgradeTaskStatus;
  phase: string | null;
  progressPct: number;
  forceApply: boolean;
  attemptId: string;
  seq: number;
  elapsedSeconds: number | null;
  migrationsApplied: boolean;
  errorCode: string | null;
  errorDetail: string | null;
  lastReportAt: string | null;
  staleApplying: boolean;
  updatedAt: string;
  createdAt: string;
};

export type FleetStoreRow = {
  restaurantId: string;
  name: string;
  slug: string;
  installationId: string | null;
  installStatus: 'claimed' | 'pending' | 'none';
  hostLabel: string | null;
  online: boolean;
  lastSeenAt: string | null;
  currentReleaseId: string | null;
  desiredReleaseId: string | null;
  migrationsHead: string | null;
  supabaseVendorCommit: string | null;
  fiscalAgentMinVersion: string | null;
  lastUpgradeElapsedSeconds: number | null;
  diskFreeMb: number | null;
  clockSkewSeconds: number | null;
  backupVerifiedAt: string | null;
  backupOk: boolean | null;
  activeTask: FleetTaskDto | null;
  latestTask: FleetTaskDto | null;
  fiscalGateBlocked: boolean;
  fiscalGateReason: string | null;
  rollbackCompatible: boolean;
  rollbackTargetReleaseId: string | null;
};

export type FleetOverviewSummary = {
  total: number;
  online: number;
  offline: number;
  applying: number;
  staged: number;
  blockedOrFailed: number;
};

export type FleetUpgradesOverview = {
  summary: FleetOverviewSummary;
  stores: FleetStoreRow[];
  releases: FleetReleaseDto[];
  rollouts: FleetRolloutDto[];
  offlineThresholdMinutes: number;
};

type RawTaskRow = {
  id: string;
  restaurant_id: string;
  kind: UpgradeTaskKind;
  target_release_id: string;
  from_release_id: string | null;
  status: UpgradeTaskStatus;
  phase: string | null;
  progress_pct: number;
  force_apply?: boolean | null;
  attempt_id: string;
  seq: number;
  elapsed_seconds: number | null;
  migrations_applied: boolean;
  error_code: string | null;
  error_detail: string | null;
  last_report_at: string | null;
  updated_at: string;
  created_at: string;
};

function mapTask(row: RawTaskRow, nowMs: number): FleetTaskDto {
  const base: FleetTaskDto = {
    id: row.id,
    restaurantId: row.restaurant_id,
    kind: row.kind,
    targetReleaseId: row.target_release_id,
    fromReleaseId: row.from_release_id,
    status: row.status,
    phase: row.phase,
    progressPct: row.progress_pct ?? 0,
    forceApply: Boolean(row.force_apply),
    attemptId: row.attempt_id,
    seq: row.seq ?? 0,
    elapsedSeconds: row.elapsed_seconds,
    migrationsApplied: Boolean(row.migrations_applied),
    errorCode: row.error_code,
    errorDetail: row.error_detail,
    lastReportAt: row.last_report_at,
    staleApplying: false,
    updatedAt: row.updated_at,
    createdAt: row.created_at,
  };
  base.staleApplying = isTaskStaleApplying(base, nowMs);
  return base;
}

/**
 * Ring the zero-PII Realtime doorbell so open Ops /ops/upgrades tabs re-fetch
 * via GET /api/ops/upgrades without polling. Never throws into the caller path.
 */
export async function bumpFleetUpgradeSignal(admin: SupabaseClient): Promise<void> {
  try {
    await admin
      .from('fleet_upgrade_signals')
      .upsert(
        { id: 1, bumped_at: new Date().toISOString() },
        { onConflict: 'id' },
      );
  } catch {
    // Non-fatal: manual refresh remains available if doorbell write fails.
  }
}

export async function loadFleetUpgradesOverview(
  admin: SupabaseClient,
): Promise<FleetUpgradesOverview> {
  const nowMs = Date.now();

  const [restaurantsRes, releasesRes, tasksRes, rolloutsRes] = await Promise.all([
    admin
      .from('restaurants')
      .select('id, name, slug, deployment_mode')
      .eq('deployment_mode', 'on_prem')
      .order('name', { ascending: true }),
    admin
      .from('fleet_releases')
      .select(
        'release_id, web_digest, release_digest, migrations_head, rollback_compatible_to, print_agent_min_version, signed, notes, created_at',
      )
      .order('created_at', { ascending: false })
      .limit(50),
    admin
      .from('store_upgrade_tasks')
      .select(
        'id, restaurant_id, rollout_id, ring, kind, target_release_id, from_release_id, status, phase, progress_pct, force_apply, attempt_id, seq, elapsed_seconds, migrations_applied, error_code, error_detail, last_report_at, updated_at, created_at',
      )
      .order('created_at', { ascending: false })
      .limit(300),
    admin
      .from('fleet_rollouts')
      .select('id, target_release_id, status, current_ring, rings, pause_reason, created_at, updated_at')
      .order('created_at', { ascending: false })
      .limit(20),
  ]);

  const restaurants = (restaurantsRes.data || []) as Array<{
    id: string;
    name: string;
    slug: string;
  }>;
  const restaurantIds = restaurants.map((r) => r.id);

  const installationsByRestaurant = new Map<
    string,
    {
      id: string;
      status: string;
      last_seen_at: string | null;
      last_checkin_at: string | null;
      host_label: string | null;
      current_release_id: string | null;
      desired_release_id: string | null;
      migrations_head: string | null;
      supabase_vendor_commit: string | null;
      fiscal_agent_min_version: string | null;
      last_upgrade_elapsed_seconds: number | null;
      disk_free_mb: number | null;
      clock_skew_seconds: number | null;
      backup_verified_at: string | null;
      backup_ok: boolean | null;
    }
  >();

  const fiscalEnabledSet = new Set<string>();

  if (restaurantIds.length > 0) {
    const [instRes, featuresRes] = await Promise.all([
      admin
        .from('restaurant_installations')
        .select(
          'id, restaurant_id, status, last_seen_at, last_checkin_at, host_label, current_release_id, desired_release_id, migrations_head, supabase_vendor_commit, fiscal_agent_min_version, last_upgrade_elapsed_seconds, disk_free_mb, clock_skew_seconds, backup_verified_at, backup_ok',
        )
        .in('restaurant_id', restaurantIds)
        .in('status', ['claimed', 'pending'])
        .order('created_at', { ascending: false }),
      admin
        .from('restaurant_feature_flags')
        .select('restaurant_id, feature_key, enabled')
        .in('restaurant_id', restaurantIds)
        .eq('feature_key', 'bill_sync_to_fiscal')
        .eq('enabled', true),
    ]);

    for (const row of (instRes.data || []) as Array<
      Record<string, unknown> & { restaurant_id: string; status: string }
    >) {
      const existing = installationsByRestaurant.get(row.restaurant_id);
      if (!existing || (existing.status !== 'claimed' && row.status === 'claimed')) {
        installationsByRestaurant.set(row.restaurant_id, {
          id: String(row.id),
          status: row.status,
          last_seen_at: (row.last_seen_at as string | null) ?? null,
          last_checkin_at: (row.last_checkin_at as string | null) ?? null,
          host_label: (row.host_label as string | null) ?? null,
          current_release_id: (row.current_release_id as string | null) ?? null,
          desired_release_id: (row.desired_release_id as string | null) ?? null,
          migrations_head: (row.migrations_head as string | null) ?? null,
          supabase_vendor_commit: (row.supabase_vendor_commit as string | null) ?? null,
          fiscal_agent_min_version: (row.fiscal_agent_min_version as string | null) ?? null,
          last_upgrade_elapsed_seconds: (row.last_upgrade_elapsed_seconds as number | null) ?? null,
          disk_free_mb: (row.disk_free_mb as number | null) ?? null,
          clock_skew_seconds: (row.clock_skew_seconds as number | null) ?? null,
          backup_verified_at: (row.backup_verified_at as string | null) ?? null,
          backup_ok: (row.backup_ok as boolean | null) ?? null,
        });
      }
    }

    for (const row of (featuresRes.data || []) as Array<{ restaurant_id: string }>) {
      fiscalEnabledSet.add(row.restaurant_id);
    }
  }

  const releases: FleetReleaseDto[] = (releasesRes.data || []).map((r) => ({
    releaseId: r.release_id as string,
    webDigest: (r.web_digest as string | null) ?? null,
    releaseDigest: (r.release_digest as string | null) ?? null,
    migrationsHead: (r.migrations_head as string | null) ?? null,
    rollbackCompatibleTo: (r.rollback_compatible_to as string | null) ?? null,
    printAgentMinVersion: (r.print_agent_min_version as string | null) ?? null,
    signed: Boolean(r.signed),
    notes: (r.notes as string | null) ?? null,
    createdAt: r.created_at as string,
  }));

  const releaseById = new Map(releases.map((r) => [r.releaseId, r]));
  const latestRelease = releases[0] ?? null;

  const activeTaskByRestaurant = new Map<string, FleetTaskDto>();
  const latestTaskByRestaurant = new Map<string, FleetTaskDto>();
  for (const row of (tasksRes.data || []) as RawTaskRow[]) {
    const task = mapTask(row, nowMs);
    if (!latestTaskByRestaurant.has(row.restaurant_id)) {
      latestTaskByRestaurant.set(row.restaurant_id, task);
    }
    if (!isTerminalTaskStatus(row.status) && !activeTaskByRestaurant.has(row.restaurant_id)) {
      activeTaskByRestaurant.set(row.restaurant_id, task);
    }
  }

  const stores: FleetStoreRow[] = restaurants.map((r) => {
    const inst = installationsByRestaurant.get(r.id) ?? null;
    const heartbeatAt = inst?.last_seen_at ?? inst?.last_checkin_at ?? null;
    const online = isInstallationOnline(heartbeatAt, nowMs);
    const activeTask = activeTaskByRestaurant.get(r.id) ?? null;
    const latestTask = latestTaskByRestaurant.get(r.id) ?? null;

    const currentRelease = inst?.current_release_id
      ? releaseById.get(inst.current_release_id) ?? null
      : null;
    const rollbackTarget = currentRelease?.rollbackCompatibleTo ?? null;
    const rollbackCompatible = Boolean(
      rollbackTarget &&
        rollbackTarget !== inst?.current_release_id &&
        releaseById.has(rollbackTarget),
    );

    const fiscalRequired = latestRelease?.printAgentMinVersion ?? null;
    const fiscalActual = inst?.fiscal_agent_min_version ?? null;
    const fiscalEnabled = fiscalEnabledSet.has(r.id);
    const fiscalGateBlocked = Boolean(
      fiscalEnabled &&
        fiscalRequired &&
        (!fiscalActual || compareSemver(fiscalActual, fiscalRequired) < 0),
    );
    const fiscalGateReason = fiscalGateBlocked
      ? `已启用发票，但 Fiscal Agent 版本 ${fiscalActual || '未知'} 低于要求 ${fiscalRequired}`
      : null;

    return {
      restaurantId: r.id,
      name: r.name,
      slug: r.slug,
      installationId: inst?.id ?? null,
      installStatus: inst?.status === 'claimed' ? 'claimed' : inst?.status === 'pending' ? 'pending' : 'none',
      hostLabel: inst?.host_label ?? null,
      online,
      lastSeenAt: heartbeatAt,
      currentReleaseId: inst?.current_release_id ?? null,
      desiredReleaseId: inst?.desired_release_id ?? null,
      migrationsHead: inst?.migrations_head ?? null,
      supabaseVendorCommit: inst?.supabase_vendor_commit ?? null,
      fiscalAgentMinVersion: inst?.fiscal_agent_min_version ?? null,
      lastUpgradeElapsedSeconds: inst?.last_upgrade_elapsed_seconds ?? null,
      diskFreeMb: inst?.disk_free_mb ?? null,
      clockSkewSeconds: inst?.clock_skew_seconds ?? null,
      backupVerifiedAt: inst?.backup_verified_at ?? null,
      backupOk: inst?.backup_ok ?? null,
      activeTask,
      latestTask,
      fiscalGateBlocked,
      fiscalGateReason,
      rollbackCompatible,
      rollbackTargetReleaseId: rollbackCompatible ? rollbackTarget : null,
    };
  });

  const summary: FleetOverviewSummary = {
    total: stores.length,
    online: stores.filter((s) => s.online).length,
    offline: stores.filter((s) => !s.online).length,
    applying: stores.filter((s) => s.activeTask?.status === 'applying').length,
    staged: stores.filter(
      (s) => s.activeTask?.status === 'staged' || s.activeTask?.status === 'downloading' || s.activeTask?.status === 'queued',
    ).length,
    blockedOrFailed: stores.filter(
      (s) => s.fiscalGateBlocked || s.latestTask?.status === 'failed' || s.activeTask?.staleApplying,
    ).length,
  };

  const tasksByRolloutRing = new Map<string, Array<{ status: string }>>();
  for (const row of (tasksRes.data || []) as Array<{ rollout_id?: string | null; ring?: number | null; status: string }>) {
    if (!row.rollout_id || typeof row.ring !== 'number') continue;
    const key = `${row.rollout_id}:${row.ring}`;
    const list = tasksByRolloutRing.get(key) ?? [];
    list.push({ status: row.status });
    tasksByRolloutRing.set(key, list);
  }

  const rollouts: FleetRolloutDto[] = (rolloutsRes.data || []).map((r) => {
    const rawRings = Array.isArray(r.rings) ? (r.rings as FleetRolloutRing[]) : [];
    const rings: FleetRolloutRingProgress[] = rawRings.map((ring) => {
      const tlist = tasksByRolloutRing.get(`${r.id}:${ring.ring}`) ?? [];
      return {
        ...ring,
        total: ring.restaurantIds.length,
        committed: tlist.filter((t) => t.status === 'committed').length,
        failed: tlist.filter((t) => t.status === 'failed' || t.status === 'rolled_back').length,
        active: tlist.filter((t) => !isTerminalTaskStatus(t.status)).length,
      };
    });
    return {
      id: r.id as string,
      targetReleaseId: r.target_release_id as string,
      status: r.status as FleetRolloutStatus,
      currentRing: (r.current_ring as number) ?? 0,
      rings,
      pauseReason: (r.pause_reason as string | null) ?? null,
      createdAt: r.created_at as string,
      updatedAt: r.updated_at as string,
    };
  });

  return {
    summary,
    stores,
    releases,
    rollouts,
    offlineThresholdMinutes: FLEET_OFFLINE_THRESHOLD_MS / 60_000,
  };
}

/**
 * Enqueue upgrade tasks for one canary ring, respecting L1 (single active task)
 * and R14 (Fiscal Agent minimum version gate). Skips already-active or blocked stores.
 */
export async function enqueueRingTasks(
  admin: SupabaseClient,
  input: {
    rolloutId: string;
    ringIndex: number;
    restaurantIds: string[];
    targetReleaseId: string;
    actorUserId: string | null;
  },
): Promise<{ enqueued: number; skipped: number }> {
  const { data: release } = await admin
    .from('fleet_releases')
    .select('print_agent_min_version, signed')
    .eq('release_id', input.targetReleaseId)
    .maybeSingle();
  if (!release || !release.signed) return { enqueued: 0, skipped: input.restaurantIds.length };

  let enqueued = 0;
  let skipped = 0;

  for (const restaurantId of input.restaurantIds) {
    const [{ data: inst }, { data: active }] = await Promise.all([
      admin
        .from('restaurant_installations')
        .select('id, current_release_id, fiscal_agent_min_version')
        .eq('restaurant_id', restaurantId)
        .eq('status', 'claimed')
        .maybeSingle(),
      admin
        .from('store_upgrade_tasks')
        .select('id')
        .eq('restaurant_id', restaurantId)
        .in('status', [...ACTIVE_TASK_STATUSES])
        .maybeSingle(),
    ]);

    if (!inst || active) {
      skipped += 1;
      continue;
    }

    if (release.print_agent_min_version) {
      const { data: flag } = await admin
        .from('restaurant_feature_flags')
        .select('enabled')
        .eq('restaurant_id', restaurantId)
        .eq('feature_key', 'bill_sync_to_fiscal')
        .maybeSingle();
      if (flag?.enabled) {
        const actual = (inst.fiscal_agent_min_version as string | null) ?? '';
        if (!actual || compareSemver(actual, release.print_agent_min_version) < 0) {
          skipped += 1;
          continue;
        }
      }
    }

    const reqId = `rollout:${input.rolloutId}:r${input.ringIndex}:${restaurantId}`;
    const { error: insErr } = await admin.from('store_upgrade_tasks').insert({
      restaurant_id: restaurantId,
      installation_id: inst.id,
      rollout_id: input.rolloutId,
      ring: input.ringIndex,
      kind: 'upgrade',
      target_release_id: input.targetReleaseId,
      from_release_id: inst.current_release_id ?? null,
      status: 'queued',
      phase: 'queued',
      progress_pct: 0,
      seq: 0,
      request_id: reqId,
      created_by: input.actorUserId,
    });

    if (insErr) {
      skipped += 1;
      continue;
    }
    await admin
      .from('restaurant_installations')
      .update({ desired_release_id: input.targetReleaseId })
      .eq('id', inst.id);
    enqueued += 1;
  }

  return { enqueued, skipped };
}

/**
 * Called after a rollout task reaches a terminal status.
 * Any failure/rollback pauses the rollout automatically; all committed advances to next ring.
 */
export async function reconcileRolloutAfterTaskTerminal(
  admin: SupabaseClient,
  task: { rollout_id: string | null; ring: number | null; status: string; target_release_id: string },
): Promise<void> {
  if (!task.rollout_id || typeof task.ring !== 'number') return;

  const { data: rollout } = await admin
    .from('fleet_rollouts')
    .select('id, status, current_ring, rings, target_release_id, created_by')
    .eq('id', task.rollout_id)
    .maybeSingle();

  if (!rollout || rollout.status !== 'active' || rollout.current_ring !== task.ring) return;

  const nowIso = new Date().toISOString();
  if (task.status === 'failed' || task.status === 'rolled_back') {
    await admin
      .from('fleet_rollouts')
      .update({
        status: 'paused',
        pause_reason: `Ring ${task.ring} 有门店${task.status === 'rolled_back' ? '已自动回滚' : '升级失败'}，已自动暂停后续环`,
        updated_at: nowIso,
      })
      .eq('id', rollout.id);
    return;
  }

  if (task.status !== 'committed') return;

  const rings = Array.isArray(rollout.rings) ? (rollout.rings as FleetRolloutRing[]) : [];
  const currentRingDef = rings.find((r) => r.ring === rollout.current_ring);
  if (!currentRingDef) return;

  const { data: ringTasks } = await admin
    .from('store_upgrade_tasks')
    .select('status')
    .eq('rollout_id', rollout.id)
    .eq('ring', rollout.current_ring);

  const committedCount = (ringTasks || []).filter((t) => t.status === 'committed').length;
  if (committedCount < currentRingDef.restaurantIds.length) return;

  const nextRingDef = rings.find((r) => r.ring === rollout.current_ring + 1);
  if (!nextRingDef) {
    await admin
      .from('fleet_rollouts')
      .update({ status: 'completed', pause_reason: null, updated_at: nowIso })
      .eq('id', rollout.id);
    return;
  }

  await admin
    .from('fleet_rollouts')
    .update({ current_ring: nextRingDef.ring, updated_at: nowIso })
    .eq('id', rollout.id);

  await enqueueRingTasks(admin, {
    rolloutId: rollout.id,
    ringIndex: nextRingDef.ring,
    restaurantIds: nextRingDef.restaurantIds,
    targetReleaseId: rollout.target_release_id,
    actorUserId: (rollout.created_by as string | null) ?? null,
  });
}
