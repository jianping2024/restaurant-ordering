-- 会员第 1 期：客户档案底座（docs/technical/customer-coupons-db-design.zh.md §3.1）
--  1. restaurants.customer_program_enabled（Ops 总闸）
--  2. customers；reservations / online_takeaway_orders 的 customer_id（插入触发器按手机号认人）
--  3. 清除客人信息：单条、90 天批量、客户匿名化，共用同一套清空函数，同事务写 operation_logs
--  4. create_reservation 去掉 90 天自动清除
--  5. clear_restaurant_business_data 同步清空预订、线上外卖与客户档案
--
-- 先迁移、后换代码：迁移完成后旧版代码必须照常工作（也允许代码回滚到旧版），
-- 所以这里只增加、不删除。bill_splits.customer_nif 与旧签名等所有环境换成新版后另发迁移删除。

-- 营业中执行：拿不到表锁就失败重试，不排队堵住订座 / 下单。
SET LOCAL lock_timeout = '3s';

-- ---------------------------------------------------------------------------
-- 1. 总闸
-- ---------------------------------------------------------------------------
ALTER TABLE public.restaurants
  ADD COLUMN customer_program_enabled boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.restaurants.customer_program_enabled IS
  'Customer program master switch. Written by Ops only (on-prem: pulled via license claim / check-in).';

-- ---------------------------------------------------------------------------
-- 2. customers
-- ---------------------------------------------------------------------------
CREATE TABLE public.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  enrollment_status text NOT NULL DEFAULT 'guest',
  status text NOT NULL DEFAULT 'active',
  member_code text,
  name text,
  phone text,
  phone_verified_at timestamptz,
  email text,
  email_verified_at timestamptz,
  email_hmac text,
  birthday date,
  birthday_set_at timestamptz,
  birthday_modified_year integer,
  nif text,
  address text,
  tags text[] NOT NULL DEFAULT '{}',
  preference_note text,
  password_hash text,
  password_changed_at timestamptz,
  invite_code text,
  acquisition_source text,
  marketing_email_opt_in_at timestamptz,
  preferred_locale text NOT NULL DEFAULT 'pt',
  privacy_accepted_at timestamptz,
  privacy_version text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customers_enrollment_status_check CHECK (enrollment_status IN ('guest', 'member')),
  CONSTRAINT customers_status_check CHECK (status IN ('active', 'disabled', 'anonymized')),
  CONSTRAINT customers_member_code_check CHECK (member_code IS NULL OR member_code ~ '^[A-HJ-NP-Z2-9]{6}$'),
  CONSTRAINT customers_phone_check CHECK (phone IS NULL OR phone ~ '^\+[1-9][0-9]{7,14}$'),
  CONSTRAINT customers_email_check CHECK (email IS NULL OR email = lower(btrim(email))),
  CONSTRAINT customers_nif_check CHECK (nif IS NULL OR nif ~ '^[0-9]{9}$'),
  CONSTRAINT customers_tags_check CHECK (cardinality(tags) <= 20),
  CONSTRAINT customers_acquisition_source_check
    CHECK (acquisition_source IS NULL OR acquisition_source ~ '^[a-z0-9_-]{1,32}$'),
  CONSTRAINT customers_preferred_locale_check CHECK (preferred_locale IN ('pt', 'en', 'zh')),
  CONSTRAINT customers_identity_check CHECK (
    status = 'anonymized'
    OR (
      name IS NOT NULL
      AND (
        (enrollment_status = 'member' AND email IS NOT NULL AND email_verified_at IS NOT NULL AND member_code IS NOT NULL)
        OR (enrollment_status = 'guest' AND phone IS NOT NULL)
      )
    )
  )
);

COMMENT ON TABLE public.customers IS
  'Per-restaurant customer file (guest = auto-created from a booking/order phone, member = e-mail verified). Never linked to auth.users. tags / preference_note are staff-only.';

