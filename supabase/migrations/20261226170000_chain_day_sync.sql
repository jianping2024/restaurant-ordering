-- Chain sync by business day. Central keeps one complete snapshot per store and day; the store
-- compares its own last change with source_at and sends every day that is missing or older.

CREATE TABLE IF NOT EXISTS public.chain_synced_days (
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  business_date date NOT NULL,
  source_at timestamptz NOT NULL,
  synced_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (restaurant_id, business_date)
);

ALTER TABLE public.chain_synced_days ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.chain_synced_days FROM anon, authenticated;
GRANT ALL ON public.chain_synced_days TO service_role;

-- Most closed bills have no recorded tender; NULL says so instead of claiming a card payment.
ALTER TABLE public.chain_synced_table_sessions ALTER COLUMN payment_method DROP NOT NULL;

-- Central: replace one store day in all four tables, then check it against the store's own totals.
-- Any mismatch raises, so the previous snapshot stays untouched.
CREATE OR REPLACE FUNCTION public.replace_chain_synced_day(p_restaurant_id uuid, p_day jsonb)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_date date := (p_day ->> 'businessDate')::date;
  v_source_at timestamptz := (p_day ->> 'sourceAt')::timestamptz;
  v_stat jsonb := nullif(p_day -> 'stat', 'null'::jsonb);
  v_sessions int;
  v_revenue numeric;
  v_dish_quantity numeric;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('chain_synced_day:' || p_restaurant_id, 0));

  IF EXISTS (
    SELECT 1 FROM public.chain_synced_days
    WHERE restaurant_id = p_restaurant_id AND business_date = v_date AND source_at > v_source_at
  ) THEN
    RAISE EXCEPTION 'day_outdated';
  END IF;

  DELETE FROM public.analytics_daily_restaurant_stats
  WHERE restaurant_id = p_restaurant_id AND business_date = v_date;
  DELETE FROM public.analytics_daily_menu_item_consumption
  WHERE restaurant_id = p_restaurant_id AND business_date = v_date;
  -- Also by id: a bill or operation can be stored under another date from an earlier snapshot.
  DELETE FROM public.chain_synced_table_sessions
  WHERE restaurant_id = p_restaurant_id
    AND (
      business_date = v_date
      OR source_session_id IN (
        SELECT (e ->> 'sourceSessionId')::uuid FROM jsonb_array_elements(p_day -> 'tableSessions') e
      )
    );
  DELETE FROM public.chain_synced_abnormal_operations
  WHERE restaurant_id = p_restaurant_id
    AND (
      business_date = v_date
      OR source_abnormal_id IN (
        SELECT (e ->> 'sourceAbnormalId')::uuid FROM jsonb_array_elements(p_day -> 'abnormalOperations') e
      )
    );

  IF v_stat IS NOT NULL THEN
    INSERT INTO public.analytics_daily_restaurant_stats (
      restaurant_id, business_date, revenue, dine_in_revenue, takeaway_revenue,
      adult_count, child_count, customer_count, qualifying_session_count, sealed_at, computed_at
    ) VALUES (
      p_restaurant_id, v_date,
      (v_stat ->> 'revenue')::numeric,
      (v_stat ->> 'dineInRevenue')::numeric,
      (v_stat ->> 'takeawayRevenue')::numeric,
      (v_stat ->> 'adultCount')::int,
      (v_stat ->> 'childCount')::int,
      (v_stat ->> 'customerCount')::int,
      (v_stat ->> 'qualifyingSessionCount')::int,
      v_source_at, v_source_at
    );
  END IF;

  INSERT INTO public.analytics_daily_menu_item_consumption (
    restaurant_id, business_date, menu_item_id, item_code, name_pt, name_en, name_zh,
    consumed_quantity, amount, sealed_at
  )
  SELECT p_restaurant_id, v_date, d."menuItemId", d."itemCode", d."namePt", d."nameEn", d."nameZh",
    d."consumedQuantity", d.amount, v_source_at
  FROM jsonb_to_recordset(p_day -> 'dishes') AS d(
    "menuItemId" text, "itemCode" text, "namePt" text, "nameEn" text, "nameZh" text,
    "consumedQuantity" numeric, amount numeric
  );

  INSERT INTO public.chain_synced_table_sessions (
    restaurant_id, source_session_id, business_date, display_name, ordering_channel, opened_at,
    closed_at, adult_count, child_count, payable_amount, discount_amount, payment_method,
    payment_breakdown, operator_name, items
  )
  SELECT p_restaurant_id, s."sourceSessionId", v_date, s."displayName", s."orderingChannel",
    s."openedAt", s."closedAt", s."adultCount", s."childCount", s."payableAmount",
    s."discountAmount", s."paymentMethod", s."paymentBreakdown", s."operatorName", s.items
  FROM jsonb_to_recordset(p_day -> 'tableSessions') AS s(
    "sourceSessionId" uuid, "displayName" text, "orderingChannel" text, "openedAt" timestamptz,
    "closedAt" timestamptz, "adultCount" int, "childCount" int, "payableAmount" numeric,
    "discountAmount" numeric, "paymentMethod" text, "paymentBreakdown" jsonb, "operatorName" text,
    items jsonb
  );

  INSERT INTO public.chain_synced_abnormal_operations (
    restaurant_id, source_abnormal_id, source_session_id, business_date, type, risk_level, status,
    table_name, operator_name, operator_role, amount_impact, reason, reason_detail, before_data,
    after_data, owner_note, confirmed_at, occurred_at
  )
  SELECT p_restaurant_id, a."sourceAbnormalId", a."sourceSessionId", v_date, a.type, a."riskLevel",
    a.status, a."tableName", a."operatorName", a."operatorRole", a."amountImpact", a.reason,
    a."reasonDetail", a."beforeData", a."afterData", a."ownerNote", a."confirmedAt", a."occurredAt"
  FROM jsonb_to_recordset(p_day -> 'abnormalOperations') AS a(
    "sourceAbnormalId" uuid, "sourceSessionId" uuid, type text, "riskLevel" text, status text,
    "tableName" text, "operatorName" text, "operatorRole" text, "amountImpact" numeric, reason text,
    "reasonDetail" text, "beforeData" jsonb, "afterData" jsonb, "ownerNote" text,
    "confirmedAt" timestamptz, "occurredAt" timestamptz
  );

  SELECT count(*), coalesce(sum(payable_amount), 0) INTO v_sessions, v_revenue
  FROM public.chain_synced_table_sessions
  WHERE restaurant_id = p_restaurant_id AND business_date = v_date;
  SELECT coalesce(sum(consumed_quantity), 0) INTO v_dish_quantity
  FROM public.analytics_daily_menu_item_consumption
  WHERE restaurant_id = p_restaurant_id AND business_date = v_date;

  IF v_sessions <> (p_day #>> '{control,sessionCount}')::int
    OR v_dish_quantity <> (p_day #>> '{control,dishQuantity}')::numeric
    OR v_revenue <> coalesce((v_stat ->> 'revenue')::numeric, 0)
  THEN
    RAISE EXCEPTION 'day_mismatch'
      USING DETAIL = format('%s bills=%s revenue=%s dishes=%s', v_date, v_sessions, v_revenue, v_dish_quantity);
  END IF;

  INSERT INTO public.chain_synced_days (restaurant_id, business_date, source_at)
  VALUES (p_restaurant_id, v_date, v_source_at)
  ON CONFLICT (restaurant_id, business_date)
  DO UPDATE SET source_at = excluded.source_at, synced_at = now();
END;
$$;

REVOKE ALL ON FUNCTION public.replace_chain_synced_day(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replace_chain_synced_day(uuid, jsonb) TO service_role;

-- Store: last change of every business day (bills by opening day, operations by the day they happened).
-- One jsonb array, so the PostgREST row cap cannot hide old days.
CREATE OR REPLACE FUNCTION public.chain_business_day_changes(p_restaurant_id uuid, p_timezone text)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT coalesce(
    jsonb_agg(jsonb_build_object('businessDate', day, 'changedAt', changed_at) ORDER BY day DESC),
    '[]'::jsonb
  )
  FROM (
    SELECT day, max(changed_at) AS changed_at
    FROM (
      SELECT (opened_at AT TIME ZONE p_timezone)::date AS day, closed_at AS changed_at
      FROM public.table_sessions
      WHERE restaurant_id = p_restaurant_id AND status = 'closed'
        AND opened_at IS NOT NULL AND closed_at IS NOT NULL
      UNION ALL
      SELECT (created_at AT TIME ZONE p_timezone)::date, greatest(created_at, updated_at)
      FROM public.abnormal_operations
      WHERE restaurant_id = p_restaurant_id
    ) changes
    GROUP BY day
  ) days;
$$;

REVOKE ALL ON FUNCTION public.chain_business_day_changes(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chain_business_day_changes(uuid, text) TO service_role;
