import { hasReachedRelease, type Release } from '@/lib/fleet-release-target';
import type { SupabaseClient } from '@supabase/supabase-js';

/** Online/offline heartbeat threshold: >=15 minutes without heartbeat => offline (R12). */
export const FLEET_OFFLINE_THRESHOLD_MS = 15 * 60 * 1000;
/** How often heartbeats that changed no task refresh open Ops pages. */
export const FLEET_IDLE_SIGNAL_INTERVAL_MS = 3 * 60 * 1000;
export const FLEET_CLOCK_SKEW_WARN_SECONDS = 120;
export const FLEET_MIN_DISK_FREE_MB = 10 * 1024;

export const ACTIVE_TASK_STATUSES = ['queued', 'downloading', 'staged', 'applying'] as const;
/** Not switching yet: can still be cancelled or told not to wait for closing time. */
export const UNSTARTED_TASK_STATUSES = ['queued', 'downloading', 'staged'] as const satisfies readonly ActiveTaskStatus[];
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
  /** Stores already on the target version, however they got there. */
  done: number;
  /** Stores behind it whose last try in this rollout did not succeed. */
  failed: number;
  /** Stores behind it that are left out because their upgrades are on hold. */
  held: number;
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

export type FleetReleaseDto = {
  releaseId: string;
  webDigest: string | null;
  releaseDigest: string | null;
  migrationsHead: string | null;
  signed: boolean;
  withdrawnAt: string | null;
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
  forceApply: boolean;
  attemptId: string;
  seq: number;
  migrationsApplied: boolean;
  errorCode: string | null;
  errorDetail: string | null;
  lastReportAt: string | null;
  /** When the store reached each step; null when it has not, or was not recorded. */
  claimedAt: string | null;
  stagedAt: string | null;
  applyingAt: string | null;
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
  diskFreeMb: number | null;
  clockSkewSeconds: number | null;
  backupVerifiedAt: string | null;
  backupOk: boolean | null;
  activeTask: FleetTaskDto | null;
  latestTask: FleetTaskDto | null;
  previousReleaseId: string | null;
  rollbackBlock: string | null;
  upgradesHeld: boolean;
};

