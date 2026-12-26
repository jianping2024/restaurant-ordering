-- Chain dish ranking summed in the database. Returns one jsonb array, so the PostgREST row cap
-- (1000) can never truncate it. Same dish across stores = same item code + zh name + pt name.
CREATE OR REPLACE FUNCTION public.chain_dish_ranking(
  p_restaurant_ids uuid[],
  p_from date,
  p_to date
)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  WITH dish AS (
    SELECT
      coalesce(item_code, '') AS code,
      coalesce(name_zh, '') AS zh,
      name_pt AS pt,
      round(sum(consumed_quantity), 2) AS qty,
      round(sum(amount), 2) AS amount
    FROM public.analytics_daily_menu_item_consumption
    WHERE restaurant_id = ANY (p_restaurant_ids)
      AND business_date BETWEEN p_from AND p_to
      AND menu_item_id <> '__mesa_empty_day__'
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

REVOKE ALL ON FUNCTION public.chain_dish_ranking(uuid[], date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chain_dish_ranking(uuid[], date, date) TO service_role;
