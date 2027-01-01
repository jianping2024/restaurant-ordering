-- 会员第 3a 期第 2 步：用券（docs/technical/customer-coupons-db-design.zh.md §2.11–§2.13、§3.1）
--  1. 每桌用券上限；券的「已使用」状态；选券表；收款行的会员与券额
--  2. 选券 / 去券 / 客人呼叫结账时选券；自动释放
--  3. 收款核销；应收、未收、营业额都按「已结清 = 实收 + 券额」
--  4. 作废、匿名化、券列表、设置、交付清库
--
-- 只增加，不删除；旧版代码配新库必须照常工作（收款 RPC 签名不变，设置 RPC 的新参数有默认值）。
-- 券能抵多少钱只由网页端按账单行计算（lib/coupons/bill-coupons.ts），随票据交来；
-- 数据库在同一事务核对选券、金额与票据合计。

SET LOCAL lock_timeout = '3s';

-- ---------------------------------------------------------------------------
-- 1. 表
-- ---------------------------------------------------------------------------
ALTER TABLE public.customer_program_settings
  ADD COLUMN max_cash_coupons_per_table integer NOT NULL DEFAULT 1,
  ADD COLUMN max_menu_item_coupons_per_table integer NOT NULL DEFAULT 1,
  ADD COLUMN max_buffet_headcount_coupons_per_table integer NOT NULL DEFAULT 1,
  ADD CONSTRAINT customer_program_settings_per_table_check CHECK (
    max_cash_coupons_per_table BETWEEN 0 AND 99
    AND max_menu_item_coupons_per_table BETWEEN 0 AND 99
    AND max_buffet_headcount_coupons_per_table BETWEEN 0 AND 99
  );

ALTER TABLE public.coupons
  ADD COLUMN redeemed_at timestamptz,
  ADD COLUMN redeemed_session_id uuid REFERENCES public.table_sessions(id) ON DELETE SET NULL,
  ADD COLUMN redeemed_amount_total numeric(10,2),
  DROP CONSTRAINT coupons_status_check,
  ADD CONSTRAINT coupons_status_check CHECK (status IN ('issued', 'redeemed', 'voided')),
  ADD CONSTRAINT coupons_redeemed_check CHECK (
    (status = 'redeemed') = (redeemed_at IS NOT NULL AND redeemed_amount_total IS NOT NULL)
    AND (redeemed_amount_total IS NULL OR redeemed_amount_total > 0)
  );
CREATE INDEX idx_coupons_redeemed_session ON public.coupons (redeemed_session_id)
  WHERE redeemed_session_id IS NOT NULL;

ALTER TABLE public.session_collected_payments
  ADD COLUMN customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  ADD COLUMN coupon_amount numeric(10,2) NOT NULL DEFAULT 0,
  ADD CONSTRAINT session_collected_payments_coupon_check CHECK (
    coupon_amount = 0 OR (coupon_amount > 0 AND gross_amount - coupon_amount = amount)
  );
COMMENT ON COLUMN public.session_collected_payments.coupon_amount IS
  'Paid with coupons, on top of amount (money received). Settled = amount + coupon_amount.';
CREATE UNIQUE INDEX session_collected_payments_coupon_uidx
  ON public.session_collected_payments (session_id) WHERE coupon_amount > 0;
CREATE INDEX session_collected_payments_customer_idx
  ON public.session_collected_payments (customer_id) WHERE customer_id IS NOT NULL;

