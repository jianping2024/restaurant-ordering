-- 会员第 3b 期：外卖用券 + 外卖积分
-- Docs: docs/product/customer-registration-coupons.zh.md §8.3
--       docs/technical/customer-coupons-db-design.zh.md §2.13 B, §2.14, §3.1
--
-- 1. online_takeaway_orders 增加 coupon_id / coupon_amount 及成对约束、进行中唯一索引
-- 2. void_coupon 与 change_checkout_coupons 检查「未被进行中外卖单占用」
-- 3. compute_takeaway_loyalty_points / award_takeaway_loyalty_points（基数 = total_eur = 餐费 + 打包费 - 券额）
-- 4. create_online_takeaway_order_with_coupon（事务内锁券行并占用，防并发双抢）
-- 5. collect_online_takeaway_payment 升级：同一事务保存票据、订单置 paid、核销券、写入积分；
--    已下单的带券单不受总闸、会员停用或券到期拦截（写积分前单独校验）

SET LOCAL lock_timeout = '3s';

-- ---------------------------------------------------------------------------
-- 1. online_takeaway_orders 字段与约束
-- ---------------------------------------------------------------------------
ALTER TABLE public.online_takeaway_orders
  ADD COLUMN IF NOT EXISTS coupon_id uuid REFERENCES public.coupons(id),
  ADD COLUMN IF NOT EXISTS coupon_amount numeric(10,2) NOT NULL DEFAULT 0;

ALTER TABLE public.online_takeaway_orders
  DROP CONSTRAINT IF EXISTS online_takeaway_orders_coupon_amount_check,
  ADD CONSTRAINT online_takeaway_orders_coupon_amount_check
    CHECK (coupon_amount >= 0),
  DROP CONSTRAINT IF EXISTS online_takeaway_orders_coupon_pair_check,
  ADD CONSTRAINT online_takeaway_orders_coupon_pair_check
    CHECK (
      (coupon_id IS NULL AND coupon_amount = 0)
      OR (coupon_id IS NOT NULL AND coupon_amount > 0)
    );

CREATE UNIQUE INDEX IF NOT EXISTS online_takeaway_orders_active_coupon_uidx
  ON public.online_takeaway_orders (coupon_id)
  WHERE coupon_id IS NOT NULL AND status NOT IN ('declined', 'cancelled');

COMMENT ON COLUMN public.online_takeaway_orders.coupon_id IS
  'Coupon reserved by this takeaway order (cash or menu_item only; never buffet_headcount). Released automatically when status becomes declined or cancelled.';
COMMENT ON COLUMN public.online_takeaway_orders.coupon_amount IS
  'Amount deducted from subtotal_eur by coupon_id; subtotal_eur + packaging_fee_eur - coupon_amount = total_eur.';

