-- Fleet upgrade platform (P2): canary ring rollouts + auto-pause/advance.
-- Access is service_role / Ops API only (matches fleet_releases and store_upgrade_tasks).

create table if not exists public.fleet_rollouts (
  id uuid primary key default gen_random_uuid(),
  target_release_id text not null references public.fleet_releases(release_id) on delete restrict,
  status text not null check (status in ('active', 'paused', 'completed', 'aborted')) default 'active',
  current_ring integer not null default 0 check (current_ring >= 0),
  rings jsonb not null default '[]'::jsonb,
  pause_reason text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists fleet_rollouts_created_idx
  on public.fleet_rollouts (created_at desc);

alter table public.fleet_rollouts enable row level security;
revoke all on table public.fleet_rollouts from anon, authenticated;

alter table public.store_upgrade_tasks
  add column if not exists rollout_id uuid references public.fleet_rollouts(id) on delete set null,
  add column if not exists ring integer;

create index if not exists store_upgrade_tasks_rollout_ring_idx
  on public.store_upgrade_tasks (rollout_id, ring)
  where rollout_id is not null;
