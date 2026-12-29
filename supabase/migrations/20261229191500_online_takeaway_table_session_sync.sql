-- Link online takeaway orders to their real table session and keep terminal status
-- synchronized automatically whenever a linked session closes or merges.
--
-- Non-invasive guarantees for existing dine-in flows:
--   - `table_sessions` schema/indexes/constraints are untouched.
--   - Trigger fires ONLY when `table_sessions.status` transitions to 'closed' (WHEN guard).
--   - Partial index on `online_takeaway_orders(table_session_id)` makes normal dine-in
--     closes return immediately with 0 matching rows.
--   - Cross-restaurant link validation lives solely on `online_takeaway_orders`.
--   - Neither trigger modifies `table_sessions`, `orders`, `bill_splits`, or payments.

ALTER TABLE public.online_takeaway_orders
  ADD COLUMN IF NOT EXISTS table_session_id uuid
    REFERENCES public.table_sessions(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS online_takeaway_orders_table_session_idx
  ON public.online_takeaway_orders (table_session_id)
  WHERE table_session_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.validate_online_takeaway_order_table_session()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session_restaurant_id uuid;
BEGIN
  IF NEW.table_session_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT s.restaurant_id
    INTO v_session_restaurant_id
  FROM public.table_sessions s
  WHERE s.id = NEW.table_session_id;

  IF v_session_restaurant_id IS NULL THEN
    RAISE EXCEPTION 'online_takeaway_table_session_not_found';
  END IF;

  IF v_session_restaurant_id <> NEW.restaurant_id THEN
    RAISE EXCEPTION 'online_takeaway_table_session_restaurant_mismatch';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_online_takeaway_order_table_session() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_validate_online_takeaway_order_table_session
  ON public.online_takeaway_orders;
CREATE TRIGGER trg_validate_online_takeaway_order_table_session
  BEFORE INSERT OR UPDATE OF table_session_id, restaurant_id
  ON public.online_takeaway_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_online_takeaway_order_table_session();

CREATE OR REPLACE FUNCTION public.sync_online_takeaway_orders_on_session_close()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now timestamptz := now();
  v_target_restaurant_id uuid;
BEGIN
  -- 1. Merged session: re-point active linked takeaway orders to target session.
  --    Never mark them completed before the merged table actually settles.
  IF NEW.closed_reason = 'merged' AND NEW.merge_into_session_id IS NOT NULL THEN
    SELECT s.restaurant_id
      INTO v_target_restaurant_id
    FROM public.table_sessions s
    WHERE s.id = NEW.merge_into_session_id;

    IF v_target_restaurant_id = NEW.restaurant_id THEN
      UPDATE public.online_takeaway_orders o
      SET table_session_id = NEW.merge_into_session_id,
          updated_at = v_now
      WHERE o.table_session_id = NEW.id
        AND o.restaurant_id = NEW.restaurant_id
        AND o.status IN ('accepted', 'preparing', 'ready', 'out_for_delivery');
    END IF;
    RETURN NEW;
  END IF;

  -- 2. Unpaid forced close or nightly auto-close: honestly mark cancelled, never completed.
  IF NEW.closed_reason = 'auto_nightly' OR NEW.closed_reason LIKE '%_forced' THEN
    UPDATE public.online_takeaway_orders o
    SET status = 'cancelled',
        updated_at = v_now
    WHERE o.table_session_id = NEW.id
      AND o.restaurant_id = NEW.restaurant_id
      AND o.status IN ('accepted', 'preparing', 'ready', 'out_for_delivery');
    RETURN NEW;
  END IF;

  -- 3. Normal close (payment collected / settled close): mark completed.
  UPDATE public.online_takeaway_orders o
  SET status = 'completed',
      ready_at = COALESCE(o.ready_at, v_now),
      completed_at = COALESCE(o.completed_at, v_now),
      updated_at = v_now
  WHERE o.table_session_id = NEW.id
    AND o.restaurant_id = NEW.restaurant_id
    AND o.status IN ('accepted', 'preparing', 'ready', 'out_for_delivery');

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_online_takeaway_orders_on_session_close() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sync_online_takeaway_orders_on_session_close
  ON public.table_sessions;
CREATE TRIGGER trg_sync_online_takeaway_orders_on_session_close
  AFTER UPDATE OF status
  ON public.table_sessions
  FOR EACH ROW
  WHEN (OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'closed')
  EXECUTE FUNCTION public.sync_online_takeaway_orders_on_session_close();
