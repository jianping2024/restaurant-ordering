-- 会员第 2 期：邮箱验证码登录 + 网页会员卡（docs/technical/customer-coupons-db-design.zh.md §3.1）
--  1. restaurants.customer_key_version（门店会员密钥版本，只有中央 / 云端使用）
--  2. customer_program_settings、customer_auth_tokens、customer_auth_attempts、customer_sessions、
--     customer_wallet_passes、platform_auth_email_usage
--  3. 顾客端：发码、验证入会 / 登录 / 改邮箱、补资料、网页卡、挂失
--  4. 员工端：核实手机号并合并客档、停用 / 启用、改生日
--  5. 匿名化与交付清库包含以上新表
--  6. 新权限 customers.email_change（预制角色仅店主）
--
-- 只增加，不删除；旧版代码配新库必须照常工作。密钥、验证码与令牌的明文都不进数据库。

SET LOCAL lock_timeout = '3s';

-- ---------------------------------------------------------------------------
-- 1. 表
-- ---------------------------------------------------------------------------
ALTER TABLE public.restaurants
  ADD COLUMN customer_key_version integer NOT NULL DEFAULT 1,
  ADD CONSTRAINT restaurants_customer_key_version_check CHECK (customer_key_version > 0);

COMMENT ON COLUMN public.restaurants.customer_key_version IS
  'Version fed into the per-store customer key derivation (platform side only). The key itself is never stored in the database.';

CREATE TABLE public.customer_program_settings (
  restaurant_id uuid PRIMARY KEY REFERENCES public.restaurants(id) ON DELETE CASCADE,
  auth_email_daily_limit integer NOT NULL DEFAULT 20,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT customer_program_settings_auth_email_check CHECK (auth_email_daily_limit > 0)
);

CREATE TABLE public.customer_auth_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES public.customers(id) ON DELETE CASCADE,
  purpose text NOT NULL,
  email text NOT NULL,
  otp_code_hash text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  pending_payload jsonb,
  attempt_count integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '15 minutes',
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customer_auth_tokens_purpose_check CHECK (purpose IN ('enroll_verify', 'magic_login', 'email_change')),
  CONSTRAINT customer_auth_tokens_email_check CHECK (email = lower(btrim(email))),
  CONSTRAINT customer_auth_tokens_customer_check CHECK ((purpose = 'enroll_verify') = (customer_id IS NULL))
);
COMMENT ON TABLE public.customer_auth_tokens IS
  'One e-mail = one row: 6-digit code + confirm link. No customers row exists until it is verified.';
CREATE INDEX customer_auth_tokens_open_idx ON public.customer_auth_tokens (restaurant_id, email, created_at DESC)
  WHERE used_at IS NULL;
CREATE INDEX customer_auth_tokens_customer_idx ON public.customer_auth_tokens (customer_id)
  WHERE customer_id IS NOT NULL;

CREATE TABLE public.customer_auth_attempts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.customer_auth_attempts IS
  'Verification e-mails requested in the last 24 h (older rows are dropped on the next request). Per-address and per-store caps.';
CREATE INDEX customer_auth_attempts_store_idx ON public.customer_auth_attempts (restaurant_id, created_at);

CREATE TABLE public.customer_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '180 days',
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  user_agent text
);
COMMENT ON TABLE public.customer_sessions IS
  'Guest browser sessions (cookie mesa_customer_session_<restaurant_id>). Signing out, card loss, e-mail change and anonymize delete the row.';
CREATE INDEX customer_sessions_customer_idx ON public.customer_sessions (customer_id);

CREATE TABLE public.customer_wallet_passes (
  id uuid PRIMARY KEY,
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  platform text NOT NULL,
  pass_token_hash text NOT NULL UNIQUE,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customer_wallet_passes_platform_check CHECK (platform IN ('apple', 'google', 'web_preview'))
);
COMMENT ON TABLE public.customer_wallet_passes IS
  'Membership cards. The QR token = HMAC(store customer key, id); only its SHA-256 is stored. Staff scan only, never a guest login.';
