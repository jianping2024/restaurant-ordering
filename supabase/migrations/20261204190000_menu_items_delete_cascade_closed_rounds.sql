-- Allow hard-deleting menu_items referenced only by closed sushi rounds,
-- while guarding active unsent rounds inside one atomic delete RPC.

ALTER TABLE public.table_order_round_lines
  DROP CONSTRAINT IF EXISTS table_order_round_lines_menu_item_id_fkey;

ALTER TABLE public.table_order_round_lines
  ADD CONSTRAINT table_order_round_lines_menu_item_id_fkey
  FOREIGN KEY (menu_item_id) REFERENCES public.menu_items (id) ON DELETE CASCADE;

-- Sole atomic menu item deletion: locks target rows, blocks only while an open
-- table holds the dish in an active unsent round, and lets ON DELETE CASCADE
-- clear closed historical round lines (orders.items already keeps JSONB snapshots).
CREATE OR REPLACE FUNCTION public.delete_menu_items(
  p_restaurant_id uuid,
  p_item_ids uuid[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public
AS $$
DECLARE
  v_target_ids uuid[];
  v_deleted_ids uuid[];
BEGIN
  IF p_restaurant_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_restaurant_id');
  END IF;

  IF p_item_ids IS NULL OR coalesce(array_length(p_item_ids, 1), 0) = 0 THEN
    RETURN jsonb_build_object('ok', true, 'deleted_ids', '[]'::jsonb);
  END IF;

  SELECT array_agg(id)
  INTO v_target_ids
  FROM (
    SELECT id
    FROM public.menu_items
    WHERE restaurant_id = p_restaurant_id
      AND id = ANY(p_item_ids)
    ORDER BY id
    FOR UPDATE
  ) locked;

  IF v_target_ids IS NULL OR coalesce(array_length(v_target_ids, 1), 0) = 0 THEN
    RETURN jsonb_build_object('ok', true, 'deleted_ids', '[]'::jsonb);
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.table_order_round_lines l
    JOIN public.table_order_rounds r ON r.id = l.round_id
    JOIN public.table_sessions s ON s.id = r.session_id
    WHERE l.menu_item_id = ANY(v_target_ids)
      AND r.restaurant_id = p_restaurant_id
      AND r.status IN ('collecting', 'pending_confirm', 'finalize_failed')
      AND s.status = 'open'
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'menu_item_in_use');
  END IF;

  WITH deleted AS (
    DELETE FROM public.menu_items
    WHERE restaurant_id = p_restaurant_id
      AND id = ANY(v_target_ids)
    RETURNING id
  )
  SELECT coalesce(array_agg(id), ARRAY[]::uuid[])
  INTO v_deleted_ids
  FROM deleted;

  RETURN jsonb_build_object('ok', true, 'deleted_ids', to_jsonb(v_deleted_ids));
END;
$$;

REVOKE ALL ON FUNCTION public.delete_menu_items(uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_menu_items(uuid, uuid[]) TO service_role;
