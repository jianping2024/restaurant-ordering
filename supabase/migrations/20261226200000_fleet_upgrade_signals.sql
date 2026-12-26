-- Minimal Realtime doorbell for Ops /ops/upgrades (mirrors menu_catalog_signals).
-- Contains ZERO store/PII/secret fields; clients only re-fetch GET /api/ops/upgrades
-- through requirePlatformAdmin() when bumped_at updates.

create table if not exists public.fleet_upgrade_signals (
  id integer primary key check (id = 1),
  version bigint not null default 0,
  bumped_at timestamptz not null default now()
);

insert into public.fleet_upgrade_signals (id, version, bumped_at)
values (1, 0, now())
on conflict (id) do nothing;

alter table public.fleet_upgrade_signals enable row level security;

drop policy if exists fleet_upgrade_signals_authenticated_select on public.fleet_upgrade_signals;
create policy fleet_upgrade_signals_authenticated_select
  on public.fleet_upgrade_signals
  for select
  to authenticated
  using (true);

revoke all on table public.fleet_upgrade_signals from anon;
revoke insert, update, delete on table public.fleet_upgrade_signals from authenticated;
grant select on table public.fleet_upgrade_signals to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1
       from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'fleet_upgrade_signals'
     ) then
    alter publication supabase_realtime add table public.fleet_upgrade_signals;
  end if;
end $$;