-- 待收款桌台上已选的券。一张券同一时间只能挂在一桌；金额不存，按当前账单算。
CREATE TABLE public.checkout_coupon_selections (
  coupon_id uuid PRIMARY KEY REFERENCES public.coupons(id) ON DELETE CASCADE,
  bill_split_id uuid NOT NULL REFERENCES public.bill_splits(id) ON DELETE CASCADE,
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES public.table_sessions(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  selected_by text NOT NULL,
  selected_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT checkout_coupon_selections_selected_by_check CHECK (selected_by IN ('customer', 'staff'))
);
CREATE INDEX idx_checkout_coupon_selections_session ON public.checkout_coupon_selections (session_id);
CREATE INDEX idx_checkout_coupon_selections_bill ON public.checkout_coupon_selections (bill_split_id);
CREATE INDEX idx_checkout_coupon_selections_customer ON public.checkout_coupon_selections (customer_id);
ALTER TABLE public.checkout_coupon_selections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.checkout_coupon_selections FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.checkout_coupon_selections TO service_role;

-- ---------------------------------------------------------------------------
-- 2. 选券与释放
-- ---------------------------------------------------------------------------
-- 收银台听 bill_splits，客人手机听 table_checkout_signals：选券变了，两边都要收到。
CREATE FUNCTION public.announce_checkout_coupons() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_row constant public.checkout_coupon_selections := coalesce(new, old);
BEGIN
  UPDATE public.bill_splits SET id = id WHERE id = v_row.bill_split_id;
  -- 整店或整桌正在删除时没有人要通知
  INSERT INTO public.table_checkout_signals (restaurant_id, session_id, kind, reason)
  SELECT s.restaurant_id, s.id, 'silent', 'update'
  FROM public.table_sessions s
  JOIN public.restaurants r ON r.id = s.restaurant_id
  WHERE s.id = v_row.session_id AND s.status IN ('open', 'billing');
  RETURN NULL;
END;
$$;
CREATE TRIGGER checkout_coupon_selections_announce
  AFTER INSERT OR DELETE ON public.checkout_coupon_selections
  FOR EACH ROW EXECUTE FUNCTION public.announce_checkout_coupons();

-- 自动释放的唯一实现：TG_ARGV[0] = 选券表里指向本行的列。
-- 会员停用、门店关闸时先取桌台锁再删，与收款的锁顺序一致，避免互相等待。
CREATE FUNCTION public.release_checkout_coupons() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_session uuid;
BEGIN
  IF TG_TABLE_NAME IN ('customers', 'restaurants') THEN
    FOR v_session IN EXECUTE format(
      'SELECT DISTINCT session_id FROM public.checkout_coupon_selections WHERE %I = $1 ORDER BY 1', TG_ARGV[0]
    ) USING new.id LOOP
      PERFORM pg_advisory_xact_lock(hashtext(v_session::text));
    END LOOP;
  END IF;
  EXECUTE format('DELETE FROM public.checkout_coupon_selections WHERE %I = $1', TG_ARGV[0]) USING new.id;
  RETURN NULL;
END;
$$;

-- 改成分单、取消计划、加员工折扣
CREATE TRIGGER bill_splits_release_coupons
  AFTER UPDATE OF split_mode, status, discount_rate ON public.bill_splits
  FOR EACH ROW
  WHEN (new.split_mode IS DISTINCT FROM 'whole_table' OR new.status = 'cancelled' OR new.discount_rate > 0)
  EXECUTE FUNCTION public.release_checkout_coupons('bill_split_id');
-- 关台、并入别的桌台
CREATE TRIGGER table_sessions_release_coupons
  AFTER UPDATE OF status ON public.table_sessions
  FOR EACH ROW WHEN (new.status = 'closed' AND old.status <> 'closed')
  EXECUTE FUNCTION public.release_checkout_coupons('session_id');
-- 核销、作废
CREATE TRIGGER coupons_release_selection
  AFTER UPDATE OF status ON public.coupons
  FOR EACH ROW WHEN (new.status <> 'issued')
  EXECUTE FUNCTION public.release_checkout_coupons('coupon_id');
-- 停用、挂失（换新短码）、换邮箱
CREATE TRIGGER customers_release_coupons
  AFTER UPDATE OF status, member_code, email ON public.customers
  FOR EACH ROW
  WHEN (new.status <> 'active' OR new.member_code IS DISTINCT FROM old.member_code
    OR new.email IS DISTINCT FROM old.email)
  EXECUTE FUNCTION public.release_checkout_coupons('customer_id');
-- Ops 总闸关闭
CREATE TRIGGER restaurants_release_coupons
  AFTER UPDATE OF customer_program_enabled ON public.restaurants
  FOR EACH ROW WHEN (old.customer_program_enabled AND NOT new.customer_program_enabled)
  EXECUTE FUNCTION public.release_checkout_coupons('restaurant_id');

-- 改动本桌选券的唯一入口（客人呼叫时、收银台、收款发现不再满足时）。全部成功或一张不变。
-- p_clear_discount：收银员已确认用券代替员工折扣。
-- 返回 done | bill_split_not_found | coupon_whole_table_only | coupon_after_payment | coupon_takeaway_refused |
--      customer_program_disabled | member_not_active | coupon_unavailable | coupon_expired | coupon_in_use |
--      coupon_discount_active | coupon_limit_reached
CREATE FUNCTION public.change_checkout_coupons(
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
AS $$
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
$$;

-- 客人呼叫整桌结账并用券：计划与选券同生共死。已有人呼叫过则拒绝，之后只有员工能改。
CREATE FUNCTION public.request_whole_table_checkout_with_coupons(
  p_restaurant_id uuid,
  p_session_id uuid,
  p_table_id uuid,
  p_display_name text,
  p_order_ids uuid[],
  p_persons jsonb,
  p_result jsonb,
  p_total_amount numeric,
  p_coupon_ids uuid[],
  p_customer_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_call jsonb;
  v_status text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_session_id::text));
  IF EXISTS (
    SELECT 1 FROM public.bill_splits b WHERE b.session_id = p_session_id AND b.status = 'requested') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'checkout_already_called');
  END IF;
  v_call := public.upsert_bill_split_request(
    p_restaurant_id, p_session_id, p_table_id, p_display_name, p_order_ids, 'whole_table',
    p_persons, p_result, p_total_amount, NULL);
  IF NOT (v_call ->> 'ok')::boolean THEN
    RETURN v_call;
  END IF;
  v_status := public.change_checkout_coupons(
    p_restaurant_id, (v_call ->> 'bill_split_id')::uuid, p_coupon_ids, NULL, p_customer_id, 'customer',
    false, NULL, NULL, NULL);
  IF v_status <> 'done' THEN
    RAISE EXCEPTION USING ERRCODE = 'MC001', MESSAGE = v_status;
  END IF;
  RETURN v_call;
