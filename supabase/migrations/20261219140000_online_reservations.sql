-- Online reservation requests (docs/google-reservation-plan.zh.md §5–§8).
-- Guests leave party size + date/slot + contact; staff see them live on the dashboard
-- and contact the guest. No capacity, no auto-confirm.
-- Idempotent so a later `db push` after a local psql apply re-runs cleanly.

-- 1. Pro add-on `online_reservation` (月 10 欧 / 年 120 欧; editable in Ops Pro settings).
ALTER TABLE public.pro_feature_products
  DROP CONSTRAINT IF EXISTS pro_feature_products_feature_key_check;

ALTER TABLE public.pro_feature_products
  ADD CONSTRAINT pro_feature_products_feature_key_check
  CHECK (
    feature_key = ANY (
      ARRAY[
        'value_analytics'::text,
        'abnormal_ops'::text,
        'operation_logs'::text,
        'menu_dish_video'::text,
        'menu_dish_list_video'::text,
        'online_reservation'::text
      ]
    )
  );

ALTER TABLE public.restaurant_pro_feature_grants
  DROP CONSTRAINT IF EXISTS restaurant_pro_feature_grants_feature_key_check;

ALTER TABLE public.restaurant_pro_feature_grants
  ADD CONSTRAINT restaurant_pro_feature_grants_feature_key_check
  CHECK (
    feature_key = ANY (
      ARRAY[
        'value_analytics'::text,
        'abnormal_ops'::text,
        'operation_logs'::text,
        'menu_dish_video'::text,
        'menu_dish_list_video'::text,
        'online_reservation'::text
      ]
    )
  );

INSERT INTO public.pro_feature_products (feature_key, price_month_eur, price_year_eur, active)
VALUES ('online_reservation', 10, 120, true)
ON CONFLICT (feature_key) DO NOTHING;

-- 2. Store settings: slot rules (settings.reservations.manage) and the online pause switch
--    (dashboard.reservations.online.manage) live in separate columns — different writers.
ALTER TABLE public.restaurants
  ADD COLUMN IF NOT EXISTS reservation_settings jsonb NOT NULL DEFAULT jsonb_build_object(
    'slot_interval_minutes', 30,
    'last_slot_before_close_minutes', 60,
    'booking_window_days', 90,
    'large_party_hint_size', 9
  );

ALTER TABLE public.restaurants
  ADD COLUMN IF NOT EXISTS reservation_online_paused boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.restaurants.reservation_settings IS
  'Online reservation slot rules {slot_interval_minutes, last_slot_before_close_minutes, booking_window_days, large_party_hint_size}; hours = business_hours, zone = timezone.';
COMMENT ON COLUMN public.restaurants.reservation_online_paused IS
  'Staff pause of the guest reservation link (在线订座已暂停). Phone bookings unaffected.';

-- 3. Requests.
CREATE TABLE IF NOT EXISTS public.reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants (id) ON DELETE CASCADE,
  reservation_date date NOT NULL,
  slot_time text NOT NULL CHECK (slot_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  party_size integer NOT NULL CHECK (party_size BETWEEN 1 AND 99),
  -- Guest PII: null after the 90-day scrub (party / slot / source kept).
  guest_name text NULL,
  guest_phone text NULL CHECK (guest_phone IS NULL OR guest_phone ~ '^\+[1-9][0-9]{7,14}$'),
  guest_email text NULL,
  guest_locale text NOT NULL CHECK (guest_locale IN ('pt', 'en', 'zh')),
  guest_note text NULL,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'confirmed', 'declined')),
  merchant_note text NULL,
  handled_by_user_id uuid NULL REFERENCES auth.users (id) ON DELETE SET NULL,
  -- Display snapshot at handling time (same idea as table_sessions.opened_by_name).
  handled_by_name text NULL,
  handled_at timestamptz NULL,
  source text NULL CHECK (source IS NULL OR source ~ '^[a-z0-9_-]{1,32}$'),
  client_request_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reservations_restaurant_client_request_unique UNIQUE (restaurant_id, client_request_id)
);

CREATE INDEX IF NOT EXISTS reservations_restaurant_date_idx
  ON public.reservations (restaurant_id, reservation_date);
CREATE INDEX IF NOT EXISTS reservations_restaurant_status_created_idx
  ON public.reservations (restaurant_id, status, created_at);
CREATE INDEX IF NOT EXISTS reservations_restaurant_phone_date_idx
  ON public.reservations (restaurant_id, guest_phone, reservation_date);

