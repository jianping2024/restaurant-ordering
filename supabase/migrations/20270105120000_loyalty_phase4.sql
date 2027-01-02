-- 会员第 4 期：整数积分账本 + 顾客自助积分换券（docs/technical/customer-coupons-db-design.zh.md §2.14、§3、§3.1）
--  1. loyalty_rules、loyalty_reward_tiers、customer_loyalty_ledger（全整数分，只追加）
--  2. coupons.loyalty_tier_id + source 允许 loyalty_redeem；customer_program_settings.manual_points_max_delta
--  3. 堂食收款攒分（per_visit / per_amount，按扣券后实收，同桌同会员按次最多 1 次）
--  4. 顾客/收银台主动积分换券、作废退分、手动调积分、当天扫错会员更正（最低至 0）
--  5. 合并客档、删菜品提示与停用、90 天清除条件、客户列表近 30 天攒分次数、交付清库
--
-- 本期只有堂食攒分；外卖攒分在第 3b 期接入。上线前的消费不补分。

SET LOCAL lock_timeout = '3s';

-- ---------------------------------------------------------------------------
-- 1. 表与约束
-- ---------------------------------------------------------------------------
CREATE TABLE public.loyalty_rules (
  restaurant_id uuid PRIMARY KEY REFERENCES public.restaurants(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  earn_mode text NOT NULL DEFAULT 'per_amount',
  points_per_unit integer NOT NULL DEFAULT 1,
  amount_unit_eur numeric(10,2) NOT NULL DEFAULT 1,
  min_spend_eur numeric(10,2) NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT loyalty_rules_earn_mode_check CHECK (earn_mode IN ('per_visit', 'per_amount')),
  CONSTRAINT loyalty_rules_points_check CHECK (points_per_unit > 0 AND points_per_unit <= 100000),
  CONSTRAINT loyalty_rules_amount_unit_check CHECK (amount_unit_eur > 0 AND amount_unit_eur <= 100000),
  CONSTRAINT loyalty_rules_min_spend_check CHECK (min_spend_eur >= 0 AND min_spend_eur <= 100000)
);

CREATE TABLE public.loyalty_reward_tiers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  name jsonb NOT NULL DEFAULT '{}'::jsonb,
  threshold_points integer NOT NULL,
  reward_type text NOT NULL,
  reward_amount numeric(10,2),
  reward_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  valid_days integer NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT loyalty_reward_tiers_threshold_check CHECK (threshold_points > 0 AND threshold_points <= 1000000),
  CONSTRAINT loyalty_reward_tiers_valid_days_check CHECK (valid_days > 0 AND valid_days <= 730),
  CONSTRAINT loyalty_reward_tiers_reward_check CHECK (
    (reward_type = 'cash' AND reward_amount IS NOT NULL AND reward_amount > 0)
    OR (reward_type IN ('menu_item', 'buffet_headcount') AND reward_amount IS NULL)
  )
);
CREATE INDEX idx_loyalty_reward_tiers_store
  ON public.loyalty_reward_tiers (restaurant_id, sort_order, created_at);
CREATE INDEX idx_loyalty_reward_tiers_dish
  ON public.loyalty_reward_tiers (restaurant_id, (reward_payload ->> 'menu_item_id'))
  WHERE enabled AND reward_type = 'menu_item';

CREATE TABLE public.customer_loyalty_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  delta integer NOT NULL,
  reason text NOT NULL,
  source_type text,
  source_id uuid,
  origin_id uuid,
  note text,
  created_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customer_loyalty_ledger_delta_check CHECK (delta <> 0),
  CONSTRAINT customer_loyalty_ledger_reason_check CHECK (
    reason IN (
      'earn_dine_in',
      'earn_takeaway',
      'wrong_member_reversal',
      'wrong_member_credit',
      'tier_redeem',
      'tier_refund',
      'manual_adjust'
    )
  ),
  CONSTRAINT customer_loyalty_ledger_source_type_check CHECK (
    source_type IS NULL OR source_type IN (
      'session_payment',
      'takeaway_order',
      'member_correction',
      'coupon_redeem_mint',
      'coupon_void',
      'manual'
    )
  )
);
CREATE UNIQUE INDEX customer_loyalty_ledger_idemp_uidx
  ON public.customer_loyalty_ledger (restaurant_id, customer_id, reason, source_id)
  WHERE source_id IS NOT NULL;
CREATE INDEX idx_customer_loyalty_ledger_customer
  ON public.customer_loyalty_ledger (restaurant_id, customer_id, created_at DESC);
CREATE INDEX idx_customer_loyalty_ledger_origin
  ON public.customer_loyalty_ledger (restaurant_id, origin_id)
  WHERE origin_id IS NOT NULL;
CREATE INDEX idx_customer_loyalty_ledger_earn_30d
  ON public.customer_loyalty_ledger (restaurant_id, customer_id, created_at)
  WHERE reason IN ('earn_dine_in', 'earn_takeaway');

ALTER TABLE public.coupons
  ADD COLUMN loyalty_tier_id uuid REFERENCES public.loyalty_reward_tiers(id) ON DELETE SET NULL,
  DROP CONSTRAINT coupons_source_check,
  ADD CONSTRAINT coupons_source_check CHECK (source IN ('manual', 'theme', 'loyalty_redeem'));