-- 只有 guest 或已核实手机号的会员占用号码；ensure_guest_customer 的匹配条件与此一致。
CREATE UNIQUE INDEX customers_restaurant_phone_uidx ON public.customers (restaurant_id, phone)
  WHERE phone IS NOT NULL AND status <> 'anonymized'
    AND (enrollment_status = 'guest' OR phone_verified_at IS NOT NULL);
CREATE UNIQUE INDEX customers_restaurant_email_uidx ON public.customers (restaurant_id, email)
  WHERE email IS NOT NULL AND status <> 'anonymized';
CREATE UNIQUE INDEX customers_restaurant_member_code_uidx ON public.customers (restaurant_id, member_code)
  WHERE member_code IS NOT NULL AND status <> 'anonymized';
CREATE UNIQUE INDEX customers_restaurant_invite_code_uidx ON public.customers (restaurant_id, invite_code)
  WHERE invite_code IS NOT NULL AND status <> 'anonymized';
CREATE INDEX customers_restaurant_created_idx ON public.customers (restaurant_id, created_at DESC);
CREATE INDEX customers_birthday_idx ON public.customers
  (restaurant_id, (extract(month FROM birthday)), (extract(day FROM birthday)))
  WHERE status = 'active' AND enrollment_status = 'member' AND birthday IS NOT NULL;

ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.customers FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.customers TO service_role;

ALTER TABLE public.reservations
  ADD COLUMN customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL;
CREATE INDEX reservations_customer_idx ON public.reservations (customer_id) WHERE customer_id IS NOT NULL;

ALTER TABLE public.online_takeaway_orders
  ADD COLUMN customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  ALTER COLUMN guest_name DROP NOT NULL,
  ALTER COLUMN guest_phone DROP NOT NULL;
CREATE INDEX online_takeaway_orders_customer_idx
  ON public.online_takeaway_orders (customer_id) WHERE customer_id IS NOT NULL;
CREATE INDEX online_takeaway_orders_restaurant_phone_idx
  ON public.online_takeaway_orders (restaurant_id, guest_phone) WHERE guest_phone IS NOT NULL;

-- 按手机号找到或新建客档；总闸关闭、没有手机号或名字时返回 NULL（不写库）。
-- 邮箱未经验证，不写进客档，只留在对应的预订 / 外卖单上。
CREATE FUNCTION public.ensure_guest_customer(
  p_restaurant_id uuid,
  p_phone text,
  p_name text,
  p_locale text,
  p_source text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF p_phone IS NULL OR nullif(btrim(p_name), '') IS NULL THEN
    RETURN NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.restaurants r
    WHERE r.id = p_restaurant_id AND r.customer_program_enabled
  ) THEN
    RETURN NULL;
  END IF;

  -- KEY SHARE 与匿名化的 FOR UPDATE 互斥：等到对方提交后该行不再匹配，再循环新建。
  FOR attempt IN 1..5 LOOP
    SELECT c.id INTO v_id
    FROM public.customers c
    WHERE c.restaurant_id = p_restaurant_id
      AND c.phone = p_phone
      AND c.status <> 'anonymized'
      AND (c.enrollment_status = 'guest' OR c.phone_verified_at IS NOT NULL)
    FOR KEY SHARE;
    IF v_id IS NOT NULL THEN
      RETURN v_id;
    END IF;

    INSERT INTO public.customers (restaurant_id, name, phone, preferred_locale, acquisition_source)
    VALUES (p_restaurant_id, btrim(p_name), p_phone, coalesce(p_locale, 'pt'), p_source)
    ON CONFLICT (restaurant_id, phone)
      WHERE phone IS NOT NULL AND status <> 'anonymized'
        AND (enrollment_status = 'guest' OR phone_verified_at IS NOT NULL)
      DO NOTHING
    RETURNING id INTO v_id;
    IF v_id IS NOT NULL THEN
      RETURN v_id;
    END IF;
  END LOOP;
  RAISE EXCEPTION 'guest_customer_contention';
END;
$$;

