-- Add force_apply flag to store_upgrade_tasks so Ops admins can explicitly
-- bypass the active-dining-session window for immediate upgrades.

alter table public.store_upgrade_tasks
  add column if not exists force_apply boolean not null default false;