ALTER TABLE public.customer_program_settings
  ADD COLUMN manual_points_max_delta integer NOT NULL DEFAULT 100,
  ADD CONSTRAINT customer_program_settings_manual_points_check CHECK (
    manual_points_max_delta BETWEEN 1 AND 100000
  );

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['loyalty_rules', 'loyalty_reward_tiers', 'customer_loyalty_ledger'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', t);
  END LOOP;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. 积分计算与余额辅助函数
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.customer_loyalty_balance(p_restaurant_id uuid, p_customer_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT coalesce(sum(delta), 0)::integer
  FROM public.customer_loyalty_ledger
  WHERE restaurant_id = p_restaurant_id
    AND customer_id = p_customer_id
$$;

CREATE FUNCTION public.customer_origin_loyalty_net(
  p_restaurant_id uuid,
  p_customer_id uuid,
  p_origin_id uuid
) RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT coalesce(sum(delta), 0)::integer
  FROM public.customer_loyalty_ledger
  WHERE restaurant_id = p_restaurant_id
    AND customer_id = p_customer_id
    AND origin_id = p_origin_id
    AND reason IN ('earn_dine_in', 'earn_takeaway', 'wrong_member_reversal', 'wrong_member_credit')
$$;

-- 根据门店规则计算某笔堂食实收应得整数积分。p_exclude_payment_id 用于排除本笔自身。
CREATE FUNCTION public.compute_dine_in_loyalty_points(
  p_restaurant_id uuid,
  p_session_id uuid,
  p_customer_id uuid,
  p_paid_amount numeric,
  p_exclude_payment_id uuid DEFAULT NULL
) RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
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
    -- 同一桌同一位会员最多计 1 次
    IF EXISTS (
      SELECT 1
      FROM public.session_collected_payments sp
      WHERE sp.restaurant_id = p_restaurant_id
        AND sp.session_id = p_session_id
        AND (p_exclude_payment_id IS NULL OR sp.id <> p_exclude_payment_id)
        AND public.customer_origin_loyalty_net(p_restaurant_id, p_customer_id, sp.id) > 0
    ) THEN
      RETURN 0;
    END IF;
    RETURN v_rule.points_per_unit;
  END IF;
  -- per_amount：单笔向下取整
  RETURN (floor(p_paid_amount / v_rule.amount_unit_eur) * v_rule.points_per_unit)::integer;
END;
$$;

-- 堂食收款入账积分（调用方已持有桌台锁）。
CREATE FUNCTION public.award_dine_in_loyalty_points(
  p_restaurant_id uuid,
  p_session_id uuid,
  p_payment_id uuid,
  p_customer_id uuid,
  p_paid_amount numeric,
  p_operator_id uuid DEFAULT NULL
) RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_points integer;
BEGIN
  v_points := public.compute_dine_in_loyalty_points(
    p_restaurant_id, p_session_id, p_customer_id, p_paid_amount, p_payment_id
  );
  IF v_points <= 0 THEN
    RETURN 0;
  END IF;
  INSERT INTO public.customer_loyalty_ledger (
    restaurant_id, customer_id, delta, reason, source_type, source_id, origin_id, created_by_user_id
  ) VALUES (
    p_restaurant_id, p_customer_id, v_points, 'earn_dine_in', 'session_payment',
    p_payment_id, p_payment_id, p_operator_id
  )
  ON CONFLICT DO NOTHING;
  RETURN v_points;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. 规则、兑换档位、主动兑换、手动调分、当天扫错会员更正
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.save_loyalty_rules(
  p_restaurant_id uuid,
  p_enabled boolean,
  p_earn_mode text,
  p_points_per_unit integer,
  p_amount_unit_eur numeric,
  p_min_spend_eur numeric,
  p_operator_id uuid,
  p_operator_name text,
  p_operator_role text
) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF p_earn_mode NOT IN ('per_visit', 'per_amount')
    OR coalesce(p_points_per_unit, 0) <= 0
    OR coalesce(p_amount_unit_eur, 0) <= 0
    OR coalesce(p_min_spend_eur, -1) < 0 THEN
    RETURN 'invalid_loyalty_rule';
  END IF;
  INSERT INTO public.loyalty_rules (
    restaurant_id, enabled, earn_mode, points_per_unit, amount_unit_eur, min_spend_eur,
    updated_at, updated_by_user_id
  ) VALUES (
    p_restaurant_id, coalesce(p_enabled, false), p_earn_mode, p_points_per_unit,
    p_amount_unit_eur, p_min_spend_eur, now(), p_operator_id
  )
  ON CONFLICT (restaurant_id) DO UPDATE
  SET enabled = excluded.enabled,
      earn_mode = excluded.earn_mode,
      points_per_unit = excluded.points_per_unit,
      amount_unit_eur = excluded.amount_unit_eur,
      min_spend_eur = excluded.min_spend_eur,
      updated_at = now(),
      updated_by_user_id = excluded.updated_by_user_id;
  PERFORM public.log_coupon_change(
    p_restaurant_id, 'restaurant', p_restaurant_id, 'LOYALTY_RULES_SAVED',
    p_operator_id, p_operator_name, p_operator_role,
    jsonb_build_object(
      'enabled', p_enabled,
      'earn_mode', p_earn_mode,
      'points_per_unit', p_points_per_unit,
      'amount_unit_eur', p_amount_unit_eur,
      'min_spend_eur', p_min_spend_eur
    )
  );
  RETURN 'done';
END;
$$;

CREATE FUNCTION public.save_loyalty_reward_tier(
  p_restaurant_id uuid,
  p_tier_id uuid,
  p_name jsonb,
  p_threshold_points integer,
  p_reward_type text,
  p_amount numeric,
  p_payload jsonb,
  p_valid_days integer,
  p_sort_order integer,
  p_operator_id uuid,
  p_operator_name text,
  p_operator_role text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_check jsonb;
  v_payload jsonb;
  v_id uuid;
BEGIN
  IF coalesce(p_threshold_points, 0) <= 0 OR coalesce(p_valid_days, 0) <= 0 THEN
    RETURN jsonb_build_object('status', 'invalid_tier');
  END IF;
  -- 兑换档位由 coupons.settings 持有者维护，不受单张发券上限限制。
  v_check := public.check_coupon_reward(p_restaurant_id, p_reward_type, p_amount, coalesce(p_payload, '{}'::jsonb), true);
  IF v_check ->> 'status' <> 'ok' THEN
    RETURN v_check;
  END IF;
  v_payload := v_check -> 'payload';
  IF p_tier_id IS NULL THEN
    INSERT INTO public.loyalty_reward_tiers (
      restaurant_id, name, threshold_points, reward_type, reward_amount, reward_payload,
      valid_days, sort_order
    ) VALUES (
      p_restaurant_id, coalesce(p_name, '{}'::jsonb), p_threshold_points, p_reward_type,
      p_amount, v_payload, p_valid_days, coalesce(p_sort_order, 0)
    )
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.loyalty_reward_tiers
    SET name = coalesce(p_name, '{}'::jsonb),
        threshold_points = p_threshold_points,
        reward_type = p_reward_type,
        reward_amount = p_amount,
        reward_payload = v_payload,
        valid_days = p_valid_days,
        sort_order = coalesce(p_sort_order, 0),
        updated_at = now()
    WHERE id = p_tier_id AND restaurant_id = p_restaurant_id
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN
      RETURN jsonb_build_object('status', 'not_found');
    END IF;
  END IF;
  PERFORM public.log_coupon_change(
    p_restaurant_id, 'restaurant', p_restaurant_id, 'LOYALTY_TIER_SAVED',
    p_operator_id, p_operator_name, p_operator_role,
    jsonb_build_object(
      'tier_id', v_id,
      'threshold_points', p_threshold_points,
      'reward_type', p_reward_type,
      'amount', p_amount,
      'valid_days', p_valid_days
    )
  );
  RETURN jsonb_build_object('status', 'done', 'id', v_id);
END;
$$;

CREATE FUNCTION public.set_loyalty_reward_tier_enabled(
  p_restaurant_id uuid,
  p_tier_id uuid,
  p_enabled boolean,
  p_operator_id uuid,
  p_operator_name text,
  p_operator_role text
) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_tier public.loyalty_reward_tiers%ROWTYPE;
BEGIN
  SELECT * INTO v_tier FROM public.loyalty_reward_tiers
  WHERE id = p_tier_id AND restaurant_id = p_restaurant_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF p_enabled AND v_tier.reward_type = 'menu_item' AND NOT EXISTS (
    SELECT 1 FROM public.menu_items m
    WHERE m.restaurant_id = p_restaurant_id AND m.id = (v_tier.reward_payload ->> 'menu_item_id')::uuid
  ) THEN
    RETURN 'dish_not_found';
  END IF;
  UPDATE public.loyalty_reward_tiers SET enabled = p_enabled, updated_at = now()
  WHERE id = p_tier_id;
  PERFORM public.log_coupon_change(
    p_restaurant_id, 'restaurant', p_restaurant_id,
    CASE WHEN p_enabled THEN 'LOYALTY_TIER_ENABLED' ELSE 'LOYALTY_TIER_DISABLED' END,
    p_operator_id, p_operator_name, p_operator_role,
    jsonb_build_object('tier_id', p_tier_id)
  );
  RETURN 'done';
END;
$$;

-- 客人或收银台主动积分换券：锁客户行 → 查请求编号幂等 → 核余额 → 写券 + 负向流水。
CREATE FUNCTION public.redeem_loyalty_tier(
  p_restaurant_id uuid,
  p_customer_id uuid,
  p_tier_id uuid,
  p_request_id uuid,
  p_operator_id uuid DEFAULT NULL,
  p_operator_name text DEFAULT NULL,
  p_operator_role text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_today constant date := (now() AT TIME ZONE public.restaurant_timezone(p_restaurant_id))::date;
  v_customer public.customers%ROWTYPE;
  v_tier public.loyalty_reward_tiers%ROWTYPE;
  v_existing public.coupons%ROWTYPE;
  v_balance integer;
  v_coupon_id uuid;
  v_valid_until date;
BEGIN
  IF p_request_id IS NULL THEN
    RETURN jsonb_build_object('status', 'invalid_request');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.restaurants r
    WHERE r.id = p_restaurant_id AND r.customer_program_enabled
  ) THEN
    RETURN jsonb_build_object('status', 'customer_program_disabled');
  END IF;

  SELECT * INTO v_customer FROM public.customers c
  WHERE c.restaurant_id = p_restaurant_id AND c.id = p_customer_id
  FOR UPDATE;
  IF NOT FOUND OR v_customer.enrollment_status <> 'member' OR v_customer.status <> 'active' THEN
    RETURN jsonb_build_object('status', 'member_not_active');
  END IF;

  -- 先查请求编号是否已处理过
  SELECT * INTO v_existing FROM public.coupons c
  WHERE c.restaurant_id = p_restaurant_id
    AND c.client_request_id = p_request_id
    AND c.customer_id = p_customer_id;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'status', 'done',
      'coupon_id', v_existing.id,
      'valid_until', v_existing.valid_until,
      'balance', public.customer_loyalty_balance(p_restaurant_id, p_customer_id),
      'duplicate', true
    );
  END IF;

  SELECT * INTO v_tier FROM public.loyalty_reward_tiers t
  WHERE t.restaurant_id = p_restaurant_id AND t.id = p_tier_id AND t.enabled
  FOR SHARE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'tier_not_found');
  END IF;
  IF v_tier.reward_type = 'menu_item' AND NOT EXISTS (
    SELECT 1 FROM public.menu_items m
    WHERE m.restaurant_id = p_restaurant_id AND m.id = (v_tier.reward_payload ->> 'menu_item_id')::uuid
  ) THEN
    RETURN jsonb_build_object('status', 'dish_not_found');
  END IF;

  v_balance := public.customer_loyalty_balance(p_restaurant_id, p_customer_id);
  IF v_balance < v_tier.threshold_points THEN
    RETURN jsonb_build_object('status', 'insufficient_points', 'balance', v_balance, 'required', v_tier.threshold_points);
  END IF;

  v_valid_until := v_today + (v_tier.valid_days - 1);
  INSERT INTO public.coupons (
    restaurant_id, customer_id, source, loyalty_tier_id, reward_type, amount, reward_payload,
    valid_until, status, customer_email_hmac, issued_by_user_id, client_request_id
  ) VALUES (
    p_restaurant_id, p_customer_id, 'loyalty_redeem', v_tier.id, v_tier.reward_type,
    v_tier.reward_amount, v_tier.reward_payload, v_valid_until, 'issued',
    v_customer.email_hmac, p_operator_id, p_request_id
  )
  RETURNING id INTO v_coupon_id;

  INSERT INTO public.customer_loyalty_ledger (
    restaurant_id, customer_id, delta, reason, source_type, source_id, created_by_user_id
  ) VALUES (
    p_restaurant_id, p_customer_id, -v_tier.threshold_points, 'tier_redeem',
    'coupon_redeem_mint', v_coupon_id, p_operator_id
  );

  IF p_operator_id IS NOT NULL THEN
    PERFORM public.log_coupon_change(
      p_restaurant_id, 'customer', p_customer_id, 'LOYALTY_TIER_REDEEMED',
      p_operator_id, p_operator_name, p_operator_role,
      jsonb_build_object('coupon_id', v_coupon_id, 'tier_id', v_tier.id, 'points', v_tier.threshold_points)
    );
  END IF;

  RETURN jsonb_build_object(
    'status', 'done',
    'coupon_id', v_coupon_id,
    'valid_until', v_valid_until,
    'balance', v_balance - v_tier.threshold_points,
    'duplicate', false
  );
END;
$$;

-- 手动调积分：校验上限与备注，调整后余额不得小于 0。
CREATE FUNCTION public.adjust_loyalty_points(
  p_restaurant_id uuid,
  p_customer_id uuid,
  p_delta integer,
  p_note text,
  p_request_id uuid,
  p_unlimited boolean,
  p_operator_id uuid,
  p_operator_name text,
  p_operator_role text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_customer public.customers%ROWTYPE;
  v_max_delta integer;
  v_balance integer;
  v_clean_note constant text := nullif(btrim(coalesce(p_note, '')), '');
BEGIN
  IF p_request_id IS NULL OR coalesce(p_delta, 0) = 0 THEN
    RETURN jsonb_build_object('status', 'invalid_adjust');
  END IF;
  IF v_clean_note IS NULL THEN
    RETURN jsonb_build_object('status', 'note_required');
  END IF;
  SELECT coalesce(s.manual_points_max_delta, 100) INTO v_max_delta
  FROM public.customer_program_settings s
  WHERE s.restaurant_id = p_restaurant_id;
  v_max_delta := coalesce(v_max_delta, 100);
  IF NOT p_unlimited AND abs(p_delta) > v_max_delta THEN
    RETURN jsonb_build_object('status', 'over_points_limit', 'limit', v_max_delta);
  END IF;

  SELECT * INTO v_customer FROM public.customers c
  WHERE c.restaurant_id = p_restaurant_id AND c.id = p_customer_id
  FOR UPDATE;
  IF NOT FOUND OR v_customer.enrollment_status <> 'member' OR v_customer.status = 'anonymized' THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.customer_loyalty_ledger l
    WHERE l.restaurant_id = p_restaurant_id
      AND l.customer_id = p_customer_id
      AND l.reason = 'manual_adjust'
      AND l.source_id = p_request_id
  ) THEN
    RETURN jsonb_build_object(
      'status', 'done',
      'balance', public.customer_loyalty_balance(p_restaurant_id, p_customer_id),
      'duplicate', true
    );
  END IF;

  v_balance := public.customer_loyalty_balance(p_restaurant_id, p_customer_id);
  IF v_balance + p_delta < 0 THEN
    RETURN jsonb_build_object('status', 'insufficient_points', 'balance', v_balance);
  END IF;

  INSERT INTO public.customer_loyalty_ledger (
    restaurant_id, customer_id, delta, reason, source_type, source_id, note, created_by_user_id
  ) VALUES (
    p_restaurant_id, p_customer_id, p_delta, 'manual_adjust', 'manual', p_request_id, v_clean_note, p_operator_id
  );

  PERFORM public.log_coupon_change(
    p_restaurant_id, 'customer', p_customer_id, 'LOYALTY_POINTS_ADJUSTED',
    p_operator_id, p_operator_name, p_operator_role,
    jsonb_build_object('delta', p_delta, 'note', v_clean_note, 'balance', v_balance + p_delta)
  );
  RETURN jsonb_build_object('status', 'done', 'balance', v_balance + p_delta, 'duplicate', false);
END;
$$;

-- 扫错会员更正（仅限收款当天、未用券、原收款有 customer_id）。
CREATE FUNCTION public.correct_payment_member(
  p_restaurant_id uuid,
  p_payment_id uuid,
  p_new_customer_id uuid,
  p_request_id uuid,
  p_operator_id uuid,
  p_operator_name text,
  p_operator_role text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_today constant date := (now() AT TIME ZONE public.restaurant_timezone(p_restaurant_id))::date;
  v_payment public.session_collected_payments%ROWTYPE;
  v_old_id uuid;
  v_old_balance integer;
  v_old_net integer;
  v_reversal integer := 0;
  v_new_net integer;
  v_expected integer;
  v_credit integer := 0;
  v_other_payment public.session_collected_payments%ROWTYPE;
  v_other_points integer;
  v_rule public.loyalty_rules%ROWTYPE;
BEGIN
  IF p_request_id IS NULL OR p_new_customer_id IS NULL THEN
    RETURN jsonb_build_object('status', 'invalid_request');
  END IF;

  SELECT * INTO v_payment FROM public.session_collected_payments p
  WHERE p.restaurant_id = p_restaurant_id AND p.id = p_payment_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'payment_not_found');
  END IF;
  IF (v_payment.created_at AT TIME ZONE public.restaurant_timezone(p_restaurant_id))::date <> v_today THEN
    RETURN jsonb_build_object('status', 'correction_expired');
  END IF;
  IF v_payment.customer_id IS NULL THEN
    RETURN jsonb_build_object('status', 'payment_no_member');
  END IF;
  IF v_payment.coupon_amount > 0 THEN
    RETURN jsonb_build_object('status', 'coupon_payment_locked');
  END IF;
  v_old_id := v_payment.customer_id;
  IF v_old_id = p_new_customer_id THEN
    RETURN jsonb_build_object('status', 'same_member');
  END IF;

  -- 按固定顺序锁两位会员，防止死锁
  PERFORM 1 FROM public.customers c
  WHERE c.restaurant_id = p_restaurant_id AND c.id IN (v_old_id, p_new_customer_id)
  ORDER BY c.id
  FOR UPDATE;

  IF NOT EXISTS (
    SELECT 1 FROM public.customers c
    WHERE c.restaurant_id = p_restaurant_id
      AND c.id = p_new_customer_id
      AND c.enrollment_status = 'member'
      AND c.status = 'active'
  ) THEN
    RETURN jsonb_build_object('status', 'member_not_active');
  END IF;

  -- 同一次更正幂等
  IF EXISTS (
    SELECT 1 FROM public.customer_loyalty_ledger l
    WHERE l.restaurant_id = p_restaurant_id
      AND l.reason IN ('wrong_member_reversal', 'wrong_member_credit')
      AND l.source_id = p_request_id
  ) THEN
    RETURN jsonb_build_object('status', 'done', 'duplicate', true);
  END IF;

  v_old_balance := public.customer_loyalty_balance(p_restaurant_id, v_old_id);
  v_old_net := public.customer_origin_loyalty_net(p_restaurant_id, v_old_id, p_payment_id);
  IF v_old_net > 0 AND v_old_balance > 0 THEN
    v_reversal := least(v_old_balance, v_old_net);
    INSERT INTO public.customer_loyalty_ledger (
      restaurant_id, customer_id, delta, reason, source_type, source_id, origin_id, created_by_user_id
    ) VALUES (
      p_restaurant_id, v_old_id, -v_reversal, 'wrong_member_reversal',
      'member_correction', p_request_id, p_payment_id, p_operator_id
    );
  END IF;

  v_new_net := public.customer_origin_loyalty_net(p_restaurant_id, p_new_customer_id, p_payment_id);
  v_expected := public.compute_dine_in_loyalty_points(
    p_restaurant_id, v_payment.session_id, p_new_customer_id, v_payment.amount, p_payment_id
  );
  IF v_expected - v_new_net > 0 THEN
    v_credit := v_expected - v_new_net;
    INSERT INTO public.customer_loyalty_ledger (
      restaurant_id, customer_id, delta, reason, source_type, source_id, origin_id, created_by_user_id
    ) VALUES (
      p_restaurant_id, p_new_customer_id, v_credit, 'wrong_member_credit',
      'member_correction', p_request_id, p_payment_id, p_operator_id
    );
  END IF;

  UPDATE public.session_collected_payments
  SET customer_id = p_new_customer_id
  WHERE id = p_payment_id;

  -- 按次模式：原会员在本桌若还有其他达标收款且净积分为 0，则改由其中一笔补计 1 次
  SELECT * INTO v_rule FROM public.loyalty_rules WHERE restaurant_id = p_restaurant_id;
  IF FOUND AND v_rule.enabled AND v_rule.earn_mode = 'per_visit' AND v_reversal > 0 THEN
    SELECT * INTO v_other_payment
    FROM public.session_collected_payments sp
    WHERE sp.restaurant_id = p_restaurant_id
      AND sp.session_id = v_payment.session_id
      AND sp.id <> p_payment_id
      AND sp.customer_id = v_old_id
      AND sp.amount >= v_rule.min_spend_eur
      AND public.customer_origin_loyalty_net(p_restaurant_id, v_old_id, sp.id) = 0
    ORDER BY sp.created_at, sp.id
    LIMIT 1;
    IF FOUND THEN
      v_other_points := public.compute_dine_in_loyalty_points(
        p_restaurant_id, v_payment.session_id, v_old_id, v_other_payment.amount, v_other_payment.id
      );
      IF v_other_points > 0 THEN
        INSERT INTO public.customer_loyalty_ledger (
          restaurant_id, customer_id, delta, reason, source_type, source_id, origin_id, created_by_user_id
        ) VALUES (
          p_restaurant_id, v_old_id, v_other_points, 'wrong_member_credit',
          'member_correction', p_request_id, v_other_payment.id, p_operator_id
        )
        ON CONFLICT DO NOTHING;
      END IF;
    END IF;
  END IF;

  PERFORM public.log_coupon_change(
    p_restaurant_id, 'customer', v_old_id, 'LOYALTY_MEMBER_CORRECTED',
    p_operator_id, p_operator_name, p_operator_role,
    jsonb_build_object('payment_id', p_payment_id, 'to_customer_id', p_new_customer_id, 'reversed', v_reversal)
  );
  PERFORM public.log_coupon_change(
    p_restaurant_id, 'customer', p_new_customer_id, 'LOYALTY_MEMBER_CORRECTED',
    p_operator_id, p_operator_name, p_operator_role,
    jsonb_build_object('payment_id', p_payment_id, 'from_customer_id', v_old_id, 'credited', v_credit)
  );
  RETURN jsonb_build_object(
    'status', 'done',
    'reversed', v_reversal,
    'credited', v_credit,
    'duplicate', false
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. 更新既有函数（收款入账、作废退分、设置、合并客档、删菜、清除、列表、清库）
-- ---------------------------------------------------------------------------
-- 收款：增加可选 p_customer_id（无券也可绑定会员攒分）。先删旧 10 参签名避免重载。
DROP FUNCTION public.confirm_bill_split_payment(uuid, uuid, uuid, jsonb, numeric, uuid, text, boolean, jsonb, uuid);
CREATE FUNCTION public.confirm_bill_split_payment(
  p_restaurant_id uuid,
  p_bill_split_id uuid,
  p_party_id uuid,
  p_invoice_ticket jsonb,
  p_collected_amount numeric DEFAULT NULL::numeric,
  p_created_by_user_id uuid DEFAULT NULL::uuid,
  p_payment_method text DEFAULT NULL::text,
  p_hold_open boolean DEFAULT false,
  p_payment_lines jsonb DEFAULT NULL::jsonb,
  p_client_request_id uuid DEFAULT NULL::uuid,
  p_customer_id uuid DEFAULT NULL::uuid
) RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_split public.bill_splits%rowtype;
  v_raw_result jsonb;
  v_base_rows jsonb;
  v_persons jsonb;
  v_next_result jsonb;
  v_row jsonb;
  v_all_paid boolean;
  v_final_amount numeric := 0;
  v_i integer;
  v_len integer;
  v_person_index integer := -1;
  v_session public.table_sessions%rowtype;
  v_session_id uuid;
  v_precheck_status text;
  v_due record;
  v_coupons jsonb;
  v_coupon_amount numeric;
  v_coupon_customer_id uuid;
  v_payment_customer_id uuid;
  v_collected numeric;
  v_person_name text;
  v_payment_id uuid;
  v_ticket_id uuid;
  v_payment_method text;
  v_payment_lines jsonb;
  v_line jsonb;
  v_line_sum numeric := 0;
  v_has_cash boolean := false;
  v_has_mb boolean := false;
  v_line_method text;
  v_line_amount numeric;
  v_dup public.session_collected_payments%rowtype;
  v_party uuid;
  v_row_party uuid;
  v_stamped boolean := false;
  v_null_count integer := 0;
  v_null_idx integer := -1;
begin
  if p_party_id is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_party_id');
  end if;

  v_payment_method := upper(trim(coalesce(p_payment_method, '')));
  if v_payment_method = '' then
    v_payment_method := null;
  elsif v_payment_method not in ('CASH', 'MULTIBANCO', 'MIXED') then
    return jsonb_build_object('ok', false, 'code', 'invalid_payment_method');
  end if;

  v_payment_lines := p_payment_lines;
  if v_payment_method = 'MIXED' then
    if v_payment_lines is null or jsonb_typeof(v_payment_lines) <> 'array'
       or jsonb_array_length(v_payment_lines) < 2 then
      return jsonb_build_object('ok', false, 'code', 'missing_payment_lines');
    end if;
  end if;

  select session_id, status
  into v_session_id, v_precheck_status
  from public.bill_splits
  where id = p_bill_split_id
    and restaurant_id = p_restaurant_id;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'bill_split_not_found');
  end if;

  if v_precheck_status = 'cancelled' then
    return jsonb_build_object('ok', false, 'code', 'bill_split_cancelled');
  end if;

  if v_session_id is null then
    return jsonb_build_object('ok', false, 'code', 'no_session');
  end if;

  perform pg_advisory_xact_lock(hashtext(v_session_id::text));

  select *
  into v_split
  from public.bill_splits
  where id = p_bill_split_id
    and restaurant_id = p_restaurant_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'bill_split_not_found');
  end if;

  if v_split.status = 'cancelled' then
    return jsonb_build_object('ok', false, 'code', 'bill_split_cancelled');
  end if;

  if p_client_request_id is not null then
    select * into v_dup
    from public.session_collected_payments
    where restaurant_id = p_restaurant_id
      and client_request_id = p_client_request_id;
    if found then
      if v_dup.bill_split_id is distinct from p_bill_split_id
         or v_dup.party_id is distinct from p_party_id
         or (p_collected_amount is not null
             and round(v_dup.amount, 2) <> round(p_collected_amount, 2)) then
        return jsonb_build_object('ok', false, 'code', 'client_request_id_conflict');
      end if;
      v_next_result := coalesce(v_split.result, '[]'::jsonb);
      v_all_paid := v_split.status = 'paid';
      if v_all_paid then
        v_final_amount := public.session_total_collected(p_restaurant_id, v_split.session_id);
      else
        select coalesce(sum((elem->>'amount')::numeric), 0)
        into v_final_amount
        from jsonb_array_elements(v_next_result) as elem;
      end if;
      return jsonb_build_object(
        'ok', true,
        'all_paid', v_all_paid,
        'result', v_next_result,
        'final_amount', v_final_amount,
        'session_id', v_split.session_id,
        'table_id', v_split.table_id,
        'display_name', v_split.display_name,
        'order_ids', coalesce(to_jsonb(v_split.order_ids), '[]'::jsonb),
        'row_name', v_dup.person_name,
        'row_amount', v_dup.amount,
        'row_gross_amount', v_dup.gross_amount,
        'row_coupon_amount', v_dup.coupon_amount,
        'collected_payment_id', v_dup.id,
        'invoice_ticket_id', v_dup.invoice_ticket_id,
        'confirmed_party_id', v_dup.party_id,
        'confirmed_person_index', v_dup.person_index,
        'payment_method', v_dup.payment_method,
        'payment_lines', v_dup.payment_lines,
        'newly_paid', false,
        'should_print_split', false,
        'should_print_final', false,
        'should_close_session', false
      );
    end if;
  end if;

  v_raw_result := coalesce(v_split.result, '[]'::jsonb);
  if jsonb_typeof(v_raw_result) <> 'array' then
    v_raw_result := '[]'::jsonb;
  end if;
  v_persons := coalesce(v_split.persons, '[]'::jsonb);
  if jsonb_typeof(v_persons) <> 'array' then
    v_persons := '[]'::jsonb;
  end if;

  if jsonb_array_length(v_raw_result) = 0 then
    if coalesce(v_split.total_amount, 0) > 0 then
      v_base_rows := jsonb_build_array(
        jsonb_build_object(
          'name', 'Total',
          'amount', v_split.total_amount,
          'party_id', p_party_id::text
        )
      );
      v_stamped := true;
    else
      return jsonb_build_object('ok', false, 'code', 'empty_split');
    end if;
  else
    v_base_rows := v_raw_result;
  end if;

  v_len := jsonb_array_length(v_base_rows);

  for v_i in 0 .. v_len - 1 loop
    v_row := v_base_rows -> v_i;
    begin
      v_row_party := nullif(btrim(coalesce(v_row ->> 'party_id', '')), '')::uuid;
    exception
      when others then
        v_row_party := null;
    end;
    if v_row_party = p_party_id then
      v_person_index := v_i;
      exit;
    end if;
  end loop;

  if v_person_index < 0 then
    v_null_count := 0;
    v_null_idx := -1;
    for v_i in 0 .. v_len - 1 loop
      v_row := v_base_rows -> v_i;
      begin
        v_row_party := nullif(btrim(coalesce(v_row ->> 'party_id', '')), '')::uuid;
      exception
        when others then
          v_row_party := null;
      end;
      if v_row_party is null then
        v_null_count := v_null_count + 1;
        v_null_idx := v_i;
      end if;
    end loop;
    if v_null_count = 1 or (v_len = 1 and v_null_idx >= 0) then
      v_i := v_null_idx;
      v_base_rows := jsonb_set(
        v_base_rows,
        array[v_i::text],
        (v_base_rows -> v_i) || jsonb_build_object('party_id', p_party_id::text),
        true
      );
      if v_i < jsonb_array_length(v_persons) then
        v_persons := jsonb_set(
          v_persons,
          array[v_i::text],
          (v_persons -> v_i) || jsonb_build_object('party_id', p_party_id::text),
          true
        );
      end if;
      v_person_index := v_i;
      v_stamped := true;
    end if;
  end if;

  if v_person_index < 0 then
    return jsonb_build_object('ok', false, 'code', 'invalid_party_id');
  end if;

  if v_stamped then
    update public.bill_splits
    set result = v_base_rows,
        persons = case
          when jsonb_array_length(v_persons) > 0 then v_persons
          else persons
        end
    where id = p_bill_split_id;
  end if;

  v_row := v_base_rows -> v_person_index;
  v_person_name := coalesce(v_row ->> 'name', '');
  v_party := p_party_id;

  select * into v_due
  from public.checkout_seat_dues(
    p_restaurant_id,
    v_split.session_id,
    v_base_rows,
    v_split.total_amount,
    v_split.discount_rate
  )
  where seat_index = v_person_index;

  if v_due.due <= 0 then
    return jsonb_build_object('ok', false, 'code', 'already_paid');
  end if;

  v_coupons := public.match_checkout_coupons(v_split, p_invoice_ticket -> 'coupons');
  v_coupon_amount := (v_coupons ->> 'total')::numeric;
  if v_coupon_amount is null or (v_coupon_amount > 0 and v_coupon_amount >= v_due.due) then
    return jsonb_build_object('ok', false, 'code', 'bill_changed');
  end if;
  v_coupon_customer_id := (v_coupons ->> 'customer_id')::uuid;
  if v_coupon_customer_id is not null and p_customer_id is not null and v_coupon_customer_id <> p_customer_id then
    return jsonb_build_object('ok', false, 'code', 'bill_changed');
  end if;
  v_payment_customer_id := coalesce(v_coupon_customer_id, p_customer_id);
  v_due.due := v_due.due - v_coupon_amount;

  v_collected := coalesce(p_collected_amount, v_due.due);
  if v_collected <> v_due.due then
    return jsonb_build_object('ok', false, 'code', 'invalid_collected_amount');
  end if;

  if v_payment_method = 'MIXED' then
    for v_i in 0 .. jsonb_array_length(v_payment_lines) - 1 loop
      v_line := v_payment_lines -> v_i;
      v_line_method := upper(trim(coalesce(v_line ->> 'method', '')));
      v_line_amount := coalesce((v_line ->> 'amount')::numeric, 0);
      if v_line_method not in ('CASH', 'MULTIBANCO') or v_line_amount <= 0 then
        return jsonb_build_object('ok', false, 'code', 'invalid_payment_lines');
      end if;
      if v_line_method = 'CASH' then v_has_cash := true; end if;
      if v_line_method = 'MULTIBANCO' then v_has_mb := true; end if;
      v_line_sum := v_line_sum + v_line_amount;
    end loop;
    if not v_has_cash or not v_has_mb then
      return jsonb_build_object('ok', false, 'code', 'invalid_payment_lines');
    end if;
    if round(v_line_sum, 2) <> round(v_collected, 2) then
      return jsonb_build_object('ok', false, 'code', 'payment_lines_amount_mismatch');
    end if;
  end if;

  v_ticket_id := public.save_checkout_invoice_ticket(
    v_split, p_invoice_ticket, v_due.unpaid_gross, v_due.due
  );
  if v_ticket_id is null then
    return jsonb_build_object('ok', false, 'code', 'bill_changed');
  end if;

  insert into public.session_collected_payments (
    restaurant_id,
    session_id,
    party_id,
    person_index,
    person_name,
    amount,
    gross_amount,
    coupon_amount,
    customer_id,
    bill_split_id,
    created_by_user_id,
    payment_method,
    payment_lines,
    client_request_id,
    invoice_ticket_id
  ) values (
    p_restaurant_id,
    v_split.session_id,
    v_party,
    v_person_index,
    v_person_name,
    v_collected,
    v_due.unpaid_gross,
    v_coupon_amount,
    v_payment_customer_id,
    p_bill_split_id,
    p_created_by_user_id,
    v_payment_method,
    v_payment_lines,
    p_client_request_id,
    v_ticket_id
  )
  returning id into v_payment_id;

  if v_coupon_amount > 0 then
    update public.coupons as c
    set status = 'redeemed',
        redeemed_at = now(),
        redeemed_session_id = v_split.session_id,
        redeemed_amount_total = t.amount
    from jsonb_to_recordset(p_invoice_ticket -> 'coupons') as t(coupon_id uuid, amount numeric)
    where c.id = t.coupon_id;
  end if;

  -- 按实收计算并写入堂食积分（仅 active member 且规则启用时）
  if v_payment_customer_id is not null then
    perform public.award_dine_in_loyalty_points(
      p_restaurant_id,
      v_split.session_id,
      v_payment_id,
      v_payment_customer_id,
      v_collected,
      p_created_by_user_id
    );
  end if;

  v_next_result := public.reconcile_split_result_paid_from_ledger(
    v_base_rows,
    p_restaurant_id,
    v_split.session_id,
    v_split.total_amount,
    v_split.discount_rate
  );

  select coalesce(bool_and(coalesce((elem ->> 'paid')::boolean, false)), false)
  into v_all_paid
  from jsonb_array_elements(v_next_result) as elem;

  if coalesce(p_hold_open, false) then
    v_all_paid := false;
  end if;

  if v_all_paid then
    v_final_amount := public.session_total_collected(
      p_restaurant_id,
      v_split.session_id
    );
  else
    select coalesce(sum((elem->>'amount')::numeric), 0)
    into v_final_amount
    from jsonb_array_elements(v_base_rows) as elem;
  end if;

  update public.bill_splits
  set
    status = case when v_all_paid then 'paid' else 'requested' end,
    total_amount = v_split.total_amount,
    result = v_next_result
  where id = p_bill_split_id;

  v_row := v_next_result -> v_person_index;

  if v_all_paid then
    select *
    into v_session
    from public.table_sessions
    where id = v_split.session_id
    for update;

    if not found then
      return jsonb_build_object(
        'ok', false,
        'code', 'session_close_failed',
        'message', 'session not found'
      );
    end if;

    if v_session.status = 'closed' then
      return jsonb_build_object(
        'ok', false,
        'code', 'session_close_failed',
        'message', 'session already closed'
      );
    end if;

    update public.table_sessions
    set status = 'closed',
        closed_at = now(),
        closed_by_user_id = p_created_by_user_id
    where id = v_split.session_id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'all_paid', v_all_paid,
    'result', v_next_result,
    'final_amount', v_final_amount,
    'session_id', v_split.session_id,
    'table_id', v_split.table_id,
    'display_name', v_split.display_name,
    'order_ids', coalesce(to_jsonb(v_split.order_ids), '[]'::jsonb),
    'row_name', v_row ->> 'name',
    'row_amount', v_collected,
    'row_gross_amount', v_due.unpaid_gross,
    'row_coupon_amount', v_coupon_amount,
    'collected_payment_id', v_payment_id,
    'invoice_ticket_id', v_ticket_id,
    'confirmed_party_id', v_party,
    'confirmed_person_index', v_person_index,
    'payment_method', v_payment_method,
    'payment_lines', v_payment_lines,
    'newly_paid', true,
    'should_print_split', false,
    'should_print_final', false,
    'should_close_session', v_all_paid
  );