-- ---------------------------------------------------------------------------
-- 2. void_coupon：被进行中外卖单占用的券不能作废
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.void_coupon(
  p_restaurant_id uuid,
  p_coupon_id uuid,
  p_reason text,
  p_operator_id uuid,
  p_operator_name text,
  p_operator_role text
) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_today constant date := (now() AT TIME ZONE public.restaurant_timezone(p_restaurant_id))::date;
  v_coupon public.coupons%ROWTYPE;
  v_redeem_delta integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(s.session_id::text))
  FROM public.checkout_coupon_selections s
  WHERE s.restaurant_id = p_restaurant_id AND s.coupon_id = p_coupon_id;

  SELECT * INTO v_coupon FROM public.coupons c
  WHERE c.restaurant_id = p_restaurant_id AND c.id = p_coupon_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF v_coupon.status = 'redeemed' THEN
    RETURN 'redeemed';
  END IF;
  IF v_coupon.status = 'issued' AND EXISTS (
    SELECT 1
    FROM public.online_takeaway_orders o
    WHERE o.restaurant_id = p_restaurant_id
      AND o.coupon_id = p_coupon_id
      AND o.status NOT IN ('declined', 'cancelled')
  ) THEN
    RETURN 'coupon_in_use_by_takeaway';
  END IF;

  IF v_coupon.status = 'issued' THEN
    UPDATE public.coupons
    SET status = 'voided', voided_at = now(), voided_by_user_id = p_operator_id, void_reason = p_reason
    WHERE id = p_coupon_id;

    IF v_coupon.source = 'loyalty_redeem' AND v_coupon.valid_until >= v_today THEN
      SELECT l.delta INTO v_redeem_delta
      FROM public.customer_loyalty_ledger l
      WHERE l.restaurant_id = p_restaurant_id
        AND l.customer_id = v_coupon.customer_id
        AND l.reason = 'tier_redeem'
        AND l.source_id = p_coupon_id
      LIMIT 1;
      IF v_redeem_delta IS NOT NULL AND v_redeem_delta < 0 THEN
        INSERT INTO public.customer_loyalty_ledger (
          restaurant_id, customer_id, delta, reason, source_type, source_id, note, created_by_user_id
        ) VALUES (
          p_restaurant_id, v_coupon.customer_id, -v_redeem_delta, 'tier_refund',
          'coupon_void', p_coupon_id, p_reason, p_operator_id
        )
        ON CONFLICT DO NOTHING;
      END IF;
    END IF;

    PERFORM public.log_coupon_change(
      p_restaurant_id, 'customer', v_coupon.customer_id, 'COUPON_VOIDED',
      p_operator_id, p_operator_name, p_operator_role,
      jsonb_build_object(
        'coupon_id', p_coupon_id,
        'reward_type', v_coupon.reward_type,
        'amount', v_coupon.amount,
        'reward_payload', v_coupon.reward_payload,
        'reason', p_reason,
        'refunded_points', CASE WHEN v_coupon.source = 'loyalty_redeem' AND v_coupon.valid_until >= v_today THEN -coalesce(v_redeem_delta, 0) ELSE 0 END
      )
    );
  END IF;
  RETURN 'done';
END;
$function$;

-- ---------------------------------------------------------------------------
-- 3. change_checkout_coupons：已被进行中外卖单占用的券不能在堂食选券
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.change_checkout_coupons(
  p_restaurant_id uuid,
  p_bill_split_id uuid,
  p_add uuid[],
  p_remove uuid[],
  p_customer_id uuid,
  p_selected_by text,
  p_clear_discount boolean,
  p_operator_id uuid,
  p_operator_name text,
  p_operator_role text
) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_session_id uuid;
  v_split public.bill_splits%ROWTYPE;
  v_coupon public.coupons%ROWTYPE;
  v_other uuid;
  v_today constant date := (now() AT TIME ZONE public.restaurant_timezone(p_restaurant_id))::date;
  v_add constant uuid[] := coalesce(p_add, '{}');
  v_new uuid[];
  v_removed uuid[];
