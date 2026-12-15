-- Add unique login_name to chain_owner_accounts for username-based central boss login.

ALTER TABLE public.chain_owner_accounts
  ADD COLUMN IF NOT EXISTS login_name text NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_chain_owner_accounts_login_name_unique
  ON public.chain_owner_accounts (lower(login_name))
  WHERE login_name IS NOT NULL;