CREATE UNIQUE INDEX customer_wallet_passes_active_uidx ON public.customer_wallet_passes (customer_id, platform)
  WHERE revoked_at IS NULL;

CREATE TABLE public.platform_auth_email_usage (
  usage_date date PRIMARY KEY,
  sent_count integer NOT NULL DEFAULT 0
);
COMMENT ON TABLE public.platform_auth_email_usage IS
  'Member verification e-mails per UTC day for the whole platform that owns this database (central machine or cloud; unused on store machines).';

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'customer_program_settings', 'customer_auth_tokens', 'customer_auth_attempts',
    'customer_sessions', 'customer_wallet_passes', 'platform_auth_email_usage'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', t);
  END LOOP;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. 公共函数
-- ---------------------------------------------------------------------------
-- 本店所有会员身份写入共用一把锁（与第 1 期的匿名化、批量清除同名），避免互相死锁。
CREATE FUNCTION public.lock_store_customers(p_restaurant_id uuid) RETURNS void
LANGUAGE sql
SET search_path TO 'public'
AS $$
  SELECT pg_advisory_xact_lock(hashtextextended('guest-info:' || p_restaurant_id::text, 0))
$$;

-- 6 位短会员码，不含 0/O/1/I。调用方已持有本店锁。
CREATE FUNCTION public.new_member_code(p_restaurant_id uuid) RETURNS text
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
DECLARE
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea;
  v_code text;
BEGIN
  LOOP
    -- uuid v4 的前 6 个字节全部随机
    v_bytes := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    v_code := '';
    FOR i IN 0..5 LOOP
      v_code := v_code || substr(v_alphabet, get_byte(v_bytes, i) % 32 + 1, 1);
    END LOOP;
    IF NOT EXISTS (
      SELECT 1 FROM public.customers c
      WHERE c.restaurant_id = p_restaurant_id AND c.member_code = v_code
    ) THEN
      RETURN v_code;
    END IF;
  END LOOP;
END;
$$;

-- 挂失 / 改邮箱 / 匿名化共用：旧卡、旧登录、未用的验证码一并作废。
CREATE FUNCTION public.revoke_member_access(p_customer_ids uuid[]) RETURNS void
LANGUAGE sql
SET search_path TO 'public'
AS $$
  UPDATE public.customer_wallet_passes SET revoked_at = now(), updated_at = now()
  WHERE customer_id = ANY (p_customer_ids) AND revoked_at IS NULL;
  DELETE FROM public.customer_sessions WHERE customer_id = ANY (p_customer_ids);
  DELETE FROM public.customer_auth_tokens WHERE customer_id = ANY (p_customer_ids);
$$;

CREATE FUNCTION public.log_customer_change(
  p_restaurant_id uuid,
  p_customer_id uuid,
  p_action text,
  p_operator_id uuid,
  p_operator_name text,
  p_operator_role text,
  p_after jsonb DEFAULT '{}'
) RETURNS void
LANGUAGE sql
SET search_path TO 'public'
AS $$
  INSERT INTO public.operation_logs (
    restaurant_id, action_type, entity_type, entity_id, operator_id, operator_name, operator_role, after_data
  ) VALUES (
    p_restaurant_id, p_action, 'customer', p_customer_id, p_operator_id, p_operator_name, p_operator_role, p_after
  )
$$;

-- 全平台每天的验证码邮件：未满才加 1。
CREATE FUNCTION public.take_platform_auth_email(p_limit integer) RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH taken AS (
    INSERT INTO public.platform_auth_email_usage AS u (usage_date, sent_count)
    SELECT (now() AT TIME ZONE 'UTC')::date, 1 WHERE p_limit > 0
    ON CONFLICT (usage_date) DO UPDATE SET sent_count = u.sent_count + 1 WHERE u.sent_count < p_limit
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM taken)
$$;