exception
  when others then
    return jsonb_build_object(
      'ok', false,
      'code', 'bill_update_failed',
      'message', sqlerrm
    );
end;
$function$;

-- 作废券：若是未过期的积分兑换券，同一事务按原扣分数写 tier_refund。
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

-- 设置：增加 manual_points_max_delta。
DROP FUNCTION public.save_coupon_settings(uuid, integer, numeric, integer, integer, uuid, text, text, integer, integer, integer);
CREATE FUNCTION public.save_coupon_settings(
  p_restaurant_id uuid,
  p_auth_email_daily_limit integer,
  p_max_amount_eur numeric,
  p_max_item_qty integer,
  p_max_headcount integer,
  p_operator_id uuid,
  p_operator_name text,
  p_operator_role text,
  p_max_cash_per_table integer DEFAULT NULL,
  p_max_menu_item_per_table integer DEFAULT NULL,
  p_max_buffet_headcount_per_table integer DEFAULT NULL,
  p_manual_points_max_delta integer DEFAULT NULL
) RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  INSERT INTO public.customer_program_settings AS s (
    restaurant_id, auth_email_daily_limit, manual_coupon_max_amount_eur, manual_coupon_max_item_qty,
    manual_coupon_max_headcount, max_cash_coupons_per_table, max_menu_item_coupons_per_table,
    max_buffet_headcount_coupons_per_table, manual_points_max_delta, updated_by_user_id
  ) VALUES (
    p_restaurant_id, p_auth_email_daily_limit, p_max_amount_eur, p_max_item_qty, p_max_headcount,
    coalesce(p_max_cash_per_table, 1), coalesce(p_max_menu_item_per_table, 1),
    coalesce(p_max_buffet_headcount_per_table, 1), coalesce(p_manual_points_max_delta, 100),
    p_operator_id
  )
  ON CONFLICT (restaurant_id) DO UPDATE
  SET auth_email_daily_limit = excluded.auth_email_daily_limit,
      manual_coupon_max_amount_eur = excluded.manual_coupon_max_amount_eur,
      manual_coupon_max_item_qty = excluded.manual_coupon_max_item_qty,
      manual_coupon_max_headcount = excluded.manual_coupon_max_headcount,
      max_cash_coupons_per_table = coalesce(p_max_cash_per_table, s.max_cash_coupons_per_table),
      max_menu_item_coupons_per_table = coalesce(p_max_menu_item_per_table, s.max_menu_item_coupons_per_table),
      max_buffet_headcount_coupons_per_table =
        coalesce(p_max_buffet_headcount_per_table, s.max_buffet_headcount_coupons_per_table),
      manual_points_max_delta = coalesce(p_manual_points_max_delta, s.manual_points_max_delta),
      updated_at = now(), updated_by_user_id = excluded.updated_by_user_id;
  PERFORM public.log_coupon_change(
    p_restaurant_id, 'restaurant', p_restaurant_id, 'COUPON_SETTINGS_SAVED',
    p_operator_id, p_operator_name, p_operator_role,
    jsonb_build_object(
      'max_amount_eur', p_max_amount_eur,
      'max_item_qty', p_max_item_qty,
      'max_headcount', p_max_headcount,
      'auth_email_daily_limit', p_auth_email_daily_limit,
      'max_cash_per_table', p_max_cash_per_table,
      'max_menu_item_per_table', p_max_menu_item_per_table,
      'max_buffet_headcount_per_table', p_max_buffet_headcount_per_table,
      'manual_points_max_delta', p_manual_points_max_delta
    )
  );