-- 三个写入口（顾客订座、员工代订、线上外卖）唯一的认人点。TG_ARGV[0] = 没有 ?src= 时的来源。
CREATE FUNCTION public.link_guest_customer() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.customer_id IS NULL THEN
    NEW.customer_id := public.ensure_guest_customer(
      NEW.restaurant_id, NEW.guest_phone, NEW.guest_name, NEW.guest_locale,
      coalesce(NEW.source, TG_ARGV[0])
    );
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- 建客档是附带动作：出任何错都不能挡住订座 / 下单，本单只是不挂客户。
  RAISE WARNING 'link_guest_customer failed for restaurant %: % (%)', NEW.restaurant_id, SQLERRM, SQLSTATE;
  NEW.customer_id := NULL;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_reservations_link_guest_customer
  BEFORE INSERT ON public.reservations
  FOR EACH ROW EXECUTE FUNCTION public.link_guest_customer('reservation');
CREATE TRIGGER trg_online_takeaway_orders_link_guest_customer
  BEFORE INSERT ON public.online_takeaway_orders
  FOR EACH ROW EXECUTE FUNCTION public.link_guest_customer('whatsapp');

-- ---------------------------------------------------------------------------
-- 3. 清除客人信息
-- ---------------------------------------------------------------------------
-- 可清除规则（网页按钮：lib/customers/customer-rules.ts，以这里为准）
CREATE FUNCTION public.reservation_guest_info_clearable(p_status text, p_date date, p_today date)
RETURNS boolean LANGUAGE sql IMMUTABLE
AS $$ SELECT NOT (p_status IN ('new', 'confirmed') AND p_date >= p_today) $$;

CREATE FUNCTION public.online_takeaway_guest_info_clearable(p_status text)
RETURNS boolean LANGUAGE sql IMMUTABLE
AS $$ SELECT p_status IN ('completed', 'declined', 'cancelled', 'refunded') $$;

