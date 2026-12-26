-- Chain owner reads (`/chain` and the partner API) of dishes, bills and abnormal operations.
-- p_windows = [{ "restaurantId", "from", "to" }]: each store in its own calendar window, because
-- "today" starts one hour later in the Azores. Filtering, order and paging happen here, so the
-- PostgREST row cap can never cut a list or a total short.

DROP FUNCTION IF EXISTS public.chain_dish_ranking(uuid[], date, date);

CREATE FUNCTION public.chain_dish_ranking(p_windows jsonb)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  WITH dish AS (
    SELECT
      coalesce(c.item_code, '') AS code,
      coalesce(c.name_zh, '') AS zh,
      c.name_pt AS pt,
      round(sum(c.consumed_quantity), 2) AS qty,
      round(sum(c.amount), 2) AS amount
    FROM jsonb_to_recordset(p_windows) AS w("restaurantId" uuid, "from" date, "to" date)
    JOIN public.analytics_daily_menu_item_consumption c
      ON c.restaurant_id = w."restaurantId" AND c.business_date BETWEEN w."from" AND w."to"
    WHERE c.menu_item_id <> '__mesa_empty_day__'
    GROUP BY 1, 2, 3
  ), ranked AS (
    SELECT *, row_number() OVER (ORDER BY qty DESC, amount DESC, code, zh, pt) AS rank
    FROM dish
  )
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'key', code || '|' || zh || '|' || pt,
        'itemCode', nullif(code, ''),
        'nameZh', nullif(zh, ''),
        'namePt', pt,
        'qty', qty,
        'amount', amount,
        'absoluteRank', rank
      ) ORDER BY rank
    ),
    '[]'::jsonb
  )
  FROM ranked;
$$;

-- Newest first. The cursor is the last row already read; NULL p_limit = every row.
CREATE FUNCTION public.chain_bills(
  p_windows jsonb,
  p_channel text DEFAULT NULL,
  p_hide_empty boolean DEFAULT false,
  p_query text DEFAULT NULL,
  p_cursor_at timestamptz DEFAULT NULL,
  p_cursor_store uuid DEFAULT NULL,
  p_cursor_id uuid DEFAULT NULL,
  p_limit int DEFAULT NULL
)
RETURNS SETOF public.chain_synced_table_sessions
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT s.*
  FROM jsonb_to_recordset(p_windows) AS w("restaurantId" uuid, "from" date, "to" date)
  JOIN public.chain_synced_table_sessions s
    ON s.restaurant_id = w."restaurantId" AND s.business_date BETWEEN w."from" AND w."to"
  WHERE (p_channel IS NULL OR s.ordering_channel = p_channel)
    AND NOT (p_hide_empty AND s.payable_amount = 0 AND s.items = '[]'::jsonb)
    AND (
      p_query IS NULL
      OR position(lower(p_query) IN lower(s.display_name)) > 0
      OR EXISTS (
        SELECT 1
        FROM jsonb_to_recordset(s.items) AS i("nameZh" text, "namePt" text)
        WHERE position(lower(p_query) IN lower(coalesce(i."nameZh", ''))) > 0
          OR position(lower(p_query) IN lower(coalesce(i."namePt", ''))) > 0
      )
    )
    AND (
      p_cursor_at IS NULL
      OR (s.closed_at, s.restaurant_id, s.source_session_id)
        < (p_cursor_at, p_cursor_store, p_cursor_id)
    )
  ORDER BY s.closed_at DESC, s.restaurant_id DESC, s.source_session_id DESC
  LIMIT p_limit;
$$;