EXCEPTION
  WHEN SQLSTATE 'MC001' THEN
    RETURN jsonb_build_object('ok', false, 'code', SQLERRM);
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. 收款核销、应收、未收、营业额
-- ---------------------------------------------------------------------------
-- 一桌用券抵掉的总额；营业额按它减。PostgREST 计算列：table_sessions 查询里直接选 coupon_amount。
CREATE FUNCTION public.coupon_amount(s public.table_sessions) RETURNS numeric
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $$
  SELECT coalesce(sum(p.coupon_amount), 0) FROM public.session_collected_payments p WHERE p.session_id = s.id
$$;

-- 收款时核对本桌选券。p_coupons = 票据里的 [{coupon_id, amount}]。
-- 返回 {total, customer_id}；NULL = 与本桌选券或账单对不上（bill_changed）。调用者已持有桌台锁与账单锁。
CREATE FUNCTION public.match_checkout_coupons(p_split public.bill_splits, p_coupons jsonb) RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
DECLARE
  v_count integer;
  v_selected integer;
  v_total numeric;
  v_valid boolean;
  v_customer uuid;
BEGIN
  SELECT count(*), (array_agg(s.customer_id ORDER BY s.selected_at, s.coupon_id))[1] INTO v_selected, v_customer
  FROM public.checkout_coupon_selections s WHERE s.session_id = p_split.session_id;
  IF v_selected = 0 AND jsonb_array_length(coalesce(p_coupons, '[]')) = 0 THEN
    RETURN jsonb_build_object('total', 0);
  END IF;

  PERFORM 1 FROM public.coupons c
  JOIN public.checkout_coupon_selections s ON s.coupon_id = c.id
  WHERE s.session_id = p_split.session_id
  ORDER BY c.id FOR UPDATE OF c;
  SELECT count(DISTINCT c.id), sum(t.amount),
    bool_and(c.status = 'issued' AND t.amount > 0 AND (c.reward_type <> 'cash' OR t.amount = c.amount)
      AND m.status = 'active' AND r.customer_program_enabled)
  INTO v_count, v_total, v_valid
  FROM jsonb_to_recordset(coalesce(p_coupons, '[]')) AS t(coupon_id uuid, amount numeric)
  JOIN public.checkout_coupon_selections s ON s.coupon_id = t.coupon_id AND s.session_id = p_split.session_id
  JOIN public.coupons c ON c.id = s.coupon_id
  JOIN public.customers m ON m.id = s.customer_id
  JOIN public.restaurants r ON r.id = s.restaurant_id;
  IF v_valid IS NOT TRUE OR v_count <> v_selected
    OR v_count <> jsonb_array_length(p_coupons)
    OR p_split.split_mode IS DISTINCT FROM 'whole_table' OR p_split.discount_rate > 0
    OR EXISTS (SELECT 1 FROM public.session_collected_payments p WHERE p.session_id = p_split.session_id) THEN
    RETURN NULL;
  END IF;
  RETURN jsonb_build_object('total', v_total, 'customer_id', v_customer);
