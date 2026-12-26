-- Withdraw a published release: it stays on record but can no longer be dispatched.

alter table public.fleet_releases
  add column if not exists withdrawn_at timestamptz;