BEGIN
  SELECT b.session_id INTO v_session_id FROM public.bill_splits b
  WHERE b.id = p_bill_split_id AND b.restaurant_id = p_restaurant_id;
  IF v_session_id IS NULL THEN
    RETURN 'bill_split_not_found';
  END IF;
  -- 与收款同一把锁、同一顺序：桌台 → 账单 → 券（按编号）
  PERFORM pg_advisory_xact_lock(hashtext(v_session_id::text));
  SELECT * INTO v_split FROM public.bill_splits b
  WHERE b.id = p_bill_split_id AND b.session_id = v_session_id
    AND b.status IN ('pending', 'confirmed', 'requested')
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'bill_split_not_found';
  END IF;

  v_new := ARRAY(
    SELECT DISTINCT x FROM unnest(v_add) AS x
    WHERE NOT EXISTS (
      SELECT 1 FROM public.checkout_coupon_selections s WHERE s.coupon_id = x AND s.bill_split_id = p_bill_split_id)
    ORDER BY x);
  IF cardinality(v_new) > 0 THEN
    IF v_split.split_mode IS DISTINCT FROM 'whole_table' THEN
      RETURN 'coupon_whole_table_only';
    END IF;
    IF EXISTS (SELECT 1 FROM public.session_collected_payments p WHERE p.session_id = v_session_id) THEN
      RETURN 'coupon_after_payment';
    END IF;
    IF EXISTS (SELECT 1 FROM public.online_takeaway_orders o WHERE o.table_session_id = v_session_id) THEN
      RETURN 'coupon_takeaway_refused';
    END IF;
    IF v_split.discount_rate > 0 AND NOT p_clear_discount THEN
      RETURN 'coupon_discount_active';
    END IF;
    -- 锁住行：同时关闸或停用会员时，要么这里看到，要么对方的释放触发器看到
    IF NOT EXISTS (
      SELECT 1 FROM public.restaurants r WHERE r.id = p_restaurant_id AND r.customer_program_enabled FOR SHARE) THEN
      RETURN 'customer_program_disabled';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.customers c
      WHERE c.restaurant_id = p_restaurant_id AND c.id = p_customer_id
        AND c.enrollment_status = 'member' AND c.status = 'active'
      FOR SHARE) THEN
      RETURN 'member_not_active';
    END IF;
    FOR v_coupon IN
      SELECT * FROM public.coupons c WHERE c.id = ANY (v_new) ORDER BY c.id FOR UPDATE
    LOOP
      IF v_coupon.restaurant_id <> p_restaurant_id OR v_coupon.customer_id <> p_customer_id
        OR v_coupon.status <> 'issued' THEN
        RETURN 'coupon_unavailable';
      END IF;
      IF v_coupon.valid_until < v_today THEN
        RETURN 'coupon_expired';
      END IF;
      SELECT s.bill_split_id INTO v_other FROM public.checkout_coupon_selections s WHERE s.coupon_id = v_coupon.id;
      IF FOUND THEN
        RETURN 'coupon_in_use';
      END IF;
      IF EXISTS (
        SELECT 1 FROM public.online_takeaway_orders o
        WHERE o.coupon_id = v_coupon.id
          AND o.status NOT IN ('declined', 'cancelled')
      ) THEN
        RETURN 'coupon_in_use';
      END IF;
    END LOOP;
    IF (SELECT count(*) FROM public.coupons c WHERE c.id = ANY (v_new)) <> cardinality(v_new) THEN
      RETURN 'coupon_unavailable';
    END IF;
    -- 每桌上限只在选券时检查；换券时先减去要去掉的
    IF EXISTS (
      SELECT 1
      FROM public.coupons c
      LEFT JOIN public.customer_program_settings g ON g.restaurant_id = p_restaurant_id
      WHERE c.id = ANY (v_new)
        OR (c.id IN (SELECT s.coupon_id FROM public.checkout_coupon_selections s WHERE s.bill_split_id = p_bill_split_id)
          AND NOT c.id = ANY (coalesce(p_remove, '{}')))
      GROUP BY c.reward_type
      HAVING bool_or(c.id = ANY (v_new)) AND count(*) > CASE c.reward_type
        WHEN 'cash' THEN coalesce(max(g.max_cash_coupons_per_table), 1)
        WHEN 'menu_item' THEN coalesce(max(g.max_menu_item_coupons_per_table), 1)
        ELSE coalesce(max(g.max_buffet_headcount_coupons_per_table), 1) END
    ) THEN
      RETURN 'coupon_limit_reached';
    END IF;
  END IF;

  WITH gone AS (
    DELETE FROM public.checkout_coupon_selections s
    WHERE s.bill_split_id = p_bill_split_id AND s.coupon_id = ANY (coalesce(p_remove, '{}'))
      AND NOT s.coupon_id = ANY (v_add)
    RETURNING s.coupon_id
  ) SELECT coalesce(array_agg(gone.coupon_id), '{}') INTO v_removed FROM gone;
  IF cardinality(v_new) > 0 THEN
    IF v_split.discount_rate > 0 THEN
      UPDATE public.bill_splits
      SET discount_rate = 0, discount_reason = NULL, discount_reason_detail = NULL
      WHERE id = p_bill_split_id;
    END IF;
    INSERT INTO public.checkout_coupon_selections (
      coupon_id, bill_split_id, restaurant_id, session_id, customer_id, selected_by
    ) SELECT x, p_bill_split_id, p_restaurant_id, v_session_id, p_customer_id, p_selected_by FROM unnest(v_new) AS x;
  END IF;

  IF p_operator_id IS NOT NULL AND cardinality(v_new) + cardinality(v_removed) > 0 THEN
    PERFORM public.log_coupon_change(
      p_restaurant_id, 'bill_split', p_bill_split_id, 'CHECKOUT_COUPONS_CHANGED',
      p_operator_id, p_operator_name, p_operator_role,
      jsonb_build_object('added', to_jsonb(v_new), 'removed', to_jsonb(v_removed), 'customer_id', p_customer_id,
        'table', v_split.display_name, 'replaced_discount_rate',
        CASE WHEN cardinality(v_new) > 0 AND v_split.discount_rate > 0 THEN v_split.discount_rate END));
  END IF;
  RETURN 'done';