END;
$$;


-- 应收：已收部分按「实收 + 券额」算。
CREATE OR REPLACE FUNCTION public.checkout_seat_dues(p_restaurant_id uuid, p_session_id uuid, p_result jsonb, p_total_amount numeric, p_discount_rate numeric)
 RETURNS TABLE(seat_index integer, unpaid_gross numeric, due numeric)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare
  v_row jsonb;
  v_party uuid;
  v_unpaid bigint[] := array[]::bigint[];
  v_claimed bigint := 0;
  v_unclaimed bigint;
  v_paid_gross bigint;
  v_paid bigint;
  v_open bigint;
  v_dues bigint[];
begin
  for v_row in select elem from jsonb_array_elements(p_result) as elem loop
    begin
      v_party := nullif(btrim(coalesce(v_row ->> 'party_id', '')), '')::uuid;
    exception
      when others then
        v_party := null;
    end;
    v_claimed := v_claimed + round(coalesce((v_row ->> 'amount')::numeric, 0) * 100)::bigint;
    v_unpaid := v_unpaid || (
      select greatest(
        0,
        round(coalesce((v_row ->> 'amount')::numeric, 0) * 100)
          - round(coalesce(sum(p.gross_amount), 0) * 100)
      )::bigint
      from public.session_seat_payments(
        p_restaurant_id, p_session_id, cardinality(v_unpaid), v_party
      ) as p
    );
  end loop;

  select
    round(coalesce(sum(p.gross_amount), 0) * 100)::bigint,
    round(coalesce(sum(p.amount + p.coupon_amount), 0) * 100)::bigint
  into v_paid_gross, v_paid
  from public.session_collected_payments as p
  where p.restaurant_id = p_restaurant_id
    and p.session_id = p_session_id;

  v_unclaimed := greatest(0, round(coalesce(p_total_amount, 0) * 100)::bigint - v_claimed);
  v_open := v_unclaimed + (select coalesce(sum(u), 0) from unnest(v_unpaid) as u);
  v_dues := public.allocate_proportional_cents(
    round(
      public.checkout_round_discount_amount((v_paid_gross + v_open)::numeric / 100, p_discount_rate)
        * 100
    )::bigint - v_paid,
    v_unpaid || v_unclaimed
  );

  return query
    select (t.i - 1)::integer, round(t.u::numeric / 100, 2), round(t.d::numeric / 100, 2)
    from unnest(v_unpaid, v_dues[1:cardinality(v_unpaid)]) with ordinality as t(u, d, i);
end;
$function$;

