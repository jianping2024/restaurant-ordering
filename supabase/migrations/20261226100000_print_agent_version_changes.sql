-- Every version a paired agent has reported, so a past problem can be matched to the version running then.
-- The trigger is the only writer; print_agent_devices.agent_version stays the current version.

create table public.print_agent_version_changes (
  id bigint generated always as identity primary key,
  device_id uuid not null references public.print_agent_devices (id) on delete cascade,
  -- Null: the first version this device ever reported.
  from_version text,
  to_version text not null,
  changed_at timestamptz not null default now()
);

create index print_agent_version_changes_device_idx
  on public.print_agent_version_changes (device_id, changed_at desc);

-- Read through the store-scoped device list on the server only.
alter table public.print_agent_version_changes enable row level security;
revoke all on public.print_agent_version_changes from anon, authenticated;

create function public.record_print_agent_version_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.print_agent_version_changes (device_id, from_version, to_version)
  values (new.id, old.agent_version, new.agent_version);
  return null;
end;
$$;

revoke all on function public.record_print_agent_version_change() from public, anon, authenticated;

create trigger print_agent_devices_version_change
  after update of agent_version on public.print_agent_devices
  for each row
  when (new.agent_version is not null and new.agent_version is distinct from old.agent_version)
  execute function public.record_print_agent_version_change();
