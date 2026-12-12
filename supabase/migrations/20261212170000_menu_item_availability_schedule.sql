-- Dish availability schedule:
-- 1. menu_items.blocked_availability jsonb NOT NULL DEFAULT '[]'
--    Stores ONLY blocked { calendar_kind: 'weekday'|'weekend'|'holiday', time_slot_id: uuid } pairs.
--    Empty array = all served (default). Replaces single-select menu_items.time_slot_id.
-- 2. menu_item_buffet_prices.blocked_availability jsonb NULL
--    NULL = inherit menu_items.blocked_availability; [] = explicitly all served for this buffet;
--    non-empty array = explicitly blocked pairs for this buffet.
-- 3. AFTER DELETE trigger on buffet_time_slots strips deleted slot IDs from both tables.

ALTER TABLE public.menu_items
  ADD COLUMN IF NOT EXISTS blocked_availability jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.menu_items
  DROP CONSTRAINT IF EXISTS menu_items_blocked_availability_is_array;
ALTER TABLE public.menu_items
  ADD CONSTRAINT menu_items_blocked_availability_is_array
  CHECK (jsonb_typeof(blocked_availability) = 'array');

COMMENT ON COLUMN public.menu_items.blocked_availability IS
  'Default blocked (calendar_kind, time_slot_id) pairs for this dish (weekday|weekend|holiday). Empty array = all served.';

ALTER TABLE public.menu_item_buffet_prices
  ADD COLUMN IF NOT EXISTS blocked_availability jsonb;

ALTER TABLE public.menu_item_buffet_prices
  DROP CONSTRAINT IF EXISTS menu_item_buffet_prices_blocked_availability_is_array;
ALTER TABLE public.menu_item_buffet_prices
  ADD CONSTRAINT menu_item_buffet_prices_blocked_availability_is_array
  CHECK (blocked_availability IS NULL OR jsonb_typeof(blocked_availability) = 'array');

COMMENT ON COLUMN public.menu_item_buffet_prices.blocked_availability IS
  'Optional per-buffet override of blocked (calendar_kind, time_slot_id) pairs. NULL = inherit menu_items.blocked_availability; [] = all served.';

-- Backfill legacy menu_items.time_slot_id into menu_items.blocked_availability:
-- a dish restricted to one slot blocks all other slots of the same restaurant across weekday/weekend/holiday.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'menu_items'
      AND column_name = 'time_slot_id'
  ) THEN
    UPDATE public.menu_items mi
    SET blocked_availability = COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object('calendar_kind', ck.kind, 'time_slot_id', s.id::text)
        ORDER BY ck.ord, s.sort_order, s.id
      )
      FROM public.buffet_time_slots s
      CROSS JOIN (
        VALUES ('weekday', 1), ('weekend', 2), ('holiday', 3)
      ) AS ck(kind, ord)
      WHERE s.restaurant_id = mi.restaurant_id
        AND s.id <> mi.time_slot_id
    ), '[]'::jsonb)
    WHERE mi.time_slot_id IS NOT NULL;
  END IF;
END $$;

-- Drop legacy single-select time_slot_id column, FK, and index.
DROP INDEX IF EXISTS public.idx_menu_items_time_slot;
ALTER TABLE public.menu_items
  DROP CONSTRAINT IF EXISTS menu_items_time_slot_fkey;
ALTER TABLE public.menu_items
  DROP COLUMN IF EXISTS time_slot_id;

