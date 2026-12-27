-- What each store reports about going back to its previous version, and the hold a rollback leaves.
-- fleet_releases.rollback_compatible_to is no longer read: the store judges this from its own database.
alter table public.restaurant_installations
  add column if not exists previous_release_id text,
  add column if not exists rollback_block text,
  add column if not exists upgrades_held_at timestamptz;

comment on column public.restaurant_installations.previous_release_id is
  'Version the store can return to, as it reports; null when it has none or its agent does not report it yet.';
comment on column public.restaurant_installations.rollback_block is
  'Why the store cannot return to it right now (code from rollback.sh --check); null when it can.';
comment on column public.restaurant_installations.upgrades_held_at is
  'Set when an operator rolls the store back; no upgrade is sent until the operator clears it.';
