-- Enforce confirmed-only table assignment invariant:
-- 1. Clean any legacy reservation_tables rows attached to non-confirmed reservations.
-- 2. Update assign_reservation_tables RPC so only status = 'confirmed' may hold tables
--    and overlap checks only consider confirmed reservations.

DELETE FROM public.reservation_tables rt
USING public.reservations r
WHERE rt.reservation_id = r.id
  AND rt.restaurant_id = r.restaurant_id
  AND r.status <> 'confirmed';

CREATE OR REPLACE FUNCTION public.assign_reservation_tables(
  p_restaurant_id uuid,
  p_reservation_id uuid,
  p_table_ids uuid[],
  p_start_at timestamptz,
  p_end_at timestamptz,
  p_duration_minutes integer,
  p_update_duration boolean,
  p_actor_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status text;
  v_table_ids uuid[];
  v_valid_count integer;
  v_takeaway_count integer;
  v_range tstzrange;
  v_conflicts jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(
    hashtextextended('reservation_tables:' || p_restaurant_id::text, 0)
  );

  SELECT r.status INTO v_status
  FROM public.reservations r
  WHERE r.restaurant_id = p_restaurant_id
    AND r.id = p_reservation_id
  FOR UPDATE;

  IF v_status IS NULL THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  IF v_status <> 'confirmed' THEN
    RETURN jsonb_build_object('status', 'not_confirmed');
  END IF;

  IF p_start_at IS NULL OR p_end_at IS NULL OR p_end_at <= p_start_at THEN
    RETURN jsonb_build_object('status', 'invalid_range');
  END IF;

  IF p_update_duration AND p_duration_minutes IS NOT NULL AND (p_duration_minutes < 15 OR p_duration_minutes > 720) THEN
    RETURN jsonb_build_object('status', 'invalid_duration');
  END IF;

  SELECT COALESCE(array_agg(DISTINCT t_id), ARRAY[]::uuid[])
    INTO v_table_ids
  FROM unnest(COALESCE(p_table_ids, ARRAY[]::uuid[])) AS t_id
  WHERE t_id IS NOT NULL;

  IF array_length(v_table_ids, 1) IS NOT NULL THEN
    SELECT count(*) INTO v_valid_count
    FROM public.restaurant_tables rt
    WHERE rt.restaurant_id = p_restaurant_id
      AND rt.id = ANY(v_table_ids)
      AND rt.deleted_at IS NULL;

    IF v_valid_count <> array_length(v_table_ids, 1) THEN
      RETURN jsonb_build_object('status', 'invalid_table');
    END IF;

    SELECT count(*) INTO v_takeaway_count
    FROM public.restaurant_table_group_members gm
    JOIN public.restaurant_table_groups g
      ON g.id = gm.group_id
     AND g.restaurant_id = p_restaurant_id
    WHERE gm.restaurant_id = p_restaurant_id
      AND gm.table_id = ANY(v_table_ids)
      AND g.is_takeaway = true;

    IF v_takeaway_count > 0 THEN
      RETURN jsonb_build_object('status', 'takeaway_table');
    END IF;

    v_range := tstzrange(p_start_at, p_end_at, '[)');

    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'table_id', rt.table_id,
          'reservation_id', rt.reservation_id,
          'reservation_date', r.reservation_date,
          'slot_time', r.slot_time,
          'party_size', r.party_size
        )
        ORDER BY r.reservation_date, r.slot_time
      ),
      '[]'::jsonb
    )
    INTO v_conflicts
    FROM public.reservation_tables rt
    JOIN public.reservations r
      ON r.id = rt.reservation_id
     AND r.restaurant_id = p_restaurant_id
    WHERE rt.restaurant_id = p_restaurant_id
      AND rt.table_id = ANY(v_table_ids)
      AND rt.reservation_id <> p_reservation_id
      AND r.status = 'confirmed'
      AND rt.occupied_range && v_range;

    IF jsonb_array_length(v_conflicts) > 0 THEN
      RETURN jsonb_build_object('status', 'conflict', 'conflicts', v_conflicts);
    END IF;
  END IF;

  DELETE FROM public.reservation_tables
  WHERE restaurant_id = p_restaurant_id
    AND reservation_id = p_reservation_id;

  IF array_length(v_table_ids, 1) IS NOT NULL THEN
    INSERT INTO public.reservation_tables (
      restaurant_id,
      reservation_id,
      table_id,
      occupied_range,
      assigned_by_user_id,
      assigned_at
    )
    SELECT
      p_restaurant_id,
      p_reservation_id,
      t_id,
      tstzrange(p_start_at, p_end_at, '[)'),
      p_actor_user_id,
      now()
    FROM unnest(v_table_ids) AS t_id;
  END IF;

  UPDATE public.reservations
  SET duration_minutes = CASE WHEN p_update_duration THEN p_duration_minutes ELSE duration_minutes END,
      updated_at = now()
  WHERE restaurant_id = p_restaurant_id
    AND id = p_reservation_id;

  RETURN jsonb_build_object('status', 'assigned', 'table_ids', to_jsonb(v_table_ids));
END;
$$;

COMMENT ON FUNCTION public.assign_reservation_tables(uuid, uuid, uuid[], timestamptz, timestamptz, integer, boolean, uuid) IS
  'Sole atomic table-assignment writer for confirmed reservations: per-store advisory lock, same-store & non-takeaway checks, tstzrange overlap check.';

REVOKE ALL ON FUNCTION public.assign_reservation_tables(uuid, uuid, uuid[], timestamptz, timestamptz, integer, boolean, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.assign_reservation_tables(uuid, uuid, uuid[], timestamptz, timestamptz, integer, boolean, uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_reservation_tables(uuid, uuid, uuid[], timestamptz, timestamptz, integer, boolean, uuid) TO service_role;
