-- Chain owner -> external client links (oulin mini program), plus the real data-sync timestamp.
-- Service-role only: no anon/authenticated policies. Design: docs/technical/chain-boss-oulin-miniprogram-design.zh.md

-- One live binding code per owner; only the hash is stored.
CREATE TABLE IF NOT EXISTS public.chain_owner_link_codes (
  owner_user_id uuid PRIMARY KEY REFERENCES public.chain_owner_accounts(user_id) ON DELETE CASCADE,
  code_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- id is the opaque linkId held by the partner server.
CREATE TABLE IF NOT EXISTS public.chain_owner_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES public.chain_owner_accounts(user_id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NULL,
  revoked_at timestamptz NULL
);

CREATE INDEX IF NOT EXISTS idx_chain_owner_links_owner
  ON public.chain_owner_links (owner_user_id) WHERE revoked_at IS NULL;

ALTER TABLE public.chain_owner_link_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chain_owner_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.chain_owner_link_codes, public.chain_owner_links FROM anon, authenticated;
GRANT ALL ON public.chain_owner_link_codes, public.chain_owner_links TO service_role;

-- last_checkin_at is written by license check-in too, so it cannot prove data sync works.
ALTER TABLE public.restaurant_installations
  ADD COLUMN IF NOT EXISTS last_chain_sync_at timestamptz NULL;

-- Consume a code and create a link atomically. Any raised error rolls back, so the code stays usable.
CREATE OR REPLACE FUNCTION public.claim_chain_owner_link(p_code_hash text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner uuid;
  v_disabled_at timestamptz;
  v_link_id uuid;
BEGIN
  DELETE FROM chain_owner_link_codes
  WHERE code_hash = p_code_hash AND expires_at > now()
  RETURNING owner_user_id INTO v_owner;
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'code_invalid';
  END IF;

  SELECT disabled_at INTO v_disabled_at
  FROM chain_owner_accounts WHERE user_id = v_owner FOR UPDATE;
  IF v_disabled_at IS NOT NULL THEN
    RAISE EXCEPTION 'owner_disabled';
  END IF;

  IF (SELECT count(*) FROM chain_owner_links
      WHERE owner_user_id = v_owner AND revoked_at IS NULL) >= 5 THEN
    RAISE EXCEPTION 'link_limit';
  END IF;

  INSERT INTO chain_owner_links (owner_user_id) VALUES (v_owner) RETURNING id INTO v_link_id;
  RETURN v_link_id;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_chain_owner_link(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_chain_owner_link(text) TO service_role;