export type FleetOverviewSummary = {
  total: number;
  online: number;
  offline: number;
  applying: number;
  staged: number;
  failed: number;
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
  force_apply?: boolean | null;
  attempt_id: string;
  seq: number;
  migrations_applied: boolean;
  error_code: string | null;
  error_detail: string | null;
  last_report_at: string | null;
  claimed_at: string | null;
  staged_at: string | null;
  applying_at: string | null;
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
    forceApply: Boolean(row.force_apply),
    attemptId: row.attempt_id,
    seq: row.seq ?? 0,
    migrationsApplied: Boolean(row.migrations_applied),
    errorCode: row.error_code,
    errorDetail: row.error_detail,
    lastReportAt: row.last_report_at,
    claimedAt: row.claimed_at,
    stagedAt: row.staged_at,
    applyingAt: row.applying_at,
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
 * With `minIntervalMs` it stays silent when it rang less than that ago.
 */
export async function bumpFleetUpgradeSignal(admin: SupabaseClient, minIntervalMs = 0): Promise<void> {
  const nowMs = Date.now();
  try {
    await admin
      .from('fleet_upgrade_signals')
      .update({ bumped_at: new Date(nowMs).toISOString() })
      .eq('id', 1)
      .lte('bumped_at', new Date(nowMs - minIntervalMs).toISOString());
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
        'release_id, web_digest, release_digest, migrations_head, signed, withdrawn_at, notes, created_at',
      )
      .order('created_at', { ascending: false })
      .limit(50),
    admin
      .from('store_upgrade_tasks')
      .select(
        'id, restaurant_id, rollout_id, ring, kind, target_release_id, from_release_id, status, phase, force_apply, attempt_id, seq, migrations_applied, error_code, error_detail, last_report_at, claimed_at, staged_at, applying_at, updated_at, created_at',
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
      disk_free_mb: number | null;
      clock_skew_seconds: number | null;
      backup_verified_at: string | null;
      backup_ok: boolean | null;
      previous_release_id: string | null;
      rollback_block: string | null;
      upgrades_held_at: string | null;
    }
  >();

  if (restaurantIds.length > 0) {
    const instRes = await admin
      .from('restaurant_installations')
      .select(
        'id, restaurant_id, status, last_seen_at, last_checkin_at, host_label, current_release_id, desired_release_id, migrations_head, supabase_vendor_commit, disk_free_mb, clock_skew_seconds, backup_verified_at, backup_ok, previous_release_id, rollback_block, upgrades_held_at',
      )
      .in('restaurant_id', restaurantIds)
      .in('status', ['claimed', 'pending'])
      .order('created_at', { ascending: false });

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
          disk_free_mb: (row.disk_free_mb as number | null) ?? null,
          clock_skew_seconds: (row.clock_skew_seconds as number | null) ?? null,
          backup_verified_at: (row.backup_verified_at as string | null) ?? null,
          backup_ok: (row.backup_ok as boolean | null) ?? null,
          previous_release_id: (row.previous_release_id as string | null) ?? null,
          rollback_block: (row.rollback_block as string | null) ?? null,
          upgrades_held_at: (row.upgrades_held_at as string | null) ?? null,
        });
      }
    }
  }

  const releases: FleetReleaseDto[] = (releasesRes.data || []).map((r) => ({
    releaseId: r.release_id as string,
    webDigest: (r.web_digest as string | null) ?? null,
    releaseDigest: (r.release_digest as string | null) ?? null,
    migrationsHead: (r.migrations_head as string | null) ?? null,
    signed: Boolean(r.signed),
    withdrawnAt: (r.withdrawn_at as string | null) ?? null,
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
      diskFreeMb: inst?.disk_free_mb ?? null,
      clockSkewSeconds: inst?.clock_skew_seconds ?? null,
      backupVerifiedAt: inst?.backup_verified_at ?? null,
      backupOk: inst?.backup_ok ?? null,
      activeTask,
      latestTask,
      previousReleaseId: inst?.previous_release_id ?? null,
      rollbackBlock: inst?.rollback_block ?? null,
      upgradesHeld: Boolean(inst?.upgrades_held_at),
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
    failed: stores.filter(
      (s) => s.latestTask?.status === 'failed' || s.activeTask?.staleApplying,
    ).length,
  };

  // Newest first, so the first task seen for a store is its last try.
  const lastTryStatus = new Map<string, string>();
  for (const row of (tasksRes.data || []) as Array<{ rollout_id: string | null; restaurant_id: string; status: string }>) {
    const key = `${row.rollout_id}:${row.restaurant_id}`;
    if (row.rollout_id && !lastTryStatus.has(key)) lastTryStatus.set(key, row.status);
  }
  const currentReleaseByRestaurant = new Map(
    stores.map((s) => [s.restaurantId, releaseById.get(s.currentReleaseId ?? '')]),
  );

  const heldRestaurantIds = new Set(stores.filter((s) => s.upgradesHeld).map((s) => s.restaurantId));

  const rollouts: FleetRolloutDto[] = (rolloutsRes.data || []).map((r) => {
    const rawRings = Array.isArray(r.rings) ? (r.rings as FleetRolloutRing[]) : [];
    const target = releaseById.get(r.target_release_id as string);
    const rings: FleetRolloutRingProgress[] = rawRings.map((ring) => {
      const behind = ring.restaurantIds.filter(
        (id) => !target || !hasReachedRelease(currentReleaseByRestaurant.get(id), target),
      );
      return {
        ...ring,
        total: ring.restaurantIds.length,
        done: ring.restaurantIds.length - behind.length,
        held: behind.filter((id) => heldRestaurantIds.has(id)).length,
        failed: behind.filter((id) =>
          ['failed', 'rolled_back'].includes(lastTryStatus.get(`${r.id}:${id}`) ?? ''),
        ).length,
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

/** The registered releases among `releaseIds`, by id. */
export async function loadReleases(
  admin: SupabaseClient,
  releaseIds: Array<string | null>,
): Promise<Map<string, Release>> {
  const { data, error } = await admin
    .from('fleet_releases')
    .select('release_id, signed, withdrawn_at, created_at')
    .in('release_id', releaseIds.filter((id) => id !== null));
  if (error) throw new Error(`load releases: ${error.message}`);
  return new Map(
    data.map((r) => [
      r.release_id,
      { releaseId: r.release_id, signed: r.signed, withdrawnAt: r.withdrawn_at, createdAt: r.created_at },
    ]),
  );
}

type RingInstallation = {
  id: string;
  restaurant_id: string;
  current_release_id: string | null;
  upgrades_held_at: string | null;
};

/**
 * Of these stores, the ones a rollout still has to bring to `targetReleaseId`. Judged by the version
 * each store runs, so one that got there another way counts as done. Stores on hold are left out.
 */
export async function loadStoresBehindRelease(
  admin: SupabaseClient,
  restaurantIds: string[],
  targetReleaseId: string,
): Promise<{ restaurantId: string; installation: RingInstallation | null }[]> {
  const { data, error } = await admin
    .from('restaurant_installations')
    .select('id, restaurant_id, current_release_id, upgrades_held_at')
    .in('restaurant_id', restaurantIds)
    .eq('status', 'claimed');
  if (error) throw new Error(`load installations: ${error.message}`);
  const byRestaurant = new Map((data as RingInstallation[]).map((i) => [i.restaurant_id, i]));
  const releases = await loadReleases(admin, [
    targetReleaseId,
    ...data.map((i) => i.current_release_id as string | null),
  ]);
  const target = releases.get(targetReleaseId);
  return restaurantIds
    .map((restaurantId) => ({ restaurantId, installation: byRestaurant.get(restaurantId) ?? null }))
    .filter(
      ({ installation }) =>
        !installation?.upgrades_held_at &&
        (!target || !hasReachedRelease(releases.get(installation?.current_release_id ?? ''), target)),
    );
}

/**
 * Sole driver of a rollout: gives every store of the current ring that is behind a task, and moves to
 * the next ring once none is. Safe to call at any time; returns how many tasks it created.
 */
export async function advanceRollout(admin: SupabaseClient, rolloutId: string): Promise<number> {
  for (;;) {
    const { data: rollout, error } = await admin
      .from('fleet_rollouts')
      .select('current_ring, rings, target_release_id, created_by')
      .eq('id', rolloutId)
      .eq('status', 'active')
      .maybeSingle();
    if (error) throw new Error(`load rollout: ${error.message}`);
    if (!rollout) return 0;

    const rings = rollout.rings as FleetRolloutRing[];
    const ring = rings.find((r) => r.ring === rollout.current_ring);
    const behind = await loadStoresBehindRelease(
      admin,
      ring?.restaurantIds ?? [],
      rollout.target_release_id,
    );

    if (behind.length > 0) {
      let enqueued = 0;
      for (const { restaurantId, installation } of behind) {
        if (!installation) continue;
        const { error: insErr } = await admin.from('store_upgrade_tasks').insert({
          restaurant_id: restaurantId,
          installation_id: installation.id,
          rollout_id: rolloutId,
          ring: rollout.current_ring,
          kind: 'upgrade',
          target_release_id: rollout.target_release_id,
          from_release_id: installation.current_release_id,
          status: 'queued',
          phase: 'queued',
          request_id: crypto.randomUUID(),
          created_by: rollout.created_by,
        });
        // The store already has a task (one active per store); its end calls this again.
        if (insErr?.code === '23505') continue;
        if (insErr) throw new Error(`enqueue rollout task: ${insErr.message}`);
        await admin
          .from('restaurant_installations')
          .update({ desired_release_id: rollout.target_release_id })
          .eq('id', installation.id);
        enqueued += 1;
      }
      return enqueued;
    }

    const next = rings.find((r) => r.ring === rollout.current_ring + 1);
    const { data: moved, error: moveErr } = await admin
      .from('fleet_rollouts')
      .update({
        ...(next ? { current_ring: next.ring } : { status: 'completed' }),
        updated_at: new Date().toISOString(),
      })
      .eq('id', rolloutId)
      .eq('status', 'active')
      .eq('current_ring', rollout.current_ring)
      .select('id')
      .maybeSingle();
    if (moveErr) throw new Error(`advance rollout: ${moveErr.message}`);
    if (!moved || !next) return 0;
  }
}

const PAUSE_REASONS: Record<TerminalTaskStatus, string> = {
  committed: '已回滚',
  rolled_back: '升级失败，已自动退回',
  failed: '升级失败',
  cancelled: '的升级任务被取消',
};

/**
 * Called when a store's task ends, whoever created it: an upgrade that succeeded moves the rollouts the
 * store has been reached by; anything else pauses them until the operator continues.
 */
export async function reconcileRolloutsAfterTask(
  admin: SupabaseClient,
  task: { restaurantId: string; kind: UpgradeTaskKind; status: TerminalTaskStatus },
): Promise<void> {
  const { data: rollouts, error } = await admin
    .from('fleet_rollouts')
    .select('id, current_ring, rings')
    .eq('status', 'active');
  if (error) throw new Error(`load active rollouts: ${error.message}`);

  for (const rollout of rollouts) {
    const reached = (rollout.rings as FleetRolloutRing[]).some(
      (r) => r.ring <= rollout.current_ring && r.restaurantIds.includes(task.restaurantId),
    );
    if (!reached) continue;
    if (task.kind === 'upgrade' && task.status === 'committed') {
      await advanceRollout(admin, rollout.id);
      continue;
    }
    await admin
      .from('fleet_rollouts')
      .update({
        status: 'paused',
        pause_reason: `Ring ${rollout.current_ring} 有门店${PAUSE_REASONS[task.status]}，已自动暂停`,
        updated_at: new Date().toISOString(),
      })
      .eq('id', rollout.id)
      .eq('status', 'active');
  }
}