-- 未收告警：同一口径。
CREATE OR REPLACE FUNCTION public.compute_session_payment_gap(p_restaurant_id uuid, p_session_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_payable numeric := 0;
  v_paid numeric := 0;
  v_has_unpaid_split boolean := false;
  v_gap numeric;
  v_order record;
  v_split record;
begin
  for v_order in
    select items
    from public.orders
    where restaurant_id = p_restaurant_id
      and session_id = p_session_id
  loop
    v_payable := v_payable + public.recalc_order_total_from_items(v_order.items);
  end loop;

  select coalesce(sum(amount + coupon_amount), 0)
  into v_paid
  from public.session_collected_payments
  where restaurant_id = p_restaurant_id
    and session_id = p_session_id;

  for v_split in
    select status
    from public.bill_splits
    where restaurant_id = p_restaurant_id
      and session_id = p_session_id
  loop
    if v_split.status in ('pending', 'confirmed', 'requested') then
      v_has_unpaid_split := true;
    end if;
  end loop;

  v_gap := greatest(v_payable - v_paid, 0);

  return jsonb_build_object(
    'payable_amount', v_payable,
    'paid_amount', v_paid,
    'gap', v_gap,
    'has_unpaid_split', v_has_unpaid_split,
    'is_unpaid_close', v_has_unpaid_split or v_gap > 0.0001
  );
end;
$function$;

-- 收款：核对票据里的券，写入券额，同一事务核销。
CREATE OR REPLACE FUNCTION public.confirm_bill_split_payment(p_restaurant_id uuid, p_bill_split_id uuid, p_party_id uuid, p_invoice_ticket jsonb, p_collected_amount numeric DEFAULT NULL::numeric, p_created_by_user_id uuid DEFAULT NULL::uuid, p_payment_method text DEFAULT NULL::text, p_hold_open boolean DEFAULT false, p_payment_lines jsonb DEFAULT NULL::jsonb, p_client_request_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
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
  v_person jsonb;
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

  -- No session: no dishes and no payment ledger, so nothing can be collected.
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

  -- Locate by party_id; if one seat has no id, stamp caller's p_party_id onto it.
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

  -- At most one seat without id may receive the caller's p_party_id (whole-table / legacy).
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
    (v_coupons ->> 'customer_id')::uuid,
    p_bill_split_id,
    p_created_by_user_id,
    v_payment_method,
    v_payment_lines,
    p_client_request_id,
    v_ticket_id
  )
  returning id into v_payment_id;

  -- 选券行由 coupons 上的触发器删除
  if v_coupon_amount > 0 then
    update public.coupons as c
    set status = 'redeemed',
        redeemed_at = now(),
        redeemed_session_id = v_split.session_id,
        redeemed_amount_total = t.amount
    from jsonb_to_recordset(p_invoice_ticket -> 'coupons') as t(coupon_id uuid, amount numeric)
    where c.id = t.coupon_id;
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

-- 看板营业额原料：每桌带上券额。
CREATE OR REPLACE FUNCTION public.dashboard_overview_revenue_bundle(p_restaurant_id uuid, p_start_utc timestamp with time zone, p_end_exclusive_utc timestamp with time zone, p_max_sessions integer DEFAULT 2000)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_session_count integer;
  v_sessions jsonb;
  v_orders jsonb;
  v_splits jsonb;
  v_unpaid jsonb;
BEGIN
  SELECT count(*)::integer
    INTO v_session_count
    FROM public.table_sessions ts
   WHERE ts.restaurant_id = p_restaurant_id
     AND ts.status = 'closed'
     AND ts.closed_at IS NOT NULL
     AND ts.opened_at IS NOT NULL
     AND ts.opened_at >= p_start_utc
     AND ts.opened_at < p_end_exclusive_utc;

  IF v_session_count > greatest(coalesce(p_max_sessions, 2000), 1) THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'query_limit_exceeded',
      'session_count', v_session_count
    );
  END IF;

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', ts.id,
        'opened_at', ts.opened_at,
        'closed_at', ts.closed_at,
        'closed_reason', ts.closed_reason,
        'settled_payable_amount', ts.settled_payable_amount,
        'coupon_amount', public.coupon_amount(ts),
        'ordering_channel', coalesce(ts.ordering_channel, 'dine_in')
      )
      ORDER BY ts.opened_at
    ),
    '[]'::jsonb
  )
    INTO v_sessions
    FROM public.table_sessions ts
   WHERE ts.restaurant_id = p_restaurant_id
     AND ts.status = 'closed'
     AND ts.closed_at IS NOT NULL
     AND ts.opened_at IS NOT NULL
     AND ts.opened_at >= p_start_utc
     AND ts.opened_at < p_end_exclusive_utc;

  IF v_session_count = 0 THEN
    RETURN jsonb_build_object(
      'ok', true,
      'sessions', '[]'::jsonb,
      'orders', '[]'::jsonb,
      'splits', '[]'::jsonb,
      'unpaid_session_ids', '[]'::jsonb
    );
  END IF;

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', o.id,
        'session_id', o.session_id,
        'status', o.status,
        'total_amount', o.total_amount
      )
    ),
    '[]'::jsonb
  )
    INTO v_orders
    FROM public.orders o
   WHERE o.restaurant_id = p_restaurant_id
     AND o.session_id IN (
       SELECT ts.id
         FROM public.table_sessions ts
        WHERE ts.restaurant_id = p_restaurant_id
          AND ts.status = 'closed'
          AND ts.closed_at IS NOT NULL
          AND ts.opened_at IS NOT NULL
          AND ts.opened_at >= p_start_utc
          AND ts.opened_at < p_end_exclusive_utc
     );

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', bs.id,
        'session_id', bs.session_id,
        'status', bs.status,
        'total_amount', bs.total_amount,
        'discount_rate', bs.discount_rate,
        'result', bs.result
      )
    ),
    '[]'::jsonb
  )
    INTO v_splits
    FROM public.bill_splits bs
   WHERE bs.restaurant_id = p_restaurant_id
     AND bs.session_id IN (
       SELECT ts.id
         FROM public.table_sessions ts
        WHERE ts.restaurant_id = p_restaurant_id
          AND ts.status = 'closed'
          AND ts.closed_at IS NOT NULL
          AND ts.opened_at IS NOT NULL
          AND ts.opened_at >= p_start_utc
          AND ts.opened_at < p_end_exclusive_utc
     );

  SELECT coalesce(jsonb_agg(DISTINCT ao.session_id), '[]'::jsonb)
    INTO v_unpaid
    FROM public.abnormal_operations ao
   WHERE ao.restaurant_id = p_restaurant_id
     AND ao.type = 'UNPAID_TABLE_CLOSED'
     AND ao.session_id IN (
       SELECT ts.id
         FROM public.table_sessions ts
        WHERE ts.restaurant_id = p_restaurant_id
          AND ts.status = 'closed'
          AND ts.closed_at IS NOT NULL
          AND ts.opened_at IS NOT NULL
          AND ts.opened_at >= p_start_utc
          AND ts.opened_at < p_end_exclusive_utc
     );

  RETURN jsonb_build_object(
    'ok', true,
    'sessions', v_sessions,
    'orders', v_orders,
    'splits', v_splits,
    'unpaid_session_ids', v_unpaid
  );