END;
$function$;

-- ---------------------------------------------------------------------------
-- 4. 外卖积分计算与入账（基数 = total_eur = 餐费 + 打包费 - 券额）
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.compute_takeaway_loyalty_points(
  p_restaurant_id uuid,
  p_customer_id uuid,
  p_paid_amount numeric
) RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_rule public.loyalty_rules%ROWTYPE;
BEGIN
  IF p_customer_id IS NULL OR coalesce(p_paid_amount, 0) <= 0 THEN
    RETURN 0;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.restaurants r
    WHERE r.id = p_restaurant_id AND r.customer_program_enabled
  ) THEN
    RETURN 0;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.customers c
    WHERE c.restaurant_id = p_restaurant_id
      AND c.id = p_customer_id
      AND c.enrollment_status = 'member'
      AND c.status = 'active'
  ) THEN
    RETURN 0;
  END IF;
  SELECT * INTO v_rule FROM public.loyalty_rules WHERE restaurant_id = p_restaurant_id;
  IF NOT FOUND OR NOT v_rule.enabled THEN
    RETURN 0;
  END IF;
  IF p_paid_amount < v_rule.min_spend_eur THEN
    RETURN 0;
  END IF;
  IF v_rule.earn_mode = 'per_visit' THEN
    RETURN v_rule.points_per_unit;
  END IF;
  RETURN (floor(p_paid_amount / v_rule.amount_unit_eur) * v_rule.points_per_unit)::integer;
END;
$function$;