-- ---------------------------------------------------------------------------
-- 3. 顾客端
-- ---------------------------------------------------------------------------
-- 申请一封验证邮件。p_change_customer_id 非空 = 店长替该会员改邮箱，否则是客人领卡 / 找回。
-- status：send（去发信）| silent（停用会员：页面照常回复，不发信）| rate_limited | email_taken | not_found
CREATE FUNCTION public.request_customer_auth(
  p_restaurant_id uuid,
  p_email text,
  p_otp_hash text,
  p_token_hash text,
  p_draft jsonb,
  p_change_customer_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_holder public.customers%ROWTYPE;
  v_purpose text;
  v_customer_id uuid;
  v_locale text;
  v_recent integer;
  v_day integer;
  v_store integer;
BEGIN
  PERFORM public.lock_store_customers(p_restaurant_id);

  SELECT * INTO v_holder FROM public.customers c
  WHERE c.restaurant_id = p_restaurant_id AND c.email = p_email AND c.status <> 'anonymized';

  IF p_change_customer_id IS NOT NULL THEN
    SELECT c.preferred_locale INTO v_locale FROM public.customers c
    WHERE c.restaurant_id = p_restaurant_id AND c.id = p_change_customer_id
      AND c.enrollment_status = 'member' AND c.status = 'active';
    IF NOT FOUND THEN
      RETURN jsonb_build_object('status', 'not_found');
    END IF;
    IF v_holder.id IS NOT NULL THEN
      RETURN jsonb_build_object('status', 'email_taken');
    END IF;
  END IF;

  DELETE FROM public.customer_auth_attempts
  WHERE restaurant_id = p_restaurant_id AND created_at < now() - interval '24 hours';
  DELETE FROM public.customer_auth_tokens
  WHERE restaurant_id = p_restaurant_id AND created_at < now() - interval '24 hours';

  SELECT count(*) FILTER (WHERE a.email = p_email AND a.created_at > now() - interval '15 minutes'),
         count(*) FILTER (WHERE a.email = p_email),
         count(*)
  INTO v_recent, v_day, v_store
  FROM public.customer_auth_attempts a
  WHERE a.restaurant_id = p_restaurant_id;
  IF v_recent >= 3 OR v_day >= 10 OR v_store >= coalesce(
    (SELECT s.auth_email_daily_limit FROM public.customer_program_settings s
     WHERE s.restaurant_id = p_restaurant_id), 20) THEN
    RETURN jsonb_build_object('status', 'rate_limited');
  END IF;
  INSERT INTO public.customer_auth_attempts (restaurant_id, email) VALUES (p_restaurant_id, p_email);

  IF p_change_customer_id IS NULL AND v_holder.status = 'disabled' THEN
    RETURN jsonb_build_object('status', 'silent');
  END IF;

  IF p_change_customer_id IS NOT NULL THEN
    v_purpose := 'email_change';
    v_customer_id := p_change_customer_id;
  ELSIF v_holder.id IS NOT NULL THEN
    v_purpose := 'magic_login';
    v_customer_id := v_holder.id;
  ELSE
    v_purpose := 'enroll_verify';
  END IF;

  -- 发新码时旧码立即作废
  UPDATE public.customer_auth_tokens SET used_at = now()
  WHERE restaurant_id = p_restaurant_id AND used_at IS NULL
    AND (email = p_email OR (v_purpose = 'email_change' AND purpose = 'email_change' AND customer_id = v_customer_id));
  INSERT INTO public.customer_auth_tokens (
    restaurant_id, customer_id, purpose, email, otp_code_hash, token_hash, pending_payload
  ) VALUES (
    p_restaurant_id, v_customer_id, v_purpose, p_email, p_otp_hash, p_token_hash, p_draft
  );
  -- locale：改邮箱的信用会员自己的语言，不用店员界面的语言
  RETURN jsonb_build_object('status', 'send', 'locale', v_locale);
END;
$$;

-- 验证成功那一刻才建会员 / 登录 / 改邮箱。两种凭证二选一：
--   p_otp_hash   6 位码（p_change_customer_id 非空时只认该会员的改邮箱验证码）
--   p_token_hash 邮件链接（客人在确认页按下「确认」）
-- p_session_hash 非空时，成功后为当前浏览器建立登录。
-- 失败一律返回状态、不抛异常：输错次数必须提交。
CREATE FUNCTION public.verify_customer_auth(
  p_restaurant_id uuid,
  p_email text,
  p_email_hmac text,
  p_otp_hash text,
  p_token_hash text,
  p_profile jsonb,
  p_session_hash text,
  p_user_agent text,
  p_change_customer_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_token public.customer_auth_tokens%ROWTYPE;
  v_customer public.customers%ROWTYPE;
  v_holder public.customers%ROWTYPE;
  v_previous_email text;
BEGIN
  IF num_nonnulls(p_otp_hash, p_token_hash) <> 1 THEN
    RAISE EXCEPTION 'one_credential_required';
  END IF;
  PERFORM public.lock_store_customers(p_restaurant_id);

  IF p_token_hash IS NOT NULL THEN
    SELECT * INTO v_token FROM public.customer_auth_tokens t
    WHERE t.restaurant_id = p_restaurant_id AND t.token_hash = p_token_hash AND t.email = p_email
    FOR UPDATE;
  ELSE
    SELECT * INTO v_token FROM public.customer_auth_tokens t
    WHERE t.restaurant_id = p_restaurant_id AND t.email = p_email AND t.used_at IS NULL
      AND CASE WHEN p_change_customer_id IS NULL
            THEN t.purpose <> 'email_change'
            ELSE t.purpose = 'email_change' AND t.customer_id = p_change_customer_id END
    ORDER BY t.created_at DESC
    LIMIT 1
    FOR UPDATE;
  END IF;
  IF v_token.id IS NULL OR v_token.used_at IS NOT NULL OR v_token.expires_at <= now()
     OR v_token.attempt_count >= 5 THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF p_otp_hash IS NOT NULL AND v_token.otp_code_hash <> p_otp_hash THEN
    UPDATE public.customer_auth_tokens SET attempt_count = attempt_count + 1 WHERE id = v_token.id;
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  SELECT * INTO v_holder FROM public.customers c
  WHERE c.restaurant_id = p_restaurant_id AND c.email = p_email AND c.status <> 'anonymized'
  FOR UPDATE;

  IF v_token.purpose = 'email_change' THEN
    SELECT * INTO v_customer FROM public.customers c
    WHERE c.id = v_token.customer_id AND c.status = 'active' FOR UPDATE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('status', 'invalid');
    END IF;
    IF v_holder.id IS NOT NULL THEN
      RETURN jsonb_build_object('status', 'email_taken');
    END IF;
    v_previous_email := v_customer.email;
    PERFORM public.revoke_member_access(ARRAY[v_customer.id]);
    UPDATE public.customers
    SET email = p_email, email_verified_at = now(), email_hmac = p_email_hmac,
        member_code = public.new_member_code(p_restaurant_id), updated_at = now()
    WHERE id = v_customer.id;
    PERFORM public.log_customer_change(
      p_restaurant_id, v_customer.id, 'CUSTOMER_EMAIL_CHANGED',
      (v_token.pending_payload->>'operator_id')::uuid,
      v_token.pending_payload->>'operator_name',
      v_token.pending_payload->>'operator_role');
  ELSIF v_holder.id IS NOT NULL THEN
    UPDATE public.customer_auth_tokens SET used_at = now() WHERE id = v_token.id;
    IF v_holder.status = 'disabled' THEN
      RETURN jsonb_build_object('status', 'member_disabled');
    END IF;
    v_customer := v_holder;
  ELSE
    -- 新会员。没填名字时不消费验证码，页面补填后用同一个码再提交。
    IF nullif(btrim(p_profile->>'name'), '') IS NULL THEN
      RETURN jsonb_build_object('status', 'profile_required');
    END IF;
    UPDATE public.customer_auth_tokens SET used_at = now() WHERE id = v_token.id;
    INSERT INTO public.customers (
      restaurant_id, enrollment_status, member_code, name, email, email_verified_at, email_hmac,
      preferred_locale, acquisition_source, marketing_email_opt_in_at, privacy_accepted_at, privacy_version
    ) VALUES (
      p_restaurant_id, 'member', public.new_member_code(p_restaurant_id), btrim(p_profile->>'name'),
      p_email, now(), p_email_hmac,
      coalesce(p_profile->>'locale', 'pt'), v_token.pending_payload->>'source',
      CASE WHEN (p_profile->>'marketing_opt_in')::boolean THEN now() END,
      now(), p_profile->>'privacy_version'
    ) RETURNING * INTO v_customer;
  END IF;

  IF p_session_hash IS NOT NULL THEN
    DELETE FROM public.customer_sessions WHERE customer_id = v_customer.id AND expires_at <= now();
    INSERT INTO public.customer_sessions (restaurant_id, customer_id, token_hash, user_agent)
    VALUES (p_restaurant_id, v_customer.id, p_session_hash, left(p_user_agent, 300));
  END IF;
  RETURN jsonb_build_object(
    'status', 'ok',
    'customer_id', v_customer.id,
    'previous_email', v_previous_email,
    'locale', v_customer.preferred_locale
  );
END;
$$;

-- 当前有效的网页卡；没有就用传入的编号新建一张。返回卡编号，由网页端推导二维码。
CREATE FUNCTION public.ensure_customer_web_pass(
  p_restaurant_id uuid,
  p_customer_id uuid,
  p_new_id uuid,
  p_new_token_hash text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO public.customer_wallet_passes (id, restaurant_id, customer_id, platform, pass_token_hash)
  SELECT p_new_id, c.restaurant_id, c.id, 'web_preview', p_new_token_hash
  FROM public.customers c
  WHERE c.restaurant_id = p_restaurant_id AND c.id = p_customer_id
    AND c.enrollment_status = 'member' AND c.status = 'active'
  ON CONFLICT (customer_id, platform) WHERE revoked_at IS NULL DO NOTHING;
  SELECT w.id INTO v_id FROM public.customer_wallet_passes w
  WHERE w.customer_id = p_customer_id AND w.platform = 'web_preview' AND w.revoked_at IS NULL;
  RETURN v_id;
END;
$$;

-- 会员自己补资料。已核实的手机号、已填过的生日只能找店员改。
CREATE FUNCTION public.update_member_profile(
  p_restaurant_id uuid,
  p_customer_id uuid,
  p_name text,
  p_phone text,
  p_birthday date,
  p_marketing_opt_in boolean
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  UPDATE public.customers c
  SET name = p_name,
      phone = CASE WHEN c.phone_verified_at IS NULL THEN p_phone ELSE c.phone END,
      birthday = coalesce(c.birthday, p_birthday),
      birthday_set_at = CASE WHEN c.birthday IS NULL AND p_birthday IS NOT NULL
                          THEN now() ELSE c.birthday_set_at END,
      marketing_email_opt_in_at = CASE WHEN p_marketing_opt_in
                                    THEN coalesce(c.marketing_email_opt_in_at, now()) END,
      updated_at = now()
  WHERE c.restaurant_id = p_restaurant_id AND c.id = p_customer_id
    AND c.enrollment_status = 'member' AND c.status = 'active';
  RETURN FOUND;
END;
$$;

-- 手机丢了：旧卡、旧短码、所有手机上的登录全部作废。重新验证邮箱后得到新卡。
CREATE FUNCTION public.report_member_card_lost(p_restaurant_id uuid, p_customer_id uuid) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  PERFORM public.lock_store_customers(p_restaurant_id);
  UPDATE public.customers
  SET member_code = public.new_member_code(p_restaurant_id), updated_at = now()
  WHERE restaurant_id = p_restaurant_id AND id = p_customer_id
    AND enrollment_status = 'member' AND status = 'active';
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  PERFORM public.revoke_member_access(ARRAY[p_customer_id]);
  RETURN true;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. 员工端
-- ---------------------------------------------------------------------------
-- 当面核实手机号。p_execute = false 只说明会发生什么：
--   guest   同号的未入会客档（将并入本会员）
--   holder  同号已核实给另一位会员（将解绑；open_records = 其名下用这个号码的在途单数）
CREATE FUNCTION public.verify_member_phone(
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
    -- 忌口可能写在标签或备注里：放不下就让店员先精简，绝不截断。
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

-- 停用：未用的验证码作废；登录与会员卡保留，靠状态拦截，启用后直接恢复。
CREATE FUNCTION public.set_member_disabled(
  p_restaurant_id uuid,
  p_customer_id uuid,
  p_disabled boolean,
  p_operator_id uuid,
  p_operator_name text,
  p_operator_role text
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_status constant text := CASE WHEN p_disabled THEN 'disabled' ELSE 'active' END;
  v_old text;
BEGIN
  PERFORM public.lock_store_customers(p_restaurant_id);
  SELECT c.status INTO v_old FROM public.customers c
  WHERE c.restaurant_id = p_restaurant_id AND c.id = p_customer_id
    AND c.enrollment_status = 'member' AND c.status <> 'anonymized'
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF v_old = v_status THEN
    RETURN true;
  END IF;
  UPDATE public.customers SET status = v_status, updated_at = now() WHERE id = p_customer_id;
  IF p_disabled THEN
    DELETE FROM public.customer_auth_tokens WHERE customer_id = p_customer_id;
  END IF;
  PERFORM public.log_customer_change(
    p_restaurant_id, p_customer_id,
    CASE WHEN p_disabled THEN 'CUSTOMER_DISABLED' ELSE 'CUSTOMER_ENABLED' END,
    p_operator_id, p_operator_name, p_operator_role);
  RETURN true;
END;
$$;

-- 店员改生日。改过的年份记下来，第 6 期据此当年不发生日券。
CREATE FUNCTION public.set_member_birthday(
  p_restaurant_id uuid,
  p_customer_id uuid,
  p_birthday date,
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
BEGIN
  SELECT * INTO v_old FROM public.customers c
  WHERE c.restaurant_id = p_restaurant_id AND c.id = p_customer_id
    AND c.enrollment_status = 'member' AND c.status <> 'anonymized'
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF v_old.birthday IS NOT DISTINCT FROM p_birthday THEN
    RETURN true;
  END IF;
  UPDATE public.customers
  SET birthday = p_birthday, birthday_set_at = now(),
      birthday_modified_year = CASE WHEN v_old.birthday IS NULL THEN birthday_modified_year
        ELSE extract(year FROM now() AT TIME ZONE public.restaurant_timezone(p_restaurant_id))::integer END,
      updated_at = now()
  WHERE id = p_customer_id;
  PERFORM public.log_customer_change(
    p_restaurant_id, p_customer_id, 'CUSTOMER_UPDATED', p_operator_id, p_operator_name, p_operator_role,
    jsonb_build_object('fields', jsonb_build_array('birthday')));
  RETURN true;
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. 匿名化与交付清库包含新表（签名不变）
-- ---------------------------------------------------------------------------
-- 客档本身 + 名下全部预订与外卖 + 登录、会员卡、验证码。保留 email_hmac、来源、日期；调用方已锁行并检查在途单。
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
-- 6. 权限
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  f regprocedure;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.lock_store_customers(uuid)',
    'public.new_member_code(uuid)',
    'public.revoke_member_access(uuid[])',
    'public.log_customer_change(uuid,uuid,text,uuid,text,text,jsonb)',
    'public.take_platform_auth_email(integer)',
    'public.request_customer_auth(uuid,text,text,text,jsonb,uuid)',
    'public.verify_customer_auth(uuid,text,text,text,text,jsonb,text,text,uuid)',
    'public.ensure_customer_web_pass(uuid,uuid,uuid,text)',
    'public.update_member_profile(uuid,uuid,text,text,date,boolean)',
    'public.report_member_card_lost(uuid,uuid)',
    'public.verify_member_phone(uuid,uuid,text,boolean,boolean,uuid,text,text)',
    'public.set_member_disabled(uuid,uuid,boolean,uuid,text,text)',
    'public.set_member_birthday(uuid,uuid,date,uuid,text,text)'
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
    SELECT 'customers.email_change'
  ) s
)
WHERE r.preset_key = 'owner';