END;
$function$;

-- 合并客档：一并迁移收款、券与积分流水（同源流水合并净额防撞唯一索引，总和不变）。
CREATE OR REPLACE FUNCTION public.verify_member_phone(
  p_restaurant_id uuid,
  p_customer_id uuid,
  p_phone text,
  p_execute boolean,
  p_release_open boolean,
  p_operator_id uuid,
  p_operator_name text,
  p_operator_role text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_today constant date := (now() AT TIME ZONE public.restaurant_timezone(p_restaurant_id))::date;
  v_member public.customers%ROWTYPE;
  v_other public.customers%ROWTYPE;
  v_open_reservations uuid[] := '{}';
  v_open_takeaways uuid[] := '{}';
  v_tags text[];
  v_note text;
  v_ledger_row public.customer_loyalty_ledger%ROWTYPE;
  v_existing_ledger public.customer_loyalty_ledger%ROWTYPE;
BEGIN
  PERFORM public.lock_store_customers(p_restaurant_id);
  SELECT * INTO v_member FROM public.customers c
  WHERE c.restaurant_id = p_restaurant_id AND c.id = p_customer_id
    AND c.enrollment_status = 'member' AND c.status <> 'anonymized'
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  SELECT * INTO v_other FROM public.customers c
  WHERE c.restaurant_id = p_restaurant_id AND c.phone = p_phone AND c.id <> p_customer_id
    AND c.status <> 'anonymized'
    AND (c.enrollment_status = 'guest' OR c.phone_verified_at IS NOT NULL)
  FOR UPDATE;

  IF v_other.enrollment_status = 'guest' THEN
    v_tags := ARRAY(
      SELECT x.tag FROM unnest(v_member.tags || v_other.tags) WITH ORDINALITY AS x(tag, n)
      GROUP BY x.tag ORDER BY min(x.n));
    v_note := nullif(concat_ws(E'\n', v_member.preference_note,
      CASE WHEN v_other.preference_note IS DISTINCT FROM v_member.preference_note
        THEN v_other.preference_note END), '');
    IF cardinality(v_tags) > 20 OR length(v_note) > 500 THEN
      RETURN jsonb_build_object('status', 'notes_too_long', 'guest', jsonb_build_object('id', v_other.id, 'name', v_other.name));
    END IF;
  ELSIF v_other.id IS NOT NULL THEN
    v_open_reservations := ARRAY(
      SELECT r.id FROM public.reservations r
      WHERE r.customer_id = v_other.id AND r.guest_phone = p_phone
        AND NOT public.reservation_guest_info_clearable(r.status, r.reservation_date, v_today));
    v_open_takeaways := ARRAY(
      SELECT o.id FROM public.online_takeaway_orders o
      WHERE o.customer_id = v_other.id AND o.guest_phone = p_phone
        AND NOT public.online_takeaway_guest_info_clearable(o.status));
  END IF;

  IF NOT p_execute THEN
    RETURN jsonb_build_object(
      'status', 'ready',
      'guest', CASE WHEN v_other.enrollment_status = 'guest'
        THEN jsonb_build_object('id', v_other.id, 'name', v_other.name) END,
      'holder', CASE WHEN v_other.enrollment_status = 'member'
        THEN jsonb_build_object('id', v_other.id, 'name', v_other.name,
          'open_records', cardinality(v_open_reservations) + cardinality(v_open_takeaways)) END);
  END IF;

  IF v_other.enrollment_status = 'guest' THEN
    UPDATE public.reservations SET customer_id = p_customer_id WHERE customer_id = v_other.id;
    UPDATE public.online_takeaway_orders SET customer_id = p_customer_id WHERE customer_id = v_other.id;
    UPDATE public.session_collected_payments SET customer_id = p_customer_id WHERE customer_id = v_other.id;
    UPDATE public.coupons SET customer_id = p_customer_id WHERE customer_id = v_other.id;
    FOR v_ledger_row IN
      SELECT * FROM public.customer_loyalty_ledger WHERE customer_id = v_other.id ORDER BY created_at, id
    LOOP
      IF v_ledger_row.source_id IS NOT NULL THEN
        SELECT * INTO v_existing_ledger FROM public.customer_loyalty_ledger
        WHERE restaurant_id = p_restaurant_id
          AND customer_id = p_customer_id
          AND reason = v_ledger_row.reason
          AND source_id = v_ledger_row.source_id;
        IF FOUND THEN
          IF v_existing_ledger.delta + v_ledger_row.delta = 0 THEN
            DELETE FROM public.customer_loyalty_ledger WHERE id = v_existing_ledger.id;
          ELSE
            UPDATE public.customer_loyalty_ledger
            SET delta = v_existing_ledger.delta + v_ledger_row.delta
            WHERE id = v_existing_ledger.id;
          END IF;
          DELETE FROM public.customer_loyalty_ledger WHERE id = v_ledger_row.id;
          CONTINUE;
        END IF;
      END IF;
      UPDATE public.customer_loyalty_ledger SET customer_id = p_customer_id WHERE id = v_ledger_row.id;
    END LOOP;
    UPDATE public.operation_logs SET entity_id = p_customer_id
    WHERE restaurant_id = p_restaurant_id AND entity_type = 'customer' AND entity_id = v_other.id;
    DELETE FROM public.customers WHERE id = v_other.id;
    UPDATE public.customers
    SET tags = v_tags, preference_note = v_note,
        acquisition_source = CASE WHEN v_other.created_at < v_member.created_at
          THEN coalesce(v_other.acquisition_source, v_member.acquisition_source)
          ELSE coalesce(v_member.acquisition_source, v_other.acquisition_source) END
    WHERE id = p_customer_id;
  ELSIF v_other.id IS NOT NULL THEN
    UPDATE public.customers SET phone = NULL, phone_verified_at = NULL, updated_at = now()
    WHERE id = v_other.id;
    IF p_release_open THEN
      UPDATE public.reservations SET customer_id = NULL WHERE id = ANY (v_open_reservations);
      UPDATE public.online_takeaway_orders SET customer_id = NULL WHERE id = ANY (v_open_takeaways);
    END IF;
    PERFORM public.log_customer_change(
      p_restaurant_id, v_other.id, 'CUSTOMER_PHONE_RELEASED', p_operator_id, p_operator_name, p_operator_role);
  END IF;

  UPDATE public.customers SET phone = p_phone, phone_verified_at = now(), updated_at = now()
  WHERE id = p_customer_id;
  PERFORM public.log_customer_change(
    p_restaurant_id, p_customer_id, 'CUSTOMER_PHONE_VERIFIED', p_operator_id, p_operator_name, p_operator_role,
    jsonb_build_object('merged', coalesce(v_other.enrollment_status = 'guest', false)));
  RETURN jsonb_build_object('status', 'done');
END;
$$;

-- 删除菜品前检查绑定：券 + 活动 + 启用中的兑换档位。
DROP FUNCTION public.menu_items_coupon_usage(uuid, uuid[]);
CREATE FUNCTION public.menu_items_coupon_usage(p_restaurant_id uuid, p_item_ids uuid[])
RETURNS TABLE (coupons bigint, campaigns bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT
    (SELECT count(*) FROM public.coupons c
     WHERE c.restaurant_id = p_restaurant_id AND c.status = 'issued' AND c.reward_type = 'menu_item'
       AND c.reward_payload ->> 'menu_item_id' = ANY (p_item_ids::text[])
       AND c.valid_until >= (now() AT TIME ZONE public.restaurant_timezone(p_restaurant_id))::date),
    (SELECT count(*) FROM public.coupon_campaigns g
     WHERE g.restaurant_id = p_restaurant_id AND g.enabled AND g.reward_type = 'menu_item'
       AND g.reward_payload ->> 'menu_item_id' = ANY (p_item_ids::text[]))
    + (SELECT count(*) FROM public.loyalty_reward_tiers t
       WHERE t.restaurant_id = p_restaurant_id AND t.enabled AND t.reward_type = 'menu_item'
         AND t.reward_payload ->> 'menu_item_id' = ANY (p_item_ids::text[]))
$$;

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

  UPDATE public.coupon_campaigns SET enabled = false, updated_at = now()
  WHERE restaurant_id = p_restaurant_id AND enabled
    AND reward_type = 'menu_item'
    AND reward_payload ->> 'menu_item_id' = ANY (v_deleted_ids::text[]);

  UPDATE public.loyalty_reward_tiers SET enabled = false, updated_at = now()
  WHERE restaurant_id = p_restaurant_id AND enabled
    AND reward_type = 'menu_item'
    AND reward_payload ->> 'menu_item_id' = ANY (v_deleted_ids::text[]);

  UPDATE public.restaurants
  SET menu_catalog_version = menu_catalog_version + 1
  WHERE id = p_restaurant_id;

  RETURN jsonb_build_object('ok', true, 'deleted_ids', to_jsonb(v_deleted_ids));
END;
$$;

-- 90 天清除：补齐收款与积分合计为 0 的条件。
CREATE OR REPLACE FUNCTION public.expired_guest_customer_ids(p_restaurant_id uuid, p_cutoff timestamptz)
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT c.id
  FROM public.customers c
  WHERE c.restaurant_id = p_restaurant_id
    AND c.enrollment_status = 'guest'
    AND c.status <> 'anonymized'
    AND c.created_at < p_cutoff
    AND public.customer_loyalty_balance(p_restaurant_id, c.id) = 0
    AND NOT EXISTS (
      SELECT 1 FROM public.session_collected_payments sp
      WHERE sp.restaurant_id = p_restaurant_id AND sp.customer_id = c.id AND sp.created_at >= p_cutoff
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.reservations r
      WHERE r.customer_id = c.id
        AND (
          r.created_at >= p_cutoff
          OR r.reservation_date >= (p_cutoff AT TIME ZONE public.restaurant_timezone(p_restaurant_id))::date
        )
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.online_takeaway_orders o
      WHERE o.customer_id = c.id
        AND (o.created_at >= p_cutoff OR NOT public.online_takeaway_guest_info_clearable(o.status))
    )
$$;

-- 客户列表：增加近 30 天攒分次数（earn_count_30d），直接统计流水表，不存冗余列。
DROP FUNCTION public.search_customers(uuid, text, integer, integer);
CREATE FUNCTION public.search_customers(p_restaurant_id uuid, p_q text, p_limit integer, p_offset integer)
RETURNS TABLE (
  id uuid, name text, phone text, email text, enrollment_status text, status text, tags text[],
  created_at timestamptz, reservation_count bigint, takeaway_count bigint,
  earn_count_30d bigint, last_activity_at timestamptz, total_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH term AS (
    SELECT
      '%' || replace(replace(replace(btrim(coalesce(p_q, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%' AS pattern,
      regexp_replace(coalesce(p_q, ''), '\D', '', 'g') AS digits
  ),
  matched AS (
    SELECT c.*, count(*) OVER () AS total
    FROM public.customers c, term t
    WHERE c.restaurant_id = p_restaurant_id
      AND c.status <> 'anonymized'
      AND (
        c.name ILIKE t.pattern
        OR c.email ILIKE t.pattern
        OR (length(t.digits) >= 3 AND c.phone LIKE '%' || t.digits || '%')
        OR EXISTS (
          SELECT 1 FROM public.reservations r
          WHERE r.customer_id = c.id AND r.guest_email ILIKE t.pattern)
        OR EXISTS (
          SELECT 1 FROM public.online_takeaway_orders o
          WHERE o.customer_id = c.id AND o.guest_email ILIKE t.pattern)
      )
    ORDER BY c.created_at DESC, c.id
    LIMIT p_limit OFFSET p_offset
  )
  SELECT
    m.id, m.name, m.phone,
    coalesce(m.email, r.email, o.email),
    m.enrollment_status, m.status, m.tags, m.created_at,
    r.n, o.n, e.n,
    greatest(r.last_at, o.last_at),
    m.total
  FROM matched m
  CROSS JOIN LATERAL (
    SELECT count(*) FILTER (WHERE x.status <> 'declined') AS n,
           max(x.created_at) AS last_at,
           (array_agg(x.guest_email ORDER BY x.created_at DESC) FILTER (WHERE x.guest_email IS NOT NULL))[1] AS email
    FROM public.reservations x WHERE x.customer_id = m.id
  ) r
  CROSS JOIN LATERAL (
    SELECT count(*) FILTER (WHERE x.status = 'completed') AS n,
           max(x.created_at) AS last_at,
           (array_agg(x.guest_email ORDER BY x.created_at DESC) FILTER (WHERE x.guest_email IS NOT NULL))[1] AS email
    FROM public.online_takeaway_orders x WHERE x.customer_id = m.id
  ) o
  CROSS JOIN LATERAL (
    SELECT count(*) AS n
    FROM public.customer_loyalty_ledger l
    WHERE l.restaurant_id = p_restaurant_id
      AND l.customer_id = m.id
      AND l.reason IN ('earn_dine_in', 'earn_takeaway')
      AND l.created_at >= now() - interval '30 days'
  ) e
$$;

-- 交付清库：先删积分流水，保留 loyalty_rules 与 loyalty_reward_tiers。
CREATE OR REPLACE FUNCTION public.clear_restaurant_business_data(p_restaurant_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_exists boolean;
BEGIN
  IF p_restaurant_id IS NULL THEN
    RAISE EXCEPTION 'restaurant_id_required';
  END IF;

  SELECT EXISTS (SELECT 1 FROM public.restaurants WHERE id = p_restaurant_id)
    INTO v_exists;
  IF NOT v_exists THEN
    RAISE EXCEPTION 'restaurant_not_found';
  END IF;

  DELETE FROM public.checkout_coupon_selections WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.customer_loyalty_ledger WHERE restaurant_id = p_restaurant_id;

  DELETE FROM public.cash_drawer_jobs WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.print_jobs WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.bill_sync_jobs WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.abnormal_operations WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.operation_logs WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.analytics_daily_restaurant_stats WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.analytics_daily_menu_item_stats WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.analytics_daily_menu_item_consumption WHERE restaurant_id = p_restaurant_id;

  DELETE FROM public.dish_feedback WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.feedback_sessions WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.bill_split_ticket_calls WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.table_checkout_signals WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.session_collected_payments WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.checkout_invoice_tickets WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.order_append_idempotency WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.table_order_round_lines
    WHERE round_id IN (
      SELECT id FROM public.table_order_rounds WHERE restaurant_id = p_restaurant_id
    );
  DELETE FROM public.table_order_round_clients WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.table_order_rounds WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.table_session_events WHERE restaurant_id = p_restaurant_id;

  UPDATE public.table_sessions
    SET merge_into_session_id = NULL
    WHERE restaurant_id = p_restaurant_id
      AND merge_into_session_id IS NOT NULL;

  DELETE FROM public.online_takeaway_orders WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.reservations WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.customer_auth_tokens WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.customer_auth_attempts WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.coupons WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.customers WHERE restaurant_id = p_restaurant_id;

  DELETE FROM public.bill_splits WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.orders WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.table_sessions WHERE restaurant_id = p_restaurant_id;

  DELETE FROM public.table_party_group_members WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.table_party_groups WHERE restaurant_id = p_restaurant_id;

  RETURN jsonb_build_object('ok', true, 'restaurant_id', p_restaurant_id);
END;
$function$;

DO $$
DECLARE
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.customer_loyalty_balance(uuid,uuid)',
    'public.customer_origin_loyalty_net(uuid,uuid,uuid)',
    'public.compute_dine_in_loyalty_points(uuid,uuid,uuid,numeric,uuid)',
    'public.award_dine_in_loyalty_points(uuid,uuid,uuid,uuid,numeric,uuid)',
    'public.save_loyalty_rules(uuid,boolean,text,integer,numeric,numeric,uuid,text,text)',
    'public.save_loyalty_reward_tier(uuid,uuid,jsonb,integer,text,numeric,jsonb,integer,integer,uuid,text,text)',
    'public.set_loyalty_reward_tier_enabled(uuid,uuid,boolean,uuid,text,text)',
    'public.redeem_loyalty_tier(uuid,uuid,uuid,uuid,uuid,text,text)',
    'public.adjust_loyalty_points(uuid,uuid,integer,text,uuid,boolean,uuid,text,text)',
    'public.correct_payment_member(uuid,uuid,uuid,uuid,uuid,text,text)',
    'public.confirm_bill_split_payment(uuid,uuid,uuid,jsonb,numeric,uuid,text,boolean,jsonb,uuid,uuid)',
    'public.save_coupon_settings(uuid,integer,numeric,integer,integer,uuid,text,text,integer,integer,integer,integer)',
    'public.menu_items_coupon_usage(uuid,uuid[])',
    'public.search_customers(uuid,text,integer,integer)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END;
$$;

NOTIFY pgrst, 'reload schema';

UPDATE public.restaurant_roles r
SET permissions = (
  SELECT jsonb_agg(s.p ORDER BY s.p)
  FROM (
    SELECT jsonb_array_elements_text(r.permissions) AS p
    UNION
    SELECT 'loyalty.correct'
  ) s
)
WHERE r.preset_key = 'owner';