END;
$function$;

-- ---------------------------------------------------------------------------
-- 4. 作废、匿名化、券列表、设置、交付清库
-- ---------------------------------------------------------------------------
-- 作废未使用的券。返回 done | not_found | redeemed；已作废的再点一次仍是 done。
-- 券正挂在某桌时先取那桌的锁（与收款的锁顺序一致），选券行由触发器释放。
CREATE OR REPLACE FUNCTION public.void_coupon(p_restaurant_id uuid, p_coupon_id uuid, p_reason text, p_operator_id uuid, p_operator_name text, p_operator_role text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_coupon public.coupons%ROWTYPE;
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
    PERFORM public.log_coupon_change(
      p_restaurant_id, 'customer', v_coupon.customer_id, 'COUPON_VOIDED',
      p_operator_id, p_operator_name, p_operator_role,
      jsonb_build_object('coupon_id', p_coupon_id, 'reward_type', v_coupon.reward_type,
        'amount', v_coupon.amount, 'reward_payload', v_coupon.reward_payload, 'reason', p_reason));
  END IF;
  RETURN 'done';
END;
$function$;

-- 名下的券正挂在未结账的桌台时不能删除资料。
CREATE OR REPLACE FUNCTION public.anonymize_customer(p_restaurant_id uuid, p_customer_id uuid, p_execute boolean, p_include_unlinked boolean, p_operator_id uuid, p_operator_name text, p_operator_role text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_today constant date := (now() AT TIME ZONE public.restaurant_timezone(p_restaurant_id))::date;
  v_customer public.customers%ROWTYPE;
  v_open_reservations jsonb;
  v_open_takeaways jsonb;
  v_open_tables jsonb;
  v_unlinked_reservations uuid[] := '{}';
  v_unlinked_takeaways uuid[] := '{}';
  v_unlinked jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('guest-info:' || p_restaurant_id::text, 0));

  SELECT * INTO v_customer
  FROM public.customers c
  WHERE c.restaurant_id = p_restaurant_id AND c.id = p_customer_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;
  IF v_customer.status = 'anonymized' THEN
    RETURN jsonb_build_object('status', 'anonymized');
  END IF;

  SELECT coalesce(jsonb_agg(
           jsonb_build_object('date', r.reservation_date, 'time', r.slot_time)
           ORDER BY r.reservation_date, r.slot_time), '[]'::jsonb)
  INTO v_open_reservations
  FROM public.reservations r
  WHERE r.restaurant_id = p_restaurant_id
    AND r.customer_id = p_customer_id
    AND NOT public.reservation_guest_info_clearable(r.status, r.reservation_date, v_today);

  SELECT coalesce(jsonb_agg(o.order_code ORDER BY o.created_at), '[]'::jsonb)
  INTO v_open_takeaways
  FROM public.online_takeaway_orders o
  WHERE o.restaurant_id = p_restaurant_id
    AND o.customer_id = p_customer_id
    AND NOT public.online_takeaway_guest_info_clearable(o.status);

  SELECT coalesce(jsonb_agg(DISTINCT b.display_name), '[]'::jsonb)
  INTO v_open_tables
  FROM public.checkout_coupon_selections s
  JOIN public.bill_splits b ON b.id = s.bill_split_id
  WHERE s.restaurant_id = p_restaurant_id AND s.customer_id = p_customer_id;

  IF jsonb_array_length(v_open_reservations) + jsonb_array_length(v_open_takeaways)
    + jsonb_array_length(v_open_tables) > 0 THEN
    RETURN jsonb_build_object(
      'status', 'in_progress',
      'reservations', v_open_reservations,
      'takeaways', v_open_takeaways,
      'tables', v_open_tables
    );
  END IF;

  IF v_customer.phone IS NOT NULL THEN
    v_unlinked_reservations := ARRAY(
      SELECT r.id FROM public.reservations r
      WHERE r.restaurant_id = p_restaurant_id
        AND r.customer_id IS NULL
        AND r.guest_phone = v_customer.phone
        AND public.reservation_guest_info_clearable(r.status, r.reservation_date, v_today));
    v_unlinked_takeaways := ARRAY(
      SELECT o.id FROM public.online_takeaway_orders o
      WHERE o.restaurant_id = p_restaurant_id
        AND o.customer_id IS NULL
        AND o.guest_phone = v_customer.phone
        AND public.online_takeaway_guest_info_clearable(o.status));
  END IF;

  IF NOT p_execute THEN
    SELECT coalesce(jsonb_agg(x.item ORDER BY x.at DESC), '[]'::jsonb) INTO v_unlinked
    FROM (
      SELECT jsonb_build_object(
               'kind', 'reservation', 'id', r.id, 'name', r.guest_name,
               'label', r.reservation_date::text || ' ' || r.slot_time) AS item,
             r.created_at AS at
      FROM public.reservations r WHERE r.id = ANY (v_unlinked_reservations)
      UNION ALL
      SELECT jsonb_build_object(
               'kind', 'online_takeaway_order', 'id', o.id, 'name', o.guest_name,
               'label', '#' || o.order_code),
             o.created_at
      FROM public.online_takeaway_orders o WHERE o.id = ANY (v_unlinked_takeaways)
    ) x;
    RETURN jsonb_build_object('status', 'ready', 'unlinked', v_unlinked);
  END IF;

  IF p_include_unlinked THEN
    PERFORM public.scrub_reservation_guest_info(p_restaurant_id, v_unlinked_reservations);
    PERFORM public.scrub_online_takeaway_guest_info(p_restaurant_id, v_unlinked_takeaways);
  END IF;
  PERFORM public.scrub_customers(p_restaurant_id, ARRAY[p_customer_id]);

  INSERT INTO public.operation_logs (
    restaurant_id, action_type, entity_type, entity_id, operator_id, operator_name, operator_role
  ) VALUES (
    p_restaurant_id, 'CUSTOMER_ANONYMIZED', 'customer', p_customer_id,
    p_operator_id, p_operator_name, p_operator_role
  );
  RETURN jsonb_build_object('status', 'anonymized');
END;
$function$;

-- 券列表：多一个状态 redeemed，并带上使用日期与抵扣额。返回列变了，只能先删后建。
DROP FUNCTION public.search_coupons(uuid, uuid, text, text[], integer, integer);
CREATE FUNCTION public.search_coupons(p_restaurant_id uuid, p_customer_id uuid, p_q text, p_states text[], p_limit integer, p_offset integer)
 RETURNS TABLE(id uuid, customer_id uuid, customer_name text, source text, campaign_name jsonb, reward_type text, amount numeric, reward_payload jsonb, dish_missing boolean, valid_until date, state text, void_reason text, created_at timestamp with time zone, redeemed_at timestamp with time zone, redeemed_amount_total numeric, redeemed_total numeric, total_count bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH term AS (
    SELECT
      '%' || replace(replace(replace(btrim(coalesce(p_q, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%' AS pattern,
      regexp_replace(coalesce(p_q, ''), '\D', '', 'g') AS digits,
      (now() AT TIME ZONE public.restaurant_timezone(p_restaurant_id))::date AS today
  ),
  listed AS (
    SELECT x.*, c.name AS customer_name,
      CASE WHEN x.status <> 'issued' THEN x.status WHEN x.valid_until < t.today THEN 'expired' ELSE 'usable' END AS state,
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
    l.valid_until, l.state, l.void_reason, l.created_at, l.redeemed_at, l.redeemed_amount_total,
    coalesce(sum(l.redeemed_amount_total) OVER (), 0), count(*) OVER ()
  FROM listed l
  LEFT JOIN public.coupon_campaigns g ON g.id = l.campaign_id
  WHERE p_states IS NULL OR l.state = ANY (p_states)
    OR ('expiring' = ANY (p_states) AND l.state = 'usable' AND l.soon)
  ORDER BY l.created_at DESC, l.id
  LIMIT p_limit OFFSET p_offset
$function$;

-- 设置：加每桌上限。旧版页面不传新参数，原值不变。
DROP FUNCTION public.save_coupon_settings(uuid, integer, numeric, integer, integer, uuid, text, text);
CREATE FUNCTION public.save_coupon_settings(p_restaurant_id uuid, p_auth_email_daily_limit integer, p_max_amount_eur numeric, p_max_item_qty integer, p_max_headcount integer, p_operator_id uuid, p_operator_name text, p_operator_role text, p_max_cash_per_table integer DEFAULT NULL, p_max_menu_item_per_table integer DEFAULT NULL, p_max_buffet_headcount_per_table integer DEFAULT NULL)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  INSERT INTO public.customer_program_settings AS s (
    restaurant_id, auth_email_daily_limit, manual_coupon_max_amount_eur, manual_coupon_max_item_qty,
    manual_coupon_max_headcount, max_cash_coupons_per_table, max_menu_item_coupons_per_table,
    max_buffet_headcount_coupons_per_table, updated_by_user_id
  ) VALUES (
    p_restaurant_id, p_auth_email_daily_limit, p_max_amount_eur, p_max_item_qty, p_max_headcount,
    coalesce(p_max_cash_per_table, 1), coalesce(p_max_menu_item_per_table, 1),
    coalesce(p_max_buffet_headcount_per_table, 1), p_operator_id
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
      updated_at = now(), updated_by_user_id = excluded.updated_by_user_id;
  PERFORM public.log_coupon_change(
    p_restaurant_id, 'restaurant', p_restaurant_id, 'COUPON_SETTINGS_SAVED',
    p_operator_id, p_operator_name, p_operator_role,
    jsonb_build_object('max_amount_eur', p_max_amount_eur, 'max_item_qty', p_max_item_qty,
      'max_headcount', p_max_headcount, 'auth_email_daily_limit', p_auth_email_daily_limit,
      'max_cash_per_table', p_max_cash_per_table, 'max_menu_item_per_table', p_max_menu_item_per_table,
      'max_buffet_headcount_per_table', p_max_buffet_headcount_per_table));
END;
$function$;

-- 交付清库：先放开选券。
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

DO $$
DECLARE
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.announce_checkout_coupons()',
    'public.release_checkout_coupons()',
    'public.change_checkout_coupons(uuid,uuid,uuid[],uuid[],uuid,text,boolean,uuid,text,text)',
    'public.request_whole_table_checkout_with_coupons(uuid,uuid,uuid,text,uuid[],jsonb,jsonb,numeric,uuid[],uuid)',
    'public.coupon_amount(public.table_sessions)',
    'public.match_checkout_coupons(public.bill_splits,jsonb)',
    'public.search_coupons(uuid,uuid,text,text[],integer,integer)',
    'public.save_coupon_settings(uuid,integer,numeric,integer,integer,uuid,text,text,integer,integer,integer)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END;
$$;

NOTIFY pgrst, 'reload schema';
