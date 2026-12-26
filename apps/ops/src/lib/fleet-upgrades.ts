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

export async function loadFleetUpgradesOverview(
  admin: SupabaseClient,
): Promise<FleetUpgradesOverview> {
  const nowMs = Date.now();

  const [restaurantsRes, releasesRes, tasksRes] = await Promise.all([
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
        'id, restaurant_id, kind, target_release_id, from_release_id, status, phase, progress_pct, attempt_id, seq, elapsed_seconds, migrations_applied, error_code, error_detail, last_report_at, updated_at, created_at',
      )
      .order('created_at', { ascending: false })
      .limit(300),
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

  return {
    summary,
    stores,
    releases,
    offlineThresholdMinutes: FLEET_OFFLINE_THRESHOLD_MS / 60_000,
  };
}
