-- 会员第 3a 期第 1 步：发券（docs/technical/customer-coupons-db-design.zh.md §3.1）
--  1. customer_program_settings 的单张上限；coupon_campaigns；coupons
--  2. 主题活动、发券（手动 / 活动）、作废、列表、设置
--  3. 删除菜品时停用绑定它的活动；匿名化作废未用的券；交付清库包含券
--  4. 新权限 coupons.issue / coupons.settings / coupons.void（预制角色仅店主）
--
-- 只增加，不删除；旧版代码配新库必须照常工作。选券与核销在第 2 步。

SET LOCAL lock_timeout = '3s';

-- ---------------------------------------------------------------------------
-- 1. 表
-- ---------------------------------------------------------------------------
ALTER TABLE public.customer_program_settings
  ADD COLUMN manual_coupon_max_amount_eur numeric(10,2) NOT NULL DEFAULT 100,
  ADD COLUMN manual_coupon_max_item_qty integer NOT NULL DEFAULT 1,
  ADD COLUMN manual_coupon_max_headcount integer NOT NULL DEFAULT 1,
  ADD CONSTRAINT customer_program_settings_coupon_caps_check CHECK (
    manual_coupon_max_amount_eur > 0 AND manual_coupon_max_item_qty > 0 AND manual_coupon_max_headcount > 0
  );

-- 主题活动。reward_payload：cash {min_spend_eur?}；menu_item {menu_item_id, name_snapshot, qty}；
-- buffet_headcount {side, count}。
CREATE TABLE public.coupon_campaigns (
  id uuid PRIMARY KEY,
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'theme',
  name jsonb NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  starts_on date,
  ends_on date,
  reward_type text NOT NULL,
  amount numeric(10,2),
  reward_payload jsonb NOT NULL DEFAULT '{}',
  valid_days integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT coupon_campaigns_kind_check CHECK (kind = 'theme'),
  CONSTRAINT coupon_campaigns_window_check CHECK (starts_on IS NULL OR ends_on IS NULL OR starts_on <= ends_on),
  CONSTRAINT coupon_campaigns_valid_days_check CHECK (valid_days > 0),
  CONSTRAINT coupon_campaigns_reward_check CHECK (
    (reward_type = 'cash' AND amount IS NOT NULL AND amount > 0)
    OR (reward_type IN ('menu_item', 'buffet_headcount') AND amount IS NULL)
  )
);
CREATE INDEX idx_coupon_campaigns_store ON public.coupon_campaigns (restaurant_id, created_at DESC);

CREATE TABLE public.coupons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  -- 不级联：名下有券的档案不能被悄悄删掉
  customer_id uuid NOT NULL REFERENCES public.customers(id),
  source text NOT NULL,
  campaign_id uuid REFERENCES public.coupon_campaigns(id) ON DELETE SET NULL,
  reward_type text NOT NULL,
  amount numeric(10,2),
  reward_payload jsonb NOT NULL DEFAULT '{}',
  valid_until date NOT NULL,
  status text NOT NULL DEFAULT 'issued',
  customer_email_hmac text,
  issued_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  client_request_id uuid NOT NULL,
  voided_at timestamptz,
  voided_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  void_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT coupons_source_check CHECK (source IN ('manual', 'theme')),
  CONSTRAINT coupons_status_check CHECK (status IN ('issued', 'voided')),
  CONSTRAINT coupons_voided_check CHECK ((status = 'voided') = (voided_at IS NOT NULL)),
  CONSTRAINT coupons_reward_check CHECK (
    (reward_type = 'cash' AND amount IS NOT NULL AND amount > 0)
    OR (reward_type IN ('menu_item', 'buffet_headcount') AND amount IS NULL)
  )
);
COMMENT ON COLUMN public.coupons.valid_until IS
  'Last usable store-local day (inclusive). Expiry is derived, never stored as a status.';

CREATE INDEX idx_coupons_store ON public.coupons (restaurant_id, created_at DESC);
CREATE INDEX idx_coupons_customer ON public.coupons (customer_id, created_at DESC);
CREATE INDEX idx_coupons_dish ON public.coupons (restaurant_id, (reward_payload ->> 'menu_item_id'))
  WHERE status = 'issued' AND reward_type = 'menu_item';