ALTER TABLE public.reservations REPLICA IDENTITY FULL;
ALTER TABLE public.reservations ENABLE ROW LEVEL SECURITY;

-- SELECT only (Realtime CDC carries guest phone): staff with the view capability, or the
-- store's backend admin (owner_id). No anon access; writes go through service-role APIs.
DROP POLICY IF EXISTS reservations_staff_select ON public.reservations;
CREATE POLICY reservations_staff_select
  ON public.reservations
  FOR SELECT
  TO authenticated
  USING (
    restaurant_id IN (SELECT public.auth_owned_restaurant_ids())
    OR public.staff_has_restaurant_permission(
      restaurant_id,
      ARRAY['dashboard.reservations.view']::text[]
    )
  );

REVOKE ALL ON TABLE public.reservations FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.reservations FROM authenticated;
GRANT SELECT ON TABLE public.reservations TO authenticated;
GRANT ALL ON TABLE public.reservations TO service_role;

COMMENT ON TABLE public.reservations IS
  'Guest online reservation requests (人数/时段/联系方式). Staff confirm by phone/WhatsApp; no capacity. Writes: service role only.';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'reservations'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.reservations;
    END IF;
  END IF;
END $$;

-- 4. Sole guest write: idempotent on client_request_id, ≤ 2 requests per phone per store per
--    reservation day, and scrub this store's guest PII older than 90 days in the same
--    transaction (no cron). Slot / Pro / pause checks happen in the API before this call.
CREATE OR REPLACE FUNCTION public.create_reservation(
  p_restaurant_id uuid,
  p_client_request_id uuid,
  p_reservation_date date,
  p_slot_time text,
  p_party_size integer,
  p_guest_name text,
  p_guest_phone text,
  p_guest_email text,
  p_guest_locale text,
  p_guest_note text,
  p_source text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c_phone_daily_cap constant integer := 2;
  c_pii_retention constant interval := interval '90 days';
  v_id uuid;
  v_count integer;
BEGIN
  SELECT r.id INTO v_id
  FROM public.reservations r
  WHERE r.restaurant_id = p_restaurant_id
    AND r.client_request_id = p_client_request_id;
  IF v_id IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'duplicate', 'id', v_id);
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended(
      'reservation:' || p_restaurant_id::text || ':' || p_guest_phone || ':' || p_reservation_date::text,
      0
    )
  );

  SELECT count(*) INTO v_count
  FROM public.reservations r
  WHERE r.restaurant_id = p_restaurant_id
    AND r.guest_phone = p_guest_phone
    AND r.reservation_date = p_reservation_date;
  IF v_count >= c_phone_daily_cap THEN
    RETURN jsonb_build_object('status', 'phone_limit');
  END IF;

  INSERT INTO public.reservations (
    restaurant_id,
    client_request_id,
    reservation_date,
    slot_time,
    party_size,
    guest_name,
    guest_phone,
    guest_email,
    guest_locale,
    guest_note,
    source
  )
  VALUES (
    p_restaurant_id,
    p_client_request_id,
    p_reservation_date,
    p_slot_time,
    p_party_size,
    p_guest_name,
    p_guest_phone,
    p_guest_email,
    p_guest_locale,
    p_guest_note,
    p_source
  )
  ON CONFLICT (restaurant_id, client_request_id) DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    SELECT r.id INTO v_id
    FROM public.reservations r
    WHERE r.restaurant_id = p_restaurant_id
      AND r.client_request_id = p_client_request_id;
    RETURN jsonb_build_object('status', 'duplicate', 'id', v_id);
  END IF;

  UPDATE public.reservations r
  SET guest_name = NULL,
      guest_phone = NULL,
      guest_email = NULL,
      guest_note = NULL,
      merchant_note = NULL,
      updated_at = now()
  WHERE r.restaurant_id = p_restaurant_id
    AND r.guest_phone IS NOT NULL
    AND r.created_at < now() - c_pii_retention;

  RETURN jsonb_build_object('status', 'created', 'id', v_id);
END;
$$;

COMMENT ON FUNCTION public.create_reservation(uuid, uuid, date, text, integer, text, text, text, text, text, text) IS
  'Sole guest reservation insert: idempotent client_request_id, ≤2 per phone/store/day, scrubs store PII > 90 days in the same transaction.';

REVOKE ALL ON FUNCTION public.create_reservation(uuid, uuid, date, text, integer, text, text, text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_reservation(uuid, uuid, date, text, integer, text, text, text, text, text, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_reservation(uuid, uuid, date, text, integer, text, text, text, text, text, text) TO service_role;