-- Helper: validate & normalize a blocked_availability JSONB array for one restaurant.
CREATE OR REPLACE FUNCTION public.validate_menu_blocked_availability(
  p_restaurant_id uuid,
  p_entries jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_entry jsonb;
  v_kind text;
  v_slot_id uuid;
  v_result jsonb := '[]'::jsonb;
  v_seen text[] := ARRAY[]::text[];
  v_key text;
BEGIN
  IF p_entries IS NULL THEN
    RETURN NULL;
  END IF;
  IF jsonb_typeof(p_entries) <> 'array' THEN
    RAISE EXCEPTION 'invalid_blocked_availability';
  END IF;

  FOR v_entry IN SELECT value FROM jsonb_array_elements(p_entries) LOOP
    IF jsonb_typeof(v_entry) <> 'object' THEN
      RAISE EXCEPTION 'invalid_blocked_availability';
    END IF;
    v_kind := v_entry->>'calendar_kind';
    IF v_kind NOT IN ('weekday', 'weekend', 'holiday') THEN
      RAISE EXCEPTION 'invalid_blocked_availability';
    END IF;
    BEGIN
      v_slot_id := nullif(v_entry->>'time_slot_id', '')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'invalid_blocked_availability';
    END;
    IF v_slot_id IS NULL THEN
      RAISE EXCEPTION 'invalid_blocked_availability';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.buffet_time_slots s
      WHERE s.restaurant_id = p_restaurant_id AND s.id = v_slot_id
    ) THEN
      RAISE EXCEPTION 'invalid_blocked_availability';
    END IF;

    v_key := v_kind || ':' || v_slot_id::text;
    IF NOT (v_key = ANY (v_seen)) THEN
      v_seen := v_seen || v_key;
      v_result := v_result || jsonb_build_array(
        jsonb_build_object('calendar_kind', v_kind, 'time_slot_id', v_slot_id::text)
      );
    END IF;
  END LOOP;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_menu_blocked_availability(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.validate_menu_blocked_availability(uuid, jsonb) TO service_role;

-- Update atomic replace_menu_item_buffet_prices to persist optional per-buffet blocked_availability.
CREATE OR REPLACE FUNCTION public.replace_menu_item_buffet_prices(
  p_restaurant_id uuid,
  p_menu_item_id uuid,
  p_prices jsonb
)
RETURNS void
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_entry jsonb;
  v_buffet_id uuid;
  v_price numeric;
  v_blocked jsonb;
  v_buffet_ids uuid[] := ARRAY[]::uuid[];
BEGIN
  IF jsonb_typeof(coalesce(p_prices, '[]'::jsonb)) <> 'array' THEN
    RAISE EXCEPTION 'invalid_buffet_prices';
  END IF;

  FOR v_entry IN SELECT value FROM jsonb_array_elements(coalesce(p_prices, '[]'::jsonb)) LOOP
    v_buffet_id := nullif(v_entry->>'buffet_id', '')::uuid;
    v_price := (v_entry->>'price')::numeric;
    IF v_buffet_id IS NULL OR v_price IS NULL OR v_price < 0 THEN
      RAISE EXCEPTION 'invalid_buffet_prices';
    END IF;
    IF v_buffet_id = ANY (v_buffet_ids) THEN
      RAISE EXCEPTION 'duplicate_buffet_price';
    END IF;
    IF (v_entry ? 'blocked_availability') AND (v_entry->'blocked_availability') IS NOT NULL AND jsonb_typeof(v_entry->'blocked_availability') <> 'null' THEN
      PERFORM public.validate_menu_blocked_availability(p_restaurant_id, v_entry->'blocked_availability');
    END IF;
    v_buffet_ids := v_buffet_ids || v_buffet_id;
  END LOOP;

  DELETE FROM public.menu_item_buffet_prices
  WHERE restaurant_id = p_restaurant_id
    AND menu_item_id = p_menu_item_id
    AND NOT (buffet_id = ANY (v_buffet_ids));

  FOR v_entry IN SELECT value FROM jsonb_array_elements(coalesce(p_prices, '[]'::jsonb)) LOOP
    v_buffet_id := (v_entry->>'buffet_id')::uuid;
    v_price := round((v_entry->>'price')::numeric, 2);
    IF (v_entry ? 'blocked_availability') AND (v_entry->'blocked_availability') IS NOT NULL AND jsonb_typeof(v_entry->'blocked_availability') <> 'null' THEN
      v_blocked := public.validate_menu_blocked_availability(p_restaurant_id, v_entry->'blocked_availability');
    ELSE
      v_blocked := NULL;
    END IF;

    INSERT INTO public.menu_item_buffet_prices (restaurant_id, menu_item_id, buffet_id, price, blocked_availability)
    VALUES (p_restaurant_id, p_menu_item_id, v_buffet_id, v_price, v_blocked)
    ON CONFLICT (menu_item_id, buffet_id)
    DO UPDATE SET
      price = excluded.price,
      blocked_availability = excluded.blocked_availability;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.replace_menu_item_buffet_prices(uuid, uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.replace_menu_item_buffet_prices(uuid, uuid, jsonb) TO service_role;

-- Hygiene trigger: deleting a buffet_time_slots row removes any blocked_availability entries referencing it.
CREATE OR REPLACE FUNCTION public.cleanup_menu_blocked_availability_on_slot_delete()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  UPDATE public.menu_items
  SET blocked_availability = COALESCE((
    SELECT jsonb_agg(e)
    FROM jsonb_array_elements(blocked_availability) AS e
    WHERE e->>'time_slot_id' <> OLD.id::text
  ), '[]'::jsonb)
  WHERE restaurant_id = OLD.restaurant_id
    AND blocked_availability <> '[]'::jsonb
    AND EXISTS (
      SELECT 1
      FROM jsonb_array_elements(blocked_availability) AS e
      WHERE e->>'time_slot_id' = OLD.id::text
    );

  UPDATE public.menu_item_buffet_prices
  SET blocked_availability = COALESCE((
    SELECT jsonb_agg(e)
    FROM jsonb_array_elements(blocked_availability) AS e
    WHERE e->>'time_slot_id' <> OLD.id::text
  ), '[]'::jsonb)
  WHERE restaurant_id = OLD.restaurant_id
    AND blocked_availability IS NOT NULL
    AND blocked_availability <> '[]'::jsonb
    AND EXISTS (
      SELECT 1
      FROM jsonb_array_elements(blocked_availability) AS e
      WHERE e->>'time_slot_id' = OLD.id::text
    );

  RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_menu_blocked_availability_on_slot_delete() FROM PUBLIC;

DROP TRIGGER IF EXISTS buffet_time_slots_cleanup_menu_blocked_availability ON public.buffet_time_slots;
CREATE TRIGGER buffet_time_slots_cleanup_menu_blocked_availability
  AFTER DELETE ON public.buffet_time_slots
  FOR EACH ROW
  EXECUTE FUNCTION public.cleanup_menu_blocked_availability_on_slot_delete();