CREATE OR REPLACE FUNCTION public.award_takeaway_loyalty_points(
  p_restaurant_id uuid,
  p_order_id uuid,
  p_customer_id uuid,
  p_paid_amount numeric,
  p_operator_id uuid DEFAULT NULL
) RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_points integer;
BEGIN
  v_points := public.compute_takeaway_loyalty_points(
    p_restaurant_id, p_customer_id, p_paid_amount
  );
  IF v_points <= 0 THEN
    RETURN 0;
  END IF;
  INSERT INTO public.customer_loyalty_ledger (
    restaurant_id, customer_id, delta, reason, source_type, source_id, origin_id, created_by_user_id
  ) VALUES (
    p_restaurant_id, p_customer_id, v_points, 'earn_takeaway', 'takeaway_order',
    p_order_id, p_order_id, p_operator_id
  )
  ON CONFLICT DO NOTHING;
  RETURN v_points;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 5. 下单并原子占用券（防并发双抢、防与堂食/作废竞态）
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_online_takeaway_order_with_coupon(
  p_restaurant_id uuid,
  p_customer_id uuid,
  p_coupon_id uuid,
  p_coupon_amount numeric,
  p_order jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_today constant date := (now() AT TIME ZONE public.restaurant_timezone(p_restaurant_id))::date;
  v_coupon public.coupons%ROWTYPE;
  v_subtotal numeric := (p_order ->> 'subtotal_eur')::numeric;
  v_packaging numeric := coalesce((p_order ->> 'packaging_fee_eur')::numeric, 0);
  v_total numeric := (p_order ->> 'total_eur')::numeric;
  v_inserted public.online_takeaway_orders%ROWTYPE;
BEGIN
  IF p_restaurant_id IS NULL OR p_customer_id IS NULL OR p_coupon_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_input');
  END IF;
  IF p_coupon_amount IS NULL OR p_coupon_amount <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'coupon_not_applicable');
  END IF;
  -- 必须严格按不含打包费的餐品小计校验 > 抵扣额
  IF v_subtotal IS NULL OR v_subtotal <= p_coupon_amount THEN
    RETURN jsonb_build_object('ok', false, 'error', 'coupon_not_applicable');
  END IF;
  IF round(v_subtotal + v_packaging - p_coupon_amount, 2) IS DISTINCT FROM round(v_total, 2) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_total');
  END IF;

  -- 锁住门店与会员行，避免同时关总闸/停用会员
  IF NOT EXISTS (
    SELECT 1 FROM public.restaurants r
    WHERE r.id = p_restaurant_id AND r.customer_program_enabled
    FOR SHARE
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'customer_program_disabled');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.customers c
    WHERE c.restaurant_id = p_restaurant_id
      AND c.id = p_customer_id
      AND c.enrollment_status = 'member'
      AND c.status = 'active'
    FOR SHARE
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'member_not_active');
  END IF;

  SELECT * INTO v_coupon
  FROM public.coupons c
  WHERE c.id = p_coupon_id
  FOR UPDATE;

  IF NOT FOUND
    OR v_coupon.restaurant_id <> p_restaurant_id
    OR v_coupon.customer_id <> p_customer_id
    OR v_coupon.status <> 'issued'
  THEN
    RETURN jsonb_build_object('ok', false, 'error', 'coupon_unavailable');
  END IF;

  IF v_coupon.reward_type = 'buffet_headcount' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'coupon_buffet_not_allowed_takeaway');
  END IF;

  IF v_coupon.valid_until < v_today THEN
    RETURN jsonb_build_object('ok', false, 'error', 'coupon_expired');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.checkout_coupon_selections s
    WHERE s.coupon_id = p_coupon_id
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'coupon_in_use');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.online_takeaway_orders o
    WHERE o.coupon_id = p_coupon_id
      AND o.status NOT IN ('declined', 'cancelled')
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'coupon_in_use');
  END IF;

  INSERT INTO public.online_takeaway_orders (
    restaurant_id,
    customer_id,
    coupon_id,
    coupon_amount,
    order_code,
    fulfillment_type,
    status,
    pickup_time_mode,
    pickup_slot_time,
    guest_name,
    guest_phone,
    guest_email,
    guest_nif,
    guest_locale,
    guest_note,
    delivery_address,
    delivery_provider,
    delivery_quote_id,
    delivery_eta_minutes,
    payment_provider,
    payment_method,
    payment_status,
    subtotal_eur,
    packaging_fee_eur,
    delivery_fee_eur,
    total_eur,
    items_snapshot,
    source,
    client_request_id
  ) VALUES (
    p_restaurant_id,
    p_customer_id,
    p_coupon_id,
    p_coupon_amount,
    p_order ->> 'order_code',
    coalesce(p_order ->> 'fulfillment_type', 'pickup'),
    'pending_payment',
    coalesce(p_order ->> 'pickup_time_mode', 'asap'),
    nullif(p_order ->> 'pickup_slot_time', ''),
    p_order ->> 'guest_name',
    p_order ->> 'guest_phone',
    nullif(p_order ->> 'guest_email', ''),
    nullif(p_order ->> 'guest_nif', ''),
    p_order ->> 'guest_locale',
    nullif(p_order ->> 'guest_note', ''),
    NULL,
    'none',
    NULL,
    NULL,
    'mock',
    'mock',
    'unpaid',
    v_subtotal,
    v_packaging,
    0,
    v_total,
    p_order -> 'items_snapshot',
    nullif(p_order ->> 'source', ''),
    (p_order ->> 'client_request_id')::uuid
  )
  RETURNING * INTO v_inserted;

  RETURN jsonb_build_object(
    'ok', true,
    'id', v_inserted.id,
    'order_code', v_inserted.order_code,
    'tracking_token', v_inserted.tracking_token,
    'payment_status', v_inserted.payment_status
  );
END;
$function$;

