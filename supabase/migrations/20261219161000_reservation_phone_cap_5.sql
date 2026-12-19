-- Bump per-phone per-store per-day guest reservation cap from 2 to 5.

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
  c_phone_daily_cap constant integer := 5;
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
  'Sole guest reservation insert: idempotent client_request_id, ≤5 per phone/store/day, scrubs store PII > 90 days in the same transaction.';