CREATE FUNCTION public.scrub_reservation_guest_info(p_restaurant_id uuid, p_ids uuid[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_count integer;
BEGIN
  UPDATE public.reservations r
  SET guest_name = NULL, guest_phone = NULL, guest_email = NULL,
      guest_note = NULL, merchant_note = NULL, updated_at = now()
  WHERE r.restaurant_id = p_restaurant_id
    AND r.id = ANY (p_ids)
    AND num_nonnulls(r.guest_name, r.guest_phone, r.guest_email, r.guest_note, r.merchant_note) > 0;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- 厨房票第一行备注印有客人姓名与留言，随外卖单一起删除（print_jobs.table_id = 外卖单 id）。
CREATE FUNCTION public.scrub_online_takeaway_guest_info(p_restaurant_id uuid, p_ids uuid[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_count integer;
BEGIN
  DELETE FROM public.print_jobs j
  WHERE j.restaurant_id = p_restaurant_id AND j.table_id = ANY (p_ids);

  UPDATE public.online_takeaway_orders o
  SET guest_name = NULL, guest_phone = NULL, guest_email = NULL, guest_nif = NULL,
      guest_note = NULL, delivery_address = NULL, merchant_note = NULL, updated_at = now()
  WHERE o.restaurant_id = p_restaurant_id
    AND o.id = ANY (p_ids)
    AND num_nonnulls(o.guest_name, o.guest_phone, o.guest_email, o.guest_nif,
                     o.guest_note, o.delivery_address, o.merchant_note) > 0;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- 客档本身 + 名下全部预订与外卖。保留 email_hmac、来源、日期；调用方已锁行并检查在途单。
CREATE FUNCTION public.scrub_customers(p_restaurant_id uuid, p_ids uuid[])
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

-- 单条清除（预订 / 外卖），不检查总闸。
CREATE FUNCTION public.clear_guest_info(
  p_restaurant_id uuid,
  p_kind text,
  p_id uuid,
  p_operator_id uuid,
  p_operator_name text,
  p_operator_role text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_today date := (now() AT TIME ZONE public.restaurant_timezone(p_restaurant_id))::date;
  v_clearable boolean;
  v_count integer;
BEGIN
  IF p_kind = 'reservation' THEN
    SELECT public.reservation_guest_info_clearable(r.status, r.reservation_date, v_today) INTO v_clearable
    FROM public.reservations r
    WHERE r.restaurant_id = p_restaurant_id AND r.id = p_id
    FOR UPDATE;
  ELSIF p_kind = 'online_takeaway_order' THEN
    SELECT public.online_takeaway_guest_info_clearable(o.status) INTO v_clearable
    FROM public.online_takeaway_orders o
    WHERE o.restaurant_id = p_restaurant_id AND o.id = p_id
    FOR UPDATE;
  ELSE
    RAISE EXCEPTION 'invalid_guest_info_kind';
  END IF;

  IF v_clearable IS NULL THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;
  IF NOT v_clearable THEN
    RETURN jsonb_build_object('status', 'not_finished');
  END IF;

  IF p_kind = 'reservation' THEN
    v_count := public.scrub_reservation_guest_info(p_restaurant_id, ARRAY[p_id]);
  ELSE
    v_count := public.scrub_online_takeaway_guest_info(p_restaurant_id, ARRAY[p_id]);
  END IF;

  IF v_count > 0 THEN
    INSERT INTO public.operation_logs (
      restaurant_id, action_type, entity_type, entity_id, operator_id, operator_name, operator_role
    ) VALUES (
      p_restaurant_id, 'GUEST_INFO_CLEARED', p_kind, p_id, p_operator_id, p_operator_name, p_operator_role
    );
  END IF;
  RETURN jsonb_build_object('status', 'cleared');
END;
$$;

-- 批量清除可以一并匿名化的未入会客档（第 3a / 4 期在此补收款与积分条件）。
CREATE FUNCTION public.expired_guest_customer_ids(p_restaurant_id uuid, p_cutoff timestamptz)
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

-- 手动批量清除 90 天前的客人信息。预览（p_execute = false）与执行同一套条件。
CREATE FUNCTION public.clear_expired_guest_info(
  p_restaurant_id uuid,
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
  v_cutoff constant timestamptz := now() - interval '90 days';
  v_today constant date := (now() AT TIME ZONE public.restaurant_timezone(p_restaurant_id))::date;
  v_reservations uuid[];
  v_takeaways uuid[];
  v_customers uuid[];
  v_counts jsonb;
BEGIN
  -- 与 anonymize_customer 串行，避免两边加锁顺序相反。
  PERFORM pg_advisory_xact_lock(hashtextextended('guest-info:' || p_restaurant_id::text, 0));

  IF p_execute THEN
    -- 先锁候选客档；之后的语句用新快照重新筛选，锁定期间新来的预订 / 外卖不会被漏看。
    PERFORM 1 FROM public.customers c
    WHERE c.id IN (SELECT public.expired_guest_customer_ids(p_restaurant_id, v_cutoff))
    FOR UPDATE;
  END IF;
  v_customers := ARRAY(
    SELECT x.id FROM public.expired_guest_customer_ids(p_restaurant_id, v_cutoff) AS x(id));

  v_reservations := ARRAY(
    SELECT r.id FROM public.reservations r
    WHERE r.restaurant_id = p_restaurant_id
      AND r.created_at < v_cutoff
      AND public.reservation_guest_info_clearable(r.status, r.reservation_date, v_today)
      AND num_nonnulls(r.guest_name, r.guest_phone, r.guest_email, r.guest_note, r.merchant_note) > 0
  );
  v_takeaways := ARRAY(
    SELECT o.id FROM public.online_takeaway_orders o
    WHERE o.restaurant_id = p_restaurant_id
      AND o.created_at < v_cutoff
      AND public.online_takeaway_guest_info_clearable(o.status)
      AND num_nonnulls(o.guest_name, o.guest_phone, o.guest_email, o.guest_nif,
                       o.guest_note, o.delivery_address, o.merchant_note) > 0
  );

  v_counts := jsonb_build_object(
    'reservations', cardinality(v_reservations),
    'takeaways', cardinality(v_takeaways),
    'customers', cardinality(v_customers)
  );
  IF NOT p_execute THEN
    RETURN v_counts;
  END IF;

  PERFORM public.scrub_reservation_guest_info(p_restaurant_id, v_reservations);
  PERFORM public.scrub_online_takeaway_guest_info(p_restaurant_id, v_takeaways);
  PERFORM public.scrub_customers(p_restaurant_id, v_customers);

  IF cardinality(v_reservations) + cardinality(v_takeaways) + cardinality(v_customers) > 0 THEN
    INSERT INTO public.operation_logs (
      restaurant_id, action_type, entity_type, entity_id, operator_id, operator_name, operator_role, after_data
    ) VALUES (
      p_restaurant_id, 'GUEST_INFO_BULK_CLEARED', 'restaurant', p_restaurant_id,
      p_operator_id, p_operator_name, p_operator_role,
      v_counts || jsonb_build_object('cutoff', v_cutoff)
    );
  END IF;
  RETURN v_counts;
END;
$$;

-- 客户一键匿名化，不检查总闸。有在途单时拒绝并返回单号；同手机号但未关联的记录由店员决定是否一并清除。
CREATE FUNCTION public.anonymize_customer(
  p_restaurant_id uuid,
  p_customer_id uuid,
  p_execute boolean,
  p_include_unlinked boolean,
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
  v_customer public.customers%ROWTYPE;
  v_open_reservations jsonb;
  v_open_takeaways jsonb;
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

  IF jsonb_array_length(v_open_reservations) + jsonb_array_length(v_open_takeaways) > 0 THEN
    RETURN jsonb_build_object(
      'status', 'in_progress',
      'reservations', v_open_reservations,
      'takeaways', v_open_takeaways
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
$$;

-- 店员标签与偏好备注。日志只记改了哪些字段，不记内容。
CREATE FUNCTION public.update_customer_staff_notes(
  p_restaurant_id uuid,
  p_customer_id uuid,
  p_tags text[],
  p_preference_note text,
  p_operator_id uuid,
  p_operator_name text,
  p_operator_role text
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_old public.customers%ROWTYPE;
  v_fields text[];
BEGIN
  SELECT * INTO v_old
  FROM public.customers c
  WHERE c.restaurant_id = p_restaurant_id AND c.id = p_customer_id AND c.status <> 'anonymized'
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  v_fields := array_remove(ARRAY[
    CASE WHEN v_old.tags IS DISTINCT FROM p_tags THEN 'tags' END,
    CASE WHEN v_old.preference_note IS DISTINCT FROM p_preference_note THEN 'preference_note' END
  ], NULL);
  IF cardinality(v_fields) = 0 THEN
    RETURN true;
  END IF;

  UPDATE public.customers
  SET tags = p_tags, preference_note = p_preference_note, updated_at = now()
  WHERE id = p_customer_id;

  INSERT INTO public.operation_logs (
    restaurant_id, action_type, entity_type, entity_id, operator_id, operator_name, operator_role, after_data
  ) VALUES (
    p_restaurant_id, 'CUSTOMER_UPDATED', 'customer', p_customer_id,
    p_operator_id, p_operator_name, p_operator_role, jsonb_build_object('fields', to_jsonb(v_fields))
  );
  RETURN true;
END;
$$;

-- 后台客户列表 / 搜索（姓名、手机、邮箱）。未入会客人的邮箱取自名下的预订与外卖单。
CREATE FUNCTION public.search_customers(p_restaurant_id uuid, p_q text, p_limit integer, p_offset integer)
RETURNS TABLE (
  id uuid, name text, phone text, email text, enrollment_status text, status text, tags text[],
  created_at timestamptz, reservation_count bigint, takeaway_count bigint,
  last_activity_at timestamptz, total_count bigint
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
    r.n, o.n,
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
  ORDER BY m.created_at DESC, m.id
$$;

DO $$
DECLARE
  f regprocedure;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.ensure_guest_customer(uuid,text,text,text,text)',
    'public.link_guest_customer()',
    'public.reservation_guest_info_clearable(text,date,date)',
    'public.online_takeaway_guest_info_clearable(text)',
    'public.scrub_reservation_guest_info(uuid,uuid[])',
    'public.scrub_online_takeaway_guest_info(uuid,uuid[])',
    'public.scrub_customers(uuid,uuid[])',
    'public.clear_guest_info(uuid,text,uuid,uuid,text,text)',
    'public.expired_guest_customer_ids(uuid,timestamptz)',
    'public.clear_expired_guest_info(uuid,boolean,uuid,text,text)',
    'public.anonymize_customer(uuid,uuid,boolean,boolean,uuid,text,text)',
    'public.update_customer_staff_notes(uuid,uuid,text[],text,uuid,text,text)',
    'public.search_customers(uuid,text,integer,integer)'
  ]::regprocedure[] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END;
$$;

-- 会员改动记录在客户详情按 entity 读取，且永久保留。
CREATE INDEX idx_operation_logs_customer ON public.operation_logs (entity_id, created_at DESC)
  WHERE entity_type = 'customer';

-- 预制角色补新权限（自定义角色由店主自行勾选）；与 ROLE_TEMPLATES 一致。
UPDATE public.restaurant_roles r
SET permissions = (
  SELECT jsonb_agg(p ORDER BY p)
  FROM (
    SELECT jsonb_array_elements_text(r.permissions) AS p
    UNION
    SELECT unnest(CASE WHEN r.preset_key = 'cashier'
      THEN ARRAY['customers.view'] ELSE ARRAY['customers.view', 'customers.manage'] END)
  ) s
)
WHERE r.preset_key IN ('owner', 'frontdesk', 'cashier');

-- ---------------------------------------------------------------------------
-- 4. create_reservation：不再自动清除任何客人资料
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_reservation(p_restaurant_id uuid, p_client_request_id uuid, p_reservation_date date, p_slot_time text, p_party_size integer, p_guest_name text, p_guest_phone text, p_guest_email text, p_guest_locale text, p_guest_note text, p_source text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  c_phone_daily_cap constant integer := 5;
  v_id uuid;
  v_count integer;
BEGIN
  SELECT r.id INTO v_id
  FROM public.reservations r
  WHERE r.restaurant_id = p_restaurant_id
    AND r.client_request_id = p_client_request_id;
  IF v_id IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'duplicate', 'id', v_id);
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended(
      'reservation:' || p_restaurant_id::text || ':' || p_guest_phone || ':' || p_reservation_date::text,
      0
    )
  );

  SELECT count(*) INTO v_count
  FROM public.reservations r
  WHERE r.restaurant_id = p_restaurant_id
    AND r.guest_phone = p_guest_phone
    AND r.reservation_date = p_reservation_date;
  IF v_count >= c_phone_daily_cap THEN
    RETURN jsonb_build_object('status', 'phone_limit');
  END IF;

  INSERT INTO public.reservations (
    restaurant_id,
    client_request_id,
    reservation_date,
    slot_time,
    party_size,
    guest_name,
    guest_phone,
    guest_email,
    guest_locale,
    guest_note,
    source
  )
  VALUES (
    p_restaurant_id,
    p_client_request_id,
    p_reservation_date,
    p_slot_time,
    p_party_size,
    p_guest_name,
    p_guest_phone,
    p_guest_email,
    p_guest_locale,
    p_guest_note,
    p_source
  )
  ON CONFLICT (restaurant_id, client_request_id) DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    SELECT r.id INTO v_id
    FROM public.reservations r
    WHERE r.restaurant_id = p_restaurant_id
      AND r.client_request_id = p_client_request_id;
    RETURN jsonb_build_object('status', 'duplicate', 'id', v_id);
  END IF;

  RETURN jsonb_build_object('status', 'created', 'id', v_id);
END;
$function$;

-- ---------------------------------------------------------------------------
-- 5. 新店交付清库
-- ---------------------------------------------------------------------------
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
  DELETE FROM public.customers WHERE restaurant_id = p_restaurant_id;

  DELETE FROM public.bill_splits WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.orders WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.table_sessions WHERE restaurant_id = p_restaurant_id;

  DELETE FROM public.table_party_group_members WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.table_party_groups WHERE restaurant_id = p_restaurant_id;

  RETURN jsonb_build_object('ok', true, 'restaurant_id', p_restaurant_id);
END;
$function$;