-- ---------------------------------------------------------------------------
-- 6. collect_online_takeaway_payment：同事务票据 + 已付 + 核销券 + 写入积分
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.collect_online_takeaway_payment(
  p_restaurant_id uuid,
  p_order_id uuid,
  p_payment_method text,
  p_payment_lines jsonb,
  p_actor_user_id uuid,
  p_actor_name text,
  p_ticket jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_order public.online_takeaway_orders%rowtype;
  v_updated public.online_takeaway_orders%rowtype;
  v_coupon public.coupons%rowtype;
  v_ticket_id uuid;
  v_points_awarded integer := 0;
  v_now timestamptz := now();
BEGIN
  if p_restaurant_id is null or p_order_id is null then
    return jsonb_build_object('ok', false, 'error', 'invalid_input');
  end if;

  if p_ticket is null or jsonb_typeof(p_ticket) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'ticket_required');
  end if;

  select *
    into v_order
    from public.online_takeaway_orders
   where id = p_order_id
     and restaurant_id = p_restaurant_id
   for update;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'order_not_found');
  end if;

  if v_order.table_session_id is not null then
    return jsonb_build_object('ok', false, 'error', 'use_table_checkout_to_complete');
  end if;

  if v_order.payment_status = 'paid' then
    return jsonb_build_object('ok', false, 'error', 'already_paid');
  end if;

  if v_order.status in ('declined', 'cancelled', 'refunded') then
    return jsonb_build_object('ok', false, 'error', 'invalid_state_transition');
  end if;

  if (p_ticket ->> 'gross_total')::numeric is distinct from v_order.total_eur then
    return jsonb_build_object('ok', false, 'error', 'ticket_total_mismatch');
  end if;

  if (p_ticket ->> 'payment_method') is distinct from p_payment_method then
    return jsonb_build_object('ok', false, 'error', 'ticket_payment_mismatch');
  end if;

  -- 在途带券单放行：不检查总闸、会员状态与 valid_until；只校验券仍处于 issued 防止重复核销
  if v_order.coupon_id is not null then
    select *
      into v_coupon
      from public.coupons
     where id = v_order.coupon_id
       and restaurant_id = p_restaurant_id
     for update;

    if not found or v_coupon.status <> 'issued' then
      return jsonb_build_object('ok', false, 'error', 'coupon_unavailable');
    end if;
  end if;

  insert into public.checkout_invoice_tickets (
    restaurant_id,
    online_takeaway_order_id,
    lines,
    gross_before_discount,
    discount_total,
    gross_total,
    payment_method,
    payment_lines
  )
  values (
    p_restaurant_id,
    p_order_id,
    p_ticket -> 'lines',
    (p_ticket ->> 'gross_before_discount')::numeric,
    (p_ticket ->> 'discount_total')::numeric,
    (p_ticket ->> 'gross_total')::numeric,
    p_ticket ->> 'payment_method',
    p_ticket -> 'payment_lines'
  )
  returning id into v_ticket_id;

  update public.online_takeaway_orders
     set payment_provider = 'mock',
         payment_method = p_payment_method,
         payment_lines = p_payment_lines,
         payment_status = 'paid',
         paid_at = v_now,
         collected_by_user_id = p_actor_user_id,
         collected_by_name = p_actor_name,
         status = case
           when status in ('ready', 'out_for_delivery') then 'completed'
           else status
         end,
         completed_at = case
           when status in ('ready', 'out_for_delivery') then v_now
           else completed_at
         end,
         updated_at = v_now
   where id = p_order_id
     and restaurant_id = p_restaurant_id
   returning * into v_updated;

  if v_order.coupon_id is not null then
    update public.coupons
       set status = 'redeemed',
           redeemed_at = v_now,
           redeemed_amount_total = v_order.coupon_amount
     where id = v_order.coupon_id
       and restaurant_id = p_restaurant_id;
  end if;

  if v_order.customer_id is not null then
    v_points_awarded := public.award_takeaway_loyalty_points(
      p_restaurant_id,
      p_order_id,
      v_order.customer_id,
      v_order.total_eur,
      p_actor_user_id
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'order', to_jsonb(v_updated),
    'ticket_id', v_ticket_id,
    'points_awarded', v_points_awarded
  );
end;
$function$;

-- ---------------------------------------------------------------------------
-- 7. 权限收口
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.void_coupon(uuid,uuid,text,uuid,text,text)',
    'public.change_checkout_coupons(uuid,uuid,uuid[],uuid[],uuid,text,boolean,uuid,text,text)',
    'public.compute_takeaway_loyalty_points(uuid,uuid,numeric)',
    'public.award_takeaway_loyalty_points(uuid,uuid,uuid,numeric,uuid)',
    'public.create_online_takeaway_order_with_coupon(uuid,uuid,uuid,numeric,jsonb)',
    'public.collect_online_takeaway_payment(uuid,uuid,text,jsonb,uuid,text,jsonb)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END;
$$;
