-- Phase 5: Real Apple Wallet (.pkpass) digital membership cards.
-- Adds Apple PassKit columns to customer_wallet_passes and atomic RPCs for
-- issuing, device registration/unregistration, and refresh push coordination.
-- Google Wallet (google_object_id) stays deferred.

ALTER TABLE public.customer_wallet_passes
  ADD COLUMN IF NOT EXISTS apple_serial_number text UNIQUE,
  ADD COLUMN IF NOT EXISTS apple_auth_token_hash text,
  ADD COLUMN IF NOT EXISTS apple_push_tokens jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS last_synced_at timestamptz;

COMMENT ON COLUMN public.customer_wallet_passes.apple_serial_number IS
  'Apple .pkpass serialNumber (unique across platform). Assigned once when an apple row is created.';
COMMENT ON COLUMN public.customer_wallet_passes.apple_auth_token_hash IS
  'SHA-256 of the PassKit Web Service authenticationToken (derived from store customer key + pass id; plaintext never stored).';
COMMENT ON COLUMN public.customer_wallet_passes.apple_push_tokens IS
  'JSON array of { device_id, push_token } registered via PassKit Web Service. Actual APNs push is sent by Central Ops / Cloud.';
COMMENT ON COLUMN public.customer_wallet_passes.last_synced_at IS
  'Last time this pass was flagged as updated for Apple Wallet PassKit Web Service polling (passesUpdatedSince).';

CREATE INDEX IF NOT EXISTS customer_wallet_passes_apple_serial_idx
  ON public.customer_wallet_passes (restaurant_id, apple_serial_number)
  WHERE platform = 'apple' AND apple_serial_number IS NOT NULL;

CREATE INDEX IF NOT EXISTS customer_wallet_passes_apple_customer_idx
  ON public.customer_wallet_passes (restaurant_id, customer_id)
  WHERE platform = 'apple';

-- Ensure an active Apple Wallet pass row for an active member; return its id.
CREATE OR REPLACE FUNCTION public.ensure_customer_apple_pass(
  p_restaurant_id uuid,
  p_customer_id uuid,
  p_new_id uuid,
  p_new_token_hash text,
  p_new_serial_number text,
  p_new_auth_token_hash text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO public.customer_wallet_passes (
    id,
    restaurant_id,
    customer_id,
    platform,
    pass_token_hash,
    apple_serial_number,
    apple_auth_token_hash,
    last_synced_at
  )
  SELECT
    p_new_id,
    c.restaurant_id,
    c.id,
    'apple',
    p_new_token_hash,
    p_new_serial_number,
    p_new_auth_token_hash,
    now()
  FROM public.customers c
  WHERE c.restaurant_id = p_restaurant_id
    AND c.id = p_customer_id
    AND c.enrollment_status = 'member'
    AND c.status = 'active'
  ON CONFLICT (customer_id, platform) WHERE revoked_at IS NULL DO NOTHING;

  SELECT w.id INTO v_id
  FROM public.customer_wallet_passes w
  WHERE w.restaurant_id = p_restaurant_id
    AND w.customer_id = p_customer_id
    AND w.platform = 'apple'
    AND w.revoked_at IS NULL;

  RETURN v_id;
END;
$$;

-- Register an iOS device push token for an Apple Wallet pass.
-- Returns: 'created' | 'ok' | 'unauthorized' | 'not_found'
CREATE OR REPLACE FUNCTION public.register_apple_pass_device(
  p_restaurant_id uuid,
  p_serial_number text,
  p_auth_token_hash text,
  p_device_id text,
  p_push_token text
) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_row public.customer_wallet_passes%ROWTYPE;
  v_exists boolean;
  v_next jsonb;
BEGIN
  SELECT * INTO v_row
  FROM public.customer_wallet_passes w
  WHERE w.restaurant_id = p_restaurant_id
    AND w.platform = 'apple'
    AND w.apple_serial_number = p_serial_number
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;

  IF v_row.apple_auth_token_hash IS NULL OR v_row.apple_auth_token_hash <> p_auth_token_hash THEN
    RETURN 'unauthorized';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(coalesce(v_row.apple_push_tokens, '[]'::jsonb)) AS elem
    WHERE elem->>'device_id' = p_device_id
  ) INTO v_exists;

  SELECT coalesce(
    jsonb_agg(elem) FILTER (WHERE elem->>'device_id' <> p_device_id),
    '[]'::jsonb
  ) || jsonb_build_array(jsonb_build_object('device_id', p_device_id, 'push_token', p_push_token))
  INTO v_next
  FROM jsonb_array_elements(coalesce(v_row.apple_push_tokens, '[]'::jsonb)) AS elem;

  UPDATE public.customer_wallet_passes
  SET apple_push_tokens = v_next,
      updated_at = now()
  WHERE id = v_row.id;

  IF v_exists THEN
    RETURN 'ok';
  END IF;
  RETURN 'created';
