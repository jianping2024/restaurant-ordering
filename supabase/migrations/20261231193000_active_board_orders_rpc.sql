-- Single-query read RPCs for waiter and kitchen boards.
-- Eliminates passing open session_id / table_id UUID arrays in PostgREST GET URLs
-- (which hit HTTP 414 URI too long when a store has 100+ open tables).
-- Returns jsonb so PostgREST's default 1000-row cap can never truncate active board data.

CREATE OR REPLACE FUNCTION public.load_active_board_orders(
  p_restaurant_id uuid,
  p_include_orphans boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  WITH active_sessions AS (
    SELECT s.id, s.table_id
    FROM public.table_sessions s
    WHERE s.restaurant_id = p_restaurant_id
      AND s.status IN ('open', 'billing')
  )
  SELECT coalesce(
    jsonb_agg(
      CASE
        WHEN p_include_orphans THEN jsonb_build_object(
          'id', o.id,
          'restaurant_id', o.restaurant_id,
          'session_id', o.session_id,
          'table_id', o.table_id,
          'display_name', o.display_name,
          'status', o.status,
          'items', o.items,
          'total_amount', o.total_amount,
          'created_at', o.created_at,
          'updated_at', o.updated_at
        )
        ELSE to_jsonb(o)
      END
      ORDER BY
        CASE WHEN p_include_orphans THEN o.updated_at END DESC NULLS LAST,
        CASE WHEN NOT p_include_orphans THEN o.created_at END ASC NULLS LAST,
        o.id ASC
    ),
    '[]'::jsonb
  )
  FROM public.orders o
  WHERE o.restaurant_id = p_restaurant_id
    AND o.status IN ('pending', 'cooking', 'done')
    AND (
      o.session_id IN (SELECT id FROM active_sessions)
      OR (
        p_include_orphans
        AND o.session_id IS NULL
        AND o.table_id IN (SELECT table_id FROM active_sessions)
      )
    );
$$;

REVOKE ALL ON FUNCTION public.load_active_board_orders(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.load_active_board_orders(uuid, boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.load_active_board_session_relations(
  p_restaurant_id uuid
)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  WITH active_sessions AS (
    SELECT s.id
    FROM public.table_sessions s
    WHERE s.restaurant_id = p_restaurant_id
      AND s.status IN ('open', 'billing')
  ),
  merged AS (
    SELECT DISTINCT s.merge_into_session_id AS session_id
    FROM public.table_sessions s
    WHERE s.restaurant_id = p_restaurant_id
      AND s.merge_into_session_id IN (SELECT id FROM active_sessions)
  ),
  transferred AS (
    SELECT DISTINCT e.session_id
    FROM public.table_session_events e
    WHERE e.restaurant_id = p_restaurant_id
      AND e.event_type = 'transfer'
      AND e.session_id IN (SELECT id FROM active_sessions)
  ),
  combined AS (
    SELECT
      a.id AS session_id,
      CASE
        WHEN m.session_id IS NOT NULL THEN 'merged'
        WHEN t.session_id IS NOT NULL THEN 'transferred'
      END AS relation
    FROM active_sessions a
    LEFT JOIN merged m ON m.session_id = a.id
    LEFT JOIN transferred t ON t.session_id = a.id
    WHERE m.session_id IS NOT NULL OR t.session_id IS NOT NULL
  )
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'session_id', c.session_id,
        'relation', c.relation
      )
      ORDER BY c.session_id
    ),
    '[]'::jsonb
  )
  FROM combined c;
$$;

REVOKE ALL ON FUNCTION public.load_active_board_session_relations(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.load_active_board_session_relations(uuid) TO service_role;
