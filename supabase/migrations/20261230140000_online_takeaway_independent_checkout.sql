-- Decouple new online takeaway orders from physical takeaway tables:
--   - Daily per-restaurant pickup sequence (`daily_seq`) assigned atomically on accept
--     in the restaurant's timezone (`business_date`).
--   - Own payment ledger fields (`payment_lines`, `collected_by_user_id`, `collected_by_name`)
--     and `payment_method` CHECK widened to allow sole tender enum (`CASH|MULTIBANCO|MIXED`).
--   - Partial index on paid independent orders for fast daily/interval revenue aggregation.
--   - Existing `table_session_id` column and close-sync trigger remain untouched so any
--     in-flight legacy linked orders keep working safely.

ALTER TABLE public.online_takeaway_orders
  ADD COLUMN IF NOT EXISTS daily_seq integer NULL CHECK (daily_seq IS NULL OR daily_seq >= 1),
  ADD COLUMN IF NOT EXISTS business_date date NULL,
  ADD COLUMN IF NOT EXISTS payment_lines jsonb NULL,
  ADD COLUMN IF NOT EXISTS collected_by_user_id uuid NULL REFERENCES auth.users (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS collected_by_name text NULL;

CREATE UNIQUE INDEX IF NOT EXISTS online_takeaway_orders_restaurant_day_seq_uidx
  ON public.online_takeaway_orders (restaurant_id, business_date, daily_seq)
  WHERE business_date IS NOT NULL AND daily_seq IS NOT NULL;

CREATE INDEX IF NOT EXISTS online_takeaway_orders_paid_independent_idx
  ON public.online_takeaway_orders (restaurant_id, paid_at)
  WHERE payment_status = 'paid' AND table_session_id IS NULL AND paid_at IS NOT NULL;

DO $$
DECLARE
  v_constraint record;
BEGIN
  FOR v_constraint IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.online_takeaway_orders'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%payment_method%'
  LOOP
    EXECUTE format(
      'ALTER TABLE public.online_takeaway_orders DROP CONSTRAINT %I',
      v_constraint.conname
    );
  END LOOP;
END $$;

ALTER TABLE public.online_takeaway_orders
  ADD CONSTRAINT online_takeaway_orders_payment_method_check
  CHECK (payment_method IN ('mbway', 'card', 'mock', 'CASH', 'MULTIBANCO', 'MIXED'));

CREATE OR REPLACE FUNCTION public.accept_online_takeaway_order(
  p_restaurant_id uuid,
  p_order_id uuid,
  p_actor_user_id uuid,
  p_actor_name text,
  p_merchant_note text DEFAULT NULL
)
RETURNS SETOF public.online_takeaway_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now timestamptz := now();
  v_tz text;
  v_business_date date;
  v_next_seq integer;
  v_current public.online_takeaway_orders%ROWTYPE;
BEGIN
  SELECT *
    INTO v_current
  FROM public.online_takeaway_orders
  WHERE id = p_order_id
    AND restaurant_id = p_restaurant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF v_current.status NOT IN ('pending_payment', 'paid') OR v_current.table_session_id IS NOT NULL THEN
    RETURN;
  END IF;

  v_tz := public.restaurant_timezone(p_restaurant_id);
  v_business_date := (v_now AT TIME ZONE v_tz)::date;

  PERFORM pg_advisory_xact_lock(
    hashtextextended(p_restaurant_id::text || ':online_takeaway_seq:' || v_business_date::text, 0)
  );

  SELECT COALESCE(MAX(daily_seq), 0) + 1
    INTO v_next_seq
  FROM public.online_takeaway_orders
  WHERE restaurant_id = p_restaurant_id
    AND business_date = v_business_date;

  RETURN QUERY
  UPDATE public.online_takeaway_orders
  SET status = 'preparing',
      business_date = v_business_date,
      daily_seq = v_next_seq,
      accepted_at = v_now,
      handled_by_user_id = p_actor_user_id,
      handled_by_name = p_actor_name,
      handled_at = v_now,
      updated_at = v_now,
      merchant_note = CASE
        WHEN p_merchant_note IS NULL THEN merchant_note
        ELSE NULLIF(left(btrim(p_merchant_note), 300), '')
      END
  WHERE id = p_order_id
    AND restaurant_id = p_restaurant_id
  RETURNING *;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.accept_online_takeaway_order(uuid, uuid, uuid, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_online_takeaway_order(uuid, uuid, uuid, text, text)
  TO service_role;
