-- Fleet upgrade platform (P0): heartbeat/telemetry on restaurant_installations,
-- signed OCI release registry, and store_upgrade_tasks with L1-L4 concurrency locks.
-- Sole store-machine identity remains public.restaurant_installations (no shadow table).

alter table public.restaurant_installations
  add column if not exists last_seen_at timestamptz,
  add column if not exists host_label text,
  add column if not exists current_release_id text,
  add column if not exists desired_release_id text,
  add column if not exists migrations_head text,
  add column if not exists supabase_vendor_commit text,
  add column if not exists fiscal_agent_min_version text,
  add column if not exists last_upgrade_elapsed_seconds integer,
  add column if not exists disk_free_mb integer,
  add column if not exists clock_skew_seconds integer,
  add column if not exists backup_verified_at timestamptz,
  add column if not exists backup_ok boolean;

create table if not exists public.fleet_releases (
  release_id text primary key,
  web_digest text,
  release_digest text,
  migrations_head text,
  rollback_compatible_to text,
  print_agent_min_version text,
  signed boolean not null default true,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.fleet_releases enable row level security;

create table if not exists public.store_upgrade_tasks (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  installation_id uuid references public.restaurant_installations(id) on delete set null,
  kind text not null check (kind in ('upgrade', 'rollback', 'restore_backup')),
  target_release_id text not null,
  from_release_id text,
  status text not null check (
    status in (
      'queued',
      'downloading',
      'staged',
      'applying',
      'committed',
      'rolled_back',
      'failed',
      'cancelled'
    )
  ),
  phase text,
  progress_pct integer not null default 0 check (progress_pct >= 0 and progress_pct <= 100),
  attempt_id uuid not null default gen_random_uuid(),
  seq integer not null default 0,
  request_id text unique,
  elapsed_seconds integer,
  migrations_applied boolean not null default false,
  error_code text,
  error_detail text,
  last_report_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- L1: at most one active upgrade/rollback task per restaurant at any moment.
create unique index if not exists store_upgrade_tasks_one_active_per_restaurant_idx
  on public.store_upgrade_tasks (restaurant_id)
  where status in ('queued', 'downloading', 'staged', 'applying');

create index if not exists store_upgrade_tasks_restaurant_created_idx
  on public.store_upgrade_tasks (restaurant_id, created_at desc);

alter table public.store_upgrade_tasks enable row level security;

-- Revoke direct access from anon/authenticated; access is service_role / Ops API only.
revoke all on table public.fleet_releases from anon, authenticated;
revoke all on table public.store_upgrade_tasks from anon, authenticated;
