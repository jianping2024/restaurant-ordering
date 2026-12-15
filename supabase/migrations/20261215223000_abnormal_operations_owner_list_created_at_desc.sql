-- Order owner abnormal operations list strictly by created_at DESC (newest first).

CREATE OR REPLACE FUNCTION public.abnormal_operations_owner_list(
  p_restaurant_id uuid,
  p_start_utc timestamptz,
  p_end_exclusive_utc timestamptz,
  p_type text DEFAULT NULL,
  p_risk_level text DEFAULT NULL,
  p_operator_id uuid DEFAULT NULL,
  p_table_id uuid DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_page integer DEFAULT 1,
  p_page_size integer DEFAULT 20
)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  WITH filtered AS (
    SELECT ao.*
    FROM public.abnormal_operations ao
    WHERE ao.restaurant_id = p_restaurant_id
      AND ao.created_at >= p_start_utc
      AND ao.created_at < p_end_exclusive_utc
      AND (p_type IS NULL OR ao.type = p_type)
      AND (p_risk_level IS NULL OR ao.risk_level = p_risk_level)
      AND (p_operator_id IS NULL OR ao.operator_id = p_operator_id)
      AND (p_table_id IS NULL OR ao.table_id = p_table_id)
      AND (p_status IS NULL OR ao.status = p_status)
  ),
  stats AS (
    SELECT
      count(*)::integer AS total_count,
      count(*) FILTER (WHERE risk_level = 'HIGH')::integer AS high_risk_count,
      count(*) FILTER (WHERE status = 'PENDING')::integer AS pending_count,
      coalesce(sum(amount_impact), 0) AS amount_impact_sum
    FROM filtered
  ),
  page AS (
    SELECT coalesce(
      jsonb_agg(
        to_jsonb(p)
        ORDER BY p.created_at DESC, p.id DESC
      ),
      '[]'::jsonb
    ) AS items
    FROM (
      SELECT f.*
      FROM filtered f
      ORDER BY f.created_at DESC, f.id DESC
      OFFSET greatest(coalesce(p_page, 1) - 1, 0) * greatest(least(coalesce(p_page_size, 20), 50), 1)
      LIMIT greatest(least(coalesce(p_page_size, 20), 50), 1)
    ) p
  )
  SELECT jsonb_build_object(
    'items', page.items,
    'stats', jsonb_build_object(
      'total_count', stats.total_count,
      'high_risk_count', stats.high_risk_count,
      'amount_impact_sum', stats.amount_impact_sum,
      'pending_count', stats.pending_count
    ),
    'page', greatest(coalesce(p_page, 1), 1),
    'pageSize', greatest(least(coalesce(p_page_size, 20), 50), 1),
    'total', stats.total_count
  )
  FROM stats, page;
$$;