-- One row shape for every store: on-prem from the synced snapshot, cloud from its live table.
CREATE VIEW public.chain_abnormal_rows WITH (security_invoker = true) AS
  SELECT a.restaurant_id, a.source_abnormal_id AS abnormal_id, a.source_session_id AS session_id,
    a.business_date, a.type, a.risk_level, a.status, a.table_name, a.operator_name, a.operator_role,
    a.amount_impact, a.reason, a.reason_detail, a.before_data, a.after_data, a.owner_note,
    a.confirmed_at, a.occurred_at, a.synced_at
  FROM public.chain_synced_abnormal_operations a
  JOIN public.restaurants r ON r.id = a.restaurant_id AND r.deployment_mode = 'on_prem'
  UNION ALL
  SELECT a.restaurant_id, a.id, a.session_id, (a.created_at AT TIME ZONE r.timezone)::date, a.type,
    a.risk_level, a.status, a.table_name, a.operator_name, a.operator_role, a.amount_impact,
    a.reason, a.reason_detail, a.before_data, a.after_data, a.owner_note, a.confirmed_at,
    a.created_at, NULL::timestamptz
  FROM public.abnormal_operations a
  JOIN public.restaurants r ON r.id = a.restaurant_id AND r.deployment_mode = 'cloud';

REVOKE ALL ON public.chain_abnormal_rows FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.chain_abnormal_rows TO service_role;

CREATE FUNCTION public.chain_abnormals(
  p_windows jsonb,
  p_risk text DEFAULT NULL,
  p_pending_only boolean DEFAULT false,
  p_cursor_at timestamptz DEFAULT NULL,
  p_cursor_store uuid DEFAULT NULL,
  p_cursor_id uuid DEFAULT NULL,
  p_limit int DEFAULT NULL
)
RETURNS SETOF public.chain_abnormal_rows
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT a.*
  FROM jsonb_to_recordset(p_windows) AS w("restaurantId" uuid, "from" date, "to" date)
  JOIN public.chain_abnormal_rows a
    ON a.restaurant_id = w."restaurantId" AND a.business_date BETWEEN w."from" AND w."to"
  WHERE (p_risk IS NULL OR a.risk_level = p_risk)
    AND (NOT p_pending_only OR a.status = 'PENDING')
    AND (
      p_cursor_at IS NULL
      OR (a.occurred_at, a.restaurant_id, a.abnormal_id) < (p_cursor_at, p_cursor_store, p_cursor_id)
    )
  ORDER BY a.occurred_at DESC, a.restaurant_id DESC, a.abnormal_id DESC
  LIMIT p_limit;
$$;

-- Real totals per store. Same rows as the unfiltered lists, without reading or sorting whole rows.
CREATE FUNCTION public.chain_ledger_totals(p_windows jsonb)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'storeId', w."restaurantId",
        'bills', b.total,
        'abnormal', a.total,
        'high', a.high,
        'pending', a.pending,
        'amountImpact', a.amount_impact
      )
    ),
    '[]'::jsonb
  )
  FROM jsonb_to_recordset(p_windows) AS w("restaurantId" uuid, "from" date, "to" date)
  CROSS JOIN LATERAL (
    SELECT count(*) AS total
    FROM public.chain_synced_table_sessions s
    WHERE s.restaurant_id = w."restaurantId" AND s.business_date BETWEEN w."from" AND w."to"
  ) b
  CROSS JOIN LATERAL (
    SELECT count(*) AS total,
      count(*) FILTER (WHERE r.risk_level = 'HIGH') AS high,
      count(*) FILTER (WHERE r.status = 'PENDING') AS pending,
      coalesce(sum(r.amount_impact), 0) AS amount_impact
    FROM public.chain_abnormal_rows r
    WHERE r.restaurant_id = w."restaurantId" AND r.business_date BETWEEN w."from" AND w."to"
  ) a;
$$;

REVOKE ALL ON FUNCTION public.chain_dish_ranking(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chain_bills(jsonb, text, boolean, text, timestamptz, uuid, uuid, int)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chain_abnormals(jsonb, text, boolean, timestamptz, uuid, uuid, int)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chain_ledger_totals(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chain_dish_ranking(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.chain_bills(jsonb, text, boolean, text, timestamptz, uuid, uuid, int)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.chain_abnormals(jsonb, text, boolean, timestamptz, uuid, uuid, int)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.chain_ledger_totals(jsonb) TO service_role;