END;
$$;

-- Unregister an iOS device from an Apple Wallet pass.
-- Returns: 'ok' | 'unauthorized' | 'not_found'
CREATE OR REPLACE FUNCTION public.unregister_apple_pass_device(
  p_restaurant_id uuid,
  p_serial_number text,
  p_auth_token_hash text,
  p_device_id text
) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_row public.customer_wallet_passes%ROWTYPE;
  v_next jsonb;
BEGIN
  SELECT * INTO v_row
  FROM public.customer_wallet_passes w
  WHERE w.restaurant_id = p_restaurant_id
    AND w.platform = 'apple'
    AND w.apple_serial_number = p_serial_number
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;

  IF v_row.apple_auth_token_hash IS NULL OR v_row.apple_auth_token_hash <> p_auth_token_hash THEN
    RETURN 'unauthorized';
  END IF;

  SELECT coalesce(
    jsonb_agg(elem) FILTER (WHERE elem->>'device_id' <> p_device_id),
    '[]'::jsonb
  )
  INTO v_next
  FROM jsonb_array_elements(coalesce(v_row.apple_push_tokens, '[]'::jsonb)) AS elem;

  UPDATE public.customer_wallet_passes
  SET apple_push_tokens = v_next,
      updated_at = now()
  WHERE id = v_row.id;

  RETURN 'ok';
END;
$$;

-- Mark a customer's Apple pass(es) as updated and return all push tokens to notify.
-- When p_include_revoked is true (after card loss / email change / anonymize), also returns
-- revoked passes that still hold tokens so callers can push one final "voided" card update.
CREATE OR REPLACE FUNCTION public.touch_customer_apple_passes(
  p_restaurant_id uuid,
  p_customer_id uuid,
  p_include_revoked boolean DEFAULT false
) RETURNS TABLE (pass_id uuid, push_tokens text[])
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  RETURN QUERY
  WITH updated AS (
    UPDATE public.customer_wallet_passes w
    SET last_synced_at = now(),
        updated_at = now()
    WHERE w.restaurant_id = p_restaurant_id
      AND w.customer_id = p_customer_id
      AND w.platform = 'apple'
      AND (p_include_revoked OR w.revoked_at IS NULL)
      AND jsonb_array_length(coalesce(w.apple_push_tokens, '[]'::jsonb)) > 0
    RETURNING w.id, w.apple_push_tokens
  )
  SELECT
    u.id AS pass_id,
    coalesce(
      (
        SELECT array_agg(DISTINCT elem->>'push_token')
        FROM jsonb_array_elements(coalesce(u.apple_push_tokens, '[]'::jsonb)) AS elem
        WHERE coalesce(elem->>'push_token', '') <> ''
      ),
      '{}'::text[]
    ) AS push_tokens
  FROM updated u;
END;
$$;

-- Clear push tokens on revoked Apple passes after the final voided-card push attempt.
CREATE OR REPLACE FUNCTION public.clear_apple_pass_push_tokens(
  p_restaurant_id uuid,
  p_pass_ids uuid[]
) RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  UPDATE public.customer_wallet_passes
  SET apple_push_tokens = '[]'::jsonb,
      updated_at = now()
  WHERE restaurant_id = p_restaurant_id
    AND platform = 'apple'
    AND revoked_at IS NOT NULL
    AND id = ANY(coalesce(p_pass_ids, '{}'::uuid[]));
$$;

REVOKE ALL ON FUNCTION public.ensure_customer_apple_pass(uuid, uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_customer_apple_pass(uuid, uuid, uuid, text, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.register_apple_pass_device(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_apple_pass_device(uuid, text, text, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.unregister_apple_pass_device(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.unregister_apple_pass_device(uuid, text, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.touch_customer_apple_passes(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.touch_customer_apple_passes(uuid, uuid, boolean) TO service_role;

REVOKE ALL ON FUNCTION public.clear_apple_pass_push_tokens(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.clear_apple_pass_push_tokens(uuid, uuid[]) TO service_role;