CREATE UNIQUE INDEX coupons_request_uidx ON public.coupons (restaurant_id, client_request_id, customer_id);
-- 同一活动一人一张；注销后用同一邮箱重领也不再发
CREATE UNIQUE INDEX coupons_theme_customer_uidx ON public.coupons (customer_id, campaign_id)
  WHERE source = 'theme';
CREATE UNIQUE INDEX coupons_theme_email_uidx ON public.coupons (restaurant_id, customer_email_hmac, campaign_id)
  WHERE source = 'theme' AND customer_email_hmac IS NOT NULL;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['coupon_campaigns', 'coupons'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', t);
  END LOOP;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. 活动、发券、作废
-- ---------------------------------------------------------------------------
-- 券权益的唯一校验：返回 {status: ok, payload}（食品券带最新菜名），或
-- invalid_reward | over_coupon_limit | dish_not_found。p_unlimited = 有权改券设置的人不受单张上限。
CREATE FUNCTION public.check_coupon_reward(
  p_restaurant_id uuid,
  p_reward_type text,
  p_amount numeric,
  p_payload jsonb,
  p_unlimited boolean
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path TO 'public'
AS $$
DECLARE
  v_caps public.customer_program_settings%ROWTYPE;
  v_names jsonb;
  v_size numeric;
  v_cap numeric;
BEGIN
  SELECT * INTO v_caps FROM public.customer_program_settings s WHERE s.restaurant_id = p_restaurant_id;
  IF p_reward_type = 'cash' THEN
    v_size := p_amount;
    v_cap := coalesce(v_caps.manual_coupon_max_amount_eur, 100);
  ELSIF p_reward_type = 'menu_item' THEN
    v_size := (p_payload ->> 'qty')::integer;
    v_cap := coalesce(v_caps.manual_coupon_max_item_qty, 1);
  ELSIF p_reward_type = 'buffet_headcount' AND p_payload ->> 'side' IN ('adult', 'child') THEN
    v_size := (p_payload ->> 'count')::integer;
    v_cap := coalesce(v_caps.manual_coupon_max_headcount, 1);
  END IF;
  IF v_size IS NULL OR v_size <= 0
    OR (p_reward_type <> 'cash' AND p_amount IS NOT NULL)
    OR (p_payload ->> 'min_spend_eur')::numeric <= 0 THEN
    RETURN jsonb_build_object('status', 'invalid_reward');
  END IF;
  IF NOT p_unlimited AND v_size > v_cap THEN
    RETURN jsonb_build_object('status', 'over_coupon_limit', 'limit', v_cap);
  END IF;
  IF p_reward_type = 'menu_item' THEN
    SELECT jsonb_strip_nulls(jsonb_build_object('pt', m.name_pt, 'en', m.name_en, 'zh', m.name_zh)) INTO v_names
    FROM public.menu_items m
    WHERE m.restaurant_id = p_restaurant_id AND m.id = (p_payload ->> 'menu_item_id')::uuid;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('status', 'dish_not_found');
    END IF;
    RETURN jsonb_build_object('status', 'ok', 'payload', p_payload || jsonb_build_object('name_snapshot', v_names));
  END IF;
  RETURN jsonb_build_object('status', 'ok', 'payload', p_payload);
END;
$$;

CREATE FUNCTION public.log_coupon_change(
  p_restaurant_id uuid,
  p_entity_type text,
  p_entity_id uuid,
  p_action text,
  p_operator_id uuid,
  p_operator_name text,
  p_operator_role text,
  p_after jsonb
) RETURNS void
LANGUAGE sql
SET search_path TO 'public'
AS $$
  INSERT INTO public.operation_logs (
    restaurant_id, action_type, entity_type, entity_id, operator_id, operator_name, operator_role, after_data
  ) VALUES (
    p_restaurant_id, p_action, p_entity_type, p_entity_id, p_operator_id, p_operator_name, p_operator_role, p_after
  )
$$;

-- 新建（编号由页面生成，重复提交只建一条）或修改主题活动。新建即启用；修改不改变启用状态。
-- status：done | campaign_not_found | invalid_reward | over_coupon_limit | dish_not_found
CREATE FUNCTION public.save_coupon_campaign(
  p_restaurant_id uuid,
  p_campaign_id uuid,
  p_name jsonb,
  p_starts_on date,
  p_ends_on date,
  p_reward_type text,
  p_amount numeric,
  p_reward_payload jsonb,
  p_valid_days integer,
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
  v_check constant jsonb :=
    public.check_coupon_reward(p_restaurant_id, p_reward_type, p_amount, p_reward_payload, p_unlimited);
BEGIN
  IF v_check ->> 'status' <> 'ok' THEN
    RETURN v_check;
  END IF;
  INSERT INTO public.coupon_campaigns AS c (
    id, restaurant_id, name, enabled, starts_on, ends_on, reward_type, amount, reward_payload, valid_days,
    updated_by_user_id
  ) VALUES (
    p_campaign_id, p_restaurant_id, p_name, true, p_starts_on, p_ends_on, p_reward_type, p_amount,
    v_check -> 'payload', p_valid_days, p_operator_id
  )
  ON CONFLICT (id) DO UPDATE
  SET name = excluded.name, starts_on = excluded.starts_on, ends_on = excluded.ends_on,
      reward_type = excluded.reward_type, amount = excluded.amount, reward_payload = excluded.reward_payload,
      valid_days = excluded.valid_days, updated_at = now(), updated_by_user_id = excluded.updated_by_user_id
  WHERE c.restaurant_id = p_restaurant_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'campaign_not_found');
  END IF;
  PERFORM public.log_coupon_change(
    p_restaurant_id, 'coupon_campaign', p_campaign_id, 'COUPON_CAMPAIGN_SAVED',
    p_operator_id, p_operator_name, p_operator_role,
    jsonb_build_object('name', p_name, 'reward_type', p_reward_type, 'amount', p_amount,
      'reward_payload', v_check -> 'payload'));
  RETURN jsonb_build_object('status', 'done');
END;
$$;

-- 启用 / 停用。启用时重新校验权益（菜品可能已删除）；停用总是允许，不影响已发出的券。
CREATE FUNCTION public.set_coupon_campaign_enabled(
  p_restaurant_id uuid,
  p_campaign_id uuid,
  p_enabled boolean,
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
  v_row public.coupon_campaigns%ROWTYPE;
  v_check jsonb;
BEGIN
  SELECT * INTO v_row FROM public.coupon_campaigns c
  WHERE c.restaurant_id = p_restaurant_id AND c.id = p_campaign_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'campaign_not_found');
  END IF;
  IF v_row.enabled = p_enabled THEN
    RETURN jsonb_build_object('status', 'done');
  END IF;
  IF p_enabled THEN
    v_check := public.check_coupon_reward(
      p_restaurant_id, v_row.reward_type, v_row.amount, v_row.reward_payload, p_unlimited);
    IF v_check ->> 'status' <> 'ok' THEN
      RETURN v_check;
    END IF;
  END IF;
  UPDATE public.coupon_campaigns
  SET enabled = p_enabled, updated_at = now(), updated_by_user_id = p_operator_id
  WHERE id = p_campaign_id;
  PERFORM public.log_coupon_change(
    p_restaurant_id, 'coupon_campaign', p_campaign_id, 'COUPON_CAMPAIGN_SAVED',
    p_operator_id, p_operator_name, p_operator_role,
    jsonb_build_object('name', v_row.name, 'enabled', p_enabled));
  RETURN jsonb_build_object('status', 'done');
END;
$$;

-- 发券的唯一入口。p_campaign_id 非空 = 按活动发（权益与有效天数取活动的）；p_customer_ids 为空 = 全体正式会员。
-- p_execute = false 只预览。要么整批成功，要么一张不发。
-- status：ready | done | campaign_not_found | campaign_inactive | member_not_active | no_recipients |
--         over_total_limit | request_conflict | invalid_reward | over_coupon_limit | dish_not_found
CREATE FUNCTION public.issue_coupons(
  p_restaurant_id uuid,
  p_customer_ids uuid[],
  p_campaign_id uuid,
  p_reward_type text,
  p_amount numeric,
  p_reward_payload jsonb,
  p_valid_days integer,
  p_total_limit numeric,
  p_unlimited boolean,
  p_client_request_id uuid,
  p_execute boolean,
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
  v_campaign public.coupon_campaigns%ROWTYPE;
  v_type text := p_reward_type;
  v_amount numeric := p_amount;
  v_payload jsonb := p_reward_payload;
  v_days integer := p_valid_days;
  v_check jsonb;
  v_members uuid[];
  v_ids uuid[];
  v_sent integer;
  v_same boolean;
  v_summary jsonb;
BEGIN
  PERFORM public.lock_store_customers(p_restaurant_id);

  -- 双击或网络重试：返回第一次的结果；同一编号换了内容则拒绝。
  SELECT count(*), bool_and(
    c.campaign_id IS NOT DISTINCT FROM p_campaign_id
    AND (p_customer_ids IS NULL OR c.customer_id = ANY (p_customer_ids))
    AND (p_campaign_id IS NOT NULL OR (
      c.reward_type = p_reward_type AND c.amount IS NOT DISTINCT FROM p_amount
      AND c.reward_payload - 'name_snapshot' = p_reward_payload)))
  INTO v_sent, v_same
  FROM public.coupons c
  WHERE c.restaurant_id = p_restaurant_id AND c.client_request_id = p_client_request_id;
  IF v_sent > 0 THEN
    RETURN CASE WHEN v_same THEN jsonb_build_object('status', 'done', 'count', v_sent)
      ELSE jsonb_build_object('status', 'request_conflict') END;
  END IF;

  IF p_campaign_id IS NOT NULL THEN
    SELECT * INTO v_campaign FROM public.coupon_campaigns c
    WHERE c.restaurant_id = p_restaurant_id AND c.id = p_campaign_id
    FOR SHARE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('status', 'campaign_not_found');
    END IF;
    IF NOT v_campaign.enabled OR v_today < v_campaign.starts_on OR v_today > v_campaign.ends_on THEN
      RETURN jsonb_build_object('status', 'campaign_inactive');
    END IF;
    v_type := v_campaign.reward_type;
    v_amount := v_campaign.amount;
    v_payload := v_campaign.reward_payload;
    v_days := v_campaign.valid_days;
  END IF;
  v_check := public.check_coupon_reward(p_restaurant_id, v_type, v_amount, v_payload, p_unlimited);
  IF v_check ->> 'status' <> 'ok' THEN
    RETURN v_check;
  END IF;
  v_payload := v_check -> 'payload';

  v_members := ARRAY(
    SELECT c.id FROM public.customers c
    WHERE c.restaurant_id = p_restaurant_id AND c.enrollment_status = 'member' AND c.status = 'active'
      AND (p_customer_ids IS NULL OR c.id = ANY (p_customer_ids)));
  IF p_customer_ids IS NOT NULL
    AND cardinality(v_members) <> (SELECT count(DISTINCT x) FROM unnest(p_customer_ids) AS x) THEN
    RETURN jsonb_build_object('status', 'member_not_active');
  END IF;
  v_ids := ARRAY(
    SELECT c.id FROM public.customers c
    WHERE c.id = ANY (v_members)
      AND (p_campaign_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.coupons x
        WHERE x.restaurant_id = p_restaurant_id AND x.campaign_id = p_campaign_id AND x.source = 'theme'
          AND (x.customer_id = c.id OR x.customer_email_hmac = c.email_hmac))));

  v_summary := jsonb_build_object(
    'reward_type', v_type, 'amount', v_amount, 'reward_payload', v_payload,
    'count', cardinality(v_ids),
    'skipped', cardinality(v_members) - cardinality(v_ids),
    'total', cardinality(v_ids) * CASE WHEN v_type = 'cash' THEN v_amount ELSE 1 END,
    'valid_until', v_today + v_days);
  IF cardinality(v_ids) = 0 THEN
    RETURN v_summary || jsonb_build_object('status', 'no_recipients');
  END IF;
  IF (v_summary ->> 'total')::numeric > p_total_limit THEN
    RETURN v_summary || jsonb_build_object('status', 'over_total_limit');
  END IF;
  IF NOT p_execute THEN
    RETURN v_summary || jsonb_build_object('status', 'ready');
  END IF;

  INSERT INTO public.coupons (
    restaurant_id, customer_id, source, campaign_id, reward_type, amount, reward_payload, valid_until,
    customer_email_hmac, issued_by_user_id, client_request_id
  )
  SELECT p_restaurant_id, c.id, CASE WHEN p_campaign_id IS NULL THEN 'manual' ELSE 'theme' END, p_campaign_id,
    v_type, v_amount, v_payload, v_today + v_days, c.email_hmac, p_operator_id, p_client_request_id
  FROM public.customers c WHERE c.id = ANY (v_ids);

  -- 一次发放一条记录；只发给一位时记在该会员名下，客户详情里能看到。
  PERFORM public.log_coupon_change(
    p_restaurant_id,
    CASE WHEN cardinality(v_ids) = 1 THEN 'customer' ELSE 'restaurant' END,
    CASE WHEN cardinality(v_ids) = 1 THEN v_ids[1] ELSE p_restaurant_id END,
    'COUPONS_ISSUED', p_operator_id, p_operator_name, p_operator_role,
    v_summary || jsonb_build_object('campaign_id', p_campaign_id));
  RETURN v_summary || jsonb_build_object('status', 'done');
END;
$$;

-- 作废未使用的券。返回 done | not_found；已作废的再点一次仍是 done。
CREATE FUNCTION public.void_coupon(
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
AS $$
DECLARE
  v_coupon public.coupons%ROWTYPE;
BEGIN
  SELECT * INTO v_coupon FROM public.coupons c
  WHERE c.restaurant_id = p_restaurant_id AND c.id = p_coupon_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF v_coupon.status = 'issued' THEN
    UPDATE public.coupons
    SET status = 'voided', voided_at = now(), voided_by_user_id = p_operator_id, void_reason = p_reason
    WHERE id = p_coupon_id;
    PERFORM public.log_coupon_change(
      p_restaurant_id, 'customer', v_coupon.customer_id, 'COUPON_VOIDED',
      p_operator_id, p_operator_name, p_operator_role,
      jsonb_build_object('coupon_id', p_coupon_id, 'reward_type', v_coupon.reward_type,
        'amount', v_coupon.amount, 'reward_payload', v_coupon.reward_payload, 'reason', p_reason));
  END IF;
  RETURN 'done';
END;
$$;

CREATE FUNCTION public.save_coupon_settings(
  p_restaurant_id uuid,
  p_auth_email_daily_limit integer,
  p_max_amount_eur numeric,
  p_max_item_qty integer,
  p_max_headcount integer,
  p_operator_id uuid,
  p_operator_name text,
  p_operator_role text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  INSERT INTO public.customer_program_settings AS s (
    restaurant_id, auth_email_daily_limit, manual_coupon_max_amount_eur, manual_coupon_max_item_qty,
    manual_coupon_max_headcount, updated_by_user_id
  ) VALUES (
    p_restaurant_id, p_auth_email_daily_limit, p_max_amount_eur, p_max_item_qty, p_max_headcount, p_operator_id
  )
  ON CONFLICT (restaurant_id) DO UPDATE
  SET auth_email_daily_limit = excluded.auth_email_daily_limit,
      manual_coupon_max_amount_eur = excluded.manual_coupon_max_amount_eur,
      manual_coupon_max_item_qty = excluded.manual_coupon_max_item_qty,
      manual_coupon_max_headcount = excluded.manual_coupon_max_headcount,
      updated_at = now(), updated_by_user_id = excluded.updated_by_user_id;
  PERFORM public.log_coupon_change(
    p_restaurant_id, 'restaurant', p_restaurant_id, 'COUPON_SETTINGS_SAVED',
    p_operator_id, p_operator_name, p_operator_role,
    jsonb_build_object('max_amount_eur', p_max_amount_eur, 'max_item_qty', p_max_item_qty,
      'max_headcount', p_max_headcount, 'auth_email_daily_limit', p_auth_email_daily_limit));
END;
$$;

-- 券列表（后台、客户详情、客人自己的券共用）。state：usable | expired | voided，
-- p_states 另可传 expiring（7 天内到期的可用券）。
CREATE FUNCTION public.search_coupons(
  p_restaurant_id uuid,
  p_customer_id uuid,
  p_q text,
  p_states text[],
  p_limit integer,
  p_offset integer
) RETURNS TABLE (
  id uuid, customer_id uuid, customer_name text, source text, campaign_name jsonb, reward_type text,
  amount numeric, reward_payload jsonb, dish_missing boolean, valid_until date, state text,
  void_reason text, created_at timestamptz, total_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH term AS (
    SELECT
      '%' || replace(replace(replace(btrim(coalesce(p_q, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%' AS pattern,
      regexp_replace(coalesce(p_q, ''), '\D', '', 'g') AS digits,
      (now() AT TIME ZONE public.restaurant_timezone(p_restaurant_id))::date AS today
  ),
  listed AS (
    SELECT x.*, c.name AS customer_name,
      CASE WHEN x.status = 'voided' THEN 'voided' WHEN x.valid_until < t.today THEN 'expired' ELSE 'usable' END AS state,
      x.valid_until <= t.today + 7 AS soon
    FROM public.coupons x
    JOIN public.customers c ON c.id = x.customer_id
    CROSS JOIN term t
    WHERE x.restaurant_id = p_restaurant_id
      AND (p_customer_id IS NULL OR x.customer_id = p_customer_id)
      AND (btrim(coalesce(p_q, '')) = '' OR c.name ILIKE t.pattern OR c.email ILIKE t.pattern
        OR (length(t.digits) >= 3 AND c.phone LIKE '%' || t.digits || '%'))
  )
  SELECT l.id, l.customer_id, l.customer_name, l.source, g.name, l.reward_type, l.amount, l.reward_payload,
    l.reward_type = 'menu_item' AND NOT EXISTS (
      SELECT 1 FROM public.menu_items m WHERE m.id = (l.reward_payload ->> 'menu_item_id')::uuid),
    l.valid_until, l.state, l.void_reason, l.created_at, count(*) OVER ()
  FROM listed l
  LEFT JOIN public.coupon_campaigns g ON g.id = l.campaign_id
  WHERE p_states IS NULL OR l.state = ANY (p_states)
    OR ('expiring' = ANY (p_states) AND l.state = 'usable' AND l.soon)
  ORDER BY l.created_at DESC, l.id
  LIMIT p_limit OFFSET p_offset
$$;

-- 发券时选人：只有能收券的正式会员。
CREATE FUNCTION public.search_coupon_recipients(p_restaurant_id uuid, p_q text, p_limit integer)
RETURNS TABLE (id uuid, name text, phone text, email text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH term AS (
    SELECT
      '%' || replace(replace(replace(btrim(coalesce(p_q, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%' AS pattern,
      regexp_replace(coalesce(p_q, ''), '\D', '', 'g') AS digits
  )
  SELECT c.id, c.name, c.phone, c.email
  FROM public.customers c, term t
  WHERE c.restaurant_id = p_restaurant_id AND c.enrollment_status = 'member' AND c.status = 'active'
    AND (c.name ILIKE t.pattern OR c.email ILIKE t.pattern
      OR (length(t.digits) >= 3 AND c.phone LIKE '%' || t.digits || '%'))
  ORDER BY c.created_at DESC, c.id
  LIMIT p_limit
$$;

-- ---------------------------------------------------------------------------
-- 3. 删除菜品、匿名化、交付清库（签名不变）
-- ---------------------------------------------------------------------------
-- 删除前给店员看：还有多少张可用的券、多少个启用的活动绑定这些菜品。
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

  -- 绑定这些菜品的活动停用；已发出的券不动，选用时按「菜品已下架」处理。
  UPDATE public.coupon_campaigns SET enabled = false, updated_at = now()
  WHERE restaurant_id = p_restaurant_id AND enabled
    AND reward_type = 'menu_item'
    AND (reward_payload ->> 'menu_item_id')::uuid = ANY (v_deleted_ids);

  RETURN jsonb_build_object('ok', true, 'deleted_ids', to_jsonb(v_deleted_ids));
END;
$$;

-- 同第 2 期，另作废名下未用的券（保留 customer_email_hmac，防止重领同一活动）。
CREATE OR REPLACE FUNCTION public.scrub_customers(p_restaurant_id uuid, p_ids uuid[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_count integer;
BEGIN
  PERFORM public.scrub_reservation_guest_info(p_restaurant_id, ARRAY(
    SELECT r.id FROM public.reservations r
    WHERE r.restaurant_id = p_restaurant_id AND r.customer_id = ANY (p_ids)));
  PERFORM public.scrub_online_takeaway_guest_info(p_restaurant_id, ARRAY(
    SELECT o.id FROM public.online_takeaway_orders o
    WHERE o.restaurant_id = p_restaurant_id AND o.customer_id = ANY (p_ids)));

  -- 先按邮箱删未验证的验证码与发码记录，再清掉邮箱本身。
  DELETE FROM public.customer_auth_tokens t
  WHERE t.restaurant_id = p_restaurant_id AND t.email IN (
    SELECT c.email FROM public.customers c WHERE c.id = ANY (p_ids) AND c.email IS NOT NULL);
  DELETE FROM public.customer_auth_attempts t
  WHERE t.restaurant_id = p_restaurant_id AND t.email IN (
    SELECT c.email FROM public.customers c WHERE c.id = ANY (p_ids) AND c.email IS NOT NULL);
  PERFORM public.revoke_member_access(ARRAY(
    SELECT c.id FROM public.customers c
    WHERE c.restaurant_id = p_restaurant_id AND c.id = ANY (p_ids)));

  UPDATE public.coupons SET status = 'voided', voided_at = now(), void_reason = 'customer_erased'
  WHERE restaurant_id = p_restaurant_id AND customer_id = ANY (p_ids) AND status = 'issued';

  UPDATE public.customers c
  SET status = 'anonymized',
      member_code = NULL, name = NULL, phone = NULL, phone_verified_at = NULL,
      email = NULL, birthday = NULL, birthday_set_at = NULL, birthday_modified_year = NULL,
      nif = NULL, address = NULL, tags = '{}', preference_note = NULL,
      password_hash = NULL, password_changed_at = NULL, invite_code = NULL,
      marketing_email_opt_in_at = NULL, updated_at = now()
  WHERE c.restaurant_id = p_restaurant_id
    AND c.id = ANY (p_ids)
    AND c.status <> 'anonymized';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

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

  -- Jobs / logs / analytics (no session FK dependency for these deletes)
  DELETE FROM public.cash_drawer_jobs WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.print_jobs WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.bill_sync_jobs WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.abnormal_operations WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.operation_logs WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.analytics_daily_restaurant_stats WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.analytics_daily_menu_item_stats WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.analytics_daily_menu_item_consumption WHERE restaurant_id = p_restaurant_id;

  -- Session-linked (explicit before sessions; some SET NULL on session delete)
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
  -- customer_sessions / customer_wallet_passes cascade
  DELETE FROM public.customers WHERE restaurant_id = p_restaurant_id;

  DELETE FROM public.bill_splits WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.orders WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.table_sessions WHERE restaurant_id = p_restaurant_id;

  DELETE FROM public.table_party_group_members WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.table_party_groups WHERE restaurant_id = p_restaurant_id;

  RETURN jsonb_build_object('ok', true, 'restaurant_id', p_restaurant_id);
END;
$function$;

-- ---------------------------------------------------------------------------
-- 4. 权限
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  f regprocedure;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.check_coupon_reward(uuid,text,numeric,jsonb,boolean)',
    'public.log_coupon_change(uuid,text,uuid,text,uuid,text,text,jsonb)',
    'public.save_coupon_campaign(uuid,uuid,jsonb,date,date,text,numeric,jsonb,integer,boolean,uuid,text,text)',
    'public.set_coupon_campaign_enabled(uuid,uuid,boolean,boolean,uuid,text,text)',
    'public.issue_coupons(uuid,uuid[],uuid,text,numeric,jsonb,integer,numeric,boolean,uuid,boolean,uuid,text,text)',
    'public.void_coupon(uuid,uuid,text,uuid,text,text)',
    'public.save_coupon_settings(uuid,integer,numeric,integer,integer,uuid,text,text)',
    'public.search_coupons(uuid,uuid,text,text[],integer,integer)',
    'public.search_coupon_recipients(uuid,text,integer)',
    'public.menu_items_coupon_usage(uuid,uuid[])'
  ]::regprocedure[] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END;
$$;

-- 预制店主角色补新权限（自定义角色由店主自行勾选）；与 ROLE_TEMPLATES 一致。
UPDATE public.restaurant_roles r
SET permissions = (
  SELECT jsonb_agg(p ORDER BY p)
  FROM (
    SELECT jsonb_array_elements_text(r.permissions) AS p
    UNION
    SELECT unnest(ARRAY['coupons.issue', 'coupons.settings', 'coupons.void'])
  ) s
)
WHERE r.preset_key = 'owner';
