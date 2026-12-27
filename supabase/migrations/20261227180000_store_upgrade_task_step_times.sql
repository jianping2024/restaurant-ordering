-- When a store reached each step of its task, by the server clock. Ops derives waiting, download and
-- switch time from these plus created_at and updated_at (a finished task is not updated again).
alter table public.store_upgrade_tasks
  add column if not exists claimed_at timestamptz,
  add column if not exists staged_at timestamptz,
  add column if not exists applying_at timestamptz;
