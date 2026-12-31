--
-- PostgreSQL database dump
--

\restrict X4yr1UtxT0JkOheF8OFMVg9vcCxg9lsZQH7tuWxKFd9StVeS3KJG0Lp6iH2sTje

-- Dumped from database version 17.6
-- Dumped by pg_dump version 17.6

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA public;


--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON SCHEMA public IS 'standard public schema';


--
-- Name: abnormal_operations_owner_list(uuid, timestamp with time zone, timestamp with time zone, text, text, uuid, uuid, text, integer, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.abnormal_operations_owner_list(p_restaurant_id uuid, p_start_utc timestamp with time zone, p_end_exclusive_utc timestamp with time zone, p_type text DEFAULT NULL::text, p_risk_level text DEFAULT NULL::text, p_operator_id uuid DEFAULT NULL::uuid, p_table_id uuid DEFAULT NULL::uuid, p_status text DEFAULT NULL::text, p_page integer DEFAULT 1, p_page_size integer DEFAULT 20) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  WITH filtered AS (
    SELECT ao.*
    FROM public.abnormal_operations ao
    WHERE ao.restaurant_id = p_restaurant_id
      AND ao.created_at >= p_start_utc
      AND ao.created_at < p_end_exclusive_utc
      AND (p_type IS NULL OR ao.type = p_type)
      AND (p_risk_level IS NULL OR ao.risk_level = p_risk_level)
      AND (p_operator_id IS NULL OR ao.operator_id = p_operator_id)
      AND (p_table_id IS NULL OR ao.table_id = p_table_id)
      AND (p_status IS NULL OR ao.status = p_status)
  ),
  stats AS (
    SELECT
      count(*)::integer AS total_count,
      count(*) FILTER (WHERE risk_level = 'HIGH')::integer AS high_risk_count,
      count(*) FILTER (WHERE status = 'PENDING')::integer AS pending_count,
      coalesce(sum(amount_impact), 0) AS amount_impact_sum
    FROM filtered
  ),
  page AS (
    SELECT coalesce(
      jsonb_agg(
        to_jsonb(p)
        ORDER BY p.created_at DESC, p.id DESC
      ),
      '[]'::jsonb
    ) AS items
    FROM (
      SELECT f.*
      FROM filtered f
      ORDER BY f.created_at DESC, f.id DESC
      OFFSET greatest(coalesce(p_page, 1) - 1, 0) * greatest(least(coalesce(p_page_size, 20), 50), 1)
      LIMIT greatest(least(coalesce(p_page_size, 20), 50), 1)
    ) p
  )
  SELECT jsonb_build_object(
    'items', page.items,
    'stats', jsonb_build_object(
      'total_count', stats.total_count,
      'high_risk_count', stats.high_risk_count,
      'amount_impact_sum', stats.amount_impact_sum,
      'pending_count', stats.pending_count
    ),
    'page', greatest(coalesce(p_page, 1), 1),
    'pageSize', greatest(least(coalesce(p_page_size, 20), 50), 1),
    'total', stats.total_count
  )
  FROM stats, page;
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: online_takeaway_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.online_takeaway_orders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    order_code text NOT NULL,
    fulfillment_type text NOT NULL,
    status text DEFAULT 'pending_payment'::text NOT NULL,
    pickup_time_mode text DEFAULT 'asap'::text NOT NULL,
    pickup_slot_time text,
    guest_name text NOT NULL,
    guest_phone text NOT NULL,
    guest_email text,
    guest_nif text,
    guest_locale text NOT NULL,
    guest_note text,
    delivery_address jsonb,
    delivery_provider text DEFAULT 'none'::text NOT NULL,
    delivery_quote_id text,
    delivery_external_id text,
    delivery_tracking_url text,
    delivery_status text,
    delivery_eta_minutes integer,
    payment_provider text DEFAULT 'mock'::text NOT NULL,
    payment_method text DEFAULT 'mock'::text NOT NULL,
    payment_status text DEFAULT 'unpaid'::text NOT NULL,
    payment_external_id text,
    paid_at timestamp with time zone,
    subtotal_eur numeric(10,2) NOT NULL,
    packaging_fee_eur numeric(10,2) DEFAULT 0 NOT NULL,
    delivery_fee_eur numeric(10,2) DEFAULT 0 NOT NULL,
    total_eur numeric(10,2) NOT NULL,
    items_snapshot jsonb NOT NULL,
    tracking_token uuid DEFAULT gen_random_uuid() NOT NULL,
    source text,
    client_request_id uuid NOT NULL,
    merchant_note text,
    handled_by_user_id uuid,
    handled_by_name text,
    handled_at timestamp with time zone,
    accepted_at timestamp with time zone,
    ready_at timestamp with time zone,
    completed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    table_session_id uuid,
    daily_seq integer,
    business_date date,
    payment_lines jsonb,
    collected_by_user_id uuid,
    collected_by_name text,
    CONSTRAINT online_takeaway_orders_daily_seq_check CHECK (((daily_seq IS NULL) OR (daily_seq >= 1))),
    CONSTRAINT online_takeaway_orders_delivery_eta_minutes_check CHECK (((delivery_eta_minutes IS NULL) OR (delivery_eta_minutes >= 0))),
    CONSTRAINT online_takeaway_orders_delivery_fee_eur_check CHECK ((delivery_fee_eur >= (0)::numeric)),
    CONSTRAINT online_takeaway_orders_delivery_provider_check CHECK ((delivery_provider = ANY (ARRAY['none'::text, 'uber_direct'::text, 'glovo'::text, 'mock'::text]))),
    CONSTRAINT online_takeaway_orders_fulfillment_type_check CHECK ((fulfillment_type = ANY (ARRAY['pickup'::text, 'delivery'::text]))),
    CONSTRAINT online_takeaway_orders_guest_locale_check CHECK ((guest_locale = ANY (ARRAY['pt'::text, 'en'::text, 'zh'::text]))),
    CONSTRAINT online_takeaway_orders_guest_nif_check CHECK (((guest_nif IS NULL) OR (guest_nif ~ '^[0-9]{9}$'::text))),
    CONSTRAINT online_takeaway_orders_guest_phone_check CHECK ((guest_phone ~ '^\+[1-9][0-9]{7,14}$'::text)),
    CONSTRAINT online_takeaway_orders_packaging_fee_eur_check CHECK ((packaging_fee_eur >= (0)::numeric)),
    CONSTRAINT online_takeaway_orders_payment_method_check CHECK ((payment_method = ANY (ARRAY['mbway'::text, 'card'::text, 'mock'::text, 'CASH'::text, 'MULTIBANCO'::text, 'MIXED'::text]))),
    CONSTRAINT online_takeaway_orders_payment_provider_check CHECK ((payment_provider = ANY (ARRAY['ifthenpay'::text, 'mock'::text]))),
    CONSTRAINT online_takeaway_orders_payment_status_check CHECK ((payment_status = ANY (ARRAY['unpaid'::text, 'pending'::text, 'paid'::text, 'failed'::text, 'refunded'::text]))),
    CONSTRAINT online_takeaway_orders_pickup_slot_time_check CHECK (((pickup_slot_time IS NULL) OR (pickup_slot_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'::text))),
    CONSTRAINT online_takeaway_orders_pickup_time_mode_check CHECK ((pickup_time_mode = ANY (ARRAY['asap'::text, 'scheduled'::text]))),
    CONSTRAINT online_takeaway_orders_source_check CHECK (((source IS NULL) OR (source ~ '^[a-z0-9_-]{1,32}$'::text))),
    CONSTRAINT online_takeaway_orders_status_check CHECK ((status = ANY (ARRAY['pending_payment'::text, 'paid'::text, 'accepted'::text, 'preparing'::text, 'ready'::text, 'out_for_delivery'::text, 'completed'::text, 'declined'::text, 'cancelled'::text, 'refunded'::text]))),
    CONSTRAINT online_takeaway_orders_subtotal_eur_check CHECK ((subtotal_eur >= (0)::numeric)),
    CONSTRAINT online_takeaway_orders_total_eur_check CHECK ((total_eur >= (0)::numeric))
);

ALTER TABLE ONLY public.online_takeaway_orders REPLICA IDENTITY FULL;


--
-- Name: TABLE online_takeaway_orders; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.online_takeaway_orders IS 'Guest online takeaway & delivery orders (自取/配送, Ifthenpay + Uber Direct / Glovo). Writes: service_role only.';


--
-- Name: accept_online_takeaway_order(uuid, uuid, uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.accept_online_takeaway_order(p_restaurant_id uuid, p_order_id uuid, p_actor_user_id uuid, p_actor_name text, p_merchant_note text DEFAULT NULL::text) RETURNS SETOF public.online_takeaway_orders
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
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


--
-- Name: allocate_proportional_cents(bigint, bigint[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.allocate_proportional_cents(p_total bigint, p_weights bigint[]) RETURNS bigint[]
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO 'public'
    AS $$
declare
  v_sum numeric;
  v_cents bigint[];
  v_gap bigint;
  v_best integer;
begin
  select coalesce(sum(greatest(0, w)), 0) into v_sum from unnest(p_weights) as w;
  if coalesce(p_total, 0) <= 0 or v_sum <= 0 then
    return array(select 0::bigint from unnest(p_weights));
  end if;

  -- Nearest cent for every slot, then move single cents until the total is exact.
  select array_agg(floor((2 * p_total::numeric * greatest(0, w) + v_sum) / (2 * v_sum))::bigint order by i)
  into v_cents
  from unnest(p_weights) with ordinality as t(w, i);
  v_gap := p_total - (select sum(c) from unnest(v_cents) as c);

  -- Compared by cross-multiplication: division would break exact ties differently from the web.
  while v_gap > 0 loop
    v_best := null;
    for v_i in 1 .. cardinality(p_weights) loop
      if p_weights[v_i] > 0 and (
        v_best is null
        or p_weights[v_i] * (2 * v_cents[v_best] + 1) > p_weights[v_best] * (2 * v_cents[v_i] + 1)
      ) then
        v_best := v_i;
      end if;
    end loop;
    v_cents[v_best] := v_cents[v_best] + 1;
    v_gap := v_gap - 1;
  end loop;
  while v_gap < 0 loop
    v_best := null;
    for v_i in 1 .. cardinality(p_weights) loop
      if v_cents[v_i] > 0 and (
        v_best is null
        or p_weights[v_i] * (2 * v_cents[v_best] - 1) <= p_weights[v_best] * (2 * v_cents[v_i] - 1)
      ) then
        v_best := v_i;
      end if;
    end loop;
    v_cents[v_best] := v_cents[v_best] - 1;
    v_gap := v_gap + 1;
  end loop;
  return v_cents;
end;
$$;


--
-- Name: append_order_items(uuid, uuid, uuid, text, jsonb, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.append_order_items(p_restaurant_id uuid, p_session_id uuid, p_table_id uuid, p_display_name text, p_new_items jsonb, p_priced_buffet_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_order public.orders%rowtype;
  v_prior jsonb;
  v_merged jsonb;
  v_elem jsonb;
  v_had_done_before boolean := false;
  v_is_first_order boolean := false;
  v_total numeric := 0;
  v_status text := 'pending';
  v_kitchen_count int := 0;
  v_kitchen_voided int := 0;
  v_kitchen_done_or_voided int := 0;
  v_has_non_kitchen boolean := false;
  v_item_status text;
  v_kind text;
  v_price numeric;
  v_qty numeric;
  v_new_id uuid;
  v_session public.table_sessions%rowtype;
begin
  if p_restaurant_id is null or p_session_id is null or p_table_id is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_args');
  end if;

  if p_new_items is null or jsonb_typeof(p_new_items) <> 'array' or jsonb_array_length(p_new_items) < 1 then
    return jsonb_build_object('ok', false, 'code', 'invalid_items');
  end if;

  -- Serialize all appends for this session (merge target + first-insert race).
  perform pg_advisory_xact_lock(hashtext(p_session_id::text));

  -- Dish lines must be priced for the table's current buffet (same lock as switch_table_buffet).
  if exists (
    select 1 from jsonb_array_elements(p_new_items) e
    where public.order_item_is_buffet_priced(e)
  ) then
    select * into v_session
    from public.table_sessions
    where id = p_session_id and restaurant_id = p_restaurant_id;
    if public.table_session_current_buffet_id(v_session) is distinct from p_priced_buffet_id then
      return jsonb_build_object('ok', false, 'code', 'buffet_changed');
    end if;
  end if;

  select *
    into v_order
  from public.orders
  where restaurant_id = p_restaurant_id
    and session_id = p_session_id
    and status in ('pending', 'cooking', 'done')
  order by created_at desc nulls last
  limit 1
  for update;

  if found then
    v_prior := coalesce(v_order.items, '[]'::jsonb);
    if jsonb_typeof(v_prior) <> 'array' then
      v_prior := '[]'::jsonb;
    end if;

    v_had_done_before := (
      jsonb_array_length(v_prior) > 0
      and not exists (
        select 1
        from jsonb_array_elements(v_prior) e
        where coalesce(e->>'item_status', 'pending') is distinct from 'done'
      )
    );

    v_merged := v_prior || p_new_items;
    v_is_first_order := false;
  else
    v_prior := '[]'::jsonb;
    v_merged := p_new_items;
    v_had_done_before := false;
    v_is_first_order := true;
  end if;

  -- total_amount: sum price*qty for non-voided (qty falls back to quantity).
  for v_elem in select value from jsonb_array_elements(v_merged)
  loop
    v_item_status := coalesce(v_elem->>'item_status', 'pending');
    if v_item_status = 'voided' then
      continue;
    end if;
    begin
      v_price := coalesce((v_elem->>'price')::numeric, 0);
    exception when others then
      v_price := 0;
    end;
    begin
      if v_elem ? 'qty' and nullif(v_elem->>'qty', '') is not null then
        v_qty := (v_elem->>'qty')::numeric;
      elsif v_elem ? 'quantity' and nullif(v_elem->>'quantity', '') is not null then
        v_qty := (v_elem->>'quantity')::numeric;
      else
        v_qty := 0;
      end if;
    exception when others then
      v_qty := 0;
    end;
    v_total := v_total + (v_price * v_qty);
  end loop;

  -- status: mirror deriveOrderStatusFromItems (kitchen = menu lines only;
  -- buffet_base headcount + takeaway checkout charge are non-kitchen).
  for v_elem in select value from jsonb_array_elements(v_merged)
  loop
    v_kind := coalesce(v_elem->>'kind', '');
    if v_kind in ('buffet_base', 'takeaway') then
      v_has_non_kitchen := true;
      continue;
    end if;
    v_kitchen_count := v_kitchen_count + 1;
    v_item_status := coalesce(v_elem->>'item_status', 'pending');
    if v_item_status = 'voided' then
      v_kitchen_voided := v_kitchen_voided + 1;
      v_kitchen_done_or_voided := v_kitchen_done_or_voided + 1;
    elsif v_item_status = 'done' then
      v_kitchen_done_or_voided := v_kitchen_done_or_voided + 1;
    end if;
  end loop;

  if v_kitchen_count = 0 then
    if jsonb_array_length(v_merged) = 0 then
      v_status := 'pending';
    elsif v_has_non_kitchen then
      v_status := 'done';
    else
      v_status := 'pending';
    end if;
  elsif v_kitchen_voided = v_kitchen_count then
    v_status := 'pending';
  elsif v_kitchen_done_or_voided = v_kitchen_count then
    v_status := 'done';
  elsif exists (
    select 1
    from jsonb_array_elements(v_merged) e
    where coalesce(e->>'kind', '') not in ('buffet_base', 'takeaway')
      and coalesce(e->>'item_status', 'pending') in ('cooking', 'ready', 'done')
  ) then
    v_status := 'cooking';
  else
    v_status := 'pending';
  end if;

  if not v_is_first_order then
    update public.orders
    set
      items = v_merged,
      total_amount = v_total,
      status = v_status
    where id = v_order.id
      and restaurant_id = p_restaurant_id;

    return jsonb_build_object(
      'ok', true,
      'order_id', v_order.id,
      'had_done_before', v_had_done_before,
      'is_first_order', false
    );
  end if;

  insert into public.orders (
    restaurant_id,
    session_id,
    table_id,
    display_name,
    status,
    items,
    total_amount
  )
  values (
    p_restaurant_id,
    p_session_id,
    p_table_id,
    coalesce(nullif(trim(p_display_name), ''), p_table_id::text),
    v_status,
    v_merged,
    v_total
  )
  returning id into v_new_id;

  return jsonb_build_object(
    'ok', true,
    'order_id', v_new_id,
    'had_done_before', false,
    'is_first_order', true
  );
end;
$$;


--
-- Name: assert_restaurant_session_operator(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.assert_restaurant_session_operator(p_restaurant_id uuid, p_operator_user_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF p_operator_user_id IS NULL THEN
    RAISE EXCEPTION 'session operator required';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.restaurants r
    WHERE r.id = p_restaurant_id AND r.owner_id = p_operator_user_id
  ) THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.restaurant_staff_accounts a
    WHERE a.restaurant_id = p_restaurant_id
      AND a.user_id = p_operator_user_id
      AND a.disabled_at IS NULL
      AND a.role = ANY (ARRAY['waiter', 'frontdesk', 'cashier', 'owner', 'custom']::text[])
  ) THEN
    RETURN;
  END IF;

  RAISE EXCEPTION 'invalid session operator';
END;
$$;


--
-- Name: FUNCTION assert_restaurant_session_operator(p_restaurant_id uuid, p_operator_user_id uuid); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.assert_restaurant_session_operator(p_restaurant_id uuid, p_operator_user_id uuid) IS 'Transfer/merge operator gate: restaurant owner_id or active staff role in waiter|frontdesk|cashier|owner|custom. Fine-grained tables.transfer/merge is enforced in the app.';


--
-- Name: assign_reservation_tables(uuid, uuid, uuid[], timestamp with time zone, timestamp with time zone, integer, boolean, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.assign_reservation_tables(p_restaurant_id uuid, p_reservation_id uuid, p_table_ids uuid[], p_start_at timestamp with time zone, p_end_at timestamp with time zone, p_duration_minutes integer, p_update_duration boolean, p_actor_user_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_status text;
  v_table_ids uuid[];
  v_valid_count integer;
  v_takeaway_count integer;
  v_range tstzrange;
  v_conflicts jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(
    hashtextextended('reservation_tables:' || p_restaurant_id::text, 0)
  );

  SELECT r.status INTO v_status
  FROM public.reservations r
  WHERE r.restaurant_id = p_restaurant_id
    AND r.id = p_reservation_id
  FOR UPDATE;

  IF v_status IS NULL THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;

  IF v_status <> 'confirmed' THEN
    RETURN jsonb_build_object('status', 'not_confirmed');
  END IF;

  IF p_start_at IS NULL OR p_end_at IS NULL OR p_end_at <= p_start_at THEN
    RETURN jsonb_build_object('status', 'invalid_range');
  END IF;

  IF p_update_duration AND p_duration_minutes IS NOT NULL AND (p_duration_minutes < 15 OR p_duration_minutes > 720) THEN
    RETURN jsonb_build_object('status', 'invalid_duration');
  END IF;

  SELECT COALESCE(array_agg(DISTINCT t_id), ARRAY[]::uuid[])
    INTO v_table_ids
  FROM unnest(COALESCE(p_table_ids, ARRAY[]::uuid[])) AS t_id
  WHERE t_id IS NOT NULL;

  IF array_length(v_table_ids, 1) IS NOT NULL THEN
    SELECT count(*) INTO v_valid_count
    FROM public.restaurant_tables rt
    WHERE rt.restaurant_id = p_restaurant_id
      AND rt.id = ANY(v_table_ids)
      AND rt.deleted_at IS NULL;

    IF v_valid_count <> array_length(v_table_ids, 1) THEN
      RETURN jsonb_build_object('status', 'invalid_table');
    END IF;

    SELECT count(*) INTO v_takeaway_count
    FROM public.restaurant_table_group_members gm
    JOIN public.restaurant_table_groups g
      ON g.id = gm.group_id
     AND g.restaurant_id = p_restaurant_id
    WHERE gm.restaurant_id = p_restaurant_id
      AND gm.table_id = ANY(v_table_ids)
      AND g.is_takeaway = true;

    IF v_takeaway_count > 0 THEN
      RETURN jsonb_build_object('status', 'takeaway_table');
    END IF;

    v_range := tstzrange(p_start_at, p_end_at, '[)');

    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'table_id', rt.table_id,
          'reservation_id', rt.reservation_id,
          'reservation_date', r.reservation_date,
          'slot_time', r.slot_time,
          'party_size', r.party_size
        )
        ORDER BY r.reservation_date, r.slot_time
      ),
      '[]'::jsonb
    )
    INTO v_conflicts
    FROM public.reservation_tables rt
    JOIN public.reservations r
      ON r.id = rt.reservation_id
     AND r.restaurant_id = p_restaurant_id
    WHERE rt.restaurant_id = p_restaurant_id
      AND rt.table_id = ANY(v_table_ids)
      AND rt.reservation_id <> p_reservation_id
      AND r.status = 'confirmed'
      AND rt.occupied_range && v_range;

    IF jsonb_array_length(v_conflicts) > 0 THEN
      RETURN jsonb_build_object('status', 'conflict', 'conflicts', v_conflicts);
    END IF;
  END IF;

  DELETE FROM public.reservation_tables
  WHERE restaurant_id = p_restaurant_id
    AND reservation_id = p_reservation_id;

  IF array_length(v_table_ids, 1) IS NOT NULL THEN
    INSERT INTO public.reservation_tables (
      restaurant_id,
      reservation_id,
      table_id,
      occupied_range,
      assigned_by_user_id,
      assigned_at
    )
    SELECT
      p_restaurant_id,
      p_reservation_id,
      t_id,
      tstzrange(p_start_at, p_end_at, '[)'),
      p_actor_user_id,
      now()
    FROM unnest(v_table_ids) AS t_id;
  END IF;

  UPDATE public.reservations
  SET duration_minutes = CASE WHEN p_update_duration THEN p_duration_minutes ELSE duration_minutes END,
      updated_at = now()
  WHERE restaurant_id = p_restaurant_id
    AND id = p_reservation_id;

  RETURN jsonb_build_object('status', 'assigned', 'table_ids', to_jsonb(v_table_ids));
END;
$$;


--
-- Name: FUNCTION assign_reservation_tables(p_restaurant_id uuid, p_reservation_id uuid, p_table_ids uuid[], p_start_at timestamp with time zone, p_end_at timestamp with time zone, p_duration_minutes integer, p_update_duration boolean, p_actor_user_id uuid); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.assign_reservation_tables(p_restaurant_id uuid, p_reservation_id uuid, p_table_ids uuid[], p_start_at timestamp with time zone, p_end_at timestamp with time zone, p_duration_minutes integer, p_update_duration boolean, p_actor_user_id uuid) IS 'Sole atomic table-assignment writer for confirmed reservations: per-store advisory lock, same-store & non-takeaway checks, tstzrange overlap check.';


--
-- Name: auth_owned_restaurant_ids(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.auth_owned_restaurant_ids() RETURNS SETOF uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select id from public.restaurants where owner_id = auth.uid();
$$;


--
-- Name: auth_staff_restaurant_ids(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.auth_staff_restaurant_ids() RETURNS SETOF uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select restaurant_id
  from public.restaurant_staff_accounts
  where user_id = auth.uid()
    and disabled_at is null;
$$;


--
-- Name: bill_splits_bump_revision(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.bill_splits_bump_revision() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.revision := coalesce(old.revision, 0) + 1;
  return new;
end;
$$;


--
-- Name: bill_splits_individual_sync(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.bill_splits_individual_sync() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_in_action boolean := coalesce(current_setting('mesa.individual_action', true), '') = '1';
  v_plan_edit boolean;
  v_plan_changed boolean;
begin
  if pg_trigger_depth() > 1 or new.session_id is null then
    return null;
  end if;

  -- Sole silent update doorbell for plan/payment changes (call/unlock set
  -- mesa.individual_action and insert their own call/unlock rows).
  v_plan_changed := tg_op = 'UPDATE'
    and (
      new.result is distinct from old.result
      or new.persons is distinct from old.persons
      or new.status is distinct from old.status
    );
  if not v_in_action and v_plan_changed then
    insert into public.table_checkout_signals (restaurant_id, session_id, kind, reason)
    values (new.restaurant_id, new.session_id, 'silent', 'update');
  end if;

  if new.status in ('paid', 'cancelled') then
    return null;
  end if;

  -- Staff plan write or staff-initiated checkout request (status flipped into requested).
  v_plan_edit := tg_op = 'INSERT'
    or new.persons is distinct from old.persons
    or new.split_mode is distinct from old.split_mode
    or (new.status = 'requested' and old.status is distinct from 'requested');

  if not v_in_action then
    if coalesce(new.split_mode, '') <> 'by_item' then
      -- Whole-table / even: session resume-ordering owns restore — never stamp ticket calls.
      delete from public.bill_split_ticket_calls c
      where c.bill_split_id = new.id;
    else
      delete from public.bill_split_ticket_calls c
      where c.bill_split_id = new.id
        and not exists (
          select 1
          from jsonb_array_elements(coalesce(new.result, '[]'::jsonb)) as r(row)
          where public.individual_ticket_key(r.row) = c.ticket_key
        );

      if v_plan_edit then
        -- A staff plan write is a staff-initiated checkout for every unpaid by_item ticket.
        insert into public.bill_split_ticket_calls (
          restaurant_id, session_id, bill_split_id, ticket_key, name, client_id, state
        )
        select new.restaurant_id, new.session_id, new.id,
               public.individual_ticket_key(r.row), coalesce(r.row ->> 'name', ''), null, 'called'
        from jsonb_array_elements(coalesce(new.result, '[]'::jsonb)) as r(row)
        where not coalesce((r.row ->> 'paid')::boolean, false)
          and public.individual_ticket_key(r.row) <> ''
        on conflict (bill_split_id, ticket_key)
        do update set state = 'called', updated_at = now()
        where bill_split_ticket_calls.state = 'unlocked';
      end if;
    end if;
  end if;

  perform public.individual_refresh_split_status(new.id);
  return null;
exception
  when others then
    -- Never block payments or plan writes because of bookkeeping.
    raise warning 'bill_splits_individual_sync failed: %', sqlerrm;
    return null;
end;
$$;


--
-- Name: buffet_calendar_kind(uuid, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.buffet_calendar_kind(p_restaurant_id uuid, p_at timestamp with time zone) RETURNS text
    LANGUAGE plpgsql STABLE
    SET search_path TO 'public'
    AS $$
DECLARE
  v_tz text := public.restaurant_timezone(p_restaurant_id);
  v_date date := (p_at AT TIME ZONE v_tz)::date;
  v_t time := (p_at AT TIME ZONE v_tz)::time;
  v_dow int := extract(dow FROM (p_at AT TIME ZONE v_tz))::int;
  v_override text;
  v_friday_from time;
BEGIN
  SELECT r.buffet_friday_weekend_from INTO v_friday_from
  FROM public.restaurants r
  WHERE r.id = p_restaurant_id;

  SELECT bco.kind INTO v_override
  FROM public.buffet_calendar_overrides bco
  WHERE bco.restaurant_id = p_restaurant_id
    AND bco.on_date = v_date;

  IF v_override = 'holiday' THEN
    RETURN 'holiday';
  ELSIF v_override = 'special' THEN
    RETURN 'special';
  ELSIF v_dow IN (0, 6) THEN
    RETURN 'weekend';
  ELSIF v_dow = 5 AND v_friday_from IS NOT NULL AND v_t >= v_friday_from THEN
    RETURN 'weekend';
  END IF;
  RETURN 'weekday';
END;
$$;


--
-- Name: buffet_current_slot_id(uuid, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.buffet_current_slot_id(p_restaurant_id uuid, p_at timestamp with time zone DEFAULT now()) RETURNS uuid
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  WITH tz AS (
    SELECT public.restaurant_timezone(p_restaurant_id) AS z
  ),
  local AS (
    SELECT
      (p_at AT TIME ZONE tz.z)::time AS t,
      extract(dow FROM (p_at AT TIME ZONE tz.z))::int AS dow
    FROM tz
  )
  SELECT ts.id
  FROM public.buffet_time_slots ts, local
  WHERE ts.restaurant_id = p_restaurant_id
    AND local.dow = ANY (ts.weekdays)
  ORDER BY public.buffet_slot_distance_seconds(ts.start_time, ts.end_time, local.t) ASC,
    ts.sort_order ASC,
    ts.name ASC
  LIMIT 1;
$$;


--
-- Name: buffet_openable_ids(uuid, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.buffet_openable_ids(p_restaurant_id uuid, p_at timestamp with time zone DEFAULT now()) RETURNS SETOF uuid
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  WITH tz AS (
    SELECT public.restaurant_timezone(p_restaurant_id) AS z
  ),
  local AS (
    SELECT
      (p_at AT TIME ZONE tz.z)::date AS d,
      (p_at AT TIME ZONE tz.z)::time AS t,
      extract(dow FROM (p_at AT TIME ZONE tz.z))::int AS dow,
      public.buffet_calendar_kind(p_restaurant_id, p_at) AS cal
    FROM tz
  ),
  current_slot AS (
    SELECT ts.id
    FROM public.buffet_time_slots ts, local
    WHERE ts.restaurant_id = p_restaurant_id
      AND local.dow = ANY (ts.weekdays)
    ORDER BY public.buffet_slot_distance_seconds(ts.start_time, ts.end_time, local.t) ASC,
      ts.sort_order ASC,
      ts.name ASC
    LIMIT 1
  )
  SELECT b.id
  FROM public.buffets b, local, current_slot
  WHERE b.restaurant_id = p_restaurant_id
    AND b.is_active
    AND EXISTS (
      SELECT 1
      FROM public.buffet_price_rules r
      WHERE r.restaurant_id = p_restaurant_id
        AND r.buffet_id = b.id
        AND r.time_slot_id = current_slot.id
        AND r.calendar_kind = local.cal
        AND r.is_active
        AND local.d >= r.valid_from
        AND (r.valid_to IS NULL OR local.d <= r.valid_to)
    );
$$;


--
-- Name: buffet_slot_distance_seconds(time without time zone, time without time zone, time without time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.buffet_slot_distance_seconds(p_start time without time zone, p_end time without time zone, p_at time without time zone) RETURNS double precision
    LANGUAGE sql IMMUTABLE
    AS $$
  SELECT CASE
    WHEN p_start <= p_end AND p_at >= p_start AND p_at < p_end
      THEN 0::double precision
    WHEN p_start > p_end AND (p_at >= p_start OR p_at < p_end)
      THEN 0::double precision
    WHEN p_start <= p_end AND p_at < p_start
      THEN extract(epoch FROM (p_start - p_at))
    WHEN p_start <= p_end AND p_at >= p_end
      THEN extract(epoch FROM (p_at - p_end))
    ELSE 86400::double precision
  END;
$$;


--
-- Name: abnormal_operations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.abnormal_operations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    type text NOT NULL,
    risk_level text NOT NULL,
    status text DEFAULT 'PENDING'::text NOT NULL,
    order_id uuid,
    session_id uuid,
    table_id uuid,
    table_name text,
    operator_id uuid NOT NULL,
    operator_name text NOT NULL,
    operator_role text NOT NULL,
    amount_impact numeric DEFAULT 0 NOT NULL,
    reason text NOT NULL,
    reason_detail text,
    before_data jsonb DEFAULT '{}'::jsonb NOT NULL,
    after_data jsonb DEFAULT '{}'::jsonb NOT NULL,
    owner_note text,
    confirmed_by uuid,
    confirmed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    source_action_id uuid,
    CONSTRAINT abnormal_operations_amount_impact_nonneg CHECK ((amount_impact >= (0)::numeric)),
    CONSTRAINT abnormal_operations_risk_level_check CHECK ((risk_level = ANY (ARRAY['LOW'::text, 'MEDIUM'::text, 'HIGH'::text]))),
    CONSTRAINT abnormal_operations_status_check CHECK ((status = ANY (ARRAY['PENDING'::text, 'CONFIRMED'::text, 'IGNORED'::text]))),
    CONSTRAINT abnormal_operations_type_check CHECK ((type = ANY (ARRAY['DISCOUNT_APPLIED'::text, 'ITEM_DELETED'::text, 'UNPAID_TABLE_CLOSED'::text, 'GUEST_COUNT_REDUCED'::text])))
);


--
-- Name: chain_synced_abnormal_operations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.chain_synced_abnormal_operations (
    restaurant_id uuid NOT NULL,
    source_abnormal_id uuid NOT NULL,
    source_session_id uuid,
    business_date date NOT NULL,
    type text NOT NULL,
    risk_level text NOT NULL,
    status text DEFAULT 'PENDING'::text NOT NULL,
    table_name text,
    operator_name text NOT NULL,
    operator_role text NOT NULL,
    amount_impact numeric(12,2) DEFAULT 0 NOT NULL,
    reason text NOT NULL,
    reason_detail text,
    before_data jsonb DEFAULT '{}'::jsonb NOT NULL,
    after_data jsonb DEFAULT '{}'::jsonb NOT NULL,
    owner_note text,
    confirmed_at timestamp with time zone,
    occurred_at timestamp with time zone NOT NULL,
    synced_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chain_synced_abnormal_operations_risk_level_check CHECK ((risk_level = ANY (ARRAY['LOW'::text, 'MEDIUM'::text, 'HIGH'::text]))),
    CONSTRAINT chain_synced_abnormal_operations_status_check CHECK ((status = ANY (ARRAY['PENDING'::text, 'CONFIRMED'::text, 'IGNORED'::text]))),
    CONSTRAINT chain_synced_abnormal_operations_type_check CHECK ((type = ANY (ARRAY['DISCOUNT_APPLIED'::text, 'ITEM_DELETED'::text, 'UNPAID_TABLE_CLOSED'::text, 'GUEST_COUNT_REDUCED'::text])))
);


--
-- Name: restaurants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.restaurants (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    name text NOT NULL,
    slug text NOT NULL,
    owner_id uuid,
    logo_url text,
    address text,
    phone text,
    plan text DEFAULT 'basic'::text NOT NULL,
    kitchen_password text DEFAULT '1234'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    waiter_password text DEFAULT '5678'::text NOT NULL,
    geo_latitude double precision,
    geo_longitude double precision,
    print_locale text DEFAULT 'pt'::text NOT NULL,
    print_agent_config jsonb DEFAULT '{}'::jsonb NOT NULL,
    kitchen_password_version integer DEFAULT 1 NOT NULL,
    waiter_password_version integer DEFAULT 1 NOT NULL,
    order_radius_meters integer DEFAULT 500 NOT NULL,
    buffet_friday_weekend_from time without time zone,
    feature_flags jsonb DEFAULT '{}'::jsonb NOT NULL,
    suspended_at timestamp with time zone,
    suspension_reason text,
    country_code character(2) DEFAULT 'PT'::bpchar NOT NULL,
    order_cooldown_seconds integer DEFAULT 5 NOT NULL,
    buffet_service_mode text DEFAULT 'classic'::text NOT NULL,
    guest_ordering_notice jsonb DEFAULT jsonb_build_object('enabled', false, 'title', jsonb_build_object('pt', '', 'en', '', 'zh', ''), 'body', jsonb_build_object('pt', '', 'en', '', 'zh', ''), 'updated_at', NULL::unknown) NOT NULL,
    permissions_version integer DEFAULT 0 NOT NULL,
    deployment_mode text DEFAULT 'cloud'::text NOT NULL,
    license_valid_until timestamp with time zone,
    owner_email text,
    license_checked_at timestamp with time zone,
    license_lease_until timestamp with time zone,
    license_lease_token text,
    license_offline_grace_days integer DEFAULT 7 NOT NULL,
    menu_catalog_version integer DEFAULT 0 NOT NULL,
    operation_log_retention_days integer DEFAULT 7 NOT NULL,
    pro_valid_until timestamp with time zone,
    sushi_round_ordering_enabled boolean DEFAULT true NOT NULL,
    sushi_per_person_per_round_cap integer DEFAULT 8 NOT NULL,
    sushi_round_confirm_timeout_seconds integer DEFAULT 25 NOT NULL,
    sushi_round_cooldown_seconds integer DEFAULT 120 NOT NULL,
    sushi_round_rules_notice jsonb,
    fiscal_profile text,
    max_fiscal_terminals integer DEFAULT 1 NOT NULL,
    sushi_menu_vegetarian_filter_enabled boolean DEFAULT false NOT NULL,
    sushi_menu_allergen_filter_enabled boolean DEFAULT false NOT NULL,
    cover_url text,
    business_hours jsonb DEFAULT '{}'::jsonb NOT NULL,
    storefront_intro jsonb DEFAULT jsonb_build_object('pt', '', 'en', '', 'zh', '') NOT NULL,
    takeaway_vat_rate numeric DEFAULT 13 NOT NULL,
    buffet_config_version integer DEFAULT 0 NOT NULL,
    guest_order_stop jsonb DEFAULT '{"times": [], "after_close_minutes": 60}'::jsonb NOT NULL,
    timezone text DEFAULT 'Europe/Lisbon'::text NOT NULL,
    guest_welcome_config jsonb DEFAULT '{}'::jsonb NOT NULL,
    reservation_settings jsonb DEFAULT jsonb_build_object('slot_interval_minutes', 30, 'last_slot_before_close_minutes', 60, 'booking_window_days', 90, 'large_party_hint_size', 9) NOT NULL,
    reservation_online_paused boolean DEFAULT false NOT NULL,
    online_takeaway_settings jsonb DEFAULT jsonb_build_object('pickup_enabled', true, 'delivery_enabled', true, 'prep_minutes', 20, 'cutoff_before_close_minutes', 30, 'min_delivery_order_eur', 10, 'max_delivery_distance_km', 8, 'packaging_fee_eur', 0, 'delivery_provider_preference', 'cheapest') NOT NULL,
    online_takeaway_paused boolean DEFAULT false NOT NULL,
    CONSTRAINT restaurants_buffet_service_mode_check CHECK ((buffet_service_mode = ANY (ARRAY['classic'::text, 'sushi'::text]))),
    CONSTRAINT restaurants_cloud_owner_required CHECK (((deployment_mode <> 'cloud'::text) OR (owner_id IS NOT NULL))),
    CONSTRAINT restaurants_country_code_check CHECK ((country_code ~ '^[A-Z]{2}$'::text)),
    CONSTRAINT restaurants_deployment_mode_check CHECK ((deployment_mode = ANY (ARRAY['cloud'::text, 'on_prem'::text]))),
    CONSTRAINT restaurants_fiscal_profile_check CHECK (((fiscal_profile IS NULL) OR (fiscal_profile = ANY (ARRAY['restaurant'::text, 'retail'::text])))),
    CONSTRAINT restaurants_license_offline_grace_days_range CHECK (((license_offline_grace_days >= 1) AND (license_offline_grace_days <= 365))),
    CONSTRAINT restaurants_max_fiscal_terminals_check CHECK ((max_fiscal_terminals >= 1)),
    CONSTRAINT restaurants_operation_log_retention_days_check CHECK (((operation_log_retention_days >= 7) AND (operation_log_retention_days <= 90))),
    CONSTRAINT restaurants_order_cooldown_seconds_check CHECK (((order_cooldown_seconds >= 5) AND (order_cooldown_seconds <= 1800))),
    CONSTRAINT restaurants_order_radius_meters_check CHECK (((order_radius_meters >= 10) AND (order_radius_meters <= 10000))),
    CONSTRAINT restaurants_plan_check CHECK ((plan = ANY (ARRAY['basic'::text, 'pro'::text]))),
    CONSTRAINT restaurants_print_locale_check CHECK ((print_locale = ANY (ARRAY['zh'::text, 'en'::text, 'pt'::text]))),
    CONSTRAINT restaurants_sushi_per_person_per_round_cap_range CHECK (((sushi_per_person_per_round_cap >= 1) AND (sushi_per_person_per_round_cap <= 20))),
    CONSTRAINT restaurants_sushi_round_confirm_timeout_range CHECK (((sushi_round_confirm_timeout_seconds >= 15) AND (sushi_round_confirm_timeout_seconds <= 45))),
    CONSTRAINT restaurants_sushi_round_cooldown_range CHECK (((sushi_round_cooldown_seconds >= 30) AND (sushi_round_cooldown_seconds <= 600))),
    CONSTRAINT restaurants_takeaway_vat_rate_range CHECK (((takeaway_vat_rate >= (0)::numeric) AND (takeaway_vat_rate <= (100)::numeric))),
    CONSTRAINT restaurants_timezone_check CHECK ((timezone = ANY (ARRAY['Europe/Lisbon'::text, 'Atlantic/Madeira'::text, 'Atlantic/Azores'::text])))
);


--
-- Name: COLUMN restaurants.kitchen_password; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.kitchen_password IS 'bcrypt hash of 4-digit kitchen PIN';


--
-- Name: COLUMN restaurants.waiter_password; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.waiter_password IS 'bcrypt hash of 4-digit waiter PIN';


--
-- Name: COLUMN restaurants.print_agent_config; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.print_agent_config IS 'Print agent schedule/poll JSON: { schedule, poll }. Printers stay on the local agent config.';


--
-- Name: COLUMN restaurants.kitchen_password_version; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.kitchen_password_version IS 'Bumped when kitchen PIN changes; must match staff session JWT pwd_ver for role kitchen';


--
-- Name: COLUMN restaurants.waiter_password_version; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.waiter_password_version IS 'Bumped when waiter PIN changes; must match staff session JWT pwd_ver for role waiter';


--
-- Name: COLUMN restaurants.buffet_friday_weekend_from; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.buffet_friday_weekend_from IS 'Lisbon local time: on Fridays at or after this time, buffet pricing uses calendar_kind=weekend. NULL = disabled.';


--
-- Name: COLUMN restaurants.feature_flags; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.feature_flags IS 'Owner-controlled feature switches, e.g. {"kitchen_board": true}. Missing keys use app defaults.';


--
-- Name: COLUMN restaurants.buffet_service_mode; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.buffet_service_mode IS 'classic = unlimited menu items after open; sushi = optional per-person qty limits with overage pricing';


--
-- Name: COLUMN restaurants.guest_ordering_notice; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.guest_ordering_notice IS 'Customer menu notice: { enabled, title{pt,en,zh}, body{pt,en,zh}, updated_at }. Plain text only.';


--
-- Name: COLUMN restaurants.deployment_mode; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.deployment_mode IS 'cloud = SaaS tenant row; on_prem = platform control-plane registry (business authority is local after claim)';


--
-- Name: COLUMN restaurants.license_valid_until; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.license_valid_until IS 'Platform license end; null = no expiry. Materialize into suspended_at when past.';


--
-- Name: COLUMN restaurants.license_checked_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.license_checked_at IS 'Last successful platform check-in server_time (local lease clock). cloud unused.';


--
-- Name: COLUMN restaurants.license_lease_until; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.license_lease_until IS 'Offline grace end from last signed lease. cloud unused.';


--
-- Name: COLUMN restaurants.license_lease_token; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.license_lease_token IS 'HMAC-signed lease JWT from platform check-in. cloud unused.';


--
-- Name: COLUMN restaurants.license_offline_grace_days; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.license_offline_grace_days IS 'On-prem: days without platform check-in before lease expires (minted into lease_until). Cloud unused.';


--
-- Name: COLUMN restaurants.menu_catalog_version; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.menu_catalog_version IS 'Monotonic counter bumped when customer-facing menu catalog changes (items/categories/availability). Clients compare before re-fetching the full catalog.';


--
-- Name: COLUMN restaurants.pro_valid_until; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.pro_valid_until IS 'Pro membership expiry (UTC). Null with plan=pro means no pro expiry. Effective pro also requires license_valid_until when set.';


--
-- Name: COLUMN restaurants.sushi_round_ordering_enabled; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.sushi_round_ordering_enabled IS 'When buffet_service_mode=sushi: enable table order rounds. Classic ignores.';


--
-- Name: COLUMN restaurants.fiscal_profile; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.fiscal_profile IS 'Ops-only: restaurant|retail; required before fiscal signing activate';


--
-- Name: COLUMN restaurants.max_fiscal_terminals; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.max_fiscal_terminals IS 'Ops-only: max LAN fiscal terminal slots';


--
-- Name: COLUMN restaurants.sushi_menu_vegetarian_filter_enabled; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.sushi_menu_vegetarian_filter_enabled IS 'When true and buffet_service_mode=sushi, guest sushi menu shows vegetarian lamp filter. Default false.';


--
-- Name: COLUMN restaurants.sushi_menu_allergen_filter_enabled; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.sushi_menu_allergen_filter_enabled IS 'When true and buffet_service_mode=sushi, guest sushi menu shows allergen-avoid filter. Default false.';


--
-- Name: COLUMN restaurants.cover_url; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.cover_url IS 'Guest menu storefront cover image public URL (optional).';


--
-- Name: COLUMN restaurants.business_hours; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.business_hours IS 'Guest-facing weekly hours: { week?: { "1"|"2"|…|"7": [{open,close},…] } } in restaurants.timezone wall clock. Not print-agent schedule.';


--
-- Name: COLUMN restaurants.storefront_intro; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.storefront_intro IS 'Guest storefront intro: { pt, en, zh }. Plain text; empty langs omit.';


--
-- Name: COLUMN restaurants.takeaway_vat_rate; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.takeaway_vat_rate IS 'IVA percent points for checkout take-away charge lines (orders.items kind=takeaway). Default 13.';


--
-- Name: COLUMN restaurants.buffet_config_version; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.buffet_config_version IS 'Monotonic counter bumped when staff buffet config changes (buffets, slots, price rules, calendar, friday policy). Staff clients compare before re-fetching openable buffet ids.';


--
-- Name: COLUMN restaurants.guest_order_stop; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.guest_order_stop IS 'Guest dine-in open-table append stop: {times:["HH:mm",...], after_close_minutes:int default 60}. Active during each business-hours window through close+grace; past stop (or close if no times in window) blocks guest append.';


--
-- Name: COLUMN restaurants.timezone; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.timezone IS 'Sole restaurant IANA zone for every local wall-clock / business-day rule (buffet slots & calendar, menu slots, guest order stop, auto-close, analytics days, staff time display). Platform license dates stay Europe/Lisbon.';


--
-- Name: COLUMN restaurants.guest_welcome_config; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.guest_welcome_config IS 'Guest QR-scan welcome screen config (enabled, mode: template|poster, theme, frequency, default_lang, poster_urls, localized hero/child/legend/cta copy, buffet visibility/order). Prices always read live from buffets + buffet_price_rules.';


--
-- Name: COLUMN restaurants.reservation_settings; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.reservation_settings IS 'Online reservation slot rules {slot_interval_minutes, last_slot_before_close_minutes, booking_window_days, large_party_hint_size}; hours = business_hours, zone = timezone.';


--
-- Name: COLUMN restaurants.reservation_online_paused; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.reservation_online_paused IS 'Staff pause of the guest reservation link (在线订座已暂停). Phone bookings unaffected.';


--
-- Name: COLUMN restaurants.online_takeaway_settings; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.online_takeaway_settings IS 'Online takeaway & delivery settings {pickup_enabled, delivery_enabled, prep_minutes, cutoff_before_close_minutes, min_delivery_order_eur, max_delivery_distance_km, packaging_fee_eur, delivery_provider_preference}; hours = business_hours, zone = timezone.';


--
-- Name: COLUMN restaurants.online_takeaway_paused; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurants.online_takeaway_paused IS 'Staff pause of the guest online takeaway link (线上外卖已暂停).';


--
-- Name: chain_abnormal_rows; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.chain_abnormal_rows WITH (security_invoker='true') AS
 SELECT a.restaurant_id,
    a.source_abnormal_id AS abnormal_id,
    a.source_session_id AS session_id,
    a.business_date,
    a.type,
    a.risk_level,
    a.status,
    a.table_name,
    a.operator_name,
    a.operator_role,
    a.amount_impact,
    a.reason,
    a.reason_detail,
    a.before_data,
    a.after_data,
    a.owner_note,
    a.confirmed_at,
    a.occurred_at,
    a.synced_at
   FROM (public.chain_synced_abnormal_operations a
     JOIN public.restaurants r ON (((r.id = a.restaurant_id) AND (r.deployment_mode = 'on_prem'::text))))
UNION ALL
 SELECT a.restaurant_id,
    a.id AS abnormal_id,
    a.session_id,
    ((a.created_at AT TIME ZONE r.timezone))::date AS business_date,
    a.type,
    a.risk_level,
    a.status,
    a.table_name,
    a.operator_name,
    a.operator_role,
    a.amount_impact,
    a.reason,
    a.reason_detail,
    a.before_data,
    a.after_data,
    a.owner_note,
    a.confirmed_at,
    a.created_at AS occurred_at,
    NULL::timestamp with time zone AS synced_at
   FROM (public.abnormal_operations a
     JOIN public.restaurants r ON (((r.id = a.restaurant_id) AND (r.deployment_mode = 'cloud'::text))));


--
-- Name: chain_abnormals(jsonb, text, boolean, timestamp with time zone, uuid, uuid, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.chain_abnormals(p_windows jsonb, p_risk text DEFAULT NULL::text, p_pending_only boolean DEFAULT false, p_cursor_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_cursor_store uuid DEFAULT NULL::uuid, p_cursor_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT NULL::integer) RETURNS SETOF public.chain_abnormal_rows
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  SELECT a.*
  FROM jsonb_to_recordset(p_windows) AS w("restaurantId" uuid, "from" date, "to" date)
  JOIN public.chain_abnormal_rows a
    ON a.restaurant_id = w."restaurantId" AND a.business_date BETWEEN w."from" AND w."to"
  WHERE (p_risk IS NULL OR a.risk_level = p_risk)
    AND (NOT p_pending_only OR a.status = 'PENDING')
    AND (
      p_cursor_at IS NULL
      OR (a.occurred_at, a.restaurant_id, a.abnormal_id) < (p_cursor_at, p_cursor_store, p_cursor_id)
    )
  ORDER BY a.occurred_at DESC, a.restaurant_id DESC, a.abnormal_id DESC
  LIMIT p_limit;
$$;


--
-- Name: chain_synced_table_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.chain_synced_table_sessions (
    restaurant_id uuid NOT NULL,
    source_session_id uuid NOT NULL,
    business_date date NOT NULL,
    display_name text NOT NULL,
    ordering_channel text NOT NULL,
    opened_at timestamp with time zone NOT NULL,
    closed_at timestamp with time zone NOT NULL,
    adult_count integer DEFAULT 0 NOT NULL,
    child_count integer DEFAULT 0 NOT NULL,
    payable_amount numeric(12,2) DEFAULT 0 NOT NULL,
    discount_amount numeric(12,2) DEFAULT 0 NOT NULL,
    payment_method text,
    payment_breakdown jsonb DEFAULT '[]'::jsonb NOT NULL,
    operator_name text,
    items jsonb DEFAULT '[]'::jsonb NOT NULL,
    synced_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chain_synced_table_sessions_adult_count_check CHECK ((adult_count >= 0)),
    CONSTRAINT chain_synced_table_sessions_child_count_check CHECK ((child_count >= 0)),
    CONSTRAINT chain_synced_table_sessions_ordering_channel_check CHECK ((ordering_channel = ANY (ARRAY['dine_in'::text, 'takeaway'::text]))),
    CONSTRAINT chain_synced_table_sessions_payment_method_check CHECK ((payment_method = ANY (ARRAY['MULTIBANCO'::text, 'CASH'::text, 'MIXED'::text])))
);


--
-- Name: chain_bills(jsonb, text, boolean, text, timestamp with time zone, uuid, uuid, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.chain_bills(p_windows jsonb, p_channel text DEFAULT NULL::text, p_hide_empty boolean DEFAULT false, p_query text DEFAULT NULL::text, p_cursor_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_cursor_store uuid DEFAULT NULL::uuid, p_cursor_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT NULL::integer) RETURNS SETOF public.chain_synced_table_sessions
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  SELECT s.*
  FROM jsonb_to_recordset(p_windows) AS w("restaurantId" uuid, "from" date, "to" date)
  JOIN public.chain_synced_table_sessions s
    ON s.restaurant_id = w."restaurantId" AND s.business_date BETWEEN w."from" AND w."to"
  WHERE (p_channel IS NULL OR s.ordering_channel = p_channel)
    AND NOT (p_hide_empty AND s.payable_amount = 0 AND s.items = '[]'::jsonb)
    AND (
      p_query IS NULL
      OR position(lower(p_query) IN lower(s.display_name)) > 0
      OR EXISTS (
        SELECT 1
        FROM jsonb_to_recordset(s.items) AS i("nameZh" text, "namePt" text)
        WHERE position(lower(p_query) IN lower(coalesce(i."nameZh", ''))) > 0
          OR position(lower(p_query) IN lower(coalesce(i."namePt", ''))) > 0
      )
    )
    AND (
      p_cursor_at IS NULL
      OR (s.closed_at, s.restaurant_id, s.source_session_id)
        < (p_cursor_at, p_cursor_store, p_cursor_id)
    )
  ORDER BY s.closed_at DESC, s.restaurant_id DESC, s.source_session_id DESC
  LIMIT p_limit;
$$;


--
-- Name: chain_business_day_changes(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.chain_business_day_changes(p_restaurant_id uuid, p_timezone text) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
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


--
-- Name: chain_dish_ranking(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.chain_dish_ranking(p_windows jsonb) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  WITH dish AS (
    SELECT
      coalesce(c.item_code, '') AS code,
      coalesce(c.name_zh, '') AS zh,
      c.name_pt AS pt,
      round(sum(c.consumed_quantity), 2) AS qty,
      round(sum(c.amount), 2) AS amount
    FROM jsonb_to_recordset(p_windows) AS w("restaurantId" uuid, "from" date, "to" date)
    JOIN public.analytics_daily_menu_item_consumption c
      ON c.restaurant_id = w."restaurantId" AND c.business_date BETWEEN w."from" AND w."to"
    WHERE c.menu_item_id <> '__mesa_empty_day__'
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


--
-- Name: chain_ledger_totals(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.chain_ledger_totals(p_windows jsonb) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'storeId', w."restaurantId",
        'bills', b.total,
        'abnormal', a.total,
        'high', a.high,
        'pending', a.pending,
        'amountImpact', a.amount_impact
      )
    ),
    '[]'::jsonb
  )
  FROM jsonb_to_recordset(p_windows) AS w("restaurantId" uuid, "from" date, "to" date)
  CROSS JOIN LATERAL (
    SELECT count(*) AS total
    FROM public.chain_synced_table_sessions s
    WHERE s.restaurant_id = w."restaurantId" AND s.business_date BETWEEN w."from" AND w."to"
  ) b
  CROSS JOIN LATERAL (
    SELECT count(*) AS total,
      count(*) FILTER (WHERE r.risk_level = 'HIGH') AS high,
      count(*) FILTER (WHERE r.status = 'PENDING') AS pending,
      coalesce(sum(r.amount_impact), 0) AS amount_impact
    FROM public.chain_abnormal_rows r
    WHERE r.restaurant_id = w."restaurantId" AND r.business_date BETWEEN w."from" AND w."to"
  ) a;
$$;


--
-- Name: checkout_discount_factor(numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.checkout_discount_factor(p_discount_rate numeric) RETURNS numeric
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public'
    AS $$
  select 1 - greatest(0, least(100, coalesce(p_discount_rate, 0))) / 100;
$$;


--
-- Name: checkout_invoice_ticket_adds_up(jsonb, numeric, numeric, numeric, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.checkout_invoice_ticket_adds_up(p_lines jsonb, p_gross_before_discount numeric, p_discount_total numeric, p_gross_total numeric, p_payment_lines jsonb) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public'
    AS $$
  select coalesce(
    (
      select bool_and(before - discount = paid and least(before, discount, paid) >= 0)
        and count(*) = count(before - discount - paid)
        and sum(before) = p_gross_before_discount
        and sum(discount) = p_discount_total
        and sum(paid) = p_gross_total
      from (
        select
          (line ->> 'line_before_discount')::numeric as before,
          (line ->> 'discount_amount')::numeric as discount,
          (line ->> 'line_gross')::numeric as paid
        from jsonb_array_elements(p_lines) as line
      ) as lines
    )
    and (
      select sum((payment ->> 'amount')::numeric) = p_gross_total
      from jsonb_array_elements(p_payment_lines) as payment
    ),
    false
  );
$$;


--
-- Name: checkout_invoice_tickets_guard_update(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.checkout_invoice_tickets_guard_update() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  if to_jsonb(new) - 'lines' is distinct from to_jsonb(old) - 'lines'
    or exists (
      select 1
      from jsonb_array_elements(old.lines) with ordinality as o (line, i)
      full join jsonb_array_elements(new.lines) with ordinality as n (line, i) using (i)
      where o.line - array['item_code', 'vat_rate'] is distinct from n.line - array['item_code', 'vat_rate']
        or coalesce(o.line ->> 'item_code' <> coalesce(n.line ->> 'item_code', ''), false)
        or coalesce(o.line ->> 'vat_rate' <> coalesce(n.line ->> 'vat_rate', ''), false)
    )
  then
    raise exception 'invoice_ticket_immutable';
  end if;
  return new;
end;
$$;


--
-- Name: checkout_round_discount_amount(numeric, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.checkout_round_discount_amount(p_pre_amount numeric, p_discount_rate numeric) RETURNS numeric
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public'
    AS $$
  select round(coalesce(p_pre_amount, 0) * public.checkout_discount_factor(p_discount_rate), 2);
$$;


--
-- Name: checkout_seat_dues(uuid, uuid, jsonb, numeric, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.checkout_seat_dues(p_restaurant_id uuid, p_session_id uuid, p_result jsonb, p_total_amount numeric, p_discount_rate numeric) RETURNS TABLE(seat_index integer, unpaid_gross numeric, due numeric)
    LANGUAGE plpgsql STABLE
    SET search_path TO 'public'
    AS $$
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
    round(coalesce(sum(p.amount), 0) * 100)::bigint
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
$$;


--
-- Name: claim_chain_owner_link(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.claim_chain_owner_link(p_code_hash text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_owner uuid;
  v_disabled_at timestamptz;
  v_link_id uuid;
BEGIN
  DELETE FROM chain_owner_link_codes
  WHERE code_hash = p_code_hash AND expires_at > now()
  RETURNING owner_user_id INTO v_owner;
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'code_invalid';
  END IF;

  SELECT disabled_at INTO v_disabled_at
  FROM chain_owner_accounts WHERE user_id = v_owner FOR UPDATE;
  IF v_disabled_at IS NOT NULL THEN
    RAISE EXCEPTION 'owner_disabled';
  END IF;

  IF (SELECT count(*) FROM chain_owner_links
      WHERE owner_user_id = v_owner AND revoked_at IS NULL) >= 5 THEN
    RAISE EXCEPTION 'link_limit';
  END IF;

  INSERT INTO chain_owner_links (owner_user_id) VALUES (v_owner) RETURNING id INTO v_link_id;
  RETURN v_link_id;
END;
$$;


--
-- Name: cleanup_menu_blocked_availability_on_slot_delete(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.cleanup_menu_blocked_availability_on_slot_delete() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
BEGIN
  UPDATE public.menu_items
  SET blocked_availability = COALESCE((
    SELECT jsonb_agg(e)
    FROM jsonb_array_elements(blocked_availability) AS e
    WHERE e->>'time_slot_id' <> OLD.id::text
  ), '[]'::jsonb)
  WHERE restaurant_id = OLD.restaurant_id
    AND blocked_availability <> '[]'::jsonb
    AND EXISTS (
      SELECT 1
      FROM jsonb_array_elements(blocked_availability) AS e
      WHERE e->>'time_slot_id' = OLD.id::text
    );

  UPDATE public.menu_item_buffet_prices
  SET blocked_availability = COALESCE((
    SELECT jsonb_agg(e)
    FROM jsonb_array_elements(blocked_availability) AS e
    WHERE e->>'time_slot_id' <> OLD.id::text
  ), '[]'::jsonb)
  WHERE restaurant_id = OLD.restaurant_id
    AND blocked_availability IS NOT NULL
    AND blocked_availability <> '[]'::jsonb
    AND EXISTS (
      SELECT 1
      FROM jsonb_array_elements(blocked_availability) AS e
      WHERE e->>'time_slot_id' = OLD.id::text
    );

  RETURN OLD;
END;
$$;


--
-- Name: clear_restaurant_business_data(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.clear_restaurant_business_data(p_restaurant_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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

  DELETE FROM public.bill_splits WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.orders WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.table_sessions WHERE restaurant_id = p_restaurant_id;

  DELETE FROM public.table_party_group_members WHERE restaurant_id = p_restaurant_id;
  DELETE FROM public.table_party_groups WHERE restaurant_id = p_restaurant_id;

  RETURN jsonb_build_object('ok', true, 'restaurant_id', p_restaurant_id);
END;
$$;


--
-- Name: FUNCTION clear_restaurant_business_data(p_restaurant_id uuid); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.clear_restaurant_business_data(p_restaurant_id uuid) IS 'Owner pre-delivery wipe: runtime sessions/orders/checkout/print/analytics/logs/party groups. Keeps menu, tables, staff, print stations, devices, fiscal signing install. Never touches fiscal invoices.';


--
-- Name: close_table_order_rounds_on_session_status(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.close_table_order_rounds_on_session_status() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status
     AND NEW.status IN ('billing', 'closed') THEN
    UPDATE public.table_order_rounds
    SET
      status = 'closed',
      updated_at = now()
    WHERE session_id = NEW.id
      AND status IS DISTINCT FROM 'closed';
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: close_table_session_manual(uuid, uuid, uuid, text, boolean, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.close_table_session_manual(p_restaurant_id uuid, p_table_id uuid, p_operator_user_id uuid, p_closed_reason text, p_confirm_close boolean, p_unpaid_reason text DEFAULT NULL::text, p_unpaid_reason_detail text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_session public.table_sessions%rowtype;
  v_table_name text;
  v_checkout_requested integer;
  v_gap jsonb;
  v_is_operator boolean;
  v_close_result jsonb;
  v_audit_snapshot jsonb;
BEGIN
  SELECT *
  INTO v_session
  FROM public.table_sessions
  WHERE restaurant_id = p_restaurant_id
    AND table_id = p_table_id
    AND status IN ('open', 'billing')
  ORDER BY opened_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'no_session');
  END IF;

  SELECT rt.display_name
  INTO v_table_name
  FROM public.restaurant_tables rt
  WHERE rt.restaurant_id = p_restaurant_id
    AND rt.id = v_session.table_id
    AND rt.deleted_at IS NULL;

  SELECT count(*)::integer
  INTO v_checkout_requested
  FROM public.bill_splits
  WHERE restaurant_id = p_restaurant_id
    AND session_id = v_session.id
    AND status = 'requested';

  IF NOT coalesce(p_confirm_close, false) THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'close_confirm_required',
      'session_id', v_session.id,
      'reasons', jsonb_build_object('checkout_requested', v_checkout_requested)
    );
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.restaurants r
    WHERE r.id = p_restaurant_id
      AND r.owner_id = p_operator_user_id
  )
  OR EXISTS (
    SELECT 1
    FROM public.restaurant_staff_accounts a
    WHERE a.restaurant_id = p_restaurant_id
      AND a.user_id = p_operator_user_id
      AND a.disabled_at IS NULL
  )
  INTO v_is_operator;

  IF NOT v_is_operator THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'forbidden',
      'message', 'unpaid_close_operator_forbidden'
    );
  END IF;

  v_gap := public.compute_session_payment_gap(p_restaurant_id, v_session.id);

  IF coalesce((v_gap->>'is_unpaid_close')::boolean, false) THEN
    IF nullif(btrim(coalesce(p_unpaid_reason, '')), '') IS NULL THEN
      RETURN jsonb_build_object(
        'ok', false,
        'code', 'reason_required',
        'session_id', v_session.id,
        'is_unpaid_close', true
      );
    END IF;
  END IF;

  v_audit_snapshot := jsonb_build_object(
    'session_id', v_session.id,
    'table_id', v_session.table_id,
    'table_name', v_table_name,
    'session_status_before', v_session.status,
    'table_status_before', v_session.status,
    'payable_amount', v_gap->'payable_amount',
    'paid_amount', v_gap->'paid_amount',
    'gap', v_gap->'gap',
    'has_unpaid_split', v_gap->'has_unpaid_split',
    'is_unpaid_close', v_gap->'is_unpaid_close',
    'session_status_after', 'closed',
    'table_status_after', 'closed'
  );

  v_close_result := public.close_table_session_operational(
    p_restaurant_id,
    p_table_id,
    p_closed_reason,
    p_operator_user_id
  );

  IF coalesce((v_close_result->>'ok')::boolean, false) IS NOT TRUE THEN
    RETURN v_close_result;
  END IF;

  RETURN v_close_result || jsonb_build_object(
    'is_unpaid_close', coalesce((v_gap->>'is_unpaid_close')::boolean, false),
    'audit_snapshot', v_audit_snapshot,
    'unpaid_reason', nullif(btrim(coalesce(p_unpaid_reason, '')), ''),
    'unpaid_reason_detail', nullif(btrim(coalesce(p_unpaid_reason_detail, '')), '')
  );
EXCEPTION
  WHEN OTHERS THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'update_failed',
      'message', SQLERRM
    );
END;
$$;


--
-- Name: FUNCTION close_table_session_manual(p_restaurant_id uuid, p_table_id uuid, p_operator_user_id uuid, p_closed_reason text, p_confirm_close boolean, p_unpaid_reason text, p_unpaid_reason_detail text); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.close_table_session_manual(p_restaurant_id uuid, p_table_id uuid, p_operator_user_id uuid, p_closed_reason text, p_confirm_close boolean, p_unpaid_reason text, p_unpaid_reason_detail text) IS 'Manual unpaid/force close. Operator: restaurant owner_id or any active staff. App enforces tables.force_close.';


--
-- Name: close_table_session_operational(uuid, uuid, text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.close_table_session_operational(p_restaurant_id uuid, p_table_id uuid, p_closed_reason text, p_closed_by_user_id uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_session public.table_sessions%rowtype;
  v_now timestamptz := now();
begin
  select *
  into v_session
  from public.table_sessions
  where restaurant_id = p_restaurant_id
    and table_id = p_table_id
    and status in ('open', 'billing')
  order by opened_at desc
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'no_session');
  end if;

  perform pg_advisory_xact_lock(hashtext(v_session.id::text));

  perform 1
  from public.bill_splits
  where restaurant_id = p_restaurant_id
    and session_id = v_session.id
    and status in ('pending', 'confirmed', 'requested')
  for update;

  select *
  into v_session
  from public.table_sessions
  where id = v_session.id
    and restaurant_id = p_restaurant_id
  for update;

  if v_session.status not in ('open', 'billing') then
    return jsonb_build_object('ok', false, 'code', 'no_session');
  end if;

  update public.bill_splits
  set status = 'cancelled'
  where restaurant_id = p_restaurant_id
    and session_id = v_session.id
    and status in ('pending', 'confirmed', 'requested');

  update public.table_sessions
  set
    status = 'closed',
    closed_at = v_now,
    closed_reason = p_closed_reason,
    closed_by_user_id = p_closed_by_user_id
  where id = v_session.id;

  return jsonb_build_object('ok', true, 'session_id', v_session.id);
exception
  when others then
    return jsonb_build_object(
      'ok', false,
      'code', 'update_failed',
      'message', sqlerrm
    );
end;
$$;


--
-- Name: close_table_session_settled(uuid, uuid, text, uuid, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.close_table_session_settled(p_restaurant_id uuid, p_table_id uuid, p_closed_reason text, p_closed_by_user_id uuid DEFAULT NULL::uuid, p_settled_payable_amount numeric DEFAULT NULL::numeric) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_session public.table_sessions%rowtype;
  v_now timestamptz := now();
begin
  select *
    into v_session
    from public.table_sessions
   where restaurant_id = p_restaurant_id
     and table_id = p_table_id
     and status in ('open', 'billing')
   order by opened_at desc
   limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'no_session');
  end if;

  perform pg_advisory_xact_lock(hashtext(v_session.id::text));

  perform 1
    from public.bill_splits
   where restaurant_id = p_restaurant_id
     and session_id = v_session.id
     and status in ('pending', 'confirmed', 'requested')
   for update;

  select *
    into v_session
    from public.table_sessions
   where id = v_session.id
     and restaurant_id = p_restaurant_id
   for update;

  if v_session.status not in ('open', 'billing') then
    return jsonb_build_object('ok', false, 'code', 'no_session');
  end if;

  update public.bill_splits
     set status = 'cancelled'
   where restaurant_id = p_restaurant_id
     and session_id = v_session.id
     and status in ('pending', 'confirmed', 'requested');

  update public.table_sessions
     set
       status = 'closed',
       closed_at = v_now,
       closed_reason = p_closed_reason,
       closed_by_user_id = p_closed_by_user_id,
       settled_payable_amount = case
         when p_settled_payable_amount is null then settled_payable_amount
         else round(p_settled_payable_amount, 2)
       end
   where id = v_session.id;

  return jsonb_build_object(
    'ok', true,
    'session_id', v_session.id,
    'settled_payable_amount', (
      select settled_payable_amount
        from public.table_sessions
       where id = v_session.id
    )
  );
exception
  when others then
    return jsonb_build_object(
      'ok', false,
      'code', 'update_failed',
      'message', sqlerrm
    );
end;
$$;


--
-- Name: compute_session_payment_gap(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.compute_session_payment_gap(p_restaurant_id uuid, p_session_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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

  select coalesce(sum(amount), 0)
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
$$;


--
-- Name: confirm_bill_split_payment(uuid, uuid, uuid, jsonb, numeric, uuid, text, boolean, jsonb, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.confirm_bill_split_payment(p_restaurant_id uuid, p_bill_split_id uuid, p_party_id uuid, p_invoice_ticket jsonb, p_collected_amount numeric DEFAULT NULL::numeric, p_created_by_user_id uuid DEFAULT NULL::uuid, p_payment_method text DEFAULT NULL::text, p_hold_open boolean DEFAULT false, p_payment_lines jsonb DEFAULT NULL::jsonb, p_client_request_id uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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
    p_bill_split_id,
    p_created_by_user_id,
    v_payment_method,
    v_payment_lines,
    p_client_request_id,
    v_ticket_id
  )
  returning id into v_payment_id;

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
$$;


--
-- Name: confirm_bill_split_remaining_payments(uuid, uuid, jsonb, numeric, uuid, text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.confirm_bill_split_remaining_payments(p_restaurant_id uuid, p_bill_split_id uuid, p_invoice_ticket jsonb, p_collected_amount numeric DEFAULT NULL::numeric, p_created_by_user_id uuid DEFAULT NULL::uuid, p_payment_method text DEFAULT NULL::text, p_client_request_id uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_split public.bill_splits%rowtype;
  v_raw_result jsonb;
  v_base_rows jsonb;
  v_next_result jsonb;
  v_row jsonb;
  v_all_paid boolean;
  v_final_amount numeric := 0;
  v_i integer;
  v_session public.table_sessions%rowtype;
  v_session_id uuid;
  v_precheck_status text;
  v_payment_method text;
  v_payment_lines jsonb;
  v_dup public.session_collected_payments%rowtype;
  v_party uuid;
  v_due record;
  v_seat_indices integer[] := array[]::integer[];
  v_seat_parties uuid[] := array[]::uuid[];
  v_seat_names text[] := array[]::text[];
  v_seat_amounts numeric[] := array[]::numeric[];
  v_seat_gross numeric[] := array[]::numeric[];
  v_total_due numeric := 0;
  v_total_gross numeric := 0;
  v_payment_id uuid;
  v_ticket_id uuid;
  v_primary_payment_id uuid := null;
  v_seat_req_id uuid;
  v_party_ids_json jsonb := '[]'::jsonb;
begin
  v_payment_method := upper(trim(coalesce(p_payment_method, '')));
  if v_payment_method not in ('CASH', 'MULTIBANCO') then
    return jsonb_build_object('ok', false, 'code', 'invalid_payment_method');
  end if;

  if p_client_request_id is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_client_request_id');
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

  if v_split.split_mode <> 'even' then
    return jsonb_build_object('ok', false, 'code', 'invalid_split_mode');
  end if;

  -- Idempotent replay on primary client_request_id
  select * into v_dup
  from public.session_collected_payments
  where restaurant_id = p_restaurant_id
    and client_request_id = p_client_request_id;
  if found then
    if v_dup.bill_split_id is distinct from p_bill_split_id then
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
    -- Every payment of one batch is written in one transaction, so created_at is identical.
    select sum(amount), sum(gross_amount), jsonb_agg(party_id order by person_index)
    into v_total_due, v_total_gross, v_party_ids_json
    from public.session_collected_payments
    where bill_split_id = p_bill_split_id
      and created_at = v_dup.created_at;
    return jsonb_build_object(
      'ok', true,
      'all_paid', v_all_paid,
      'result', v_next_result,
      'final_amount', v_final_amount,
      'session_id', v_split.session_id,
      'table_id', v_split.table_id,
      'display_name', v_split.display_name,
      'order_ids', coalesce(to_jsonb(v_split.order_ids), '[]'::jsonb),
      'collected_total', v_total_due,
      'collected_gross_total', v_total_gross,
      'collected_count', jsonb_array_length(v_party_ids_json),
      'collected_party_ids', v_party_ids_json,
      'primary_collected_payment_id', v_dup.id,
      'invoice_ticket_id', v_dup.invoice_ticket_id,
      'payment_method', v_dup.payment_method,
      'newly_paid', false,
      'should_close_session', false
    );
  end if;

  v_raw_result := coalesce(v_split.result, '[]'::jsonb);
  if jsonb_typeof(v_raw_result) <> 'array' or jsonb_array_length(v_raw_result) = 0 then
    return jsonb_build_object('ok', false, 'code', 'empty_split');
  end if;

  v_base_rows := v_raw_result;

  for v_due in
    select *
    from public.checkout_seat_dues(
      p_restaurant_id,
      v_split.session_id,
      v_base_rows,
      v_split.total_amount,
      v_split.discount_rate
    )
    where due > 0
    order by seat_index
  loop
    v_row := v_base_rows -> v_due.seat_index;
    begin
      v_party := nullif(btrim(coalesce(v_row ->> 'party_id', '')), '')::uuid;
    exception
      when others then
        v_party := null;
    end;
    if v_party is null then
      return jsonb_build_object('ok', false, 'code', 'invalid_party_id');
    end if;
    v_seat_indices := array_append(v_seat_indices, v_due.seat_index);
    v_seat_parties := array_append(v_seat_parties, v_party);
    v_seat_names := array_append(v_seat_names, coalesce(v_row ->> 'name', ''));
    v_seat_amounts := array_append(v_seat_amounts, v_due.due);
    v_seat_gross := array_append(v_seat_gross, v_due.unpaid_gross);
    v_total_due := v_total_due + v_due.due;
    v_total_gross := v_total_gross + v_due.unpaid_gross;
    v_party_ids_json := v_party_ids_json || jsonb_build_array(v_party);
  end loop;

  if array_length(v_seat_indices, 1) is null or array_length(v_seat_indices, 1) = 0 then
    return jsonb_build_object('ok', false, 'code', 'already_paid');
  end if;

  if p_collected_amount is distinct from v_total_due then
    return jsonb_build_object('ok', false, 'code', 'invalid_collected_amount');
  end if;

  v_ticket_id := public.save_checkout_invoice_ticket(
    v_split, p_invoice_ticket, v_total_gross, v_total_due
  );
  if v_ticket_id is null then
    return jsonb_build_object('ok', false, 'code', 'bill_changed');
  end if;

  for v_i in 1 .. array_length(v_seat_indices, 1) loop
    if v_i = 1 then
      v_seat_req_id := p_client_request_id;
    else
      v_seat_req_id := md5(p_client_request_id::text || ':seat:' || v_seat_indices[v_i]::text)::uuid;
    end if;
    v_payment_lines := jsonb_build_array(
      jsonb_build_object('method', v_payment_method, 'amount', v_seat_amounts[v_i])
    );
    insert into public.session_collected_payments (
      restaurant_id,
      session_id,
      party_id,
      person_index,
      person_name,
      amount,
      gross_amount,
      bill_split_id,
      created_by_user_id,
      payment_method,
      payment_lines,
      client_request_id,
      invoice_ticket_id
    ) values (
      p_restaurant_id,
      v_split.session_id,
      v_seat_parties[v_i],
      v_seat_indices[v_i],
      v_seat_names[v_i],
      v_seat_amounts[v_i],
      v_seat_gross[v_i],
      p_bill_split_id,
      p_created_by_user_id,
      v_payment_method,
      v_payment_lines,
      v_seat_req_id,
      v_ticket_id
    )
    returning id into v_payment_id;

    if v_primary_payment_id is null then
      v_primary_payment_id := v_payment_id;
    end if;
  end loop;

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
    'collected_total', v_total_due,
    'collected_gross_total', v_total_gross,
    'collected_count', array_length(v_seat_indices, 1),
    'collected_party_ids', v_party_ids_json,
    'primary_collected_payment_id', v_primary_payment_id,
    'invoice_ticket_id', v_ticket_id,
    'payment_method', v_payment_method,
    'newly_paid', true,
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
$$;


--
-- Name: create_reservation(uuid, uuid, date, text, integer, text, text, text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.create_reservation(p_restaurant_id uuid, p_client_request_id uuid, p_reservation_date date, p_slot_time text, p_party_size integer, p_guest_name text, p_guest_phone text, p_guest_email text, p_guest_locale text, p_guest_note text, p_source text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  c_phone_daily_cap constant integer := 5;
  c_pii_retention constant interval := interval '90 days';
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

  UPDATE public.reservations r
  SET guest_name = NULL,
      guest_phone = NULL,
      guest_email = NULL,
      guest_note = NULL,
      merchant_note = NULL,
      updated_at = now()
  WHERE r.restaurant_id = p_restaurant_id
    AND r.guest_phone IS NOT NULL
    AND r.created_at < now() - c_pii_retention;

  RETURN jsonb_build_object('status', 'created', 'id', v_id);
END;
$$;


--
-- Name: FUNCTION create_reservation(p_restaurant_id uuid, p_client_request_id uuid, p_reservation_date date, p_slot_time text, p_party_size integer, p_guest_name text, p_guest_phone text, p_guest_email text, p_guest_locale text, p_guest_note text, p_source text); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.create_reservation(p_restaurant_id uuid, p_client_request_id uuid, p_reservation_date date, p_slot_time text, p_party_size integer, p_guest_name text, p_guest_phone text, p_guest_email text, p_guest_locale text, p_guest_note text, p_source text) IS 'Sole guest reservation insert: idempotent client_request_id, ≤5 per phone/store/day, scrubs store PII > 90 days in the same transaction.';


--
-- Name: dashboard_overview_revenue_bundle(uuid, timestamp with time zone, timestamp with time zone, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.dashboard_overview_revenue_bundle(p_restaurant_id uuid, p_start_utc timestamp with time zone, p_end_exclusive_utc timestamp with time zone, p_max_sessions integer DEFAULT 2000) RETURNS jsonb
    LANGUAGE plpgsql STABLE
    SET search_path TO 'public'
    AS $$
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
$$;


--
-- Name: dashboard_overview_revenue_bundles(uuid[], timestamp with time zone, timestamp with time zone, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.dashboard_overview_revenue_bundles(p_restaurant_ids uuid[], p_start_utc timestamp with time zone, p_end_exclusive_utc timestamp with time zone, p_max_sessions integer DEFAULT 2000) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  SELECT coalesce(
    jsonb_object_agg(
      rid::text,
      public.dashboard_overview_revenue_bundle(rid, p_start_utc, p_end_exclusive_utc, p_max_sessions)
    ),
    '{}'::jsonb
  )
    FROM (SELECT DISTINCT unnest(coalesce(p_restaurant_ids, '{}'::uuid[])) AS rid) ids;
$$;


--
-- Name: delete_menu_items(uuid, uuid[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.delete_menu_items(p_restaurant_id uuid, p_item_ids uuid[]) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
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

  RETURN jsonb_build_object('ok', true, 'deleted_ids', to_jsonb(v_deleted_ids));
END;
$$;


--
-- Name: delete_table_order_round_line(uuid, uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.delete_table_order_round_line(p_session_id uuid, p_guest_client_id uuid, p_line_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_round public.table_order_rounds%ROWTYPE;
  v_line public.table_order_round_lines%ROWTYPE;
  v_now timestamptz := now();
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_session_id::text));

  SELECT *
  INTO v_round
  FROM public.table_order_rounds
  WHERE session_id = p_session_id
    AND status IN ('collecting', 'pending_confirm', 'cooldown', 'finalize_failed')
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'round_not_found');
  END IF;
  IF v_round.status = 'finalize_failed' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'round_basket_locked');
  END IF;
  IF v_round.status NOT IN ('collecting', 'pending_confirm') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'round_not_collecting');
  END IF;

  SELECT *
  INTO v_line
  FROM public.table_order_round_lines
  WHERE id = p_line_id
    AND round_id = v_round.id
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'line_not_found');
  END IF;
  IF v_line.guest_client_id <> p_guest_client_id THEN
    RETURN jsonb_build_object('ok', false, 'error', 'line_not_owned');
  END IF;

  DELETE FROM public.table_order_round_lines WHERE id = p_line_id;

  RETURN jsonb_build_object('ok', true);
END;
$$;


--
-- Name: FUNCTION delete_table_order_round_line(p_session_id uuid, p_guest_client_id uuid, p_line_id uuid); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.delete_table_order_round_line(p_session_id uuid, p_guest_client_id uuid, p_line_id uuid) IS 'Sole guest round-line delete under the same session advisory lock as upsert.';


--
-- Name: enforce_kitchen_screen_station_limit(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.enforce_kitchen_screen_station_limit() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  cnt integer;
BEGIN
  SELECT count(*) INTO cnt
  FROM public.kitchen_screen_stations
  WHERE screen_id = NEW.screen_id;
  IF TG_OP = 'INSERT' AND cnt >= 4 THEN
    RAISE EXCEPTION 'kitchen_screen_station_limit'
      USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.screen_id IS DISTINCT FROM OLD.screen_id THEN
    SELECT count(*) INTO cnt
    FROM public.kitchen_screen_stations
    WHERE screen_id = NEW.screen_id;
    IF cnt >= 4 THEN
      RAISE EXCEPTION 'kitchen_screen_station_limit'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: enforce_menu_choice_option_same_restaurant(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.enforce_menu_choice_option_same_restaurant() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.menu_choice_groups g
    WHERE g.id = NEW.group_id
      AND g.restaurant_id = NEW.restaurant_id
  ) THEN
    RAISE EXCEPTION 'invalid_choice_group';
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: enforce_menu_item_print_station_ids_same_restaurant(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.enforce_menu_item_print_station_ids_same_restaurant() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
declare
  sid uuid;
  ok boolean;
begin
  if new.print_station_ids is null then
    new.print_station_ids := '{}';
  end if;

  foreach sid in array new.print_station_ids
  loop
    select exists (
      select 1
      from public.print_stations ps
      where ps.id = sid
        and ps.restaurant_id = new.restaurant_id
    ) into ok;
    if not ok then
      raise exception 'print_station_ids must reference print_stations for the same restaurant';
    end if;
  end loop;
  return new;
end;
$$;


--
-- Name: enforce_menu_note_preset_same_restaurant(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.enforce_menu_note_preset_same_restaurant() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.menu_note_preset_groups g
    WHERE g.id = NEW.group_id
      AND g.restaurant_id = NEW.restaurant_id
  ) THEN
    RAISE EXCEPTION 'invalid_note_preset_group';
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: enforce_menu_recommended_item_same_restaurant(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.enforce_menu_recommended_item_same_restaurant() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.menu_items mi
    WHERE mi.id = NEW.menu_item_id
      AND mi.restaurant_id = NEW.restaurant_id
  ) THEN
    RAISE EXCEPTION 'invalid_recommended_menu_item';
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: enforce_print_station_same_restaurant(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.enforce_print_station_same_restaurant() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  if new.print_station_id is null then
    return new;
  end if;
  if not exists (
    select 1
    from public.print_stations ps
    where ps.id = new.print_station_id
      and ps.restaurant_id = new.restaurant_id
  ) then
    raise exception 'print_station_id must reference print_stations for the same restaurant';
  end if;
  return new;
end;
$$;


--
-- Name: enforce_restaurant_owner_not_staff(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.enforce_restaurant_owner_not_staff() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF NEW.owner_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.owner_id IS NOT DISTINCT FROM OLD.owner_id THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('staff_membership:' || NEW.owner_id::text, 0));

  IF EXISTS (
    SELECT 1 FROM public.restaurant_staff_accounts a WHERE a.user_id = NEW.owner_id
  ) THEN
    RAISE EXCEPTION 'owner_user_has_staff_membership'
      USING ERRCODE = 'check_violation',
            DETAIL = 'A staff account cannot become a backend admin (restaurants.owner_id).';
  END IF;

  RETURN NEW;
END;
$$;


--
-- Name: enforce_staff_membership_rules(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.enforce_staff_membership_rules() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('staff_membership:' || NEW.user_id::text, 0));

  IF EXISTS (SELECT 1 FROM public.restaurants r WHERE r.owner_id = NEW.user_id) THEN
    RAISE EXCEPTION 'staff_user_is_restaurant_owner'
      USING ERRCODE = 'check_violation',
            DETAIL = 'A backend admin account (restaurants.owner_id) cannot hold staff memberships.';
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.role <> 'print_agent' AND NEW.role = 'print_agent' THEN
    RAISE EXCEPTION 'staff_role_cannot_become_print_agent'
      USING ERRCODE = 'check_violation';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.restaurant_staff_accounts a
    WHERE a.user_id = NEW.user_id
      AND a.id <> NEW.id
      AND (NEW.role = 'print_agent' OR a.role = 'print_agent')
  ) THEN
    RAISE EXCEPTION 'print_agent_single_membership'
      USING ERRCODE = 'check_violation',
            DETAIL = 'A print_agent account has exactly one membership row.';
  END IF;

  RETURN NEW;
END;
$$;


--
-- Name: enforce_table_group_member_same_restaurant(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.enforce_table_group_member_same_restaurant() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  v_group_restaurant uuid;
BEGIN
  SELECT g.restaurant_id
  INTO v_group_restaurant
  FROM public.restaurant_table_groups g
  WHERE g.id = NEW.group_id;

  IF v_group_restaurant IS NULL
    OR v_group_restaurant <> NEW.restaurant_id
    OR NOT EXISTS (
      SELECT 1
      FROM public.restaurant_tables rt
      WHERE rt.id = NEW.table_id
        AND rt.restaurant_id = NEW.restaurant_id
        AND rt.deleted_at IS NULL
    )
  THEN
    RAISE EXCEPTION 'invalid_table_group_member';
  END IF;

  RETURN NEW;
END;
$$;


--
-- Name: enforce_table_party_member_same_restaurant(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.enforce_table_party_member_same_restaurant() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  v_party_restaurant uuid;
BEGIN
  SELECT g.restaurant_id
  INTO v_party_restaurant
  FROM public.table_party_groups g
  WHERE g.id = NEW.party_id;

  IF v_party_restaurant IS NULL
    OR v_party_restaurant <> NEW.restaurant_id
    OR NOT EXISTS (
      SELECT 1
      FROM public.restaurant_tables rt
      WHERE rt.id = NEW.table_id
        AND rt.restaurant_id = NEW.restaurant_id
        AND rt.deleted_at IS NULL
    )
  THEN
    RAISE EXCEPTION 'invalid_table_party_member';
  END IF;

  RETURN NEW;
END;
$$;


--
-- Name: generate_table_short_code(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.generate_table_short_code() RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_alphabet CONSTANT text := '0123456789abcdefghjkmnpqrstvwxyz';
  v_bytes bytea;
  v_candidate text;
  v_i int;
BEGIN
  LOOP
    v_bytes := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    v_candidate := '';
    FOR v_i IN 0..7 LOOP
      v_candidate := v_candidate || substr(v_alphabet, (get_byte(v_bytes, v_i) & 31) + 1, 1);
    END LOOP;
    IF NOT EXISTS (
      SELECT 1 FROM public.restaurant_tables WHERE short_code = v_candidate
    ) THEN
      RETURN v_candidate;
    END IF;
  END LOOP;
END;
$$;


--
-- Name: restaurant_tables; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.restaurant_tables (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    display_name text NOT NULL,
    sort_order integer NOT NULL,
    deleted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    seat_min integer DEFAULT 2 NOT NULL,
    seat_max integer DEFAULT 4 NOT NULL,
    short_code text DEFAULT public.generate_table_short_code() NOT NULL,
    CONSTRAINT restaurant_tables_display_name_len CHECK (((char_length(display_name) >= 1) AND (char_length(display_name) <= 16))),
    CONSTRAINT restaurant_tables_seat_max_range CHECK (((seat_max >= 1) AND (seat_max <= 99))),
    CONSTRAINT restaurant_tables_seat_min_range CHECK (((seat_min >= 1) AND (seat_min <= 99))),
    CONSTRAINT restaurant_tables_seat_range_valid CHECK ((seat_min <= seat_max)),
    CONSTRAINT restaurant_tables_short_code_format CHECK ((short_code ~ '^[0-9a-hjkmnp-tv-z]{6,12}$'::text))
);


--
-- Name: get_active_restaurant_table(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_active_restaurant_table(p_restaurant_id uuid, p_table_id uuid) RETURNS public.restaurant_tables
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select rt.*
  from public.restaurant_tables rt
  where rt.restaurant_id = p_restaurant_id
    and rt.id = p_table_id
    and rt.deleted_at is null
  limit 1;
$$;


--
-- Name: handle_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.handle_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at = now();
  return new;
end;
$$;


--
-- Name: individual_checkout_apply(uuid, uuid, uuid, text, uuid[], text, text, uuid, text[], integer, jsonb, jsonb, numeric, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.individual_checkout_apply(p_restaurant_id uuid, p_session_id uuid, p_table_id uuid, p_display_name text, p_order_ids uuid[], p_action text, p_actor text, p_client_id uuid, p_party_keys text[], p_base_revision integer, p_persons jsonb, p_result jsonb, p_total_amount numeric, p_ticket_signal_items jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_session public.table_sessions%rowtype;
  v_existing public.bill_splits%rowtype;
  v_split_id uuid;
  v_persons jsonb := coalesce(p_persons, '[]'::jsonb);
  v_result jsonb := coalesce(p_result, '[]'::jsonb);
  v_old_persons jsonb;
  v_old_result jsonb;
  v_old_others jsonb;
  v_new_others jsonb;
  v_key text;
  v_i integer;
  v_len integer;
  v_old_row jsonb;
  v_new_row jsonb;
  v_old_person jsonb;
  v_new_person jsonb;
  v_found boolean;
  v_call public.bill_split_ticket_calls%rowtype;
  v_call_found boolean;
  v_name text;
  v_items jsonb;
  v_revision integer;
  v_status text;
  v_idx integer;
begin
  if p_action not in ('call', 'unlock')
    or p_actor not in ('guest', 'staff')
    or coalesce(cardinality(p_party_keys), 0) = 0
    or p_session_id is null
    or p_table_id is null
    or p_display_name is null or btrim(p_display_name) = ''
    or (p_action = 'call' and p_actor <> 'guest')
    or (p_actor = 'guest' and p_client_id is null)
  then
    return jsonb_build_object('ok', false, 'code', 'invalid_request');
  end if;

  select * into v_session
  from public.table_sessions
  where id = p_session_id
    and restaurant_id = p_restaurant_id
    and table_id = p_table_id
    and status in ('open', 'billing');
  if not found then
    return jsonb_build_object('ok', false, 'code', 'no_active_session');
  end if;

  perform pg_advisory_xact_lock(hashtext(p_session_id::text));
  perform set_config('mesa.individual_action', '1', true);

  select * into v_existing
  from public.bill_splits
  where restaurant_id = p_restaurant_id
    and session_id = p_session_id
    and status in ('pending', 'confirmed', 'requested')
  order by created_at desc
  limit 1
  for update;

  if v_existing.id is null then
    if p_action = 'unlock' then
      return jsonb_build_object('ok', false, 'code', 'ticket_not_found');
    end if;
    if p_base_revision is not null then
      return jsonb_build_object('ok', false, 'code', 'stale_plan');
    end if;
    v_old_persons := '[]'::jsonb;
    v_old_result := '[]'::jsonb;
  else
    if p_base_revision is distinct from v_existing.revision then
      return jsonb_build_object('ok', false, 'code', 'stale_plan');
    end if;
    if v_existing.split_mode <> 'by_item' then
      return jsonb_build_object('ok', false, 'code', 'split_mode_locked');
    end if;
    v_old_persons := coalesce(v_existing.persons, '[]'::jsonb);
    v_old_result := coalesce(v_existing.result, '[]'::jsonb);
  end if;

  if p_action = 'unlock' then
    -- Unlock deletes the ticket server-side: start from the stored plan, never client rows.
    v_persons := v_old_persons;
    v_result := v_old_result;
  end if;

  -- Tickets outside this action must be untouched (result + persons).
  select coalesce(jsonb_agg(r.row order by r.ord), '[]'::jsonb) into v_old_others
  from jsonb_array_elements(v_old_result) with ordinality as r(row, ord)
  where not (public.individual_ticket_key(r.row) = any (p_party_keys));
  select coalesce(jsonb_agg(r.row order by r.ord), '[]'::jsonb) into v_new_others
  from jsonb_array_elements(v_result) with ordinality as r(row, ord)
  where not (public.individual_ticket_key(r.row) = any (p_party_keys));
  if v_old_others is distinct from v_new_others then
    return jsonb_build_object('ok', false, 'code', 'locked_ticket_changed');
  end if;

  select coalesce(jsonb_agg(r.row order by r.ord), '[]'::jsonb) into v_old_others
  from jsonb_array_elements(v_old_persons) with ordinality as r(row, ord)
  where not (public.individual_ticket_key(r.row) = any (p_party_keys));
  select coalesce(jsonb_agg(r.row order by r.ord), '[]'::jsonb) into v_new_others
  from jsonb_array_elements(v_persons) with ordinality as r(row, ord)
  where not (public.individual_ticket_key(r.row) = any (p_party_keys));
  if v_old_others is distinct from v_new_others then
    return jsonb_build_object('ok', false, 'code', 'locked_ticket_changed');
  end if;

  foreach v_key in array p_party_keys loop
    v_found := false;
    v_old_row := null;
    v_len := jsonb_array_length(v_old_result);
    for v_i in 0 .. v_len - 1 loop
      if public.individual_ticket_key(v_old_result -> v_i) = v_key then
        v_found := true;
        v_old_row := v_old_result -> v_i;
        if coalesce((v_old_row ->> 'paid')::boolean, false) then
          return jsonb_build_object('ok', false, 'code', 'ticket_paid');
        end if;
        if public.session_seat_collected(
          p_restaurant_id,
          p_session_id,
          v_i,
          nullif(btrim(coalesce(v_old_row ->> 'party_id', '')), '')::uuid
        ) > 0 then
          return jsonb_build_object('ok', false, 'code', 'ticket_collecting');
        end if;
        exit;
      end if;
    end loop;

    select * into v_call
    from public.bill_split_ticket_calls
    where bill_split_id = v_existing.id and ticket_key = v_key;
    v_call_found := found;

    select r.row into v_new_row
    from jsonb_array_elements(v_result) as r(row)
    where public.individual_ticket_key(r.row) = v_key
    limit 1;
    select r.row into v_new_person
    from jsonb_array_elements(v_persons) as r(row)
    where public.individual_ticket_key(r.row) = v_key
    limit 1;

    if p_action = 'call' then
      if v_new_row is null or v_new_person is null
        or coalesce((v_new_row ->> 'amount')::numeric, 0) <= 0
        or jsonb_array_length(coalesce(v_new_person -> 'item_shares', '[]'::jsonb)) = 0
      then
        return jsonb_build_object('ok', false, 'code', 'empty_ticket');
      end if;
      if v_found then
        if not v_call_found or v_call.client_id is distinct from p_client_id then
          return jsonb_build_object('ok', false, 'code', 'ticket_locked');
        end if;
        if v_call.state = 'called' then
          select r.row into v_old_person
          from jsonb_array_elements(v_old_persons) as r(row)
          where public.individual_ticket_key(r.row) = v_key
          limit 1;
          if v_new_row is distinct from v_old_row or v_new_person is distinct from v_old_person then
            return jsonb_build_object('ok', false, 'code', 'ticket_locked');
          end if;
        end if;
      end if;
    else
      if not v_found then
        return jsonb_build_object('ok', false, 'code', 'ticket_not_found');
      end if;
      if p_actor = 'guest'
        and (not v_call_found or v_call.client_id is distinct from p_client_id)
      then
        return jsonb_build_object('ok', false, 'code', 'not_your_ticket');
      end if;
      if not v_call_found then
        return jsonb_build_object('ok', false, 'code', 'ticket_not_found');
      end if;
    end if;
  end loop;

  if p_action = 'unlock' then
    -- Drop each unpaid ticket from persons + result. Ledger rows keep party_id; no index shift.
    foreach v_key in array p_party_keys loop
      v_idx := -1;
      for v_i in 0 .. jsonb_array_length(v_result) - 1 loop
        if public.individual_ticket_key(v_result -> v_i) = v_key then
          v_idx := v_i;
          exit;
        end if;
      end loop;
      if v_idx >= 0 then
        select coalesce(jsonb_agg(r.row order by r.ord), '[]'::jsonb) into v_result
        from jsonb_array_elements(v_result) with ordinality as r(row, ord)
        where r.ord <> v_idx + 1;
      end if;
      select coalesce(jsonb_agg(r.row order by r.ord), '[]'::jsonb) into v_persons
      from jsonb_array_elements(v_persons) with ordinality as r(row, ord)
      where public.individual_ticket_key(r.row) <> v_key;
    end loop;
  end if;

  if v_existing.id is null then
    begin
      insert into public.bill_splits (
        restaurant_id, session_id, table_id, display_name, order_ids,
        split_mode, persons, result, total_amount, status
      ) values (
        p_restaurant_id, p_session_id, p_table_id, p_display_name,
        coalesce(p_order_ids, '{}'::uuid[]),
        'by_item', v_persons, v_result, p_total_amount, 'confirmed'
      )
      returning id into v_split_id;
    exception
      when unique_violation then
        return jsonb_build_object('ok', false, 'code', 'stale_plan');
    end;
  else
    update public.bill_splits
    set table_id = p_table_id,
        display_name = p_display_name,
        order_ids = coalesce(p_order_ids, '{}'::uuid[]),
        split_mode = 'by_item',
        persons = v_persons,
        result = v_result,
        total_amount = p_total_amount
    where id = v_existing.id;
    v_split_id := v_existing.id;
  end if;

  foreach v_key in array p_party_keys loop
    select r.row ->> 'name' into v_name
    from jsonb_array_elements(
      case when p_action = 'unlock' then v_old_result else v_result end
    ) as r(row)
    where public.individual_ticket_key(r.row) = v_key
    limit 1;

    -- Prefer call-time stamp (names + line amounts); else legacy key+qty only.
    v_items := coalesce(
      case
        when jsonb_typeof(coalesce(p_ticket_signal_items, '{}'::jsonb) -> v_key) = 'array'
             and jsonb_array_length(coalesce(p_ticket_signal_items, '{}'::jsonb) -> v_key) > 0
        then coalesce(p_ticket_signal_items, '{}'::jsonb) -> v_key
        else null
      end,
      (
        select coalesce(jsonb_agg(jsonb_build_object(
            'key', s ->> 'key',
            'qty_num', (s ->> 'qty_num')::integer,
            'qty_den', (s ->> 'qty_den')::integer
          )), '[]'::jsonb)
        from jsonb_array_elements(v_persons) as p(row)
        cross join lateral jsonb_array_elements(coalesce(p.row -> 'item_shares', '[]'::jsonb)) as s
        where public.individual_ticket_key(p.row) = v_key
      )
    );

    if p_action = 'call' then
      insert into public.bill_split_ticket_calls (
        restaurant_id, session_id, bill_split_id, ticket_key, name, client_id, state
      ) values (
        p_restaurant_id, p_session_id, v_split_id, v_key, coalesce(v_name, ''), p_client_id, 'called'
      )
      on conflict (bill_split_id, ticket_key)
      do update set state = 'called',
                    client_id = excluded.client_id,
                    name = excluded.name,
                    called_at = now(),
                    updated_at = now();
      insert into public.table_checkout_signals (
        restaurant_id, session_id, kind, reason, ticket_key, name, items
      ) values (
        p_restaurant_id, p_session_id, 'call', 'call', v_key, coalesce(v_name, ''), v_items
      );
    else
      delete from public.bill_split_ticket_calls
      where bill_split_id = v_split_id and ticket_key = v_key;
      insert into public.table_checkout_signals (
        restaurant_id, session_id, kind, reason, ticket_key, name, items
      ) values (
        p_restaurant_id, p_session_id, 'silent', 'unlock', v_key, coalesce(v_name, ''), '[]'::jsonb
      );
    end if;
  end loop;

  if p_action = 'unlock'
    and not public.individual_split_has_called_unpaid(v_split_id)
  then
    if exists (
      select 1
      from public.session_collected_payments scp
      where scp.restaurant_id = p_restaurant_id
        and scp.session_id = p_session_id
    ) then
      -- Money already collected: sole stamp via mark_bill_split_staff_checkout
      -- (same writer as floor ensure-entry / held-open collect) so refresh keeps requested.
      perform public.mark_bill_split_staff_checkout(p_restaurant_id, v_split_id);
    else
      -- Nobody waiting and nothing collected: release the table from the queue.
      update public.bill_splits
      set staff_checkout_requested_at = null
      where id = v_split_id;
    end if;
  end if;

  perform public.individual_refresh_split_status(v_split_id);
  perform set_config('mesa.individual_action', '', true);

  select revision, status into v_revision, v_status
  from public.bill_splits where id = v_split_id;

  return jsonb_build_object(
    'ok', true,
    'bill_split_id', v_split_id,
    'revision', v_revision,
    'status', v_status,
    'persons', v_persons,
    'result', v_result,
    'total_amount', p_total_amount
  );
exception
  when others then
    return jsonb_build_object('ok', false, 'code', 'individual_apply_failed', 'message', sqlerrm);
end;
$$;


--
-- Name: individual_refresh_split_status(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.individual_refresh_split_status(p_split_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_status text;
  v_split_mode text;
  v_staff_requested boolean;
  v_next text;
begin
  select status, split_mode, staff_checkout_requested_at is not null
  into v_status, v_split_mode, v_staff_requested
  from public.bill_splits
  where id = p_split_id;
  if v_status is null or v_status not in ('pending', 'confirmed', 'requested') then
    return;
  end if;
  if coalesce(v_split_mode, '') <> 'by_item' then
    return;
  end if;
  v_next := case
    when v_staff_requested then 'requested'
    when public.individual_split_has_called_unpaid(p_split_id) then 'requested'
    else 'confirmed'
  end;
  if v_status is distinct from v_next then
    update public.bill_splits set status = v_next where id = p_split_id;
  end if;
end;
$$;


--
-- Name: individual_split_has_called_unpaid(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.individual_split_has_called_unpaid(p_split_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1
    from public.bill_splits s
    cross join lateral jsonb_array_elements(coalesce(s.result, '[]'::jsonb)) as r(row)
    join public.bill_split_ticket_calls c
      on c.bill_split_id = s.id
     and c.state = 'called'
     and c.ticket_key = public.individual_ticket_key(r.row)
    where s.id = p_split_id
      and not coalesce((r.row ->> 'paid')::boolean, false)
  );
$$;


--
-- Name: individual_ticket_key(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.individual_ticket_key(p_row jsonb) RETURNS text
    LANGUAGE sql IMMUTABLE
    AS $$
  select case
    when btrim(coalesce(p_row ->> 'party_id', '')) <> ''
      then 'p:' || btrim(p_row ->> 'party_id')
    when btrim(coalesce(p_row ->> 'name', '')) <> ''
      then 'n:' || lower(btrim(p_row ->> 'name'))
    else ''
  end;
$$;


--
-- Name: is_active_chain_owner_for_restaurant(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_active_chain_owner_for_restaurant(p_restaurant_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.chain_owner_accounts a
    JOIN public.chain_owner_restaurants r
      ON r.owner_user_id = a.user_id
    WHERE a.user_id = auth.uid()
      AND a.disabled_at IS NULL
      AND r.restaurant_id = p_restaurant_id
  );
$$;


--
-- Name: is_active_restaurant_staff(uuid, text[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_active_restaurant_staff(p_restaurant_id uuid, p_roles text[] DEFAULT ARRAY['kitchen'::text, 'waiter'::text]) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.restaurant_staff_accounts a
    LEFT JOIN public.restaurant_roles rr ON rr.id = a.role_id
    WHERE a.restaurant_id = p_restaurant_id
      AND a.user_id = auth.uid()
      AND a.disabled_at IS NULL
      AND a.role = ANY (p_roles)
      AND (
        a.role = 'print_agent'
        OR (a.role_id IS NOT NULL AND rr.disabled_at IS NULL)
      )
  );
$$;


--
-- Name: load_active_board_orders(uuid, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.load_active_board_orders(p_restaurant_id uuid, p_include_orphans boolean DEFAULT true) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  WITH active_sessions AS (
    SELECT s.id, s.table_id
    FROM public.table_sessions s
    WHERE s.restaurant_id = p_restaurant_id
      AND s.status IN ('open', 'billing')
  )
  SELECT coalesce(
    jsonb_agg(
      CASE
        WHEN p_include_orphans THEN jsonb_build_object(
          'id', o.id,
          'restaurant_id', o.restaurant_id,
          'session_id', o.session_id,
          'table_id', o.table_id,
          'display_name', o.display_name,
          'status', o.status,
          'items', o.items,
          'total_amount', o.total_amount,
          'created_at', o.created_at,
          'updated_at', o.updated_at
        )
        ELSE to_jsonb(o)
      END
      ORDER BY
        CASE WHEN p_include_orphans THEN o.updated_at END DESC NULLS LAST,
        CASE WHEN NOT p_include_orphans THEN o.created_at END ASC NULLS LAST,
        o.id ASC
    ),
    '[]'::jsonb
  )
  FROM public.orders o
  WHERE o.restaurant_id = p_restaurant_id
    AND o.status IN ('pending', 'cooking', 'done')
    AND (
      o.session_id IN (SELECT id FROM active_sessions)
      OR (
        p_include_orphans
        AND o.session_id IS NULL
        AND o.table_id IN (SELECT table_id FROM active_sessions)
      )
    );
$$;


--
-- Name: load_active_board_session_relations(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.load_active_board_session_relations(p_restaurant_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  WITH active_sessions AS (
    SELECT s.id
    FROM public.table_sessions s
    WHERE s.restaurant_id = p_restaurant_id
      AND s.status IN ('open', 'billing')
  ),
  merged AS (
    SELECT DISTINCT s.merge_into_session_id AS session_id
    FROM public.table_sessions s
    WHERE s.restaurant_id = p_restaurant_id
      AND s.merge_into_session_id IN (SELECT id FROM active_sessions)
  ),
  transferred AS (
    SELECT DISTINCT e.session_id
    FROM public.table_session_events e
    WHERE e.restaurant_id = p_restaurant_id
      AND e.event_type = 'transfer'
      AND e.session_id IN (SELECT id FROM active_sessions)
  ),
  combined AS (
    SELECT
      a.id AS session_id,
      CASE
        WHEN m.session_id IS NOT NULL THEN 'merged'
        WHEN t.session_id IS NOT NULL THEN 'transferred'
      END AS relation
    FROM active_sessions a
    LEFT JOIN merged m ON m.session_id = a.id
    LEFT JOIN transferred t ON t.session_id = a.id
    WHERE m.session_id IS NOT NULL OR t.session_id IS NOT NULL
  )
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'session_id', c.session_id,
        'relation', c.relation
      )
      ORDER BY c.session_id
    ),
    '[]'::jsonb
  )
  FROM combined c;
$$;


--
-- Name: mark_bill_split_staff_checkout(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.mark_bill_split_staff_checkout(p_restaurant_id uuid, p_bill_split_id uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  update public.bill_splits
  set staff_checkout_requested_at = coalesce(staff_checkout_requested_at, now())
  where id = p_bill_split_id
    and restaurant_id = p_restaurant_id
    and status in ('pending', 'confirmed', 'requested');
  return found;
end;
$$;


--
-- Name: merge_by_item_split_result_with_ledger(jsonb, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.merge_by_item_split_result_with_ledger(p_incoming jsonb, p_existing jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  v_inc jsonb := coalesce(p_incoming, '[]'::jsonb);
  v_ex jsonb := coalesce(p_existing, '[]'::jsonb);
  v_ex_len integer;
  v_inc_len integer;
  v_i integer;
  v_j integer;
  v_ex_row jsonb;
  v_inc_row jsonb;
  v_ex_party text;
  v_inc_party text;
  v_ex_name text;
  v_inc_name text;
  v_row jsonb;
  v_result jsonb := '[]'::jsonb;
  v_used boolean[];
  v_paid boolean;
  v_ex_paid boolean;
begin
  if jsonb_typeof(v_inc) <> 'array' then
    v_inc := '[]'::jsonb;
  end if;
  if jsonb_typeof(v_ex) <> 'array' then
    v_ex := '[]'::jsonb;
  end if;

  v_ex_len := jsonb_array_length(v_ex);
  v_inc_len := jsonb_array_length(v_inc);

  if v_inc_len = 0 then
    return v_ex;
  end if;
  if v_ex_len = 0 then
    return v_inc;
  end if;

  v_used := array_fill(false, array[v_inc_len]);

  for v_i in 0 .. v_ex_len - 1 loop
    v_ex_row := v_ex -> v_i;
    v_ex_party := nullif(btrim(coalesce(v_ex_row ->> 'party_id', '')), '');
    v_ex_name := lower(btrim(coalesce(v_ex_row ->> 'name', '')));
    v_ex_paid := coalesce((v_ex_row ->> 'paid')::boolean, false);
    v_inc_row := null;

    if v_ex_party is not null then
      for v_j in 0 .. v_inc_len - 1 loop
        if v_used[v_j + 1] then
          continue;
        end if;
        v_inc_party := nullif(btrim(coalesce(v_inc -> v_j ->> 'party_id', '')), '');
        if v_inc_party is not null and lower(v_inc_party) = lower(v_ex_party) then
          v_inc_row := v_inc -> v_j;
          v_used[v_j + 1] := true;
          exit;
        end if;
      end loop;
    elsif v_ex_name <> '' then
      for v_j in 0 .. v_inc_len - 1 loop
        if v_used[v_j + 1] then
          continue;
        end if;
        v_inc_name := lower(btrim(coalesce(v_inc -> v_j ->> 'name', '')));
        if v_inc_name = v_ex_name then
          v_inc_row := v_inc -> v_j;
          v_used[v_j + 1] := true;
          exit;
        end if;
      end loop;
    end if;

    if v_inc_row is null then
      -- Keep paid tickets in place even when incoming omits them.
      if v_ex_paid then
        v_result := v_result || jsonb_build_array(v_ex_row);
      end if;
      continue;
    end if;

    v_paid :=
      v_ex_paid
      or coalesce((v_inc_row ->> 'paid')::boolean, false);

    v_row := v_ex_row || jsonb_build_object(
      'amount',
        case
          when v_paid then (v_ex_row ->> 'amount')::numeric
          else (v_inc_row ->> 'amount')::numeric
        end,
      'paid', v_paid
    );
    v_inc_party := nullif(btrim(coalesce(v_inc_row ->> 'party_id', '')), '');
    if v_inc_party is not null then
      v_row := v_row || jsonb_build_object('party_id', v_inc_party);
    end if;
    v_result := v_result || jsonb_build_array(v_row);
  end loop;

  for v_j in 0 .. v_inc_len - 1 loop
    if v_used[v_j + 1] then
      continue;
    end if;
    v_inc_row := v_inc -> v_j;
    v_inc_name := btrim(coalesce(v_inc_row ->> 'name', ''));
    if v_inc_name = '' then
      continue;
    end if;
    v_result := v_result || jsonb_build_array(v_inc_row);
  end loop;

  return v_result;
end;
$$;


--
-- Name: merge_even_split_result_with_ledger(jsonb, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.merge_even_split_result_with_ledger(p_incoming jsonb, p_existing jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  v_inc jsonb := coalesce(p_incoming, '[]'::jsonb);
  v_ex jsonb := coalesce(p_existing, '[]'::jsonb);
  v_ex_len integer;
  v_inc_len integer;
  v_i integer;
  v_j integer;
  v_ex_row jsonb;
  v_inc_row jsonb;
  v_ex_party text;
  v_inc_party text;
  v_party text;
  v_row jsonb;
  v_result jsonb := '[]'::jsonb;
  v_used boolean[];
begin
  if jsonb_typeof(v_inc) <> 'array' then
    v_inc := '[]'::jsonb;
  end if;
  if jsonb_typeof(v_ex) <> 'array' then
    v_ex := '[]'::jsonb;
  end if;

  v_ex_len := jsonb_array_length(v_ex);
  v_inc_len := jsonb_array_length(v_inc);

  if v_ex_len = 0 then
    return v_inc;
  end if;
  if v_inc_len = 0 then
    return v_ex;
  end if;

  v_used := array_fill(false, array[greatest(v_inc_len, 1)]);

  for v_i in 0 .. v_ex_len - 1 loop
    v_ex_row := v_ex -> v_i;
    v_ex_party := nullif(btrim(coalesce(v_ex_row ->> 'party_id', '')), '');
    v_inc_row := null;

    if v_ex_party is not null then
      for v_j in 0 .. v_inc_len - 1 loop
        if v_used[v_j + 1] then
          continue;
        end if;
        v_inc_party := nullif(btrim(coalesce(v_inc -> v_j ->> 'party_id', '')), '');
        if v_inc_party is not null and lower(v_inc_party) = lower(v_ex_party) then
          v_inc_row := v_inc -> v_j;
          v_used[v_j + 1] := true;
          exit;
        end if;
      end loop;
    end if;

    -- Legacy seats without party_id: align by index once.
    if v_inc_row is null and v_i < v_inc_len and not coalesce(v_used[v_i + 1], false) then
      v_inc_row := v_inc -> v_i;
      v_used[v_i + 1] := true;
    end if;

    if v_inc_row is null then
      -- Keep existing seat; stamp party_id if missing.
      v_party := coalesce(v_ex_party, gen_random_uuid()::text);
      v_row := v_ex_row || jsonb_build_object('party_id', v_party);
      v_result := v_result || jsonb_build_array(v_row);
      continue;
    end if;

    v_party := coalesce(
      nullif(btrim(coalesce(v_inc_row ->> 'party_id', '')), ''),
      v_ex_party,
      gen_random_uuid()::text
    );

    v_row := v_ex_row || jsonb_build_object(
      'name', coalesce(nullif(btrim(coalesce(v_inc_row ->> 'name', '')), ''), v_ex_row ->> 'name'),
      'amount', coalesce((v_inc_row ->> 'amount')::numeric, (v_ex_row ->> 'amount')::numeric),
      'paid',
        coalesce((v_ex_row ->> 'paid')::boolean, false)
        or coalesce((v_inc_row ->> 'paid')::boolean, false),
      'party_id', v_party
    );
    v_result := v_result || jsonb_build_array(v_row);
  end loop;

  -- Never append unmatched incoming names (that was the rename-append bug).
  return v_result;
end;
$$;


--
-- Name: merge_multiple_table_sessions(uuid, uuid[], uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.merge_multiple_table_sessions(p_restaurant_id uuid, p_source_table_ids uuid[], p_target_table_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_source_id uuid;
  v_target_session_id uuid;
begin
  if p_source_table_ids is null or array_length(p_source_table_ids, 1) is null then
    raise exception 'source tables cannot be empty';
  end if;

  if p_target_table_id = any(p_source_table_ids) then
    raise exception 'target cannot be among sources';
  end if;

  foreach v_source_id in array p_source_table_ids loop
    v_target_session_id := public.merge_table_sessions(
      p_restaurant_id,
      v_source_id,
      p_target_table_id
    );
  end loop;

  return v_target_session_id;
end;
$$;


--
-- Name: merge_multiple_table_sessions(uuid, uuid[], uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.merge_multiple_table_sessions(p_restaurant_id uuid, p_source_table_ids uuid[], p_target_table_id uuid, p_operator_user_id uuid DEFAULT NULL::uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_source_id uuid;
  v_target_session_id uuid;
BEGIN
  IF p_source_table_ids IS NULL OR array_length(p_source_table_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'source tables cannot be empty';
  END IF;

  IF p_target_table_id = ANY (p_source_table_ids) THEN
    RAISE EXCEPTION 'target cannot be among sources';
  END IF;

  FOREACH v_source_id IN ARRAY p_source_table_ids LOOP
    v_target_session_id := public.merge_table_sessions(
      p_restaurant_id,
      v_source_id,
      p_target_table_id,
      p_operator_user_id
    );
  END LOOP;

  RETURN v_target_session_id;
END;
$$;


--
-- Name: merge_split_result_paid(jsonb, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.merge_split_result_paid(p_incoming jsonb, p_existing jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  v_inc_len integer;
  v_ex_len integer;
  v_len integer;
  v_i integer;
  v_inc jsonb;
  v_ex jsonb;
  v_row jsonb;
  v_result jsonb := '[]'::jsonb;
begin
  p_incoming := coalesce(p_incoming, '[]'::jsonb);
  p_existing := coalesce(p_existing, '[]'::jsonb);

  if jsonb_typeof(p_incoming) <> 'array' then
    p_incoming := '[]'::jsonb;
  end if;
  if jsonb_typeof(p_existing) <> 'array' then
    p_existing := '[]'::jsonb;
  end if;

  v_inc_len := jsonb_array_length(p_incoming);
  v_ex_len := jsonb_array_length(p_existing);

  if v_ex_len = 0 then
    return p_incoming;
  end if;
  if v_inc_len = 0 then
    return p_existing;
  end if;

  v_len := greatest(v_inc_len, v_ex_len);
  for v_i in 0 .. v_len - 1 loop
    v_inc := p_incoming -> v_i;
    v_ex := p_existing -> v_i;
    if v_inc is null and v_ex is null then
      continue;
    end if;
    v_row := coalesce(v_inc, v_ex);
    if v_ex is not null then
      v_row := v_row || jsonb_build_object(
        'paid',
        coalesce((v_row->>'paid')::boolean, false)
          or coalesce((v_ex->>'paid')::boolean, false)
      );
    end if;
    v_result := v_result || jsonb_build_array(v_row);
  end loop;

  return v_result;
end;
$$;


--
-- Name: merge_split_result_with_ledger(jsonb, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.merge_split_result_with_ledger(p_incoming jsonb, p_existing jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  v_inc jsonb := coalesce(p_incoming, '[]'::jsonb);
  v_ex jsonb := coalesce(p_existing, '[]'::jsonb);
  v_ex_len integer;
  v_i integer;
  v_ex_row jsonb;
  v_inc_row jsonb;
  v_name text;
  v_key text;
  v_result jsonb := '[]'::jsonb;
  v_used_keys jsonb := '[]'::jsonb;
  v_inc_len integer;
  v_j integer;
begin
  if jsonb_typeof(v_inc) <> 'array' then
    v_inc := '[]'::jsonb;
  end if;
  if jsonb_typeof(v_ex) <> 'array' then
    v_ex := '[]'::jsonb;
  end if;

  v_ex_len := jsonb_array_length(v_ex);
  if v_ex_len = 0 then
    return v_inc;
  end if;

  for v_i in 0 .. v_ex_len - 1 loop
    v_ex_row := v_ex -> v_i;
    v_name := btrim(coalesce(v_ex_row ->> 'name', ''));
    v_key := lower(v_name);

    v_inc_row := null;
    v_inc_len := jsonb_array_length(v_inc);
    for v_j in 0 .. v_inc_len - 1 loop
      if lower(btrim(coalesce(v_inc -> v_j ->> 'name', ''))) = v_key and v_key <> '' then
        v_inc_row := v_inc -> v_j;
        exit;
      end if;
    end loop;

    if v_inc_row is null then
      v_inc_row := v_inc -> v_i;
    end if;

    if v_inc_row is not null
      and lower(btrim(coalesce(v_inc_row ->> 'name', ''))) = v_key
      and v_key <> ''
    then
      v_used_keys := v_used_keys || to_jsonb(v_key);
      v_ex_row := v_ex_row || jsonb_build_object(
        'amount', coalesce((v_inc_row ->> 'amount')::numeric, (v_ex_row ->> 'amount')::numeric),
        'paid',
          coalesce((v_ex_row ->> 'paid')::boolean, false)
          or coalesce((v_inc_row ->> 'paid')::boolean, false)
      );
    end if;

    v_result := v_result || jsonb_build_array(v_ex_row);
  end loop;

  v_inc_len := jsonb_array_length(v_inc);
  for v_j in 0 .. v_inc_len - 1 loop
    v_inc_row := v_inc -> v_j;
    v_key := lower(btrim(coalesce(v_inc_row ->> 'name', '')));
    if v_key = '' then
      continue;
    end if;
    if exists (
      select 1
      from jsonb_array_elements_text(v_used_keys) as elem
      where elem = v_key
    ) then
      continue;
    end if;
    v_result := v_result || jsonb_build_array(v_inc_row);
  end loop;

  return v_result;
end;
$$;


--
-- Name: merge_table_sessions(uuid, uuid, uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.merge_table_sessions(p_restaurant_id uuid, p_source_table_id uuid, p_target_table_id uuid, p_operator_user_id uuid DEFAULT NULL::uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare
  v_source_session public.table_sessions%rowtype;
  v_target_session public.table_sessions%rowtype;
  v_source_split public.bill_splits%rowtype;
  v_target_split public.bill_splits%rowtype;
  v_target_display text;
  v_buffet_id uuid;
  v_buffet_name text;
  v_distinct_buffets int;
  v_adults int := 0;
  v_children int := 0;
  v_adult_price numeric;
  v_child_price numeric;
  v_rule_id uuid;
  v_line_total numeric;
  v_carrier_order_id uuid;
  v_carrier_items jsonb;
  v_merged_line jsonb;
  v_now text;
  v_new_items jsonb;
  v_new_total numeric;
  v_order_rec record;
  v_operator_id uuid;
begin
  v_operator_id := coalesce(p_operator_user_id, auth.uid());
  perform public.assert_restaurant_session_operator(p_restaurant_id, v_operator_id);

  if p_source_table_id = p_target_table_id then
    raise exception 'source and target table cannot be the same';
  end if;

  select display_name into v_target_display
  from public.get_active_restaurant_table(p_restaurant_id, p_target_table_id);
  if v_target_display is null then
    raise exception 'invalid target table';
  end if;

  -- Same lock as collecting money, taken before any row lock: a payment is either visible below
  -- or waits until the merge is done.
  perform pg_advisory_xact_lock(hashtext(s.id::text))
  from (
    select id
    from public.table_sessions
    where restaurant_id = p_restaurant_id
      and table_id in (p_source_table_id, p_target_table_id)
      and status in ('open', 'billing')
    order by id
  ) as s;

  select *
  into v_source_session
  from public.table_sessions
  where restaurant_id = p_restaurant_id
    and table_id = p_source_table_id
    and status in ('open', 'billing')
  order by opened_at desc
  limit 1
  for update;

  if not found then
    raise exception 'source table has no active session';
  end if;

  select *
  into v_target_session
  from public.table_sessions
  where restaurant_id = p_restaurant_id
    and table_id = p_target_table_id
    and status in ('open', 'billing')
  order by opened_at desc
  limit 1
  for update;

  if not found then
    raise exception 'target table has no active session';
  end if;

  -- Collected money belongs to one table's split: such tables are settled separately.
  if exists (
    select 1
    from public.session_collected_payments
    where restaurant_id = p_restaurant_id
      and session_id in (v_source_session.id, v_target_session.id)
  ) then
    raise exception 'merge_after_payment';
  end if;

  -- One table, one buffet: different packages (incl. one side without a buffet) never merge.
  if public.table_session_current_buffet_id(v_source_session)
     is distinct from public.table_session_current_buffet_id(v_target_session) then
    raise exception 'buffet_mismatch';
  end if;

  update public.bill_splits
  set session_id = v_source_session.id
  where restaurant_id = p_restaurant_id
    and table_id = p_source_table_id
    and status in ('pending', 'confirmed', 'requested')
    and session_id is null;

  update public.bill_splits
  set session_id = v_target_session.id
  where restaurant_id = p_restaurant_id
    and table_id = p_target_table_id
    and status in ('pending', 'confirmed', 'requested')
    and session_id is null;

  update public.orders
  set session_id = v_target_session.id
  where restaurant_id = p_restaurant_id
    and status in ('pending', 'cooking', 'done')
    and (
      session_id = v_source_session.id
      or (
        table_id = p_source_table_id
        and (session_id is null or session_id = v_source_session.id)
      )
    );

  select
    count(distinct bl.buffet_id),
    (min(bl.buffet_id::text))::uuid,
    coalesce(sum(bl.adults), 0)::int,
    coalesce(sum(bl.children), 0)::int
  into v_distinct_buffets, v_buffet_id, v_adults, v_children
  from (
    select
      (el->>'buffet_id')::uuid as buffet_id,
      coalesce((el->>'adult_count')::int, 0) as adults,
      coalesce((el->>'child_count')::int, 0) as children
    from public.orders o
    cross join lateral jsonb_array_elements(coalesce(o.items, '[]'::jsonb)) el
    where o.restaurant_id = p_restaurant_id
      and o.session_id = v_target_session.id
      and o.status in ('pending', 'cooking', 'done')
      and el->>'kind' = 'buffet_base'
      and coalesce(el->>'item_status', 'pending') <> 'voided'
      and el ? 'buffet_id'
      and (el->>'buffet_id') ~* '^[0-9a-f-]{36}$'
  ) bl;

  if coalesce(v_distinct_buffets, 0) > 1 then
    raise exception 'multiple buffet types cannot be merged';
  end if;

  if v_buffet_id is not null and (v_adults + v_children) > 0 then
    for v_order_rec in
      select o.id, o.items
      from public.orders o
      where o.restaurant_id = p_restaurant_id
        and o.session_id = v_target_session.id
        and o.status in ('pending', 'cooking', 'done')
    loop
      v_new_items := public.void_active_buffet_lines_in_items(v_order_rec.items);
      v_new_total := public.recalc_order_total_from_items(v_new_items);
      update public.orders
      set items = v_new_items,
          total_amount = v_new_total
      where id = v_order_rec.id;
    end loop;

    select r.adult_price, r.child_price, r.rule_id
    into v_adult_price, v_child_price, v_rule_id
    from public.resolve_buffet_prices(p_restaurant_id, v_buffet_id, now()) r
    limit 1;

    if v_adult_price is null or v_child_price is null then
      raise exception 'no buffet price rule at merge time';
    end if;

    select b.name into v_buffet_name
    from public.buffets b
    where b.id = v_buffet_id
      and b.restaurant_id = p_restaurant_id;

    v_line_total := v_adults * v_adult_price + v_children * v_child_price;
    v_now := to_char(timezone('utc', now()), 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"');

    v_merged_line := jsonb_build_object(
      'id', 'buffet:' || v_buffet_id::text,
      'kind', 'buffet_base',
      'name', coalesce(v_buffet_name, 'Buffet'),
      'name_pt', coalesce(v_buffet_name, 'Buffet'),
      'qty', 1,
      'price', v_line_total,
      'emoji', '🍽️',
      'item_status', 'done',
      'buffet_id', v_buffet_id::text,
      'adult_count', v_adults,
      'child_count', v_children,
      'adult_unit_price', v_adult_price,
      'child_unit_price', v_child_price,
      'price_rule_id', v_rule_id::text,
      'added_at', v_now,
      'batch_id', '__buffet__'
    );

    select o.id, o.items
    into v_carrier_order_id, v_carrier_items
    from public.orders o
    where o.restaurant_id = p_restaurant_id
      and o.session_id = v_target_session.id
      and o.status in ('pending', 'cooking', 'done')
    order by (o.table_id = p_target_table_id) desc, o.created_at desc
    limit 1;

    if v_carrier_order_id is null then
      insert into public.orders (
        restaurant_id,
        session_id,
        table_id,
        display_name,
        status,
        items,
        total_amount
      )
      values (
        p_restaurant_id,
        v_target_session.id,
        p_target_table_id,
        v_target_display,
        'done',
        jsonb_build_array(v_merged_line),
        v_line_total
      );
    else
      v_new_items := coalesce(v_carrier_items, '[]'::jsonb) || v_merged_line;
      v_new_total := public.recalc_order_total_from_items(v_new_items);
      update public.orders
      set items = v_new_items,
          total_amount = v_new_total,
          status = case
            when exists (
              select 1
              from jsonb_array_elements(v_new_items) el
              where coalesce(el->>'item_status', 'pending') not in ('voided', 'done')
                and coalesce(el->>'kind', 'menu') <> 'buffet_base'
            ) then status
            else 'done'
          end
      where id = v_carrier_order_id;
    end if;
  end if;

  select *
  into v_source_split
  from public.bill_splits
  where session_id = v_source_session.id
    and status in ('pending', 'confirmed', 'requested')
  order by created_at desc
  limit 1
  for update;

  select *
  into v_target_split
  from public.bill_splits
  where session_id = v_target_session.id
    and status in ('pending', 'confirmed', 'requested')
  order by created_at desc
  limit 1
  for update;

  if v_source_split.id is not null and v_target_split.id is not null then
    update public.bill_splits
    set order_ids = (
          select array_agg(distinct x)
          from unnest(coalesce(v_target_split.order_ids, '{}'::uuid[]) || coalesce(v_source_split.order_ids, '{}'::uuid[])) as x
        ),
        persons = coalesce(v_target_split.persons, '[]'::jsonb) || coalesce(v_source_split.persons, '[]'::jsonb),
        result = coalesce(v_target_split.result, '[]'::jsonb) || coalesce(v_source_split.result, '[]'::jsonb),
        total_amount = coalesce(v_target_split.total_amount, 0) + coalesce(v_source_split.total_amount, 0)
    where id = v_target_split.id;

    delete from public.bill_splits
    where id = v_source_split.id;
  elsif v_source_split.id is not null then
    update public.bill_splits
    set session_id = v_target_session.id,
        table_id = p_target_table_id,
        display_name = v_target_display
    where id = v_source_split.id;
  end if;

  update public.bill_splits
  set session_id = v_target_session.id,
      table_id = p_target_table_id,
      display_name = v_target_display
  where session_id = v_source_session.id
    and status in ('pending', 'confirmed', 'requested');

  -- Source sushi rounds: discard basket in same TX (do not merge into target).
  update public.table_order_rounds
  set status = 'closed',
      updated_at = now()
  where session_id = v_source_session.id
    and status in ('collecting', 'pending_confirm', 'cooldown', 'finalize_failed');

  update public.table_sessions
  set status = 'closed',
      closed_at = now(),
      closed_reason = 'merged',
      merge_into_session_id = v_target_session.id,
      closed_by_user_id = v_operator_id
  where id = v_source_session.id;

  return v_target_session.id;
end;
$_$;


--
-- Name: mirror_membership_login_name(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.mirror_membership_login_name() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  account_login text;
BEGIN
  SELECT s.login_name INTO account_login
    FROM public.staff_identities s
   WHERE s.user_id = NEW.user_id;

  IF account_login IS NULL THEN
    -- Legacy create path (membership written first): create the account identity.
    -- staff_identities_login_name_key keeps login names globally unique (23505 = taken).
    INSERT INTO public.staff_identities (user_id, login_name, must_change_password)
    SELECT
      NEW.user_id,
      NEW.login_name,
      COALESCE(u.raw_user_meta_data -> 'must_change_password' = 'true'::jsonb, false)
    FROM auth.users u
    WHERE u.id = NEW.user_id;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.login_name IS DISTINCT FROM account_login THEN
    RAISE EXCEPTION 'membership login_name must equal staff_identities.login_name'
      USING ERRCODE = 'check_violation';
  END IF;

  NEW.login_name := account_login;
  RETURN NEW;
END;
$$;


--
-- Name: order_history_feed_page(uuid, timestamp with time zone, timestamp with time zone, uuid[], uuid, boolean, integer, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.order_history_feed_page(p_restaurant_id uuid, p_closed_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_closed_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_table_ids uuid[] DEFAULT NULL::uuid[], p_session_id uuid DEFAULT NULL::uuid, p_include_transfers boolean DEFAULT true, p_offset integer DEFAULT 0, p_limit integer DEFAULT 10) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  WITH closed_rows AS (
    SELECT
      'closed'::text AS kind,
      ts.closed_at AS sort_at,
      ts.id AS session_id,
      NULL::uuid AS event_id,
      jsonb_build_object(
        'id', ts.id,
        'table_id', ts.table_id,
        'opened_at', ts.opened_at,
        'closed_at', ts.closed_at,
        'closed_reason', ts.closed_reason,
        'settled_payable_amount', ts.settled_payable_amount,
        'opened_by_user_id', ts.opened_by_user_id,
        'opened_by_name', ts.opened_by_name,
        'closed_by_user_id', ts.closed_by_user_id,
        'merge_into_session_id', ts.merge_into_session_id
      ) AS payload
    FROM public.table_sessions ts
    WHERE ts.restaurant_id = p_restaurant_id
      AND ts.status = 'closed'
      AND (p_session_id IS NULL OR ts.id = p_session_id)
      AND (p_closed_from IS NULL OR ts.closed_at >= p_closed_from)
      AND (p_closed_to IS NULL OR ts.closed_at <= p_closed_to)
      AND (
        p_table_ids IS NULL
        OR cardinality(p_table_ids) = 0
        OR ts.table_id = ANY (p_table_ids)
      )
  ),
  transfer_rows AS (
    SELECT
      'transfer'::text AS kind,
      e.occurred_at AS sort_at,
      e.session_id AS session_id,
      e.id AS event_id,
      jsonb_build_object(
        'id', e.id,
        'session_id', e.session_id,
        'occurred_at', e.occurred_at,
        'operator_user_id', e.operator_user_id,
        'from_table_id', e.from_table_id,
        'to_table_id', e.to_table_id,
        'from_display_name', e.from_display_name,
        'to_display_name', e.to_display_name
      ) AS payload
    FROM public.table_session_events e
    WHERE p_include_transfers
      AND p_session_id IS NULL
      AND e.restaurant_id = p_restaurant_id
      AND e.event_type = 'transfer'
      AND (p_closed_from IS NULL OR e.occurred_at >= p_closed_from)
      AND (p_closed_to IS NULL OR e.occurred_at <= p_closed_to)
      AND (
        p_table_ids IS NULL
        OR cardinality(p_table_ids) = 0
        OR e.from_table_id = ANY (p_table_ids)
      )
  ),
  feed AS (
    SELECT * FROM closed_rows
    UNION ALL
    SELECT * FROM transfer_rows
  ),
  counted AS (
    SELECT count(*)::integer AS total FROM feed
  ),
  page_rows AS (
    SELECT
      f.kind,
      f.sort_at,
      f.session_id,
      f.event_id,
      f.payload
    FROM feed f
    ORDER BY f.sort_at DESC, f.kind ASC, coalesce(f.event_id, f.session_id) ASC
    OFFSET greatest(coalesce(p_offset, 0), 0)
    LIMIT greatest(least(coalesce(p_limit, 10), 50), 1)
  ),
  page AS (
    SELECT coalesce(
      jsonb_agg(
        jsonb_build_object(
          'kind', pr.kind,
          'sort_at', pr.sort_at,
          'session_id', pr.session_id,
          'event_id', pr.event_id,
          'payload', pr.payload
        )
        ORDER BY pr.sort_at DESC, pr.kind ASC, coalesce(pr.event_id, pr.session_id) ASC
      ),
      '[]'::jsonb
    ) AS items
    FROM page_rows pr
  )
  SELECT jsonb_build_object(
    'total', counted.total,
    'items', page.items
  )
  FROM counted, page;
$$;


--
-- Name: FUNCTION order_history_feed_page(p_restaurant_id uuid, p_closed_from timestamp with time zone, p_closed_to timestamp with time zone, p_table_ids uuid[], p_session_id uuid, p_include_transfers boolean, p_offset integer, p_limit integer); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.order_history_feed_page(p_restaurant_id uuid, p_closed_from timestamp with time zone, p_closed_to timestamp with time zone, p_table_ids uuid[], p_session_id uuid, p_include_transfers boolean, p_offset integer, p_limit integer) IS 'Dashboard order-history merged feed (closed + transfer-out) with DB pagination; service_role only.';


--
-- Name: order_item_is_buffet_priced(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.order_item_is_buffet_priced(p_item jsonb) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    AS $$
  SELECT coalesce(p_item->>'kind', 'menu') NOT IN ('buffet_base', 'takeaway', 'packaging')
    AND coalesce((p_item->>'kitchen_remake')::boolean, false) = false
    AND coalesce(p_item->>'item_status', 'pending') <> 'voided';
$$;


--
-- Name: purge_table_group_member_on_soft_delete(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.purge_table_group_member_on_soft_delete() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
    DELETE FROM public.restaurant_table_group_members
    WHERE table_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: purge_table_party_member_on_soft_delete(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.purge_table_party_member_on_soft_delete() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
    DELETE FROM public.table_party_group_members
    WHERE table_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;


--
-- Name: recalc_order_total_from_items(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.recalc_order_total_from_items(p_items jsonb) RETURNS numeric
    LANGUAGE sql IMMUTABLE
    AS $$
  select coalesce(sum(
    (elem->>'price')::numeric * coalesce(nullif(elem->>'qty', '')::numeric, 1::numeric)
  ), 0::numeric)
  from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) elem
  where coalesce(elem->>'item_status', 'pending') <> 'voided';
$$;


--
-- Name: reconcile_split_result_paid_from_ledger(jsonb, uuid, uuid, numeric, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.reconcile_split_result_paid_from_ledger(p_result jsonb, p_restaurant_id uuid, p_session_id uuid, p_total_amount numeric, p_discount_rate numeric) RETURNS jsonb
    LANGUAGE plpgsql STABLE
    SET search_path TO 'public'
    AS $_$
begin
  if p_session_id is null then
    return coalesce(p_result, '[]'::jsonb);
  end if;
  if jsonb_typeof(coalesce(p_result, '[]'::jsonb)) <> 'array' then
    return '[]'::jsonb;
  end if;
  return (
    select coalesce(
      jsonb_agg(
        (p_result -> d.seat_index) || jsonb_build_object(
          'paid',
          d.due = 0 and exists (
            select 1
            from public.session_seat_payments(
              p_restaurant_id,
              p_session_id,
              d.seat_index,
              case
                when (p_result -> d.seat_index ->> 'party_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                  then (p_result -> d.seat_index ->> 'party_id')::uuid
                else null::uuid
              end
            )
          )
        )
        order by d.seat_index
      ),
      '[]'::jsonb
    )
    from public.checkout_seat_dues(
      p_restaurant_id, p_session_id, p_result, p_total_amount, p_discount_rate
    ) as d
  );
end;
$_$;


--
-- Name: record_print_agent_version_change(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.record_print_agent_version_change() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  insert into public.print_agent_version_changes (device_id, from_version, to_version)
  values (new.id, old.agent_version, new.agent_version);
  return null;
end;
$$;


--
-- Name: reject_cross_channel_session_merge(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.reject_cross_channel_session_merge() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_target_channel text;
begin
  if new.merge_into_session_id is null then
    return new;
  end if;
  if tg_op = 'UPDATE'
    and old.merge_into_session_id is not distinct from new.merge_into_session_id
  then
    return new;
  end if;

  select ordering_channel into v_target_channel
  from public.table_sessions
  where id = new.merge_into_session_id
    and restaurant_id = new.restaurant_id;

  if v_target_channel is null then
    return new;
  end if;

  if coalesce(new.ordering_channel, 'dine_in') is distinct from coalesce(v_target_channel, 'dine_in') then
    raise exception 'ordering_channel_mismatch';
  end if;

  return new;
end;
$$;


--
-- Name: replace_chain_synced_day(uuid, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.replace_chain_synced_day(p_restaurant_id uuid, p_day jsonb) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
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


--
-- Name: replace_menu_item_buffet_prices(uuid, uuid, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.replace_menu_item_buffet_prices(p_restaurant_id uuid, p_menu_item_id uuid, p_prices jsonb) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
DECLARE
  v_entry jsonb;
  v_buffet_id uuid;
  v_price numeric;
  v_blocked jsonb;
  v_buffet_ids uuid[] := ARRAY[]::uuid[];
BEGIN
  IF jsonb_typeof(coalesce(p_prices, '[]'::jsonb)) <> 'array' THEN
    RAISE EXCEPTION 'invalid_buffet_prices';
  END IF;

  FOR v_entry IN SELECT value FROM jsonb_array_elements(coalesce(p_prices, '[]'::jsonb)) LOOP
    v_buffet_id := nullif(v_entry->>'buffet_id', '')::uuid;
    v_price := (v_entry->>'price')::numeric;
    IF v_buffet_id IS NULL OR v_price IS NULL OR v_price < 0 THEN
      RAISE EXCEPTION 'invalid_buffet_prices';
    END IF;
    IF v_buffet_id = ANY (v_buffet_ids) THEN
      RAISE EXCEPTION 'duplicate_buffet_price';
    END IF;
    IF (v_entry ? 'blocked_availability') AND (v_entry->'blocked_availability') IS NOT NULL AND jsonb_typeof(v_entry->'blocked_availability') <> 'null' THEN
      PERFORM public.validate_menu_blocked_availability(p_restaurant_id, v_entry->'blocked_availability');
    END IF;
    v_buffet_ids := v_buffet_ids || v_buffet_id;
  END LOOP;

  DELETE FROM public.menu_item_buffet_prices
  WHERE restaurant_id = p_restaurant_id
    AND menu_item_id = p_menu_item_id
    AND NOT (buffet_id = ANY (v_buffet_ids));

  FOR v_entry IN SELECT value FROM jsonb_array_elements(coalesce(p_prices, '[]'::jsonb)) LOOP
    v_buffet_id := (v_entry->>'buffet_id')::uuid;
    v_price := round((v_entry->>'price')::numeric, 2);
    IF (v_entry ? 'blocked_availability') AND (v_entry->'blocked_availability') IS NOT NULL AND jsonb_typeof(v_entry->'blocked_availability') <> 'null' THEN
      v_blocked := public.validate_menu_blocked_availability(p_restaurant_id, v_entry->'blocked_availability');
    ELSE
      v_blocked := NULL;
    END IF;

    INSERT INTO public.menu_item_buffet_prices (restaurant_id, menu_item_id, buffet_id, price, blocked_availability)
    VALUES (p_restaurant_id, p_menu_item_id, v_buffet_id, v_price, v_blocked)
    ON CONFLICT (menu_item_id, buffet_id)
    DO UPDATE SET
      price = excluded.price,
      blocked_availability = excluded.blocked_availability;
  END LOOP;
END;
$$;


--
-- Name: replace_restaurant_pro_feature_grants(uuid, text[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.replace_restaurant_pro_feature_grants(p_restaurant_id uuid, p_feature_keys text[]) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
DECLARE
  v_removed integer;
  v_added integer;
  v_version integer;
BEGIN
  -- Serializes concurrent writers of the same store.
  PERFORM 1 FROM public.restaurants WHERE id = p_restaurant_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'restaurant_not_found';
  END IF;

  DELETE FROM public.restaurant_pro_feature_grants
  WHERE restaurant_id = p_restaurant_id
    AND feature_key <> ALL (p_feature_keys);
  GET DIAGNOSTICS v_removed = ROW_COUNT;

  INSERT INTO public.restaurant_pro_feature_grants (restaurant_id, feature_key)
  SELECT p_restaurant_id, k FROM unnest(p_feature_keys) AS k
  ON CONFLICT (restaurant_id, feature_key) DO NOTHING;
  GET DIAGNOSTICS v_added = ROW_COUNT;

  IF v_removed + v_added = 0 THEN
    RETURN false;
  END IF;

  UPDATE public.restaurants
  SET menu_catalog_version = menu_catalog_version + 1
  WHERE id = p_restaurant_id
  RETURNING menu_catalog_version INTO v_version;

  INSERT INTO public.menu_catalog_signals (restaurant_id, version, bumped_at)
  VALUES (p_restaurant_id, v_version, now())
  ON CONFLICT (restaurant_id) DO UPDATE
  SET version = EXCLUDED.version, bumped_at = EXCLUDED.bumped_at;

  RETURN true;
END;
$$;


--
-- Name: replace_table_group_members(uuid, uuid[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.replace_table_group_members(p_group_id uuid, p_table_ids uuid[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_restaurant_id uuid;
BEGIN
  SELECT g.restaurant_id
  INTO v_restaurant_id
  FROM public.restaurant_table_groups g
  WHERE g.id = p_group_id;

  IF v_restaurant_id IS NULL THEN
    RAISE EXCEPTION 'group_not_found';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.restaurants r
    WHERE r.id = v_restaurant_id
      AND r.owner_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF p_table_ids IS NOT NULL AND cardinality(p_table_ids) > 0 THEN
    IF EXISTS (
      SELECT 1
      FROM public.restaurant_tables rt
      WHERE rt.id = ANY (p_table_ids)
        AND (rt.restaurant_id <> v_restaurant_id OR rt.deleted_at IS NOT NULL)
    ) THEN
      RAISE EXCEPTION 'invalid_table_ids';
    END IF;

    DELETE FROM public.restaurant_table_group_members
    WHERE restaurant_id = v_restaurant_id
      AND table_id = ANY (p_table_ids);
  END IF;

  DELETE FROM public.restaurant_table_group_members
  WHERE group_id = p_group_id;

  IF p_table_ids IS NOT NULL AND cardinality(p_table_ids) > 0 THEN
    INSERT INTO public.restaurant_table_group_members (group_id, table_id, restaurant_id)
    SELECT p_group_id, tid, v_restaurant_id
    FROM unnest(p_table_ids) AS tid;
  END IF;
END;
$$;


--
-- Name: resolve_buffet_prices(uuid, uuid, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.resolve_buffet_prices(p_restaurant_id uuid, p_buffet_id uuid, p_at timestamp with time zone DEFAULT now()) RETURNS TABLE(adult_price numeric, child_price numeric, rule_id uuid, time_slot_id uuid, adult_enabled boolean, child_enabled boolean)
    LANGUAGE plpgsql STABLE
    AS $$
declare
  v_tz text := public.restaurant_timezone(p_restaurant_id);
  v_date date;
  v_t time;
  v_dow int;
  v_cal text;
  v_slot_id uuid;
begin
  v_date := (p_at at time zone v_tz)::date;
  v_t := (p_at at time zone v_tz)::time;
  v_dow := extract(dow from (p_at at time zone v_tz))::int;
  v_cal := public.buffet_calendar_kind(p_restaurant_id, p_at);

  select s.id into v_slot_id
  from (
    select
      ts.id,
      public.buffet_slot_distance_seconds(ts.start_time, ts.end_time, v_t) as dist,
      ts.sort_order,
      ts.name
    from public.buffet_time_slots ts
    where ts.restaurant_id = p_restaurant_id
      and v_dow = any (ts.weekdays)
      and exists (
        select 1
        from public.buffet_price_rules r
        where r.time_slot_id = ts.id
          and r.restaurant_id = p_restaurant_id
          and r.buffet_id = p_buffet_id
          and r.calendar_kind = v_cal
          and r.is_active
          and v_date >= r.valid_from
          and (r.valid_to is null or v_date <= r.valid_to)
      )
  ) s
  order by s.dist asc, s.sort_order asc, s.name asc
  limit 1;

  if v_slot_id is null then
    return query select null::numeric, null::numeric, null::uuid, null::uuid, null::boolean, null::boolean;
    return;
  end if;

  return query
  select r.adult_price, r.child_price, r.id, r.time_slot_id, r.adult_enabled, r.child_enabled
  from public.buffet_price_rules r
  where r.restaurant_id = p_restaurant_id
    and r.buffet_id = p_buffet_id
    and r.time_slot_id = v_slot_id
    and r.calendar_kind = v_cal
    and r.is_active
    and v_date >= r.valid_from
    and (r.valid_to is null or v_date <= r.valid_to)
  order by r.priority desc, r.valid_from desc
  limit 1;
end;
$$;


--
-- Name: restaurant_timezone(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.restaurant_timezone(p_restaurant_id uuid) RETURNS text
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  SELECT r.timezone FROM public.restaurants r WHERE r.id = p_restaurant_id;
$$;


--
-- Name: resume_table_session_ordering(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.resume_table_session_ordering(p_restaurant_id uuid, p_table_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_session public.table_sessions%rowtype;
  v_split public.bill_splits%rowtype;
  v_row jsonb;
  v_len integer;
  v_i integer;
  v_has_paid_row boolean := false;
  v_has_partial_payment boolean := false;
  v_preserve_split boolean := false;
begin
  select *
  into v_session
  from public.table_sessions
  where restaurant_id = p_restaurant_id
    and table_id = p_table_id
    and status in ('open', 'billing')
  order by opened_at desc
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'no_session');
  end if;

  perform pg_advisory_xact_lock(hashtext(v_session.id::text));

  select *
  into v_session
  from public.table_sessions
  where id = v_session.id
    and restaurant_id = p_restaurant_id
  for update;

  if v_session.status not in ('open', 'billing') then
    return jsonb_build_object('ok', false, 'code', 'no_session');
  end if;

  select *
  into v_split
  from public.bill_splits
  where restaurant_id = p_restaurant_id
    and session_id = v_session.id
    and status in ('pending', 'confirmed', 'requested')
  order by created_at desc
  limit 1
  for update;

  if found then
    v_len := jsonb_array_length(coalesce(v_split.result, '[]'::jsonb));
    if v_len > 0 then
      for v_i in 0 .. v_len - 1 loop
        v_row := v_split.result -> v_i;
        if coalesce((v_row->>'paid')::boolean, false)
           and round(coalesce((v_row->>'amount')::numeric, 0) * 100) > 0 then
          v_has_paid_row := true;
          exit;
        end if;
      end loop;
    end if;

    v_has_partial_payment := v_has_paid_row or exists (
      select 1
      from public.session_collected_payments scp
      where scp.restaurant_id = p_restaurant_id
        and scp.session_id = v_session.id
    );

    if coalesce(v_split.split_mode, '') = 'by_item' then
      null;
    elsif v_len <= 1 and v_has_partial_payment then
      return jsonb_build_object('ok', false, 'code', 'whole_table_paid');
    end if;

    v_preserve_split := v_split.split_mode = 'by_item' or v_has_partial_payment;

    if v_preserve_split then
      update public.bill_splits
      set
        status = 'confirmed',
        staff_checkout_requested_at = null,
        result = public.reconcile_split_result_paid_from_ledger(
          result,
          p_restaurant_id,
          v_session.id,
          total_amount,
          coalesce(discount_rate, 0)
        )
      where restaurant_id = p_restaurant_id
        and session_id = v_session.id
        and status in ('pending', 'confirmed', 'requested');
    else
      update public.bill_splits
      set status = 'cancelled',
          staff_checkout_requested_at = null
      where restaurant_id = p_restaurant_id
        and session_id = v_session.id
        and status in ('pending', 'confirmed', 'requested');
    end if;
  end if;

  update public.table_sessions
  set status = 'open'
  where id = v_session.id
    and status = 'billing';

  return jsonb_build_object(
    'ok', true,
    'session_id', v_session.id,
    'table_id', p_table_id
  );
exception
  when others then
    return jsonb_build_object(
      'ok', false,
      'code', 'resume_failed',
      'message', sqlerrm
    );
end;
$$;


--
-- Name: rls_auto_enable(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rls_auto_enable() RETURNS event_trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog'
    AS $$
DECLARE
  cmd record;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        EXECUTE format('alter table if exists %s enable row level security', cmd.object_identity);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$$;


--
-- Name: bill_splits; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.bill_splits (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    restaurant_id uuid NOT NULL,
    order_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    split_mode text NOT NULL,
    persons jsonb DEFAULT '[]'::jsonb NOT NULL,
    result jsonb DEFAULT '[]'::jsonb NOT NULL,
    total_amount numeric(10,2) DEFAULT 0 NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    session_id uuid,
    table_id uuid NOT NULL,
    display_name text NOT NULL,
    customer_nif text,
    discount_rate numeric DEFAULT 0 NOT NULL,
    discount_reason text,
    discount_reason_detail text,
    revision integer DEFAULT 0 NOT NULL,
    staff_checkout_requested_at timestamp with time zone,
    CONSTRAINT bill_splits_split_mode_check CHECK ((split_mode = ANY (ARRAY['whole_table'::text, 'even'::text, 'by_item'::text, 'custom'::text]))),
    CONSTRAINT bill_splits_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'requested'::text, 'paid'::text, 'cancelled'::text])))
);

ALTER TABLE ONLY public.bill_splits REPLICA IDENTITY FULL;


--
-- Name: COLUMN bill_splits.customer_nif; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.bill_splits.customer_nif IS 'Optional Portuguese NIF (9 digits) supplied by the guest at checkout request.';


--
-- Name: COLUMN bill_splits.discount_rate; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.bill_splits.discount_rate IS 'Checkout discount percent (0–100) applied to the whole bill before split collection.';


--
-- Name: COLUMN bill_splits.discount_reason; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.bill_splits.discount_reason IS 'Abnormal-operation reason code when discount_rate > 0.';


--
-- Name: COLUMN bill_splits.discount_reason_detail; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.bill_splits.discount_reason_detail IS 'Optional detail when discount_reason requires it.';


--
-- Name: COLUMN bill_splits.staff_checkout_requested_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.bill_splits.staff_checkout_requested_at IS 'Staff took over checkout (floor 呼叫结账 or by-item collect held open). While set, individual_refresh_split_status keeps status=requested. Cleared by resume_table_session_ordering.';


--
-- Name: save_checkout_invoice_ticket(public.bill_splits, jsonb, numeric, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.save_checkout_invoice_ticket(p_split public.bill_splits, p_ticket jsonb, p_unpaid_gross numeric, p_due numeric) RETURNS uuid
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  v_id uuid;
begin
  if p_ticket is null
    or (p_ticket ->> 'gross_total')::numeric is distinct from p_due
    or (p_ticket ->> 'gross_before_discount')::numeric is distinct from p_unpaid_gross
  then
    return null;
  end if;

  insert into public.checkout_invoice_tickets (
    restaurant_id,
    session_id,
    bill_split_id,
    party_id,
    lines,
    gross_before_discount,
    discount_total,
    gross_total,
    payment_method,
    payment_lines
  ) values (
    p_split.restaurant_id,
    p_split.session_id,
    p_split.id,
    (p_ticket ->> 'party_id')::uuid,
    p_ticket -> 'lines',
    (p_ticket ->> 'gross_before_discount')::numeric,
    (p_ticket ->> 'discount_total')::numeric,
    (p_ticket ->> 'gross_total')::numeric,
    p_ticket ->> 'payment_method',
    p_ticket -> 'payment_lines'
  )
  returning id into v_id;
  return v_id;
end;
$$;


--
-- Name: seed_default_menu_note_presets(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.seed_default_menu_note_presets(p_restaurant_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  g_spice uuid;
  g_salt uuid;
  g_oil uuid;
  g_sugar uuid;
  g_temp uuid;
  g_doneness uuid;
  g_sauce uuid;
  g_pack uuid;
  g_utensils uuid;
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.menu_note_preset_groups WHERE restaurant_id = p_restaurant_id LIMIT 1
  ) THEN
    RETURN;
  END IF;

  INSERT INTO public.menu_note_preset_groups (restaurant_id, name_en, name_pt, name_zh, sort_order)
  VALUES (p_restaurant_id, 'Spice level', 'Picante', '辣度', 0)
  RETURNING id INTO g_spice;

  INSERT INTO public.menu_note_preset_groups (restaurant_id, name_en, name_pt, name_zh, sort_order)
  VALUES (p_restaurant_id, 'Salt', 'Sal', '盐', 1)
  RETURNING id INTO g_salt;

  INSERT INTO public.menu_note_preset_groups (restaurant_id, name_en, name_pt, name_zh, sort_order)
  VALUES (p_restaurant_id, 'Oil', 'Oleo', '油', 2)
  RETURNING id INTO g_oil;

  INSERT INTO public.menu_note_preset_groups (restaurant_id, name_en, name_pt, name_zh, sort_order)
  VALUES (p_restaurant_id, 'Sugar', 'Acucar', '糖', 3)
  RETURNING id INTO g_sugar;

  INSERT INTO public.menu_note_preset_groups (restaurant_id, name_en, name_pt, name_zh, sort_order)
  VALUES (p_restaurant_id, 'Hot / ice', 'Quente / gelo', '冰热', 4)
  RETURNING id INTO g_temp;

  INSERT INTO public.menu_note_preset_groups (restaurant_id, name_en, name_pt, name_zh, sort_order)
  VALUES (p_restaurant_id, 'Doneness', 'Ponto da carne', '火候熟度', 5)
  RETURNING id INTO g_doneness;

  INSERT INTO public.menu_note_preset_groups (restaurant_id, name_en, name_pt, name_zh, sort_order)
  VALUES (p_restaurant_id, 'Sauce on side', 'Molho a parte', '酱汁分开', 6)
  RETURNING id INTO g_sauce;

  INSERT INTO public.menu_note_preset_groups (restaurant_id, name_en, name_pt, name_zh, sort_order)
  VALUES (p_restaurant_id, 'Pack separately', 'Embalar separado', '分开打包', 7)
  RETURNING id INTO g_pack;

  INSERT INTO public.menu_note_preset_groups (restaurant_id, name_en, name_pt, name_zh, sort_order)
  VALUES (p_restaurant_id, 'Need utensils', 'Com talheres', '需要餐具', 8)
  RETURNING id INTO g_utensils;

  INSERT INTO public.menu_note_presets (restaurant_id, group_id, name_en, name_pt, name_zh, sort_order) VALUES
    (p_restaurant_id, g_spice, 'Not spicy', 'Sem picante', '不要辣', 0),
    (p_restaurant_id, g_spice, 'Mild', 'Pouco picante', '微辣', 1),
    (p_restaurant_id, g_spice, 'Medium spicy', 'Picante medio', '中辣', 2),
    (p_restaurant_id, g_spice, 'Extra spicy', 'Muito picante', '特辣', 3),
    (p_restaurant_id, g_salt, 'Less salt', 'Pouco sal', '少盐', 0),
    (p_restaurant_id, g_oil, 'Less oil', 'Pouco oleo', '少油', 0),
    (p_restaurant_id, g_sugar, 'No sugar', 'Sem acucar', '无糖', 0),
    (p_restaurant_id, g_sugar, '30% sugar', '30% acucar', '三分糖', 1),
    (p_restaurant_id, g_sugar, '50% sugar', '50% acucar', '五分糖', 2),
    (p_restaurant_id, g_sugar, '70% sugar', '70% acucar', '七分糖', 3),
    (p_restaurant_id, g_sugar, 'Full sugar', 'Acucar normal', '全糖', 4),
    (p_restaurant_id, g_temp, 'Hot', 'Quente', '热', 0),
    (p_restaurant_id, g_temp, 'Warm', 'Morno', '温', 1),
    (p_restaurant_id, g_temp, 'Room temp', 'Temperatura ambiente', '常温', 2),
    (p_restaurant_id, g_temp, 'No ice', 'Sem gelo', '去冰', 3),
    (p_restaurant_id, g_temp, 'Less ice', 'Pouco gelo', '少冰', 4),
    (p_restaurant_id, g_temp, 'Normal ice', 'Gelo normal', '正常冰', 5),
    (p_restaurant_id, g_temp, 'Extra ice', 'Muito gelo', '多冰', 6),
    (p_restaurant_id, g_doneness, 'Rare', 'Mal passado', '三分熟', 0),
    (p_restaurant_id, g_doneness, 'Medium', 'Ao ponto', '五分熟', 1),
    (p_restaurant_id, g_doneness, 'Medium well', 'Bem ao ponto', '七分熟', 2),
    (p_restaurant_id, g_doneness, 'Well done', 'Bem passado', '全熟', 3),
    (p_restaurant_id, g_sauce, 'Sauce on side', 'Molho a parte', '酱汁分开', 0),
    (p_restaurant_id, g_pack, 'Pack separately', 'Embalar separado', '分开打包', 0),
    (p_restaurant_id, g_utensils, 'Need utensils', 'Com talheres', '需要餐具', 0);
END;
$$;


--
-- Name: seed_default_print_stations_for_restaurant(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.seed_default_print_stations_for_restaurant() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  insert into public.print_stations (restaurant_id, name_pt, name_en, name_zh, sort_order)
  select new.id, 'Cozinha', 'Kitchen', '后厨', 0
  where not exists (
    select 1 from public.print_stations ps
    where ps.restaurant_id = new.id and ps.name_pt = 'Cozinha'
  );
  insert into public.print_stations (restaurant_id, name_pt, name_en, name_zh, sort_order)
  select new.id, 'Bar', 'Bar', '吧台', 1
  where not exists (
    select 1 from public.print_stations ps
    where ps.restaurant_id = new.id and ps.name_pt = 'Bar'
  );
  return new;
end;
$$;


--
-- Name: seed_default_restaurant_tables_for_restaurant(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.seed_default_restaurant_tables_for_restaurant() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  insert into public.restaurant_tables (restaurant_id, display_name, sort_order)
  select new.id, 'A-' || lpad(i::text, 2, '0'), i
  from generate_series(1, 10) as i
  where not exists (
    select 1 from public.restaurant_tables rt where rt.restaurant_id = new.id
  );
  return new;
end;
$$;


--
-- Name: session_person_collected_amount(uuid, uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.session_person_collected_amount(p_restaurant_id uuid, p_session_id uuid, p_person_name text) RETURNS numeric
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  select coalesce(sum(amount), 0)
  from public.session_collected_payments
  where restaurant_id = p_restaurant_id
    and session_id = p_session_id
    and btrim(person_name) = btrim(p_person_name);
$$;


--
-- Name: session_seat_collected(uuid, uuid, integer, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.session_seat_collected(p_restaurant_id uuid, p_session_id uuid, p_person_index integer, p_party_id uuid DEFAULT NULL::uuid) RETURNS numeric
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  select coalesce(sum(amount), 0)
  from public.session_seat_payments(p_restaurant_id, p_session_id, p_person_index, p_party_id);
$$;


--
-- Name: FUNCTION session_seat_collected(p_restaurant_id uuid, p_session_id uuid, p_person_index integer, p_party_id uuid); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.session_seat_collected(p_restaurant_id uuid, p_session_id uuid, p_person_index integer, p_party_id uuid) IS 'Sole per-seat ledger sum: payments with party_id match p_party_id; legacy null-party_id rows match person_index.';


--
-- Name: session_collected_payments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.session_collected_payments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    session_id uuid NOT NULL,
    person_name text NOT NULL,
    amount numeric NOT NULL,
    bill_split_id uuid,
    created_by_user_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    person_index integer,
    payment_method text,
    payment_lines jsonb,
    client_request_id uuid,
    party_id uuid,
    gross_amount numeric NOT NULL,
    invoice_ticket_id uuid,
    CONSTRAINT session_collected_payments_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT session_collected_payments_gross_amount_check CHECK ((gross_amount >= amount)),
    CONSTRAINT session_collected_payments_payment_method_check CHECK (((payment_method IS NULL) OR (payment_method = ANY (ARRAY['CASH'::text, 'MULTIBANCO'::text, 'MIXED'::text]))))
);


--
-- Name: TABLE session_collected_payments; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.session_collected_payments IS 'Append-only ledger of per-person collections within a table session; survives checkout resume and re-checkout.';


--
-- Name: COLUMN session_collected_payments.person_index; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.session_collected_payments.person_index IS 'Index into bill_splits.result[] at collection time; authoritative for reconciliation.';


--
-- Name: COLUMN session_collected_payments.payment_method; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.session_collected_payments.payment_method IS 'CASH | MULTIBANCO | MIXED (sole collect/invoice codes).';


--
-- Name: COLUMN session_collected_payments.payment_lines; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.session_collected_payments.payment_lines IS 'Sole multi-tender split [{method:CASH|MULTIBANCO, amount:"x.xx"}, …]; required for MIXED.';


--
-- Name: COLUMN session_collected_payments.party_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.session_collected_payments.party_id IS 'Stable seat/ticket id (same as bill_splits.result[].party_id). Authoritative for attribution; person_index is legacy-only when this is null.';


--
-- Name: COLUMN session_collected_payments.gross_amount; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.session_collected_payments.gross_amount IS 'Menu price of the dishes this payment covered, before the bill discount. Written only by the confirm payment functions.';


--
-- Name: session_seat_payments(uuid, uuid, integer, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.session_seat_payments(p_restaurant_id uuid, p_session_id uuid, p_person_index integer, p_party_id uuid) RETURNS SETOF public.session_collected_payments
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  select *
  from public.session_collected_payments
  where restaurant_id = p_restaurant_id
    and session_id = p_session_id
    and case
      when party_id is not null then party_id = p_party_id
      else person_index = p_person_index
    end;
$$;


--
-- Name: session_total_collected(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.session_total_collected(p_restaurant_id uuid, p_session_id uuid) RETURNS numeric
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  select coalesce(sum(amount), 0)
  from public.session_collected_payments
  where restaurant_id = p_restaurant_id
    and session_id = p_session_id;
$$;


--
-- Name: settle_expired_table_order_round_cooldown(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.settle_expired_table_order_round_cooldown(p_session_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_round public.table_order_rounds%ROWTYPE;
  v_session_until timestamptz;
  v_now timestamptz := now();
  v_closed boolean := false;
  v_active boolean := false;
BEGIN
  IF p_session_id IS NULL THEN
    RETURN 'noop';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_session_id::text));

  SELECT sushi_round_cooldown_until
  INTO v_session_until
  FROM public.table_sessions
  WHERE id = p_session_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN 'noop';
  END IF;

  -- Clear expired session clock.
  IF v_session_until IS NOT NULL AND v_session_until <= v_now THEN
    UPDATE public.table_sessions
    SET sushi_round_cooldown_until = NULL
    WHERE id = p_session_id;
    v_session_until := NULL;
  END IF;

  -- Legacy: free the active slot by closing any cooldown round; keep remaining wait on session.
  SELECT *
  INTO v_round
  FROM public.table_order_rounds
  WHERE session_id = p_session_id
    AND status = 'cooldown'
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    IF v_round.cooldown_until IS NOT NULL
       AND v_round.cooldown_until > v_now
       AND (v_session_until IS NULL OR v_session_until < v_round.cooldown_until) THEN
      UPDATE public.table_sessions
      SET sushi_round_cooldown_until = v_round.cooldown_until
      WHERE id = p_session_id;
      v_session_until := v_round.cooldown_until;
    END IF;

    UPDATE public.table_order_rounds
    SET status = 'closed', updated_at = v_now
    WHERE id = v_round.id
      AND status = 'cooldown';
    v_closed := true;
  END IF;

  IF v_session_until IS NOT NULL AND v_session_until > v_now THEN
    v_active := true;
  END IF;

  IF v_active THEN
    RETURN 'cooldown_active';
  END IF;
  IF v_closed THEN
    RETURN 'closed';
  END IF;
  RETURN 'noop';
END;
$$;


--
-- Name: FUNCTION settle_expired_table_order_round_cooldown(p_session_id uuid); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.settle_expired_table_order_round_cooldown(p_session_id uuid) IS 'Sole kitchen-cooldown settle: clear expired session clock; close legacy cooldown rounds (copy until onto session); returns cooldown_active|closed|noop. Does not block basket writes.';


--
-- Name: staff_has_restaurant_permission(uuid, text[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.staff_has_restaurant_permission(p_restaurant_id uuid, p_permissions text[]) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.restaurant_staff_accounts a
    INNER JOIN public.restaurant_roles rr ON rr.id = a.role_id
    WHERE a.restaurant_id = p_restaurant_id
      AND a.user_id = (SELECT auth.uid())
      AND a.disabled_at IS NULL
      AND rr.disabled_at IS NULL
      AND a.role <> 'print_agent'
      AND EXISTS (
        SELECT 1
        FROM unnest(p_permissions) AS wanted(permission)
        WHERE rr.permissions @> to_jsonb(wanted.permission)
      )
  );
$$;


--
-- Name: FUNCTION staff_has_restaurant_permission(p_restaurant_id uuid, p_permissions text[]); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.staff_has_restaurant_permission(p_restaurant_id uuid, p_permissions text[]) IS 'True when the current auth user is an enabled non-print_agent staff account whose restaurant_roles.permissions contains any of p_permissions. Sole capability check for staff RLS that must follow configurable permissions.';


--
-- Name: strip_deleted_print_station_from_menu_items(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.strip_deleted_print_station_from_menu_items() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  update public.menu_items
  set print_station_ids = array_remove(print_station_ids, old.id)
  where restaurant_id = old.restaurant_id
    and old.id = any (print_station_ids);
  return old;
end;
$$;


--
-- Name: sync_even_persons_to_result(jsonb, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sync_even_persons_to_result(p_persons jsonb, p_result jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  v_result jsonb := coalesce(p_result, '[]'::jsonb);
  v_persons jsonb := coalesce(p_persons, '[]'::jsonb);
  v_out jsonb := '[]'::jsonb;
  v_len integer;
  v_i integer;
  v_row jsonb;
  v_name text;
  v_party text;
begin
  if jsonb_typeof(v_result) <> 'array' then
    return '[]'::jsonb;
  end if;
  v_len := jsonb_array_length(v_result);
  for v_i in 0 .. v_len - 1 loop
    v_row := v_result -> v_i;
    v_name := btrim(coalesce(v_row ->> 'name', ''));
    if v_name = '' then
      v_name := btrim(coalesce(v_persons -> v_i ->> 'name', ''));
    end if;
    v_party := nullif(btrim(coalesce(v_row ->> 'party_id', '')), '');
    if v_party is null then
      v_party := nullif(btrim(coalesce(v_persons -> v_i ->> 'party_id', '')), '');
    end if;
    if v_party is null then
      v_party := gen_random_uuid()::text;
    end if;
    v_out := v_out || jsonb_build_array(
      jsonb_build_object('name', v_name, 'party_id', v_party)
    );
  end loop;
  return v_out;
end;
$$;


--
-- Name: sync_membership_login_name_from_identity(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sync_membership_login_name_from_identity() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  UPDATE public.restaurant_staff_accounts
     SET login_name = NEW.login_name
   WHERE user_id = NEW.user_id
     AND login_name IS DISTINCT FROM NEW.login_name;
  RETURN NEW;
END;
$$;


--
-- Name: sync_online_takeaway_orders_on_session_close(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sync_online_takeaway_orders_on_session_close() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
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


--
-- Name: sync_staff_identity_must_change_password(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sync_staff_identity_must_change_password() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
DECLARE
  next_flag boolean :=
    COALESCE(NEW.raw_user_meta_data -> 'must_change_password' = 'true'::jsonb, false);
BEGIN
  IF next_flag IS NOT DISTINCT FROM
     COALESCE(OLD.raw_user_meta_data -> 'must_change_password' = 'true'::jsonb, false) THEN
    RETURN NEW;
  END IF;

  UPDATE public.staff_identities
     SET must_change_password = next_flag
   WHERE user_id = NEW.id
     AND must_change_password IS DISTINCT FROM next_flag;
  RETURN NEW;
END;
$$;


--
-- Name: table_session_allows_checkout_signals(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.table_session_allows_checkout_signals(p_session_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1
    from public.table_sessions s
    where s.id = p_session_id
      and s.status in ('open', 'billing', 'closed')
  );
$$;


--
-- Name: FUNCTION table_session_allows_checkout_signals(p_session_id uuid); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.table_session_allows_checkout_signals(p_session_id uuid) IS 'SECURITY DEFINER: guest Realtime/SELECT on table_checkout_signals while session is open, billing, or closed (last-pay doorbell after close). Do not use for orders/rounds.';


--
-- Name: table_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.table_sessions (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    restaurant_id uuid NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    opened_at timestamp with time zone DEFAULT now() NOT NULL,
    closed_at timestamp with time zone,
    merge_into_session_id uuid,
    closed_reason text,
    table_id uuid NOT NULL,
    closed_by_user_id uuid,
    opened_by_user_id uuid,
    settled_payable_amount numeric,
    opened_by_name text,
    ordering_channel text DEFAULT 'dine_in'::text NOT NULL,
    sushi_round_cooldown_until timestamp with time zone,
    CONSTRAINT table_sessions_ordering_channel_check CHECK ((ordering_channel = ANY (ARRAY['dine_in'::text, 'takeaway'::text]))),
    CONSTRAINT table_sessions_status_check CHECK ((status = ANY (ARRAY['open'::text, 'billing'::text, 'closed'::text])))
);

ALTER TABLE ONLY public.table_sessions REPLICA IDENTITY FULL;


--
-- Name: COLUMN table_sessions.closed_by_user_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.table_sessions.closed_by_user_id IS 'Auth user who closed the session: checkout/settled/operational close, or merge operator when closed_reason=merged. Null for auto_nightly or legacy.';


--
-- Name: COLUMN table_sessions.opened_by_user_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.table_sessions.opened_by_user_id IS 'Supabase auth user who opened the session (waiter buffet / waiter order). Null for legacy sessions or guest-only paths.';


--
-- Name: COLUMN table_sessions.settled_payable_amount; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.table_sessions.settled_payable_amount IS 'Billable session payable written at settled checkout close (sumBillableSessionTotal). Null for operational closes and legacy rows.';


--
-- Name: COLUMN table_sessions.opened_by_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.table_sessions.opened_by_name IS 'Opener label stamped at session open (same ladder as resolveStaffOperatorDisplayName / Auth username). Board and history read this; do not re-resolve from opened_by_user_id for display.';


--
-- Name: COLUMN table_sessions.ordering_channel; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.table_sessions.ordering_channel IS 'Stamped at open: dine_in | takeaway. Sole source for menu price, print badge, revenue split after open.';


--
-- Name: COLUMN table_sessions.sushi_round_cooldown_until; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.table_sessions.sushi_round_cooldown_until IS 'Sushi table kitchen-send cooldown end; null = not cooling. Blocks submit/finalize only — not free-dish basket writes.';


--
-- Name: table_session_current_buffet_id(public.table_sessions); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.table_session_current_buffet_id(s public.table_sessions) RETURNS uuid
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  SELECT (it->>'buffet_id')::uuid
  FROM public.orders o
  CROSS JOIN LATERAL jsonb_array_elements(coalesce(o.items, '[]'::jsonb)) AS it
  WHERE o.session_id = s.id
    AND it->>'kind' = 'buffet_base'
    AND coalesce(it->>'item_status', '') <> 'voided'
    AND nullif(it->>'buffet_id', '') IS NOT NULL
  ORDER BY coalesce(it->>'added_at', '') DESC
  LIMIT 1;
$$;


--
-- Name: table_session_is_open_or_billing(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.table_session_is_open_or_billing(p_session_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.table_sessions s
    WHERE s.id = p_session_id
      AND s.status IN ('open', 'billing')
  );
$$;


--
-- Name: table_would_be_takeaway_channel(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.table_would_be_takeaway_channel(p_restaurant_id uuid, p_table_id uuid) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_flags jsonb;
  v_enabled boolean;
  v_in_group boolean;
begin
  select feature_flags into v_flags
  from public.restaurants
  where id = p_restaurant_id;
  v_enabled := coalesce((v_flags ->> 'takeaway_ordering')::boolean, false);
  if not v_enabled then
    return false;
  end if;

  select exists (
    select 1
    from public.restaurant_table_group_members m
    join public.restaurant_table_groups g on g.id = m.group_id
    where m.restaurant_id = p_restaurant_id
      and m.table_id = p_table_id
      and g.is_takeaway = true
  ) into v_in_group;

  return coalesce(v_in_group, false);
end;
$$;


--
-- Name: transfer_table_session(uuid, uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.transfer_table_session(p_restaurant_id uuid, p_from_table_id uuid, p_to_table_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_source_session public.table_sessions%rowtype;
  v_target_session_id uuid;
  v_target_display text;
begin
  if p_from_table_id = p_to_table_id then
    raise exception 'source and target table cannot be the same';
  end if;

  select display_name into v_target_display
  from public.get_active_restaurant_table(p_restaurant_id, p_to_table_id);
  if v_target_display is null then
    raise exception 'invalid target table';
  end if;

  if not exists (
    select 1 from public.get_active_restaurant_table(p_restaurant_id, p_from_table_id)
  ) then
    raise exception 'invalid source table';
  end if;

  select *
  into v_source_session
  from public.table_sessions
  where restaurant_id = p_restaurant_id
    and table_id = p_from_table_id
    and status in ('open', 'billing')
  order by opened_at desc
  limit 1
  for update;

  if not found then
    raise exception 'source table has no active session';
  end if;

  select id
  into v_target_session_id
  from public.table_sessions
  where restaurant_id = p_restaurant_id
    and table_id = p_to_table_id
    and status in ('open', 'billing')
  order by opened_at desc
  limit 1
  for update;

  if v_target_session_id is not null then
    raise exception 'target table already has active session';
  end if;

  update public.table_sessions
  set table_id = p_to_table_id
  where id = v_source_session.id;

  update public.orders
  set table_id = p_to_table_id,
      display_name = v_target_display,
      session_id = coalesce(session_id, v_source_session.id)
  where restaurant_id = p_restaurant_id
    and table_id = p_from_table_id
    and status in ('pending', 'cooking', 'done')
    and (session_id is null or session_id = v_source_session.id);

  update public.bill_splits
  set table_id = p_to_table_id,
      display_name = v_target_display,
      session_id = coalesce(session_id, v_source_session.id)
  where restaurant_id = p_restaurant_id
    and table_id = p_from_table_id
    and status in ('pending', 'confirmed', 'requested')
    and (session_id is null or session_id = v_source_session.id);

  return v_source_session.id;
end;
$$;


--
-- Name: transfer_table_session(uuid, uuid, uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.transfer_table_session(p_restaurant_id uuid, p_from_table_id uuid, p_to_table_id uuid, p_operator_user_id uuid DEFAULT NULL::uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_source_session public.table_sessions%rowtype;
  v_target_session_id uuid;
  v_target_display text;
  v_from_display text;
  v_operator_id uuid;
  v_source_takeaway boolean;
  v_target_takeaway boolean;
begin
  v_operator_id := coalesce(p_operator_user_id, auth.uid());
  perform public.assert_restaurant_session_operator(p_restaurant_id, v_operator_id);

  if p_from_table_id = p_to_table_id then
    raise exception 'source and target table cannot be the same';
  end if;

  select display_name into v_target_display
  from public.get_active_restaurant_table(p_restaurant_id, p_to_table_id);
  if v_target_display is null then
    raise exception 'invalid target table';
  end if;

  select display_name into v_from_display
  from public.get_active_restaurant_table(p_restaurant_id, p_from_table_id);
  if v_from_display is null then
    raise exception 'invalid source table';
  end if;

  select *
  into v_source_session
  from public.table_sessions
  where restaurant_id = p_restaurant_id
    and table_id = p_from_table_id
    and status in ('open', 'billing')
  order by opened_at desc
  limit 1
  for update;

  if not found then
    raise exception 'source table has no active session';
  end if;

  select id
  into v_target_session_id
  from public.table_sessions
  where restaurant_id = p_restaurant_id
    and table_id = p_to_table_id
    and status in ('open', 'billing')
  order by opened_at desc
  limit 1
  for update;

  if v_target_session_id is not null then
    raise exception 'target table already has active session';
  end if;

  v_source_takeaway := coalesce(v_source_session.ordering_channel, 'dine_in') = 'takeaway';
  v_target_takeaway := public.table_would_be_takeaway_channel(p_restaurant_id, p_to_table_id);
  if v_source_takeaway is distinct from v_target_takeaway then
    raise exception 'ordering_channel_mismatch';
  end if;

  update public.table_sessions
  set table_id = p_to_table_id
  where id = v_source_session.id;

  update public.orders
  set table_id = p_to_table_id,
      display_name = v_target_display,
      session_id = coalesce(session_id, v_source_session.id)
  where restaurant_id = p_restaurant_id
    and table_id = p_from_table_id
    and status in ('pending', 'cooking', 'done')
    and (session_id is null or session_id = v_source_session.id);

  update public.bill_splits
  set table_id = p_to_table_id,
      display_name = v_target_display,
      session_id = coalesce(session_id, v_source_session.id)
  where restaurant_id = p_restaurant_id
    and table_id = p_from_table_id
    and status in ('pending', 'confirmed', 'requested')
    and (session_id is null or session_id = v_source_session.id);

  update public.table_order_rounds
  set table_id = p_to_table_id,
      updated_at = now()
  where session_id = v_source_session.id
    and status in ('collecting', 'pending_confirm', 'cooldown', 'finalize_failed');

  insert into public.table_session_events (
    restaurant_id,
    session_id,
    event_type,
    occurred_at,
    operator_user_id,
    from_table_id,
    to_table_id,
    from_display_name,
    to_display_name
  ) values (
    p_restaurant_id,
    v_source_session.id,
    'transfer',
    now(),
    v_operator_id,
    p_from_table_id,
    p_to_table_id,
    v_from_display,
    v_target_display
  );

  return v_source_session.id;
end;
$$;


--
-- Name: upsert_bill_split_request(uuid, uuid, uuid, text, uuid[], text, jsonb, jsonb, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.upsert_bill_split_request(p_restaurant_id uuid, p_session_id uuid, p_table_id uuid, p_display_name text, p_order_ids uuid[], p_split_mode text, p_persons jsonb, p_result jsonb, p_total_amount numeric) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_session public.table_sessions%rowtype;
  v_existing public.bill_splits%rowtype;
  v_next_result jsonb;
  v_bill_split_id uuid;
begin
  if p_session_id is null or p_table_id is null or p_display_name is null or btrim(p_display_name) = '' then
    return jsonb_build_object('ok', false, 'code', 'invalid_request');
  end if;

  select *
  into v_session
  from public.table_sessions
  where id = p_session_id
    and restaurant_id = p_restaurant_id
    and table_id = p_table_id
    and status in ('open', 'billing');

  if not found then
    return jsonb_build_object('ok', false, 'code', 'no_active_session');
  end if;

  perform pg_advisory_xact_lock(hashtext(p_session_id::text));

  select *
  into v_session
  from public.table_sessions
  where id = p_session_id
    and restaurant_id = p_restaurant_id
  for update;

  if v_session.status not in ('open', 'billing') then
    return jsonb_build_object('ok', false, 'code', 'no_active_session');
  end if;

  select *
  into v_existing
  from public.bill_splits
  where restaurant_id = p_restaurant_id
    and session_id = p_session_id
    and status in ('pending', 'confirmed', 'requested')
  order by created_at desc
  limit 1
  for update;

  v_next_result := public.merge_split_result_paid(p_result, v_existing.result);

  if v_existing.id is not null then
    update public.bill_splits
    set
      table_id = p_table_id,
      display_name = p_display_name,
      order_ids = coalesce(p_order_ids, '{}'::uuid[]),
      split_mode = p_split_mode,
      persons = coalesce(p_persons, '[]'::jsonb),
      result = v_next_result,
      total_amount = p_total_amount,
      status = 'requested'
    where id = v_existing.id;

    v_bill_split_id := v_existing.id;
  else
    begin
      insert into public.bill_splits (
        restaurant_id,
        session_id,
        table_id,
        display_name,
        order_ids,
        split_mode,
        persons,
        result,
        total_amount,
        status
      ) values (
        p_restaurant_id,
        p_session_id,
        p_table_id,
        p_display_name,
        coalesce(p_order_ids, '{}'::uuid[]),
        p_split_mode,
        coalesce(p_persons, '[]'::jsonb),
        v_next_result,
        p_total_amount,
        'requested'
      )
      returning id into v_bill_split_id;
    exception
      when unique_violation then
        select *
        into v_existing
        from public.bill_splits
        where restaurant_id = p_restaurant_id
          and session_id = p_session_id
          and status in ('pending', 'confirmed', 'requested')
        order by created_at desc
        limit 1
        for update;

        if not found then
          return jsonb_build_object('ok', false, 'code', 'upsert_failed', 'message', 'unique_violation_without_row');
        end if;

        v_next_result := public.merge_split_result_paid(p_result, v_existing.result);

        update public.bill_splits
        set
          table_id = p_table_id,
          display_name = p_display_name,
          order_ids = coalesce(p_order_ids, '{}'::uuid[]),
          split_mode = p_split_mode,
          persons = coalesce(p_persons, '[]'::jsonb),
          result = v_next_result,
          total_amount = p_total_amount,
          status = 'requested'
        where id = v_existing.id;

        v_bill_split_id := v_existing.id;
    end;
  end if;

  update public.table_sessions
  set status = 'billing'
  where id = p_session_id
    and status in ('open', 'billing');

  return jsonb_build_object(
    'ok', true,
    'bill_split_id', v_bill_split_id,
    'result', v_next_result,
    'total_amount', p_total_amount
  );
exception
  when others then
    return jsonb_build_object(
      'ok', false,
      'code', 'upsert_failed',
      'message', sqlerrm
    );
end;
$$;


--
-- Name: upsert_bill_split_request(uuid, uuid, uuid, text, uuid[], text, jsonb, jsonb, numeric, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.upsert_bill_split_request(p_restaurant_id uuid, p_session_id uuid, p_table_id uuid, p_display_name text, p_order_ids uuid[], p_split_mode text, p_persons jsonb, p_result jsonb, p_total_amount numeric, p_customer_nif text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_session public.table_sessions%rowtype;
  v_existing public.bill_splits%rowtype;
  v_next_result jsonb;
  v_next_persons jsonb;
  v_bill_split_id uuid;
  v_customer_nif text;
  v_discount_rate numeric := 0;
  v_ledger_count integer := 0;
  v_existing_len integer := 0;
  v_incoming_len integer := 0;
  v_wt_party_id text;
  v_split_mode text;
begin
  if p_session_id is null or p_table_id is null or p_display_name is null or btrim(p_display_name) = '' then
    return jsonb_build_object('ok', false, 'code', 'invalid_request');
  end if;

  v_customer_nif := nullif(btrim(coalesce(p_customer_nif, '')), '');

  if p_split_mode = 'custom'
    and jsonb_array_length(coalesce(p_result, '[]'::jsonb)) = 1
    and lower(btrim(coalesce(p_result->0->>'name', ''))) in (
      'total', '总计', '__whole_table__', '整桌', 'guest 1'
    )
  then
    p_split_mode := 'whole_table';
  end if;

  if p_split_mode = 'whole_table' then
    -- Keep/stamp party_id (ledger attribution). Do not rebuild name/amount/paid only.
    v_wt_party_id := nullif(btrim(coalesce(
      p_result->0->>'party_id',
      p_persons->0->>'party_id',
      ''
    )), '');
    if v_wt_party_id is null then
      v_wt_party_id := gen_random_uuid()::text;
    end if;
    p_persons := jsonb_build_array(jsonb_build_object(
      'name', '__whole_table__',
      'party_id', v_wt_party_id
    ));
    p_result := jsonb_build_array(
      jsonb_build_object(
        'name', '__whole_table__',
        'amount', coalesce((p_result->0->>'amount')::numeric, p_total_amount),
        'paid', coalesce((p_result->0->>'paid')::boolean, false),
        'party_id', v_wt_party_id
      )
    );
  end if;

  if p_split_mode not in ('whole_table', 'even', 'by_item', 'custom') then
    return jsonb_build_object('ok', false, 'code', 'invalid_split');
  end if;

  if p_split_mode = 'whole_table'
    and jsonb_array_length(coalesce(p_result, '[]'::jsonb)) <> 1
  then
    return jsonb_build_object('ok', false, 'code', 'invalid_split');
  end if;

  if p_split_mode = 'custom'
    and jsonb_array_length(coalesce(p_result, '[]'::jsonb)) < 2
  then
    return jsonb_build_object('ok', false, 'code', 'invalid_split');
  end if;

  select *
  into v_session
  from public.table_sessions
  where id = p_session_id
    and restaurant_id = p_restaurant_id
    and table_id = p_table_id
    and status in ('open', 'billing');

  if not found then
    return jsonb_build_object('ok', false, 'code', 'no_active_session');
  end if;

  perform pg_advisory_xact_lock(hashtext(p_session_id::text));

  select *
  into v_session
  from public.table_sessions
  where id = p_session_id
    and restaurant_id = p_restaurant_id
  for update;

  if v_session.status not in ('open', 'billing') then
    return jsonb_build_object('ok', false, 'code', 'no_active_session');
  end if;

  select count(*)::integer
  into v_ledger_count
  from public.session_collected_payments
  where restaurant_id = p_restaurant_id
    and session_id = p_session_id;

  select *
  into v_existing
  from public.bill_splits
  where restaurant_id = p_restaurant_id
    and session_id = p_session_id
    and status in ('pending', 'confirmed', 'requested')
  order by created_at desc
  limit 1
  for update;

  if v_ledger_count > 0 and v_existing.id is not null then
    v_split_mode := coalesce(v_existing.split_mode, p_split_mode);
    -- Even: compare against authoritative (persons-preferring) length after prior repair.
    v_existing_len := case
      when v_split_mode = 'even'
        and jsonb_array_length(coalesce(v_existing.persons, '[]'::jsonb)) > 0
        and jsonb_array_length(coalesce(v_existing.persons, '[]'::jsonb))
          <> jsonb_array_length(coalesce(v_existing.result, '[]'::jsonb))
      then jsonb_array_length(coalesce(v_existing.persons, '[]'::jsonb))
      else jsonb_array_length(coalesce(v_existing.result, '[]'::jsonb))
    end;
    v_incoming_len := jsonb_array_length(coalesce(p_result, '[]'::jsonb));
    if v_existing_len > 0
      and v_incoming_len > 0
      and v_incoming_len <> v_existing_len
      and v_split_mode in ('even', 'custom', 'whole_table')
    then
      return jsonb_build_object('ok', false, 'code', 'split_shape_locked');
    end if;

    if v_split_mode = 'by_item' then
      v_next_result := public.merge_by_item_split_result_with_ledger(p_result, v_existing.result);
    elsif v_split_mode = 'even' then
      v_next_result := public.merge_even_split_result_with_ledger(p_result, v_existing.result);
    else
      v_next_result := public.merge_split_result_with_ledger(p_result, v_existing.result);
    end if;
  else
    v_next_result := public.merge_split_result_paid(p_result, v_existing.result);
  end if;

  v_discount_rate := coalesce(v_existing.discount_rate, 0);
  v_next_result := public.reconcile_split_result_paid_from_ledger(
    v_next_result,
    p_restaurant_id,
    p_session_id,
    p_total_amount,
    v_discount_rate
  );

  v_next_persons := coalesce(p_persons, '[]'::jsonb);
  if p_split_mode = 'even' then
    v_next_persons := public.sync_even_persons_to_result(v_next_persons, v_next_result);
    -- Ensure every result seat has party_id (stamp from synced persons).
    v_next_result := (
      select coalesce(jsonb_agg(
        (v_next_result -> (ord - 1)) || jsonb_build_object(
          'party_id', coalesce(
            nullif(btrim(coalesce(v_next_result -> (ord - 1) ->> 'party_id', '')), ''),
            v_next_persons -> (ord - 1) ->> 'party_id'
          )
        )
      ), '[]'::jsonb)
      from generate_series(1, jsonb_array_length(v_next_result)) as ord
    );
  end if;

  if v_existing.id is not null then
    update public.bill_splits
    set
      table_id = p_table_id,
      display_name = p_display_name,
      order_ids = coalesce(p_order_ids, '{}'::uuid[]),
      split_mode = p_split_mode,
      persons = v_next_persons,
      result = v_next_result,
      total_amount = p_total_amount,
      customer_nif = v_customer_nif,
      status = 'requested'
    where id = v_existing.id;

    v_bill_split_id := v_existing.id;
  else
    begin
      insert into public.bill_splits (
        restaurant_id,
        session_id,
        table_id,
        display_name,
        order_ids,
        split_mode,
        persons,
        result,
        total_amount,
        customer_nif,
        status
      ) values (
        p_restaurant_id,
        p_session_id,
        p_table_id,
        p_display_name,
        coalesce(p_order_ids, '{}'::uuid[]),
        p_split_mode,
        v_next_persons,
        v_next_result,
        p_total_amount,
        v_customer_nif,
        'requested'
      )
      returning id into v_bill_split_id;
    exception
      when unique_violation then
        select *
        into v_existing
        from public.bill_splits
        where restaurant_id = p_restaurant_id
          and session_id = p_session_id
          and status in ('pending', 'confirmed', 'requested')
        order by created_at desc
        limit 1
        for update;

        if not found then
          return jsonb_build_object('ok', false, 'code', 'upsert_failed', 'message', 'unique_violation_without_row');
        end if;

        if v_ledger_count > 0 then
          v_split_mode := coalesce(v_existing.split_mode, p_split_mode);
          v_existing_len := case
            when v_split_mode = 'even'
              and jsonb_array_length(coalesce(v_existing.persons, '[]'::jsonb)) > 0
              and jsonb_array_length(coalesce(v_existing.persons, '[]'::jsonb))
                <> jsonb_array_length(coalesce(v_existing.result, '[]'::jsonb))
            then jsonb_array_length(coalesce(v_existing.persons, '[]'::jsonb))
            else jsonb_array_length(coalesce(v_existing.result, '[]'::jsonb))
          end;
          v_incoming_len := jsonb_array_length(coalesce(p_result, '[]'::jsonb));
          if v_existing_len > 0
            and v_incoming_len > 0
            and v_incoming_len <> v_existing_len
            and v_split_mode in ('even', 'custom', 'whole_table')
          then
            return jsonb_build_object('ok', false, 'code', 'split_shape_locked');
          end if;

          if v_split_mode = 'by_item' then
            v_next_result := public.merge_by_item_split_result_with_ledger(p_result, v_existing.result);
          elsif v_split_mode = 'even' then
            v_next_result := public.merge_even_split_result_with_ledger(p_result, v_existing.result);
          else
            v_next_result := public.merge_split_result_with_ledger(p_result, v_existing.result);
          end if;
        else
          v_next_result := public.merge_split_result_paid(p_result, v_existing.result);
        end if;

        v_discount_rate := coalesce(v_existing.discount_rate, 0);
        v_next_result := public.reconcile_split_result_paid_from_ledger(
          v_next_result,
          p_restaurant_id,
          p_session_id,
          p_total_amount,
          v_discount_rate
        );

        v_next_persons := coalesce(p_persons, '[]'::jsonb);
        if p_split_mode = 'even' then
          v_next_persons := public.sync_even_persons_to_result(v_next_persons, v_next_result);
          v_next_result := (
            select coalesce(jsonb_agg(
              (v_next_result -> (ord - 1)) || jsonb_build_object(
                'party_id', coalesce(
                  nullif(btrim(coalesce(v_next_result -> (ord - 1) ->> 'party_id', '')), ''),
                  v_next_persons -> (ord - 1) ->> 'party_id'
                )
              )
            ), '[]'::jsonb)
            from generate_series(1, jsonb_array_length(v_next_result)) as ord
          );
        end if;

        update public.bill_splits
        set
          table_id = p_table_id,
          display_name = p_display_name,
          order_ids = coalesce(p_order_ids, '{}'::uuid[]),
          split_mode = p_split_mode,
          persons = v_next_persons,
          result = v_next_result,
          total_amount = p_total_amount,
          customer_nif = v_customer_nif,
          status = 'requested'
        where id = v_existing.id;

        v_bill_split_id := v_existing.id;
    end;
  end if;

  if p_split_mode in ('whole_table', 'even') then
    update public.table_sessions
    set status = 'billing'
    where id = p_session_id
      and status = 'open';
  end if;

  return jsonb_build_object(
    'ok', true,
    'bill_split_id', v_bill_split_id,
    'result', v_next_result,
    'total_amount', p_total_amount
  );
exception
  when others then
    return jsonb_build_object(
      'ok', false,
      'code', 'upsert_failed',
      'message', sqlerrm
    );
end;
$$;


--
-- Name: upsert_table_order_round_line(uuid, uuid, uuid, uuid, uuid, integer, text, text, integer, integer, integer, boolean, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.upsert_table_order_round_line(p_restaurant_id uuid, p_session_id uuid, p_table_id uuid, p_guest_client_id uuid, p_menu_item_id uuid, p_qty integer, p_note text, p_qty_mode text, p_live_guest_count integer, p_per_person_round_cap integer, p_session_ordered_qty integer, p_apply_meal_limit boolean, p_per_person_meal_limit integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_note text;
  v_mode text;
  v_round public.table_order_rounds%ROWTYPE;
  v_existing public.table_order_round_lines%ROWTYPE;
  v_line public.table_order_round_lines%ROWTYPE;
  v_base integer;
  v_next integer;
  v_other_round integer;
  v_meal_other integer;
  v_round_cap integer;
  v_meal_cap integer;
  v_now timestamptz := now();
  v_use_round boolean := false;
BEGIN
  IF p_qty IS NULL OR p_qty < 1 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_qty');
  END IF;
  IF p_live_guest_count IS NULL OR p_live_guest_count < 1 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'guest_count_required');
  END IF;
  IF p_per_person_round_cap IS NULL OR p_per_person_round_cap < 1 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_qty');
  END IF;

  v_mode := lower(coalesce(p_qty_mode, 'set'));
  IF v_mode NOT IN ('set', 'add') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_qty');
  END IF;

  v_note := left(trim(coalesce(p_note, '')), 120);

  -- Settle may return cooldown_active (session clock still running) — writes still allowed.
  PERFORM public.settle_expired_table_order_round_cooldown(p_session_id);

  SELECT *
  INTO v_round
  FROM public.table_order_rounds
  WHERE session_id = p_session_id
    AND status IN ('collecting', 'pending_confirm', 'finalize_failed')
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    IF v_round.status = 'finalize_failed' THEN
      RETURN jsonb_build_object('ok', false, 'error', 'round_basket_locked');
    ELSIF v_round.status IN ('collecting', 'pending_confirm') THEN
      v_use_round := true;
    END IF;
  END IF;

  IF NOT v_use_round THEN
    INSERT INTO public.table_order_rounds (
      restaurant_id,
      session_id,
      table_id,
      status,
      guest_count_snapshot,
      per_person_cap,
      created_at,
      updated_at
    ) VALUES (
      p_restaurant_id,
      p_session_id,
      p_table_id,
      'collecting',
      p_live_guest_count,
      p_per_person_round_cap,
      v_now,
      v_now
    )
    RETURNING * INTO v_round;
  END IF;

  SELECT *
  INTO v_existing
  FROM public.table_order_round_lines
  WHERE round_id = v_round.id
    AND menu_item_id = p_menu_item_id
    AND guest_client_id = p_guest_client_id
    AND note = v_note
  LIMIT 1;

  v_base := CASE WHEN FOUND THEN greatest(0, floor(v_existing.qty)::int) ELSE 0 END;
  v_next := CASE WHEN v_mode = 'add' THEN v_base + p_qty ELSE p_qty END;
  IF v_next < 1 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_qty');
  END IF;

  SELECT coalesce(sum(greatest(0, floor(l.qty)::int)), 0)
  INTO v_other_round
  FROM public.table_order_round_lines l
  WHERE l.round_id = v_round.id
    AND NOT (
      l.menu_item_id = p_menu_item_id
      AND l.guest_client_id = p_guest_client_id
      AND l.note = v_note
    );

  v_round_cap := p_per_person_round_cap * p_live_guest_count;
  IF v_other_round + v_next > v_round_cap THEN
    RETURN jsonb_build_object('ok', false, 'error', 'round_cap_exceeded');
  END IF;

  IF p_apply_meal_limit THEN
    IF p_per_person_meal_limit IS NULL OR p_per_person_meal_limit < 1 THEN
      RETURN jsonb_build_object('ok', false, 'error', 'over_limit_price_missing');
    END IF;
    SELECT coalesce(sum(greatest(0, floor(l.qty)::int)), 0)
    INTO v_meal_other
    FROM public.table_order_round_lines l
    WHERE l.round_id = v_round.id
      AND l.menu_item_id = p_menu_item_id
      AND NOT (
        l.guest_client_id = p_guest_client_id
        AND l.note = v_note
      );
    v_meal_other := greatest(0, coalesce(p_session_ordered_qty, 0)) + v_meal_other;
    v_meal_cap := p_per_person_meal_limit * p_live_guest_count;
    IF v_meal_other + v_next > v_meal_cap THEN
      RETURN jsonb_build_object('ok', false, 'error', 'per_person_limit_exceeded');
    END IF;
  END IF;

  IF v_existing.id IS NOT NULL THEN
    UPDATE public.table_order_round_lines
    SET qty = v_next,
        note = v_note
    WHERE id = v_existing.id
    RETURNING * INTO v_line;
  ELSE
    INSERT INTO public.table_order_round_lines (
      round_id,
      menu_item_id,
      qty,
      guest_client_id,
      note
    ) VALUES (
      v_round.id,
      p_menu_item_id,
      v_next,
      p_guest_client_id,
      v_note
    )
    RETURNING * INTO v_line;
  END IF;

  RETURN jsonb_build_object('ok', true, 'line', to_jsonb(v_line));
END;
$$;


--
-- Name: FUNCTION upsert_table_order_round_line(p_restaurant_id uuid, p_session_id uuid, p_table_id uuid, p_guest_client_id uuid, p_menu_item_id uuid, p_qty integer, p_note text, p_qty_mode text, p_live_guest_count integer, p_per_person_round_cap integer, p_session_ordered_qty integer, p_apply_meal_limit boolean, p_per_person_meal_limit integer); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.upsert_table_order_round_line(p_restaurant_id uuid, p_session_id uuid, p_table_id uuid, p_guest_client_id uuid, p_menu_item_id uuid, p_qty integer, p_note text, p_qty_mode text, p_live_guest_count integer, p_per_person_round_cap integer, p_session_ordered_qty integer, p_apply_meal_limit boolean, p_per_person_meal_limit integer) IS 'Sole guest round-line upsert: settle session kitchen cooldown (does not block write) + session lock + FOR UPDATE; round cap + optional meal free cap.';


--
-- Name: validate_menu_blocked_availability(uuid, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.validate_menu_blocked_availability(p_restaurant_id uuid, p_entries jsonb) RETURNS jsonb
    LANGUAGE plpgsql STABLE
    SET search_path TO 'public'
    AS $$
DECLARE
  v_entry jsonb;
  v_kind text;
  v_slot_id uuid;
  v_result jsonb := '[]'::jsonb;
  v_seen text[] := ARRAY[]::text[];
  v_key text;
BEGIN
  IF p_entries IS NULL THEN
    RETURN NULL;
  END IF;
  IF jsonb_typeof(p_entries) <> 'array' THEN
    RAISE EXCEPTION 'invalid_blocked_availability';
  END IF;

  FOR v_entry IN SELECT value FROM jsonb_array_elements(p_entries) LOOP
    IF jsonb_typeof(v_entry) <> 'object' THEN
      RAISE EXCEPTION 'invalid_blocked_availability';
    END IF;
    v_kind := v_entry->>'calendar_kind';
    IF v_kind NOT IN ('weekday', 'weekend', 'holiday') THEN
      RAISE EXCEPTION 'invalid_blocked_availability';
    END IF;
    BEGIN
      v_slot_id := nullif(v_entry->>'time_slot_id', '')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'invalid_blocked_availability';
    END;
    IF v_slot_id IS NULL THEN
      RAISE EXCEPTION 'invalid_blocked_availability';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.buffet_time_slots s
      WHERE s.restaurant_id = p_restaurant_id AND s.id = v_slot_id
    ) THEN
      RAISE EXCEPTION 'invalid_blocked_availability';
    END IF;

    v_key := v_kind || ':' || v_slot_id::text;
    IF NOT (v_key = ANY (v_seen)) THEN
      v_seen := v_seen || v_key;
      v_result := v_result || jsonb_build_array(
        jsonb_build_object('calendar_kind', v_kind, 'time_slot_id', v_slot_id::text)
      );
    END IF;
  END LOOP;

  RETURN v_result;
END;
$$;


--
-- Name: validate_online_takeaway_order_table_session(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.validate_online_takeaway_order_table_session() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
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


--
-- Name: void_active_buffet_lines_in_items(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.void_active_buffet_lines_in_items(p_items jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    AS $$
declare
  v_now text := to_char(timezone('utc', now()), 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"');
begin
  return coalesce((
    select jsonb_agg(
      case
        when elem->>'kind' = 'buffet_base'
             and coalesce(elem->>'item_status', 'pending') <> 'voided'
        then elem || jsonb_build_object('item_status', 'voided', 'voided_at', v_now)
        else elem
      end
    )
    from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) elem
  ), '[]'::jsonb);
end;
$$;


--
-- Name: void_all_line_items_for_forced_close(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.void_all_line_items_for_forced_close(p_items jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  v_now text := to_char(timezone('utc', now()), 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"');
  v_after_buffet jsonb;
begin
  v_after_buffet := public.void_active_buffet_lines_in_items(coalesce(p_items, '[]'::jsonb));
  return coalesce((
    select jsonb_agg(
      case
        when coalesce(elem->>'kind', '') <> 'buffet_base'
             and coalesce(elem->>'item_status', 'pending') <> 'voided'
        then elem || jsonb_build_object('item_status', 'voided', 'voided_at', v_now)
        else elem
      end
    )
    from jsonb_array_elements(v_after_buffet) as elem
  ), '[]'::jsonb);
end;
$$;


--
-- Name: analytics_daily_menu_item_consumption; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.analytics_daily_menu_item_consumption (
    restaurant_id uuid NOT NULL,
    business_date date NOT NULL,
    menu_item_id text NOT NULL,
    item_code text,
    name_pt text NOT NULL,
    name_en text,
    name_zh text,
    consumed_quantity numeric(12,3) DEFAULT 0 NOT NULL,
    amount numeric(12,2) DEFAULT 0 NOT NULL,
    sealed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT analytics_daily_menu_item_consumption_amount_nonnegative CHECK ((amount >= (0)::numeric)),
    CONSTRAINT analytics_daily_menu_item_consumption_qty_nonnegative CHECK ((consumed_quantity >= (0)::numeric))
);


--
-- Name: TABLE analytics_daily_menu_item_consumption; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.analytics_daily_menu_item_consumption IS 'Sealed Lisbon-day full menu-item consumption by qty; sole source for value-analytics dish ranking windows.';


--
-- Name: analytics_daily_menu_item_stats; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.analytics_daily_menu_item_stats (
    restaurant_id uuid NOT NULL,
    business_date date NOT NULL,
    rank smallint NOT NULL,
    item_id text NOT NULL,
    name_pt text NOT NULL,
    name_en text,
    name_zh text,
    consumed_quantity numeric(12,3) DEFAULT 0 NOT NULL,
    amount numeric(12,2) DEFAULT 0 NOT NULL,
    sealed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT analytics_daily_menu_item_stats_amount_nonnegative CHECK ((amount >= (0)::numeric)),
    CONSTRAINT analytics_daily_menu_item_stats_qty_nonnegative CHECK ((consumed_quantity >= (0)::numeric)),
    CONSTRAINT analytics_daily_menu_item_stats_rank_range CHECK (((rank >= 1) AND (rank <= 10)))
);


--
-- Name: TABLE analytics_daily_menu_item_stats; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.analytics_daily_menu_item_stats IS 'Sealed Lisbon-day top menu items by consumed quantity (max 10 ranks); written with analytics_daily_restaurant_stats.';


--
-- Name: analytics_daily_restaurant_stats; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.analytics_daily_restaurant_stats (
    restaurant_id uuid NOT NULL,
    business_date date NOT NULL,
    revenue numeric(12,2) DEFAULT 0 NOT NULL,
    adult_count integer DEFAULT 0 NOT NULL,
    child_count integer DEFAULT 0 NOT NULL,
    customer_count integer DEFAULT 0 NOT NULL,
    qualifying_session_count integer DEFAULT 0 NOT NULL,
    sealed_at timestamp with time zone DEFAULT now() NOT NULL,
    computed_at timestamp with time zone DEFAULT now() NOT NULL,
    dine_in_revenue numeric DEFAULT 0 NOT NULL,
    takeaway_revenue numeric DEFAULT 0 NOT NULL,
    CONSTRAINT analytics_daily_restaurant_stats_counts_nonnegative CHECK (((adult_count >= 0) AND (child_count >= 0) AND (customer_count >= 0) AND (qualifying_session_count >= 0)))
);


--
-- Name: TABLE analytics_daily_restaurant_stats; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.analytics_daily_restaurant_stats IS 'Sealed Lisbon-day value-analytics metrics; today is computed live and not stored here until sealed.';


--
-- Name: COLUMN analytics_daily_restaurant_stats.dine_in_revenue; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.analytics_daily_restaurant_stats.dine_in_revenue IS 'Portion of revenue from sessions with ordering_channel=dine_in (legacy rows treated as dine_in).';


--
-- Name: COLUMN analytics_daily_restaurant_stats.takeaway_revenue; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.analytics_daily_restaurant_stats.takeaway_revenue IS 'Portion of revenue from sessions with ordering_channel=takeaway.';


--
-- Name: bill_split_ticket_calls; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.bill_split_ticket_calls (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    session_id uuid NOT NULL,
    bill_split_id uuid NOT NULL,
    ticket_key text NOT NULL,
    name text DEFAULT ''::text NOT NULL,
    client_id uuid,
    state text NOT NULL,
    called_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT bill_split_ticket_calls_state_check CHECK ((state = ANY (ARRAY['called'::text, 'unlocked'::text])))
);


--
-- Name: TABLE bill_split_ticket_calls; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.bill_split_ticket_calls IS 'Per-ticket call/unlock state for individual-checkout sessions. client_id = guest phone (never exposed to guests).';


--
-- Name: bill_sync_jobs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.bill_sync_jobs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    request_id uuid NOT NULL,
    source_system text DEFAULT 'farvoo'::text NOT NULL,
    source_sale_id uuid NOT NULL,
    table_display_name text NOT NULL,
    payload jsonb NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    error_code text,
    error_message text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    document_id text,
    invoice_no text,
    ticket_id uuid,
    consulta_session_id uuid,
    CONSTRAINT bill_sync_jobs_source_system_check CHECK ((source_system = 'farvoo'::text)),
    CONSTRAINT bill_sync_jobs_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'processing'::text, 'succeeded'::text, 'failed'::text]))),
    CONSTRAINT bill_sync_jobs_ticket_or_consulta CHECK (((ticket_id IS NULL) OR (consulta_session_id IS NULL)))
);

ALTER TABLE ONLY public.bill_sync_jobs REPLICA IDENTITY FULL;


--
-- Name: TABLE bill_sync_jobs; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.bill_sync_jobs IS 'Hang-queue for Farvoo→fiscal bill-sync drafts; Agent pulls via agentjwt + Realtime on this table.';


--
-- Name: COLUMN bill_sync_jobs.document_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.bill_sync_jobs.document_id IS 'Agent fiscal invoices.id after auto_issue success; sole cloud key for reprint.';


--
-- Name: COLUMN bill_sync_jobs.invoice_no; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.bill_sync_jobs.invoice_no IS 'Agent invoice_no copy after auto_issue success (display / toast).';


--
-- Name: COLUMN bill_sync_jobs.consulta_session_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.bill_sync_jobs.consulta_session_id IS 'Set on pre-bill (CM) jobs only: the meal whose bill is printed.';


--
-- Name: buffet_calendar_overrides; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.buffet_calendar_overrides (
    restaurant_id uuid NOT NULL,
    on_date date NOT NULL,
    kind text NOT NULL,
    CONSTRAINT buffet_calendar_overrides_kind_check CHECK ((kind = ANY (ARRAY['holiday'::text, 'special'::text])))
);

ALTER TABLE ONLY public.buffet_calendar_overrides REPLICA IDENTITY FULL;


--
-- Name: buffet_price_rules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.buffet_price_rules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    buffet_id uuid NOT NULL,
    time_slot_id uuid NOT NULL,
    calendar_kind text NOT NULL,
    valid_from date NOT NULL,
    valid_to date,
    adult_price numeric(10,2) NOT NULL,
    child_price numeric(10,2) NOT NULL,
    priority integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    adult_enabled boolean DEFAULT true NOT NULL,
    child_enabled boolean DEFAULT true NOT NULL,
    CONSTRAINT buffet_price_rules_calendar_kind_check CHECK ((calendar_kind = ANY (ARRAY['weekday'::text, 'weekend'::text, 'holiday'::text, 'special'::text]))),
    CONSTRAINT buffet_price_rules_side_enabled CHECK ((adult_enabled OR child_enabled)),
    CONSTRAINT buffet_price_rules_valid_range CHECK (((valid_to IS NULL) OR (valid_to >= valid_from)))
);

ALTER TABLE ONLY public.buffet_price_rules REPLICA IDENTITY FULL;


--
-- Name: COLUMN buffet_price_rules.adult_enabled; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.buffet_price_rules.adult_enabled IS 'Whether this rule sells adult seats; disabled side headcount must be 0 (price kept, not shown).';


--
-- Name: COLUMN buffet_price_rules.child_enabled; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.buffet_price_rules.child_enabled IS 'Whether this rule sells child seats; disabled side headcount must be 0 (price kept, not shown).';


--
-- Name: buffet_time_slots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.buffet_time_slots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    name text NOT NULL,
    start_time time without time zone NOT NULL,
    end_time time without time zone NOT NULL,
    weekdays integer[] DEFAULT ARRAY[0, 1, 2, 3, 4, 5, 6] NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    name_pt text,
    name_en text,
    name_zh text
);

ALTER TABLE ONLY public.buffet_time_slots REPLICA IDENTITY FULL;


--
-- Name: buffets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.buffets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    name text NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    description text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    vat_rate numeric(5,2) DEFAULT 13 NOT NULL,
    min_guest_count integer DEFAULT 0 NOT NULL,
    name_pt text,
    name_en text,
    name_zh text,
    CONSTRAINT buffets_description_length CHECK (((description IS NULL) OR (char_length(description) <= 40))),
    CONSTRAINT buffets_min_guest_count_range CHECK (((min_guest_count >= 0) AND (min_guest_count <= 99))),
    CONSTRAINT buffets_vat_rate_range CHECK (((vat_rate >= (0)::numeric) AND (vat_rate <= (100)::numeric)))
);

ALTER TABLE ONLY public.buffets REPLICA IDENTITY FULL;


--
-- Name: COLUMN buffets.vat_rate; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.buffets.vat_rate IS 'VAT / IVA rate in percent for buffet headcount lines (e.g. 13). Required; default 13.';


--
-- Name: COLUMN buffets.min_guest_count; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.buffets.min_guest_count IS 'Minimum adults+children headcount to open / keep this buffet on a table (0 = no minimum).';


--
-- Name: cash_drawer_jobs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cash_drawer_jobs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    session_id uuid,
    collected_payment_id uuid,
    status text DEFAULT 'pending'::text NOT NULL,
    error_code text,
    error_message text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    CONSTRAINT cash_drawer_jobs_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'processing'::text, 'succeeded'::text, 'failed'::text, 'expired'::text])))
);

ALTER TABLE ONLY public.cash_drawer_jobs REPLICA IDENTITY FULL;


--
-- Name: TABLE cash_drawer_jobs; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.cash_drawer_jobs IS 'Short-TTL hang-queue: CASH collect → Agent kick via CashDrawerKickBytes; never blocks payment.';


--
-- Name: chain_owner_accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.chain_owner_accounts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    display_name text NOT NULL,
    disabled_at timestamp with time zone,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    login_name text
);


--
-- Name: chain_owner_link_codes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.chain_owner_link_codes (
    owner_user_id uuid NOT NULL,
    code_hash text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: chain_owner_links; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.chain_owner_links (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    owner_user_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_used_at timestamp with time zone,
    revoked_at timestamp with time zone
);


--
-- Name: chain_owner_restaurants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.chain_owner_restaurants (
    owner_user_id uuid NOT NULL,
    restaurant_id uuid NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: chain_synced_days; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.chain_synced_days (
    restaurant_id uuid NOT NULL,
    business_date date NOT NULL,
    source_at timestamp with time zone NOT NULL,
    synced_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: checkout_invoice_tickets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.checkout_invoice_tickets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    session_id uuid NOT NULL,
    bill_split_id uuid NOT NULL,
    party_id uuid,
    lines jsonb NOT NULL,
    gross_before_discount numeric NOT NULL,
    discount_total numeric NOT NULL,
    gross_total numeric NOT NULL,
    payment_method text NOT NULL,
    payment_lines jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT checkout_invoice_tickets_adds_up CHECK (public.checkout_invoice_ticket_adds_up(lines, gross_before_discount, discount_total, gross_total, payment_lines)),
    CONSTRAINT checkout_invoice_tickets_gross_total_check CHECK ((gross_total > (0)::numeric)),
    CONSTRAINT checkout_invoice_tickets_payment_method_check CHECK ((payment_method = ANY (ARRAY['CASH'::text, 'MULTIBANCO'::text, 'MIXED'::text])))
);


--
-- Name: TABLE checkout_invoice_tickets; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.checkout_invoice_tickets IS 'What one collection paid for. Written only by the confirm payment functions; money never changes afterwards.';


--
-- Name: COLUMN checkout_invoice_tickets.party_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.checkout_invoice_tickets.party_id IS 'Seat that paid; null for the whole table or several seats collected together.';


--
-- Name: dish_feedback; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dish_feedback (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    session_id uuid NOT NULL,
    order_id uuid NOT NULL,
    menu_item_id uuid NOT NULL,
    vote text NOT NULL,
    reasons text[] DEFAULT '{}'::text[] NOT NULL,
    comment text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT dish_feedback_vote_check CHECK ((vote = ANY (ARRAY['up'::text, 'down'::text])))
);


--
-- Name: feedback_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.feedback_sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    session_id uuid NOT NULL,
    source text DEFAULT 'bill_success'::text NOT NULL,
    shown_at timestamp with time zone DEFAULT now() NOT NULL,
    completed_at timestamp with time zone,
    skipped_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: fiscal_signing_installations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fiscal_signing_installations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    device_id uuid NOT NULL,
    device_public_key text NOT NULL,
    signing_key_version integer DEFAULT 1 NOT NULL,
    product_public_key_pem text,
    wrapped_private_key text,
    status text NOT NULL,
    activated_at timestamp with time zone,
    revoked_at timestamp with time zone,
    activated_by uuid,
    revoked_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT fiscal_signing_installations_status_check CHECK ((status = ANY (ARRAY['registered'::text, 'active'::text, 'revoked'::text])))
);


--
-- Name: fiscal_terminal_pairings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fiscal_terminal_pairings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    code text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    consumed_at timestamp with time zone,
    revoked_at timestamp with time zone,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: fiscal_terminals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fiscal_terminals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    label text,
    active boolean DEFAULT true NOT NULL,
    ops_terminal_ref uuid DEFAULT gen_random_uuid() NOT NULL,
    pairing_id uuid,
    registered_at timestamp with time zone DEFAULT now() NOT NULL,
    last_seen_at timestamp with time zone,
    revoked_at timestamp with time zone
);


--
-- Name: fleet_releases; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fleet_releases (
    release_id text NOT NULL,
    web_digest text,
    release_digest text,
    migrations_head text,
    rollback_compatible_to text,
    print_agent_min_version text,
    signed boolean DEFAULT true NOT NULL,
    notes text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    withdrawn_at timestamp with time zone
);


--
-- Name: fleet_rollouts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fleet_rollouts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    target_release_id text NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    current_ring integer DEFAULT 0 NOT NULL,
    rings jsonb DEFAULT '[]'::jsonb NOT NULL,
    pause_reason text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT fleet_rollouts_current_ring_check CHECK ((current_ring >= 0)),
    CONSTRAINT fleet_rollouts_status_check CHECK ((status = ANY (ARRAY['active'::text, 'paused'::text, 'completed'::text, 'aborted'::text])))
);


--
-- Name: fleet_upgrade_signals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fleet_upgrade_signals (
    id integer NOT NULL,
    version bigint DEFAULT 0 NOT NULL,
    bumped_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT fleet_upgrade_signals_id_check CHECK ((id = 1))
);


--
-- Name: kitchen_screen_stations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kitchen_screen_stations (
    screen_id uuid NOT NULL,
    print_station_id uuid NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL
);


--
-- Name: kitchen_screens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kitchen_screens (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    name text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    shared_prep_tray boolean DEFAULT false NOT NULL
);


--
-- Name: COLUMN kitchen_screens.shared_prep_tray; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.kitchen_screens.shared_prep_tray IS 'When true: the kitchen screen shows one prep tray for all its stations; prep still posts per station.';


--
-- Name: menu_catalog_signals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.menu_catalog_signals (
    restaurant_id uuid NOT NULL,
    version integer NOT NULL,
    bumped_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.menu_catalog_signals REPLICA IDENTITY FULL;


--
-- Name: TABLE menu_catalog_signals; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.menu_catalog_signals IS 'Guest Realtime doorbell: mirrors restaurants.menu_catalog_version after dashboard menu writes.';


--
-- Name: menu_categories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.menu_categories (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    parent_id uuid,
    name_pt text NOT NULL,
    name_en text,
    name_zh text,
    sort_order integer DEFAULT 0 NOT NULL,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    print_station_id uuid,
    item_code character varying(10)
);


--
-- Name: COLUMN menu_categories.item_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menu_categories.item_code IS 'Optional category code (max 10), printed on tickets before dish code.';


--
-- Name: menu_choice_groups; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.menu_choice_groups (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    name_en text NOT NULL,
    name_pt text NOT NULL,
    name_zh text DEFAULT ''::text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT menu_choice_groups_name_en_nonempty CHECK ((length(btrim(name_en)) > 0)),
    CONSTRAINT menu_choice_groups_name_pt_nonempty CHECK ((length(btrim(name_pt)) > 0))
);


--
-- Name: TABLE menu_choice_groups; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.menu_choice_groups IS 'Per-restaurant order-time choice groups (口味分组). Guest must pick one option per dish-bound group.';


--
-- Name: menu_choice_options; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.menu_choice_options (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    group_id uuid NOT NULL,
    name_en text NOT NULL,
    name_pt text NOT NULL,
    name_zh text DEFAULT ''::text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT menu_choice_options_name_en_nonempty CHECK ((length(btrim(name_en)) > 0)),
    CONSTRAINT menu_choice_options_name_pt_nonempty CHECK ((length(btrim(name_pt)) > 0))
);


--
-- Name: TABLE menu_choice_options; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.menu_choice_options IS 'Options inside a choice group. Referenced by menu_items.choice_bindings.';


--
-- Name: menu_item_buffet_prices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.menu_item_buffet_prices (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    menu_item_id uuid NOT NULL,
    buffet_id uuid NOT NULL,
    price numeric(10,2) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    blocked_availability jsonb,
    CONSTRAINT menu_item_buffet_prices_blocked_availability_is_array CHECK (((blocked_availability IS NULL) OR (jsonb_typeof(blocked_availability) = 'array'::text))),
    CONSTRAINT menu_item_buffet_prices_price_nonnegative CHECK ((price >= (0)::numeric))
);


--
-- Name: TABLE menu_item_buffet_prices; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.menu_item_buffet_prices IS 'Per-buffet dine-in unit price for one dish. Table current buffet has a row → that price; else menu_items.price. Takeaway ignores it.';


--
-- Name: COLUMN menu_item_buffet_prices.blocked_availability; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menu_item_buffet_prices.blocked_availability IS 'Optional per-buffet override of blocked (calendar_kind, time_slot_id) pairs. NULL = inherit menu_items.blocked_availability; [] = all served.';


--
-- Name: menu_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.menu_items (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    restaurant_id uuid NOT NULL,
    name_pt text NOT NULL,
    name_en text,
    name_zh text,
    description_pt text,
    description_en text,
    price numeric(10,2) NOT NULL,
    category text NOT NULL,
    emoji text DEFAULT '🍽️'::text NOT NULL,
    available boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    image_url text,
    note_preset_group_ids text[] DEFAULT '{}'::text[] NOT NULL,
    category_en text,
    category_zh text,
    category_id uuid,
    item_code character varying(10) NOT NULL,
    vat_rate numeric(5,2) DEFAULT 23 NOT NULL,
    per_person_qty_limit integer,
    over_limit_unit_price numeric,
    allergen_codes text[] DEFAULT '{}'::text[] NOT NULL,
    is_vegetarian boolean DEFAULT false NOT NULL,
    description_zh text,
    flavor_codes text[] DEFAULT '{}'::text[] NOT NULL,
    station_print_pt boolean DEFAULT true NOT NULL,
    station_print_en boolean DEFAULT false NOT NULL,
    station_print_zh boolean DEFAULT false NOT NULL,
    print_station_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    takeaway_role text DEFAULT 'none'::text NOT NULL,
    takeaway_price numeric,
    video_url text,
    rail_video_url text,
    video_effect text,
    choice_bindings jsonb DEFAULT '[]'::jsonb NOT NULL,
    topping_binding jsonb,
    list_image_url text,
    blocked_availability jsonb DEFAULT '[]'::jsonb NOT NULL,
    CONSTRAINT menu_items_blocked_availability_is_array CHECK ((jsonb_typeof(blocked_availability) = 'array'::text)),
    CONSTRAINT menu_items_choice_bindings_is_array CHECK ((jsonb_typeof(choice_bindings) = 'array'::text)),
    CONSTRAINT menu_items_item_code_max_len_10 CHECK ((char_length(btrim((item_code)::text)) <= 10)),
    CONSTRAINT menu_items_item_code_not_blank CHECK ((btrim((item_code)::text) <> ''::text)),
    CONSTRAINT menu_items_limit_requires_overage_price CHECK ((((per_person_qty_limit IS NULL) AND (over_limit_unit_price IS NULL)) OR ((per_person_qty_limit IS NOT NULL) AND (over_limit_unit_price IS NOT NULL)))),
    CONSTRAINT menu_items_over_limit_unit_price_check CHECK (((over_limit_unit_price IS NULL) OR (over_limit_unit_price >= (0)::numeric))),
    CONSTRAINT menu_items_per_person_qty_limit_check CHECK (((per_person_qty_limit IS NULL) OR (per_person_qty_limit >= 1))),
    CONSTRAINT menu_items_takeaway_price_when_takeaway_menu CHECK (((takeaway_role <> ALL (ARRAY['sellable'::text, 'takeaway_only'::text])) OR ((takeaway_price IS NOT NULL) AND (takeaway_price >= (0)::numeric)))),
    CONSTRAINT menu_items_takeaway_role_check CHECK ((takeaway_role = ANY (ARRAY['none'::text, 'sellable'::text, 'takeaway_only'::text, 'packaging'::text]))),
    CONSTRAINT menu_items_topping_binding_object_or_null CHECK (((topping_binding IS NULL) OR (jsonb_typeof(topping_binding) = 'object'::text))),
    CONSTRAINT menu_items_vat_rate_range CHECK (((vat_rate >= (0)::numeric) AND (vat_rate <= (100)::numeric))),
    CONSTRAINT menu_items_video_effect_check CHECK (((video_effect IS NULL) OR (video_effect = ANY (ARRAY['push'::text, 'steam'::text, 'gloss'::text, 'pan'::text, 'bubbles'::text, 'frost'::text])))),
    CONSTRAINT menu_items_video_fields_together_check CHECK ((((video_url IS NULL) = (video_effect IS NULL)) AND ((video_url IS NULL) = (rail_video_url IS NULL)) AND ((video_url IS NULL) OR (image_url IS NOT NULL))))
);


--
-- Name: COLUMN menu_items.note_preset_group_ids; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menu_items.note_preset_group_ids IS 'Enabled note-preset group ids (menu_note_preset_groups.id); guest sees all active presets in these groups.';


--
-- Name: COLUMN menu_items.item_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menu_items.item_code IS 'Optional dish code (max 10), printed on tickets after category path.';


--
-- Name: COLUMN menu_items.vat_rate; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menu_items.vat_rate IS 'VAT / IVA rate in percent (e.g. 23 for 23%). Required per dish.';


--
-- Name: COLUMN menu_items.per_person_qty_limit; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menu_items.per_person_qty_limit IS 'When restaurant is sushi mode: max included portions per guest (adult+child). NULL = unlimited.';


--
-- Name: COLUMN menu_items.over_limit_unit_price; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menu_items.over_limit_unit_price IS 'Unit price for portions beyond free allowance; required when per_person_qty_limit is set.';


--
-- Name: COLUMN menu_items.allergen_codes; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menu_items.allergen_codes IS 'EU allergen codes this dish is known to contain (egg, milk, soy, gluten, peanut, sulphites, fish, molluscs, mustard, tree_nuts, sesame, celery, lupin, crustaceans). Empty = unmarked, not allergen-free.';


--
-- Name: COLUMN menu_items.is_vegetarian; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menu_items.is_vegetarian IS 'Owner-marked vegetarian dish. false = not marked vegetarian (default).';


--
-- Name: COLUMN menu_items.description_zh; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menu_items.description_zh IS 'Optional Chinese dish description; guest UI prefers this when lang=zh.';


--
-- Name: COLUMN menu_items.flavor_codes; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menu_items.flavor_codes IS 'Display-only flavor hint codes (spice_mild|medium|extra, numb_*, sour, sweet, sweet_sour, light, heavy, umami, aroma_*). Empty = none shown. Gated by menu_flavor_hints_enabled.';


--
-- Name: COLUMN menu_items.takeaway_role; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menu_items.takeaway_role IS 'none=dine-in only; sellable=dine-in+takeaway; takeaway_only=takeaway menu only; packaging=checkout supply only.';


--
-- Name: COLUMN menu_items.takeaway_price; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menu_items.takeaway_price IS 'Unit price (>= 0) when takeaway_role is sellable or takeaway_only; ignored otherwise.';


--
-- Name: COLUMN menu_items.video_url; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menu_items.video_url IS 'Guest detail motion video (mp4 ≤1MB, menu-images bucket); null = photo only. Shown only when Pro menu_dish_video + feature menu_dish_video_enabled.';


--
-- Name: COLUMN menu_items.rail_video_url; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menu_items.rail_video_url IS 'Guest recommended-rail motion video (480×360 mp4); set/cleared with video_url.';


--
-- Name: COLUMN menu_items.video_effect; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menu_items.video_effect IS 'Motion template: push|steam|gloss|pan|bubbles|frost; set/cleared with video_url.';


--
-- Name: COLUMN menu_items.choice_bindings; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menu_items.choice_bindings IS 'Order-time choice bindings: [{group_id, option_ids[]}]. Guest single-select required per bound group.';


--
-- Name: COLUMN menu_items.topping_binding; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menu_items.topping_binding IS 'Optional topping link: {category_id, item_ids[] (empty=all in category), required}. Null = no topping step.';


--
-- Name: COLUMN menu_items.list_image_url; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menu_items.list_image_url IS 'Smaller menu-images object for list/kitchen thumbs; null → use image_url';


--
-- Name: COLUMN menu_items.blocked_availability; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menu_items.blocked_availability IS 'Default blocked (calendar_kind, time_slot_id) pairs for this dish (weekday|weekend|holiday). Empty array = all served.';


--
-- Name: menu_note_preset_groups; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.menu_note_preset_groups (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    name_en text NOT NULL,
    name_pt text NOT NULL,
    name_zh text DEFAULT ''::text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT menu_note_preset_groups_name_en_nonempty CHECK ((length(btrim(name_en)) > 0)),
    CONSTRAINT menu_note_preset_groups_name_pt_nonempty CHECK ((length(btrim(name_pt)) > 0))
);


--
-- Name: TABLE menu_note_preset_groups; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.menu_note_preset_groups IS 'Per-restaurant note preset groups (CRUD). Empty group may be deleted; group with presets may not.';


--
-- Name: menu_note_presets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.menu_note_presets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    group_id uuid NOT NULL,
    name_en text NOT NULL,
    name_pt text NOT NULL,
    name_zh text DEFAULT ''::text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT menu_note_presets_name_en_nonempty CHECK ((length(btrim(name_en)) > 0)),
    CONSTRAINT menu_note_presets_name_pt_nonempty CHECK ((length(btrim(name_pt)) > 0))
);


--
-- Name: TABLE menu_note_presets; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.menu_note_presets IS 'Per-restaurant note presets. menu_items.note_preset_group_ids references group ids; presets belong via group_id.';


--
-- Name: menu_recommended_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.menu_recommended_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    menu_item_id uuid NOT NULL,
    sort_order integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE menu_recommended_items; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.menu_recommended_items IS 'Ordered recommended dishes for the customer menu strip. Empty = hide the recommended section.';


--
-- Name: operation_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.operation_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    action_type text NOT NULL,
    entity_type text NOT NULL,
    entity_id uuid NOT NULL,
    operator_id uuid NOT NULL,
    operator_name text NOT NULL,
    operator_role text NOT NULL,
    before_data jsonb DEFAULT '{}'::jsonb NOT NULL,
    after_data jsonb DEFAULT '{}'::jsonb NOT NULL,
    reason text,
    reason_detail text,
    ip_address text,
    device_info text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: order_append_idempotency; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.order_append_idempotency (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    session_id uuid NOT NULL,
    client_request_id uuid NOT NULL,
    status text NOT NULL,
    order_id uuid,
    batch_id text,
    had_done_before boolean,
    is_first_order boolean,
    line_count integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT order_append_idempotency_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'completed'::text])))
);


--
-- Name: TABLE order_append_idempotency; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.order_append_idempotency IS 'Append intent dedupe: UNIQUE(session_id, client_request_id); completed rows store replay fields (token re-signed on read).';


--
-- Name: orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.orders (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    restaurant_id uuid NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    items jsonb DEFAULT '[]'::jsonb NOT NULL,
    total_amount numeric(10,2) DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    session_id uuid,
    table_id uuid NOT NULL,
    display_name text NOT NULL,
    CONSTRAINT orders_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'cooking'::text, 'done'::text])))
);

ALTER TABLE ONLY public.orders REPLICA IDENTITY FULL;


--
-- Name: platform_admin_accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.platform_admin_accounts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    role text NOT NULL,
    display_name text NOT NULL,
    disabled_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT platform_admin_accounts_role_check CHECK ((role = ANY (ARRAY['support'::text, 'admin'::text])))
);


--
-- Name: platform_admin_audit_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.platform_admin_audit_log (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    actor_user_id uuid,
    action text NOT NULL,
    target_type text NOT NULL,
    target_id text NOT NULL,
    restaurant_id uuid,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: platform_pro_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.platform_pro_settings (
    id text DEFAULT 'default'::text NOT NULL,
    premium_keys jsonb DEFAULT '["value_analytics", "abnormal_ops", "operation_logs", "menu_dish_video"]'::jsonb NOT NULL,
    wechat_url text,
    whatsapp_url text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT platform_pro_settings_id_check CHECK ((id = 'default'::text))
);


--
-- Name: TABLE platform_pro_settings; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.platform_pro_settings IS 'Legacy singleton (premium_keys / contact links). Entitlement+pricing moved to pro_feature_products + restaurant_pro_feature_grants; do not use for new gates.';


--
-- Name: print_agent_devices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.print_agent_devices (
    id uuid NOT NULL,
    restaurant_id uuid NOT NULL,
    pairing_id uuid,
    label text,
    paired_at timestamp with time zone DEFAULT now() NOT NULL,
    valid_until timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone,
    last_seen timestamp with time zone,
    routing_snapshot jsonb,
    agent_version text,
    mapped_station_count integer,
    last_print_at timestamp with time zone,
    last_print_status text,
    schedule_open boolean,
    notification_mode text,
    CONSTRAINT print_agent_devices_notification_mode_check CHECK (((notification_mode IS NULL) OR (notification_mode = ANY (ARRAY['realtime'::text, 'polling'::text]))))
);


--
-- Name: COLUMN print_agent_devices.routing_snapshot; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.print_agent_devices.routing_snapshot IS 'Receipt printer options synced from agent configure/setup: { receipt_printers: [{ id, label, role }], updated_at }';


--
-- Name: COLUMN print_agent_devices.agent_version; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.print_agent_devices.agent_version IS 'MesaPrintAgent build version from heartbeat.';


--
-- Name: COLUMN print_agent_devices.mapped_station_count; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.print_agent_devices.mapped_station_count IS 'Non-empty station_printers mappings at last heartbeat.';


--
-- Name: COLUMN print_agent_devices.last_print_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.print_agent_devices.last_print_at IS 'Timestamp of last print attempt reported by agent.';


--
-- Name: COLUMN print_agent_devices.last_print_status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.print_agent_devices.last_print_status IS 'done | failed from last print attempt.';


--
-- Name: COLUMN print_agent_devices.schedule_open; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.print_agent_devices.schedule_open IS 'Whether agent was inside business hours at last heartbeat.';


--
-- Name: COLUMN print_agent_devices.notification_mode; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.print_agent_devices.notification_mode IS 'Last heartbeat notifier mode: realtime (WebSocket) or polling (HTTP fallback).';


--
-- Name: print_agent_pairings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.print_agent_pairings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    code text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    consumed_at timestamp with time zone,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    revoked_at timestamp with time zone,
    CONSTRAINT print_agent_pairings_code_check CHECK ((code ~ '^[0-9]{6}$'::text))
);


--
-- Name: COLUMN print_agent_pairings.revoked_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.print_agent_pairings.revoked_at IS 'Set when the restaurant owner voids an unused code before expiry; frees a pending slot.';


--
-- Name: print_agent_support_tokens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.print_agent_support_tokens (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    device_id uuid NOT NULL,
    restaurant_id uuid NOT NULL,
    actor_user_id uuid NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    consumed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: print_agent_version_changes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.print_agent_version_changes (
    id bigint NOT NULL,
    device_id uuid NOT NULL,
    from_version text,
    to_version text NOT NULL,
    changed_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: print_agent_version_changes_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.print_agent_version_changes ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.print_agent_version_changes_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: print_jobs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.print_jobs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    type text NOT NULL,
    payload jsonb NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    claimed_by text,
    attempts integer DEFAULT 0 NOT NULL,
    error_message text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    table_display text GENERATED ALWAYS AS (NULLIF(btrim((payload ->> 'display_name'::text)), ''::text)) STORED,
    table_id uuid GENERATED ALWAYS AS (
CASE
    WHEN ((payload ? 'table_id'::text) AND ((payload ->> 'table_id'::text) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'::text)) THEN ((payload ->> 'table_id'::text))::uuid
    ELSE NULL::uuid
END) STORED,
    CONSTRAINT print_jobs_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'processing'::text, 'done'::text, 'failed'::text]))),
    CONSTRAINT print_jobs_type_check CHECK ((type = ANY (ARRAY['order_receipt'::text, 'station_ticket'::text, 'pre_bill'::text])))
);

ALTER TABLE ONLY public.print_jobs REPLICA IDENTITY FULL;


--
-- Name: print_stations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.print_stations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    name_pt text NOT NULL,
    name_en text,
    name_zh text,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    kitchen_enabled boolean DEFAULT false NOT NULL
);


--
-- Name: COLUMN print_stations.kitchen_enabled; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.print_stations.kitchen_enabled IS 'When true: station uses kitchen screen workflow (no auto station_ticket on order; prep prints).';


--
-- Name: pro_feature_products; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pro_feature_products (
    feature_key text NOT NULL,
    price_month_eur numeric(12,2) DEFAULT 0 NOT NULL,
    price_year_eur numeric(12,2) DEFAULT 0 NOT NULL,
    active boolean DEFAULT true NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT pro_feature_products_feature_key_check CHECK ((feature_key = ANY (ARRAY['value_analytics'::text, 'abnormal_ops'::text, 'operation_logs'::text, 'menu_dish_video'::text, 'menu_dish_list_video'::text, 'online_reservation'::text, 'online_takeaway'::text]))),
    CONSTRAINT pro_feature_products_price_month_eur_check CHECK ((price_month_eur >= (0)::numeric)),
    CONSTRAINT pro_feature_products_price_year_eur_check CHECK ((price_year_eur >= (0)::numeric))
);


--
-- Name: TABLE pro_feature_products; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.pro_feature_products IS 'Platform Pro product catalog: monthly/yearly EUR list prices per premium feature key.';


--
-- Name: reservation_tables; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reservation_tables (
    restaurant_id uuid NOT NULL,
    reservation_id uuid NOT NULL,
    table_id uuid NOT NULL,
    occupied_range tstzrange NOT NULL,
    assigned_by_user_id uuid,
    assigned_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT reservation_tables_occupied_range_check CHECK ((NOT isempty(occupied_range)))
);

ALTER TABLE ONLY public.reservation_tables REPLICA IDENTITY FULL;


--
-- Name: TABLE reservation_tables; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.reservation_tables IS 'Assigned dining tables per reservation with UTC occupied_range [start, end). Writes: assign_reservation_tables RPC (service_role) only.';


--
-- Name: reservations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reservations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    reservation_date date NOT NULL,
    slot_time text NOT NULL,
    party_size integer NOT NULL,
    guest_name text,
    guest_phone text,
    guest_email text,
    guest_locale text NOT NULL,
    guest_note text,
    status text DEFAULT 'new'::text NOT NULL,
    merchant_note text,
    handled_by_user_id uuid,
    handled_at timestamp with time zone,
    source text,
    client_request_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    handled_by_name text,
    email_status text,
    email_sent_at timestamp with time zone,
    email_error text,
    last_emailed_status text,
    duration_minutes integer,
    CONSTRAINT reservations_duration_minutes_check CHECK (((duration_minutes IS NULL) OR ((duration_minutes >= 15) AND (duration_minutes <= 720)))),
    CONSTRAINT reservations_email_status_check CHECK (((email_status IS NULL) OR (email_status = ANY (ARRAY['sent'::text, 'failed'::text])))),
    CONSTRAINT reservations_guest_locale_check CHECK ((guest_locale = ANY (ARRAY['pt'::text, 'en'::text, 'zh'::text]))),
    CONSTRAINT reservations_guest_phone_check CHECK (((guest_phone IS NULL) OR (guest_phone ~ '^\+[1-9][0-9]{7,14}$'::text))),
    CONSTRAINT reservations_last_emailed_status_check CHECK (((last_emailed_status IS NULL) OR (last_emailed_status = ANY (ARRAY['confirmed'::text, 'declined'::text])))),
    CONSTRAINT reservations_party_size_check CHECK (((party_size >= 1) AND (party_size <= 99))),
    CONSTRAINT reservations_slot_time_check CHECK ((slot_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'::text)),
    CONSTRAINT reservations_source_check CHECK (((source IS NULL) OR (source ~ '^[a-z0-9_-]{1,32}$'::text))),
    CONSTRAINT reservations_status_check CHECK ((status = ANY (ARRAY['new'::text, 'confirmed'::text, 'declined'::text])))
);

ALTER TABLE ONLY public.reservations REPLICA IDENTITY FULL;


--
-- Name: TABLE reservations; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.reservations IS 'Guest online reservation requests (人数/时段/联系方式). Staff confirm by phone/WhatsApp; no capacity. Writes: service role only.';


--
-- Name: COLUMN reservations.email_status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.reservations.email_status IS 'Latest guest decision email delivery state: sent | failed | null (not attempted yet).';


--
-- Name: COLUMN reservations.last_emailed_status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.reservations.last_emailed_status IS 'Which decision (confirmed | declined) was last successfully emailed, to prevent duplicate sends.';


--
-- Name: COLUMN reservations.duration_minutes; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.reservations.duration_minutes IS 'Optional per-booking duration override (minutes). NULL inherits Buffet slot-end or store default_duration_minutes (180).';


--
-- Name: restaurant_installations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.restaurant_installations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    install_code_hash text NOT NULL,
    checkin_secret_hash text,
    status text DEFAULT 'pending'::text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    consumed_at timestamp with time zone,
    claimed_at timestamp with time zone,
    revoked_at timestamp with time zone,
    last_checkin_at timestamp with time zone,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_chain_sync_at timestamp with time zone,
    last_seen_at timestamp with time zone,
    host_label text,
    current_release_id text,
    desired_release_id text,
    migrations_head text,
    supabase_vendor_commit text,
    fiscal_agent_min_version text,
    last_upgrade_elapsed_seconds integer,
    disk_free_mb integer,
    clock_skew_seconds integer,
    backup_verified_at timestamp with time zone,
    backup_ok boolean,
    previous_release_id text,
    rollback_block text,
    upgrades_held_at timestamp with time zone,
    CONSTRAINT restaurant_installations_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'claimed'::text, 'revoked'::text])))
);


--
-- Name: TABLE restaurant_installations; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.restaurant_installations IS 'On-prem install codes + check-in identity; one pending and one claimed per restaurant.';


--
-- Name: COLUMN restaurant_installations.previous_release_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurant_installations.previous_release_id IS 'Version the store can return to, as it reports; null when it has none or its agent does not report it yet.';


--
-- Name: COLUMN restaurant_installations.rollback_block; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurant_installations.rollback_block IS 'Why the store cannot return to it right now (code from rollback.sh --check); null when it can.';


--
-- Name: COLUMN restaurant_installations.upgrades_held_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurant_installations.upgrades_held_at IS 'Set when an operator rolls the store back; no upgrade is sent until the operator clears it.';


--
-- Name: restaurant_pro_feature_grants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.restaurant_pro_feature_grants (
    restaurant_id uuid NOT NULL,
    feature_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT restaurant_pro_feature_grants_feature_key_check CHECK ((feature_key = ANY (ARRAY['value_analytics'::text, 'abnormal_ops'::text, 'operation_logs'::text, 'menu_dish_video'::text, 'menu_dish_list_video'::text, 'online_reservation'::text, 'online_takeaway'::text])))
);


--
-- Name: TABLE restaurant_pro_feature_grants; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.restaurant_pro_feature_grants IS 'Per-restaurant Pro feature entitlements. Usable only when restaurant Pro is effective.';


--
-- Name: restaurant_roles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.restaurant_roles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    name text NOT NULL,
    preset_key text,
    permissions jsonb DEFAULT '[]'::jsonb NOT NULL,
    disabled_at timestamp with time zone,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT restaurant_roles_name_not_blank CHECK ((length(TRIM(BOTH FROM name)) > 0)),
    CONSTRAINT restaurant_roles_preset_key_check CHECK (((preset_key IS NULL) OR (preset_key = ANY (ARRAY['kitchen'::text, 'waiter'::text, 'cashier'::text, 'frontdesk'::text, 'owner'::text]))))
);


--
-- Name: restaurant_staff_accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.restaurant_staff_accounts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    user_id uuid NOT NULL,
    role text NOT NULL,
    display_name text NOT NULL,
    login_name text NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    disabled_at timestamp with time zone,
    role_id uuid,
    favorited_at timestamp with time zone,
    CONSTRAINT restaurant_staff_accounts_role_check CHECK ((role = ANY (ARRAY['kitchen'::text, 'waiter'::text, 'cashier'::text, 'frontdesk'::text, 'print_agent'::text, 'custom'::text, 'owner'::text])))
);


--
-- Name: COLUMN restaurant_staff_accounts.favorited_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurant_staff_accounts.favorited_at IS 'Store favorite for store picker/switcher (UX only); null = not favorited. Gone with the membership row.';


--
-- Name: restaurant_table_group_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.restaurant_table_group_members (
    group_id uuid NOT NULL,
    table_id uuid NOT NULL,
    restaurant_id uuid NOT NULL
);


--
-- Name: restaurant_table_groups; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.restaurant_table_groups (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    name text NOT NULL,
    remarks text,
    sort_order integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    is_takeaway boolean DEFAULT false NOT NULL,
    CONSTRAINT restaurant_table_groups_name_len CHECK (((char_length(btrim(name)) >= 1) AND (char_length(btrim(name)) <= 32)))
);


--
-- Name: COLUMN restaurant_table_groups.is_takeaway; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.restaurant_table_groups.is_takeaway IS 'When true and restaurants.feature_flags.takeaway_ordering is on, tables in this group are takeaway desks.';


--
-- Name: restaurants_public; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.restaurants_public WITH (security_invoker='false') AS
 SELECT id,
    name,
    slug,
    logo_url,
    cover_url,
    address,
    phone,
    plan,
    geo_latitude,
    geo_longitude,
    print_locale,
    created_at,
    order_radius_meters,
    buffet_service_mode,
    guest_ordering_notice,
    business_hours,
    storefront_intro,
    timezone
   FROM public.restaurants;


--
-- Name: VIEW restaurants_public; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON VIEW public.restaurants_public IS 'Public restaurant fields for ordering surfaces (no passwords); includes storefront profile.';


--
-- Name: staff_identities; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.staff_identities (
    user_id uuid NOT NULL,
    login_name text NOT NULL,
    must_change_password boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE staff_identities; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.staff_identities IS 'Account-level staff identity (login name, forced password change). Server/admin client only — no anon/authenticated access.';


--
-- Name: store_upgrade_tasks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.store_upgrade_tasks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    installation_id uuid,
    kind text NOT NULL,
    target_release_id text NOT NULL,
    from_release_id text,
    status text NOT NULL,
    phase text,
    progress_pct integer DEFAULT 0 NOT NULL,
    attempt_id uuid DEFAULT gen_random_uuid() NOT NULL,
    seq integer DEFAULT 0 NOT NULL,
    request_id text,
    elapsed_seconds integer,
    migrations_applied boolean DEFAULT false NOT NULL,
    error_code text,
    error_detail text,
    last_report_at timestamp with time zone,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    rollout_id uuid,
    ring integer,
    force_apply boolean DEFAULT false NOT NULL,
    claimed_at timestamp with time zone,
    staged_at timestamp with time zone,
    applying_at timestamp with time zone,
    CONSTRAINT store_upgrade_tasks_kind_check CHECK ((kind = ANY (ARRAY['upgrade'::text, 'rollback'::text, 'restore_backup'::text]))),
    CONSTRAINT store_upgrade_tasks_progress_pct_check CHECK (((progress_pct >= 0) AND (progress_pct <= 100))),
    CONSTRAINT store_upgrade_tasks_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'downloading'::text, 'staged'::text, 'applying'::text, 'committed'::text, 'rolled_back'::text, 'failed'::text, 'cancelled'::text])))
);


--
-- Name: subscription_base_product; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.subscription_base_product (
    id text DEFAULT 'default'::text NOT NULL,
    price_month_eur numeric(12,2) DEFAULT 0 NOT NULL,
    price_year_eur numeric(12,2) DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT subscription_base_product_id_check CHECK ((id = 'default'::text)),
    CONSTRAINT subscription_base_product_price_month_eur_check CHECK ((price_month_eur >= (0)::numeric)),
    CONSTRAINT subscription_base_product_price_year_eur_check CHECK ((price_year_eur >= (0)::numeric))
);


--
-- Name: TABLE subscription_base_product; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.subscription_base_product IS 'Platform base subscription list price (EUR month/year). Store quote = this + granted Pro feature prices.';


--
-- Name: table_checkout_signals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.table_checkout_signals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    session_id uuid NOT NULL,
    kind text NOT NULL,
    reason text NOT NULL,
    ticket_key text,
    name text,
    items jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT table_checkout_signals_kind_check CHECK ((kind = ANY (ARRAY['call'::text, 'silent'::text]))),
    CONSTRAINT table_checkout_signals_reason_check CHECK ((reason = ANY (ARRAY['call'::text, 'unlock'::text, 'update'::text])))
);


--
-- Name: table_order_round_clients; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.table_order_round_clients (
    session_id uuid NOT NULL,
    guest_client_id uuid NOT NULL,
    restaurant_id uuid NOT NULL,
    registered_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: table_order_round_lines; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.table_order_round_lines (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    round_id uuid NOT NULL,
    menu_item_id uuid NOT NULL,
    qty integer NOT NULL,
    guest_client_id uuid NOT NULL,
    added_at timestamp with time zone DEFAULT now() NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    CONSTRAINT table_order_round_lines_note_len CHECK ((char_length(note) <= 120)),
    CONSTRAINT table_order_round_lines_qty_check CHECK ((qty >= 1))
);

ALTER TABLE ONLY public.table_order_round_lines REPLICA IDENTITY FULL;


--
-- Name: COLUMN table_order_round_lines.note; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.table_order_round_lines.note IS 'Guest cart note on this client+item line; empty string when none.';


--
-- Name: table_order_rounds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.table_order_rounds (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    session_id uuid NOT NULL,
    table_id uuid NOT NULL,
    status text NOT NULL,
    guest_count_snapshot integer DEFAULT 0 NOT NULL,
    per_person_cap integer DEFAULT 8 NOT NULL,
    submit_request_id uuid,
    submit_requested_at timestamp with time zone,
    submit_deadline_at timestamp with time zone,
    cooldown_until timestamp with time zone,
    append_client_request_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT table_order_rounds_status_check CHECK ((status = ANY (ARRAY['collecting'::text, 'pending_confirm'::text, 'cooldown'::text, 'closed'::text, 'finalize_failed'::text])))
);

ALTER TABLE ONLY public.table_order_rounds REPLICA IDENTITY FULL;


--
-- Name: table_party_group_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.table_party_group_members (
    party_id uuid NOT NULL,
    table_id uuid NOT NULL,
    restaurant_id uuid NOT NULL
);


--
-- Name: table_party_groups; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.table_party_groups (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    name text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT table_party_groups_name_len CHECK (((char_length(btrim(name)) >= 1) AND (char_length(btrim(name)) <= 32)))
);


--
-- Name: table_session_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.table_session_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    session_id uuid NOT NULL,
    event_type text NOT NULL,
    occurred_at timestamp with time zone DEFAULT now() NOT NULL,
    operator_user_id uuid,
    from_table_id uuid NOT NULL,
    to_table_id uuid NOT NULL,
    from_display_name text NOT NULL,
    to_display_name text NOT NULL,
    CONSTRAINT table_session_events_event_type_check CHECK ((event_type = 'transfer'::text))
);


--
-- Name: TABLE table_session_events; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.table_session_events IS 'Append-only mid-session audit (transfer). Order history reads via service role.';


--
-- Name: abnormal_operations abnormal_operations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.abnormal_operations
    ADD CONSTRAINT abnormal_operations_pkey PRIMARY KEY (id);


--
-- Name: analytics_daily_menu_item_consumption analytics_daily_menu_item_consumption_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.analytics_daily_menu_item_consumption
    ADD CONSTRAINT analytics_daily_menu_item_consumption_pkey PRIMARY KEY (restaurant_id, business_date, menu_item_id);


--
-- Name: analytics_daily_menu_item_stats analytics_daily_menu_item_stats_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.analytics_daily_menu_item_stats
    ADD CONSTRAINT analytics_daily_menu_item_stats_pkey PRIMARY KEY (restaurant_id, business_date, rank);


--
-- Name: analytics_daily_restaurant_stats analytics_daily_restaurant_stats_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.analytics_daily_restaurant_stats
    ADD CONSTRAINT analytics_daily_restaurant_stats_pkey PRIMARY KEY (restaurant_id, business_date);


--
-- Name: bill_split_ticket_calls bill_split_ticket_calls_bill_split_id_ticket_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bill_split_ticket_calls
    ADD CONSTRAINT bill_split_ticket_calls_bill_split_id_ticket_key_key UNIQUE (bill_split_id, ticket_key);


--
-- Name: bill_split_ticket_calls bill_split_ticket_calls_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bill_split_ticket_calls
    ADD CONSTRAINT bill_split_ticket_calls_pkey PRIMARY KEY (id);


--
-- Name: bill_splits bill_splits_discount_rate_range; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.bill_splits
    ADD CONSTRAINT bill_splits_discount_rate_range CHECK (((discount_rate >= (0)::numeric) AND (discount_rate < (100)::numeric))) NOT VALID;


--
-- Name: bill_splits bill_splits_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bill_splits
    ADD CONSTRAINT bill_splits_pkey PRIMARY KEY (id);


--
-- Name: bill_sync_jobs bill_sync_jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bill_sync_jobs
    ADD CONSTRAINT bill_sync_jobs_pkey PRIMARY KEY (id);


--
-- Name: bill_sync_jobs bill_sync_jobs_restaurant_request_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bill_sync_jobs
    ADD CONSTRAINT bill_sync_jobs_restaurant_request_unique UNIQUE (restaurant_id, request_id);


--
-- Name: buffet_calendar_overrides buffet_calendar_overrides_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.buffet_calendar_overrides
    ADD CONSTRAINT buffet_calendar_overrides_pkey PRIMARY KEY (restaurant_id, on_date);


--
-- Name: buffet_price_rules buffet_price_rules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.buffet_price_rules
    ADD CONSTRAINT buffet_price_rules_pkey PRIMARY KEY (id);


--
-- Name: buffet_time_slots buffet_time_slots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.buffet_time_slots
    ADD CONSTRAINT buffet_time_slots_pkey PRIMARY KEY (id);


--
-- Name: buffet_time_slots buffet_time_slots_restaurant_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.buffet_time_slots
    ADD CONSTRAINT buffet_time_slots_restaurant_id_id_key UNIQUE (restaurant_id, id);


--
-- Name: buffets buffets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.buffets
    ADD CONSTRAINT buffets_pkey PRIMARY KEY (id);


--
-- Name: buffets buffets_restaurant_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.buffets
    ADD CONSTRAINT buffets_restaurant_id_id_key UNIQUE (restaurant_id, id);


--
-- Name: cash_drawer_jobs cash_drawer_jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cash_drawer_jobs
    ADD CONSTRAINT cash_drawer_jobs_pkey PRIMARY KEY (id);


--
-- Name: chain_owner_accounts chain_owner_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chain_owner_accounts
    ADD CONSTRAINT chain_owner_accounts_pkey PRIMARY KEY (id);


--
-- Name: chain_owner_accounts chain_owner_accounts_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chain_owner_accounts
    ADD CONSTRAINT chain_owner_accounts_user_id_key UNIQUE (user_id);


--
-- Name: chain_owner_link_codes chain_owner_link_codes_code_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chain_owner_link_codes
    ADD CONSTRAINT chain_owner_link_codes_code_hash_key UNIQUE (code_hash);


--
-- Name: chain_owner_link_codes chain_owner_link_codes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chain_owner_link_codes
    ADD CONSTRAINT chain_owner_link_codes_pkey PRIMARY KEY (owner_user_id);


--
-- Name: chain_owner_links chain_owner_links_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chain_owner_links
    ADD CONSTRAINT chain_owner_links_pkey PRIMARY KEY (id);


--
-- Name: chain_owner_restaurants chain_owner_restaurants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chain_owner_restaurants
    ADD CONSTRAINT chain_owner_restaurants_pkey PRIMARY KEY (owner_user_id, restaurant_id);


--
-- Name: chain_synced_abnormal_operations chain_synced_abnormal_operations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chain_synced_abnormal_operations
    ADD CONSTRAINT chain_synced_abnormal_operations_pkey PRIMARY KEY (restaurant_id, source_abnormal_id);


--
-- Name: chain_synced_days chain_synced_days_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chain_synced_days
    ADD CONSTRAINT chain_synced_days_pkey PRIMARY KEY (restaurant_id, business_date);


--
-- Name: chain_synced_table_sessions chain_synced_table_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chain_synced_table_sessions
    ADD CONSTRAINT chain_synced_table_sessions_pkey PRIMARY KEY (restaurant_id, source_session_id);


--
-- Name: checkout_invoice_tickets checkout_invoice_tickets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checkout_invoice_tickets
    ADD CONSTRAINT checkout_invoice_tickets_pkey PRIMARY KEY (id);


--
-- Name: dish_feedback dish_feedback_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dish_feedback
    ADD CONSTRAINT dish_feedback_pkey PRIMARY KEY (id);


--
-- Name: feedback_sessions feedback_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feedback_sessions
    ADD CONSTRAINT feedback_sessions_pkey PRIMARY KEY (id);


--
-- Name: fiscal_signing_installations fiscal_signing_installations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fiscal_signing_installations
    ADD CONSTRAINT fiscal_signing_installations_pkey PRIMARY KEY (id);


--
-- Name: fiscal_terminal_pairings fiscal_terminal_pairings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fiscal_terminal_pairings
    ADD CONSTRAINT fiscal_terminal_pairings_pkey PRIMARY KEY (id);


--
-- Name: fiscal_terminals fiscal_terminals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fiscal_terminals
    ADD CONSTRAINT fiscal_terminals_pkey PRIMARY KEY (id);


--
-- Name: fleet_releases fleet_releases_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fleet_releases
    ADD CONSTRAINT fleet_releases_pkey PRIMARY KEY (release_id);


--
-- Name: fleet_rollouts fleet_rollouts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fleet_rollouts
    ADD CONSTRAINT fleet_rollouts_pkey PRIMARY KEY (id);


--
-- Name: fleet_upgrade_signals fleet_upgrade_signals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fleet_upgrade_signals
    ADD CONSTRAINT fleet_upgrade_signals_pkey PRIMARY KEY (id);


--
-- Name: kitchen_screen_stations kitchen_screen_stations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kitchen_screen_stations
    ADD CONSTRAINT kitchen_screen_stations_pkey PRIMARY KEY (screen_id, print_station_id);


--
-- Name: kitchen_screens kitchen_screens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kitchen_screens
    ADD CONSTRAINT kitchen_screens_pkey PRIMARY KEY (id);


--
-- Name: menu_catalog_signals menu_catalog_signals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_catalog_signals
    ADD CONSTRAINT menu_catalog_signals_pkey PRIMARY KEY (restaurant_id);


--
-- Name: menu_categories menu_categories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_categories
    ADD CONSTRAINT menu_categories_pkey PRIMARY KEY (id);


--
-- Name: menu_choice_groups menu_choice_groups_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_choice_groups
    ADD CONSTRAINT menu_choice_groups_pkey PRIMARY KEY (id);


--
-- Name: menu_choice_options menu_choice_options_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_choice_options
    ADD CONSTRAINT menu_choice_options_pkey PRIMARY KEY (id);


--
-- Name: menu_item_buffet_prices menu_item_buffet_prices_item_buffet_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_item_buffet_prices
    ADD CONSTRAINT menu_item_buffet_prices_item_buffet_key UNIQUE (menu_item_id, buffet_id);


--
-- Name: menu_item_buffet_prices menu_item_buffet_prices_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_item_buffet_prices
    ADD CONSTRAINT menu_item_buffet_prices_pkey PRIMARY KEY (id);


--
-- Name: menu_items menu_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_items
    ADD CONSTRAINT menu_items_pkey PRIMARY KEY (id);


--
-- Name: menu_items menu_items_restaurant_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_items
    ADD CONSTRAINT menu_items_restaurant_id_id_key UNIQUE (restaurant_id, id);


--
-- Name: menu_note_preset_groups menu_note_preset_groups_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_note_preset_groups
    ADD CONSTRAINT menu_note_preset_groups_pkey PRIMARY KEY (id);


--
-- Name: menu_note_presets menu_note_presets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_note_presets
    ADD CONSTRAINT menu_note_presets_pkey PRIMARY KEY (id);


--
-- Name: menu_recommended_items menu_recommended_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_recommended_items
    ADD CONSTRAINT menu_recommended_items_pkey PRIMARY KEY (id);


--
-- Name: online_takeaway_orders online_takeaway_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.online_takeaway_orders
    ADD CONSTRAINT online_takeaway_orders_pkey PRIMARY KEY (id);


--
-- Name: online_takeaway_orders online_takeaway_orders_restaurant_client_request_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.online_takeaway_orders
    ADD CONSTRAINT online_takeaway_orders_restaurant_client_request_unique UNIQUE (restaurant_id, client_request_id);


--
-- Name: operation_logs operation_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.operation_logs
    ADD CONSTRAINT operation_logs_pkey PRIMARY KEY (id);


--
-- Name: order_append_idempotency order_append_idempotency_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_append_idempotency
    ADD CONSTRAINT order_append_idempotency_pkey PRIMARY KEY (id);


--
-- Name: order_append_idempotency order_append_idempotency_session_id_client_request_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_append_idempotency
    ADD CONSTRAINT order_append_idempotency_session_id_client_request_id_key UNIQUE (session_id, client_request_id);


--
-- Name: orders orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_pkey PRIMARY KEY (id);


--
-- Name: platform_admin_accounts platform_admin_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_admin_accounts
    ADD CONSTRAINT platform_admin_accounts_pkey PRIMARY KEY (id);


--
-- Name: platform_admin_accounts platform_admin_accounts_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_admin_accounts
    ADD CONSTRAINT platform_admin_accounts_user_id_key UNIQUE (user_id);


--
-- Name: platform_admin_audit_log platform_admin_audit_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_admin_audit_log
    ADD CONSTRAINT platform_admin_audit_log_pkey PRIMARY KEY (id);


--
-- Name: platform_pro_settings platform_pro_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_pro_settings
    ADD CONSTRAINT platform_pro_settings_pkey PRIMARY KEY (id);


--
-- Name: print_agent_devices print_agent_devices_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.print_agent_devices
    ADD CONSTRAINT print_agent_devices_pkey PRIMARY KEY (id);


--
-- Name: print_agent_pairings print_agent_pairings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.print_agent_pairings
    ADD CONSTRAINT print_agent_pairings_pkey PRIMARY KEY (id);


--
-- Name: print_agent_support_tokens print_agent_support_tokens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.print_agent_support_tokens
    ADD CONSTRAINT print_agent_support_tokens_pkey PRIMARY KEY (id);


--
-- Name: print_agent_version_changes print_agent_version_changes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.print_agent_version_changes
    ADD CONSTRAINT print_agent_version_changes_pkey PRIMARY KEY (id);


--
-- Name: print_jobs print_jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.print_jobs
    ADD CONSTRAINT print_jobs_pkey PRIMARY KEY (id);


--
-- Name: print_stations print_stations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.print_stations
    ADD CONSTRAINT print_stations_pkey PRIMARY KEY (id);


--
-- Name: pro_feature_products pro_feature_products_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pro_feature_products
    ADD CONSTRAINT pro_feature_products_pkey PRIMARY KEY (feature_key);


--
-- Name: reservation_tables reservation_tables_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reservation_tables
    ADD CONSTRAINT reservation_tables_pkey PRIMARY KEY (reservation_id, table_id);


--
-- Name: reservations reservations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reservations
    ADD CONSTRAINT reservations_pkey PRIMARY KEY (id);


--
-- Name: reservations reservations_restaurant_client_request_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reservations
    ADD CONSTRAINT reservations_restaurant_client_request_unique UNIQUE (restaurant_id, client_request_id);


--
-- Name: restaurant_installations restaurant_installations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.restaurant_installations
    ADD CONSTRAINT restaurant_installations_pkey PRIMARY KEY (id);


--
-- Name: restaurant_pro_feature_grants restaurant_pro_feature_grants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.restaurant_pro_feature_grants
    ADD CONSTRAINT restaurant_pro_feature_grants_pkey PRIMARY KEY (restaurant_id, feature_key);


--
-- Name: restaurant_roles restaurant_roles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.restaurant_roles
    ADD CONSTRAINT restaurant_roles_pkey PRIMARY KEY (id);


--
-- Name: restaurant_staff_accounts restaurant_staff_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.restaurant_staff_accounts
    ADD CONSTRAINT restaurant_staff_accounts_pkey PRIMARY KEY (id);


--
-- Name: restaurant_staff_accounts restaurant_staff_accounts_restaurant_id_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.restaurant_staff_accounts
    ADD CONSTRAINT restaurant_staff_accounts_restaurant_id_user_id_key UNIQUE (restaurant_id, user_id);


--
-- Name: restaurant_table_group_members restaurant_table_group_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.restaurant_table_group_members
    ADD CONSTRAINT restaurant_table_group_members_pkey PRIMARY KEY (group_id, table_id);


--
-- Name: restaurant_table_groups restaurant_table_groups_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.restaurant_table_groups
    ADD CONSTRAINT restaurant_table_groups_pkey PRIMARY KEY (id);


--
-- Name: restaurant_tables restaurant_tables_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.restaurant_tables
    ADD CONSTRAINT restaurant_tables_pkey PRIMARY KEY (id);


--
-- Name: restaurants restaurants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.restaurants
    ADD CONSTRAINT restaurants_pkey PRIMARY KEY (id);


--
-- Name: restaurants restaurants_slug_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.restaurants
    ADD CONSTRAINT restaurants_slug_key UNIQUE (slug);


--
-- Name: session_collected_payments session_collected_payments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.session_collected_payments
    ADD CONSTRAINT session_collected_payments_pkey PRIMARY KEY (id);


--
-- Name: staff_identities staff_identities_login_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff_identities
    ADD CONSTRAINT staff_identities_login_name_key UNIQUE (login_name);


--
-- Name: staff_identities staff_identities_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff_identities
    ADD CONSTRAINT staff_identities_pkey PRIMARY KEY (user_id);


--
-- Name: store_upgrade_tasks store_upgrade_tasks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.store_upgrade_tasks
    ADD CONSTRAINT store_upgrade_tasks_pkey PRIMARY KEY (id);


--
-- Name: store_upgrade_tasks store_upgrade_tasks_request_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.store_upgrade_tasks
    ADD CONSTRAINT store_upgrade_tasks_request_id_key UNIQUE (request_id);


--
-- Name: subscription_base_product subscription_base_product_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subscription_base_product
    ADD CONSTRAINT subscription_base_product_pkey PRIMARY KEY (id);


--
-- Name: table_checkout_signals table_checkout_signals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_checkout_signals
    ADD CONSTRAINT table_checkout_signals_pkey PRIMARY KEY (id);


--
-- Name: table_order_round_clients table_order_round_clients_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_order_round_clients
    ADD CONSTRAINT table_order_round_clients_pkey PRIMARY KEY (session_id, guest_client_id);


--
-- Name: table_order_round_lines table_order_round_lines_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_order_round_lines
    ADD CONSTRAINT table_order_round_lines_pkey PRIMARY KEY (id);


--
-- Name: table_order_rounds table_order_rounds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_order_rounds
    ADD CONSTRAINT table_order_rounds_pkey PRIMARY KEY (id);


--
-- Name: table_party_group_members table_party_group_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_party_group_members
    ADD CONSTRAINT table_party_group_members_pkey PRIMARY KEY (party_id, table_id);


--
-- Name: table_party_groups table_party_groups_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_party_groups
    ADD CONSTRAINT table_party_groups_pkey PRIMARY KEY (id);


--
-- Name: table_session_events table_session_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_session_events
    ADD CONSTRAINT table_session_events_pkey PRIMARY KEY (id);


--
-- Name: table_sessions table_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_sessions
    ADD CONSTRAINT table_sessions_pkey PRIMARY KEY (id);


--
-- Name: bill_split_ticket_calls_session_client_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX bill_split_ticket_calls_session_client_idx ON public.bill_split_ticket_calls USING btree (session_id, client_id);


--
-- Name: bill_sync_jobs_consulta_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX bill_sync_jobs_consulta_idx ON public.bill_sync_jobs USING btree (consulta_session_id, created_at DESC) WHERE (consulta_session_id IS NOT NULL);


--
-- Name: bill_sync_jobs_consulta_pending_uidx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX bill_sync_jobs_consulta_pending_uidx ON public.bill_sync_jobs USING btree (consulta_session_id) WHERE ((consulta_session_id IS NOT NULL) AND (status = 'pending'::text));


--
-- Name: bill_sync_jobs_restaurant_source_sale_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX bill_sync_jobs_restaurant_source_sale_idx ON public.bill_sync_jobs USING btree (restaurant_id, source_sale_id, created_at DESC);


--
-- Name: bill_sync_jobs_restaurant_status_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX bill_sync_jobs_restaurant_status_created_idx ON public.bill_sync_jobs USING btree (restaurant_id, status, created_at);


--
-- Name: bill_sync_jobs_ticket_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX bill_sync_jobs_ticket_idx ON public.bill_sync_jobs USING btree (ticket_id, created_at DESC);


--
-- Name: bill_sync_jobs_ticket_unfinished_uidx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX bill_sync_jobs_ticket_unfinished_uidx ON public.bill_sync_jobs USING btree (ticket_id) WHERE (status = ANY (ARRAY['pending'::text, 'processing'::text]));


--
-- Name: cash_drawer_jobs_restaurant_status_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX cash_drawer_jobs_restaurant_status_created_idx ON public.cash_drawer_jobs USING btree (restaurant_id, status, created_at);


--
-- Name: checkout_invoice_tickets_restaurant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX checkout_invoice_tickets_restaurant_idx ON public.checkout_invoice_tickets USING btree (restaurant_id, created_at DESC);


--
-- Name: checkout_invoice_tickets_session_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX checkout_invoice_tickets_session_idx ON public.checkout_invoice_tickets USING btree (session_id);


--
-- Name: checkout_invoice_tickets_split_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX checkout_invoice_tickets_split_idx ON public.checkout_invoice_tickets USING btree (bill_split_id);


--
-- Name: fiscal_signing_installations_one_active_per_restaurant; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX fiscal_signing_installations_one_active_per_restaurant ON public.fiscal_signing_installations USING btree (restaurant_id) WHERE (status = 'active'::text);


--
-- Name: fiscal_signing_installations_one_open_per_device; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX fiscal_signing_installations_one_open_per_device ON public.fiscal_signing_installations USING btree (restaurant_id, device_id) WHERE (status = ANY (ARRAY['registered'::text, 'active'::text]));


--
-- Name: fiscal_signing_installations_restaurant_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fiscal_signing_installations_restaurant_status ON public.fiscal_signing_installations USING btree (restaurant_id, status);


--
-- Name: fiscal_terminal_pairings_open_code_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX fiscal_terminal_pairings_open_code_idx ON public.fiscal_terminal_pairings USING btree (restaurant_id, code) WHERE ((consumed_at IS NULL) AND (revoked_at IS NULL));


--
-- Name: fiscal_terminals_restaurant_active_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fiscal_terminals_restaurant_active_idx ON public.fiscal_terminals USING btree (restaurant_id) WHERE ((active = true) AND (revoked_at IS NULL));


--
-- Name: fleet_rollouts_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fleet_rollouts_created_idx ON public.fleet_rollouts USING btree (created_at DESC);


--
-- Name: idx_abnormal_operations_restaurant_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_abnormal_operations_restaurant_created ON public.abnormal_operations USING btree (restaurant_id, created_at DESC);


--
-- Name: idx_abnormal_operations_restaurant_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_abnormal_operations_restaurant_status ON public.abnormal_operations USING btree (restaurant_id, status);


--
-- Name: idx_abnormal_operations_restaurant_unpaid_session; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_abnormal_operations_restaurant_unpaid_session ON public.abnormal_operations USING btree (restaurant_id, session_id) WHERE ((type = 'UNPAID_TABLE_CLOSED'::text) AND (session_id IS NOT NULL));


--
-- Name: idx_analytics_daily_menu_item_consumption_restaurant_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_analytics_daily_menu_item_consumption_restaurant_date ON public.analytics_daily_menu_item_consumption USING btree (restaurant_id, business_date DESC);


--
-- Name: idx_analytics_daily_menu_item_stats_restaurant_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_analytics_daily_menu_item_stats_restaurant_date ON public.analytics_daily_menu_item_stats USING btree (restaurant_id, business_date DESC);


--
-- Name: idx_analytics_daily_restaurant_stats_restaurant_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_analytics_daily_restaurant_stats_restaurant_date ON public.analytics_daily_restaurant_stats USING btree (restaurant_id, business_date DESC);


--
-- Name: idx_bill_splits_one_active_per_session; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_bill_splits_one_active_per_session ON public.bill_splits USING btree (session_id) WHERE ((session_id IS NOT NULL) AND (status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'requested'::text])));


--
-- Name: idx_bill_splits_restaurant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_bill_splits_restaurant ON public.bill_splits USING btree (restaurant_id);


--
-- Name: idx_bill_splits_session; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_bill_splits_session ON public.bill_splits USING btree (session_id);


--
-- Name: idx_buffet_price_rules_lookup; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_buffet_price_rules_lookup ON public.buffet_price_rules USING btree (restaurant_id, buffet_id, time_slot_id, calendar_kind) WHERE (is_active = true);


--
-- Name: idx_buffet_time_slots_restaurant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_buffet_time_slots_restaurant ON public.buffet_time_slots USING btree (restaurant_id);


--
-- Name: idx_buffets_restaurant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_buffets_restaurant ON public.buffets USING btree (restaurant_id);


--
-- Name: idx_chain_owner_accounts_login_name_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_chain_owner_accounts_login_name_unique ON public.chain_owner_accounts USING btree (lower(login_name)) WHERE (login_name IS NOT NULL);


--
-- Name: idx_chain_owner_links_owner; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_chain_owner_links_owner ON public.chain_owner_links USING btree (owner_user_id) WHERE (revoked_at IS NULL);


--
-- Name: idx_chain_owner_restaurants_restaurant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_chain_owner_restaurants_restaurant ON public.chain_owner_restaurants USING btree (restaurant_id);


--
-- Name: idx_chain_synced_abnormal_ops_rest_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_chain_synced_abnormal_ops_rest_date ON public.chain_synced_abnormal_operations USING btree (restaurant_id, business_date DESC, occurred_at DESC);


--
-- Name: idx_chain_synced_table_sessions_rest_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_chain_synced_table_sessions_rest_date ON public.chain_synced_table_sessions USING btree (restaurant_id, business_date DESC, closed_at DESC);


--
-- Name: idx_dish_feedback_restaurant_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dish_feedback_restaurant_created ON public.dish_feedback USING btree (restaurant_id, created_at DESC);


--
-- Name: idx_dish_feedback_vote; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dish_feedback_vote ON public.dish_feedback USING btree (restaurant_id, vote);


--
-- Name: idx_feedback_sessions_restaurant_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_feedback_sessions_restaurant_created ON public.feedback_sessions USING btree (restaurant_id, created_at DESC);


--
-- Name: idx_kitchen_screen_stations_station; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_kitchen_screen_stations_station ON public.kitchen_screen_stations USING btree (print_station_id);


--
-- Name: idx_kitchen_screens_restaurant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_kitchen_screens_restaurant ON public.kitchen_screens USING btree (restaurant_id, sort_order, created_at);


--
-- Name: idx_menu_categories_code_per_parent; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_menu_categories_code_per_parent ON public.menu_categories USING btree (restaurant_id, COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim((item_code)::text))) WHERE ((item_code IS NOT NULL) AND (btrim((item_code)::text) <> ''::text));


--
-- Name: idx_menu_categories_print_station; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_menu_categories_print_station ON public.menu_categories USING btree (print_station_id) WHERE (print_station_id IS NOT NULL);


--
-- Name: idx_menu_categories_restaurant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_menu_categories_restaurant ON public.menu_categories USING btree (restaurant_id, parent_id, sort_order);


--
-- Name: idx_menu_choice_groups_restaurant_sort; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_menu_choice_groups_restaurant_sort ON public.menu_choice_groups USING btree (restaurant_id, sort_order, created_at);


--
-- Name: idx_menu_choice_options_restaurant_group_sort; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_menu_choice_options_restaurant_group_sort ON public.menu_choice_options USING btree (restaurant_id, group_id, sort_order, created_at);


--
-- Name: idx_menu_item_buffet_prices_buffet; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_menu_item_buffet_prices_buffet ON public.menu_item_buffet_prices USING btree (restaurant_id, buffet_id);


--
-- Name: idx_menu_item_buffet_prices_restaurant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_menu_item_buffet_prices_restaurant ON public.menu_item_buffet_prices USING btree (restaurant_id);


--
-- Name: idx_menu_items_allergen_codes; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_menu_items_allergen_codes ON public.menu_items USING gin (allergen_codes);


--
-- Name: idx_menu_items_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_menu_items_category ON public.menu_items USING btree (restaurant_id, category);


--
-- Name: idx_menu_items_category_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_menu_items_category_id ON public.menu_items USING btree (restaurant_id, category_id);


--
-- Name: idx_menu_items_category_sort_order; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_menu_items_category_sort_order ON public.menu_items USING btree (restaurant_id, category_id, sort_order) WHERE (category_id IS NOT NULL);


--
-- Name: idx_menu_items_code_per_restaurant; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_menu_items_code_per_restaurant ON public.menu_items USING btree (restaurant_id, lower(btrim((item_code)::text))) WHERE ((item_code IS NOT NULL) AND (btrim((item_code)::text) <> ''::text));


--
-- Name: idx_menu_items_flavor_codes; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_menu_items_flavor_codes ON public.menu_items USING gin (flavor_codes);


--
-- Name: idx_menu_items_note_preset_group_ids; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_menu_items_note_preset_group_ids ON public.menu_items USING gin (note_preset_group_ids);


--
-- Name: idx_menu_items_print_station_ids; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_menu_items_print_station_ids ON public.menu_items USING gin (print_station_ids);


--
-- Name: idx_menu_items_restaurant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_menu_items_restaurant ON public.menu_items USING btree (restaurant_id);


--
-- Name: idx_menu_items_uncategorized_sort_order; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_menu_items_uncategorized_sort_order ON public.menu_items USING btree (restaurant_id, sort_order) WHERE (category_id IS NULL);


--
-- Name: idx_menu_note_preset_groups_restaurant_sort; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_menu_note_preset_groups_restaurant_sort ON public.menu_note_preset_groups USING btree (restaurant_id, sort_order, created_at);


--
-- Name: idx_menu_note_presets_restaurant_group_sort; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_menu_note_presets_restaurant_group_sort ON public.menu_note_presets USING btree (restaurant_id, group_id, sort_order, created_at);


--
-- Name: idx_menu_recommended_items_restaurant_sort; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_menu_recommended_items_restaurant_sort ON public.menu_recommended_items USING btree (restaurant_id, sort_order, created_at);


--
-- Name: idx_operation_logs_restaurant_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_operation_logs_restaurant_created ON public.operation_logs USING btree (restaurant_id, created_at DESC);


--
-- Name: idx_order_append_idempotency_restaurant_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_order_append_idempotency_restaurant_created ON public.order_append_idempotency USING btree (restaurant_id, created_at DESC);


--
-- Name: idx_orders_restaurant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_restaurant ON public.orders USING btree (restaurant_id);


--
-- Name: idx_orders_restaurant_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_restaurant_created_at ON public.orders USING btree (restaurant_id, created_at DESC);


--
-- Name: idx_orders_restaurant_status_updated_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_restaurant_status_updated_at ON public.orders USING btree (restaurant_id, status, updated_at DESC);


--
-- Name: idx_orders_restaurant_table_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_restaurant_table_id ON public.orders USING btree (restaurant_id, table_id);


--
-- Name: idx_orders_session; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_session ON public.orders USING btree (session_id);


--
-- Name: idx_orders_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_orders_status ON public.orders USING btree (restaurant_id, status);


--
-- Name: idx_platform_admin_audit_log_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_platform_admin_audit_log_created ON public.platform_admin_audit_log USING btree (created_at DESC);


--
-- Name: idx_platform_admin_audit_log_restaurant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_platform_admin_audit_log_restaurant ON public.platform_admin_audit_log USING btree (restaurant_id) WHERE (restaurant_id IS NOT NULL);


--
-- Name: idx_print_agent_devices_restaurant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_print_agent_devices_restaurant ON public.print_agent_devices USING btree (restaurant_id);


--
-- Name: idx_print_agent_pairings_claim_lookup; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_print_agent_pairings_claim_lookup ON public.print_agent_pairings USING btree (code) WHERE ((consumed_at IS NULL) AND (revoked_at IS NULL));


--
-- Name: idx_print_agent_pairings_restaurant_expires; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_print_agent_pairings_restaurant_expires ON public.print_agent_pairings USING btree (restaurant_id, expires_at DESC);


--
-- Name: idx_print_agent_pairings_restaurant_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_print_agent_pairings_restaurant_pending ON public.print_agent_pairings USING btree (restaurant_id, expires_at DESC) WHERE ((consumed_at IS NULL) AND (revoked_at IS NULL));


--
-- Name: idx_print_agent_support_tokens_device_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_print_agent_support_tokens_device_created ON public.print_agent_support_tokens USING btree (device_id, created_at DESC);


--
-- Name: idx_print_jobs_restaurant_status_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_print_jobs_restaurant_status_created ON public.print_jobs USING btree (restaurant_id, status, created_at DESC);


--
-- Name: idx_print_jobs_restaurant_table_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_print_jobs_restaurant_table_id ON public.print_jobs USING btree (restaurant_id, table_id, created_at DESC) WHERE (table_id IS NOT NULL);


--
-- Name: idx_print_stations_restaurant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_print_stations_restaurant ON public.print_stations USING btree (restaurant_id, sort_order, created_at);


--
-- Name: idx_restaurant_installations_code_hash; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_restaurant_installations_code_hash ON public.restaurant_installations USING btree (install_code_hash);


--
-- Name: idx_restaurant_installations_one_claimed; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_restaurant_installations_one_claimed ON public.restaurant_installations USING btree (restaurant_id) WHERE (status = 'claimed'::text);


--
-- Name: idx_restaurant_installations_one_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_restaurant_installations_one_pending ON public.restaurant_installations USING btree (restaurant_id) WHERE (status = 'pending'::text);


--
-- Name: idx_restaurant_installations_restaurant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_restaurant_installations_restaurant ON public.restaurant_installations USING btree (restaurant_id, created_at DESC);


--
-- Name: idx_restaurant_pro_feature_grants_feature; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_restaurant_pro_feature_grants_feature ON public.restaurant_pro_feature_grants USING btree (feature_key);


--
-- Name: idx_restaurant_table_group_members_group; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_restaurant_table_group_members_group ON public.restaurant_table_group_members USING btree (group_id);


--
-- Name: idx_restaurant_table_groups_restaurant_sort; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_restaurant_table_groups_restaurant_sort ON public.restaurant_table_groups USING btree (restaurant_id, sort_order, created_at);


--
-- Name: idx_restaurant_tables_restaurant_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_restaurant_tables_restaurant_active ON public.restaurant_tables USING btree (restaurant_id, sort_order) WHERE (deleted_at IS NULL);


--
-- Name: idx_restaurants_deployment_mode; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_restaurants_deployment_mode ON public.restaurants USING btree (deployment_mode);


--
-- Name: idx_restaurants_license_valid_until; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_restaurants_license_valid_until ON public.restaurants USING btree (license_valid_until) WHERE (license_valid_until IS NOT NULL);


--
-- Name: idx_restaurants_suspended_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_restaurants_suspended_at ON public.restaurants USING btree (suspended_at) WHERE (suspended_at IS NOT NULL);


--
-- Name: idx_session_collected_payments_restaurant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_session_collected_payments_restaurant ON public.session_collected_payments USING btree (restaurant_id, created_at DESC);


--
-- Name: idx_session_collected_payments_session; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_session_collected_payments_session ON public.session_collected_payments USING btree (session_id, created_at);


--
-- Name: idx_table_order_round_clients_session; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_table_order_round_clients_session ON public.table_order_round_clients USING btree (session_id, registered_at);


--
-- Name: idx_table_order_round_lines_round; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_table_order_round_lines_round ON public.table_order_round_lines USING btree (round_id);


--
-- Name: idx_table_order_rounds_restaurant_session; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_table_order_rounds_restaurant_session ON public.table_order_rounds USING btree (restaurant_id, session_id);


--
-- Name: idx_table_party_group_members_party; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_table_party_group_members_party ON public.table_party_group_members USING btree (party_id);


--
-- Name: idx_table_party_groups_restaurant_sort; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_table_party_groups_restaurant_sort ON public.table_party_groups USING btree (restaurant_id, sort_order, created_at);


--
-- Name: idx_table_session_events_restaurant_from_table; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_table_session_events_restaurant_from_table ON public.table_session_events USING btree (restaurant_id, from_table_id);


--
-- Name: idx_table_session_events_restaurant_type_occurred; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_table_session_events_restaurant_type_occurred ON public.table_session_events USING btree (restaurant_id, event_type, occurred_at DESC);


--
-- Name: idx_table_session_events_session_occurred; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_table_session_events_session_occurred ON public.table_session_events USING btree (session_id, occurred_at);


--
-- Name: idx_table_sessions_merge_into; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_table_sessions_merge_into ON public.table_sessions USING btree (merge_into_session_id);


--
-- Name: idx_table_sessions_merge_into_session_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_table_sessions_merge_into_session_id ON public.table_sessions USING btree (restaurant_id, merge_into_session_id) WHERE (merge_into_session_id IS NOT NULL);


--
-- Name: idx_table_sessions_restaurant_channel_opened; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_table_sessions_restaurant_channel_opened ON public.table_sessions USING btree (restaurant_id, ordering_channel, opened_at DESC);


--
-- Name: idx_table_sessions_restaurant_closed_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_table_sessions_restaurant_closed_at ON public.table_sessions USING btree (restaurant_id, closed_at DESC) WHERE (status = 'closed'::text);


--
-- Name: idx_table_sessions_restaurant_opened_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_table_sessions_restaurant_opened_at ON public.table_sessions USING btree (restaurant_id, opened_at DESC) WHERE ((status = 'closed'::text) AND (opened_at IS NOT NULL));


--
-- Name: idx_table_sessions_restaurant_table_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_table_sessions_restaurant_table_id ON public.table_sessions USING btree (restaurant_id, table_id);


--
-- Name: idx_table_sessions_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_table_sessions_status ON public.table_sessions USING btree (restaurant_id, status);


--
-- Name: menu_recommended_items_restaurant_item_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX menu_recommended_items_restaurant_item_unique ON public.menu_recommended_items USING btree (restaurant_id, menu_item_id);


--
-- Name: menu_recommended_items_restaurant_sort_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX menu_recommended_items_restaurant_sort_unique ON public.menu_recommended_items USING btree (restaurant_id, sort_order);


--
-- Name: online_takeaway_orders_paid_independent_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX online_takeaway_orders_paid_independent_idx ON public.online_takeaway_orders USING btree (restaurant_id, paid_at) WHERE ((payment_status = 'paid'::text) AND (table_session_id IS NULL) AND (paid_at IS NOT NULL));


--
-- Name: online_takeaway_orders_restaurant_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX online_takeaway_orders_restaurant_created_idx ON public.online_takeaway_orders USING btree (restaurant_id, created_at DESC);


--
-- Name: online_takeaway_orders_restaurant_day_seq_uidx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX online_takeaway_orders_restaurant_day_seq_uidx ON public.online_takeaway_orders USING btree (restaurant_id, business_date, daily_seq) WHERE ((business_date IS NOT NULL) AND (daily_seq IS NOT NULL));


--
-- Name: online_takeaway_orders_restaurant_status_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX online_takeaway_orders_restaurant_status_created_idx ON public.online_takeaway_orders USING btree (restaurant_id, status, created_at DESC);


--
-- Name: online_takeaway_orders_table_session_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX online_takeaway_orders_table_session_idx ON public.online_takeaway_orders USING btree (table_session_id) WHERE (table_session_id IS NOT NULL);


--
-- Name: online_takeaway_orders_tracking_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX online_takeaway_orders_tracking_idx ON public.online_takeaway_orders USING btree (id, tracking_token);


--
-- Name: print_agent_version_changes_device_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX print_agent_version_changes_device_idx ON public.print_agent_version_changes USING btree (device_id, changed_at DESC);


--
-- Name: reservation_tables_restaurant_reservation_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reservation_tables_restaurant_reservation_idx ON public.reservation_tables USING btree (restaurant_id, reservation_id);


--
-- Name: reservation_tables_restaurant_table_range_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reservation_tables_restaurant_table_range_idx ON public.reservation_tables USING btree (restaurant_id, table_id);


--
-- Name: reservations_restaurant_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reservations_restaurant_date_idx ON public.reservations USING btree (restaurant_id, reservation_date);


--
-- Name: reservations_restaurant_phone_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reservations_restaurant_phone_date_idx ON public.reservations USING btree (restaurant_id, guest_phone, reservation_date);


--
-- Name: reservations_restaurant_status_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX reservations_restaurant_status_created_idx ON public.reservations USING btree (restaurant_id, status, created_at);


--
-- Name: restaurant_roles_one_preset_per_restaurant; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX restaurant_roles_one_preset_per_restaurant ON public.restaurant_roles USING btree (restaurant_id, preset_key) WHERE (preset_key IS NOT NULL);


--
-- Name: restaurant_roles_restaurant_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX restaurant_roles_restaurant_id_idx ON public.restaurant_roles USING btree (restaurant_id);


--
-- Name: restaurant_roles_unique_name_per_restaurant; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX restaurant_roles_unique_name_per_restaurant ON public.restaurant_roles USING btree (restaurant_id, lower(TRIM(BOTH FROM name)));


--
-- Name: restaurant_staff_accounts_one_print_agent_per_restaurant; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX restaurant_staff_accounts_one_print_agent_per_restaurant ON public.restaurant_staff_accounts USING btree (restaurant_id) WHERE (role = 'print_agent'::text);


--
-- Name: restaurant_staff_accounts_restaurant_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX restaurant_staff_accounts_restaurant_id_idx ON public.restaurant_staff_accounts USING btree (restaurant_id);


--
-- Name: restaurant_staff_accounts_role_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX restaurant_staff_accounts_role_id_idx ON public.restaurant_staff_accounts USING btree (role_id);


--
-- Name: restaurant_staff_accounts_user_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX restaurant_staff_accounts_user_id_idx ON public.restaurant_staff_accounts USING btree (user_id);


--
-- Name: restaurant_table_group_members_restaurant_table_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX restaurant_table_group_members_restaurant_table_unique ON public.restaurant_table_group_members USING btree (restaurant_id, table_id);


--
-- Name: restaurant_table_groups_one_takeaway_per_restaurant; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX restaurant_table_groups_one_takeaway_per_restaurant ON public.restaurant_table_groups USING btree (restaurant_id) WHERE is_takeaway;


--
-- Name: restaurant_table_groups_restaurant_name_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX restaurant_table_groups_restaurant_name_unique ON public.restaurant_table_groups USING btree (restaurant_id, name);


--
-- Name: restaurant_tables_active_display_name_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX restaurant_tables_active_display_name_unique ON public.restaurant_tables USING btree (restaurant_id, display_name) WHERE (deleted_at IS NULL);


--
-- Name: restaurant_tables_short_code_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX restaurant_tables_short_code_key ON public.restaurant_tables USING btree (short_code);


--
-- Name: restaurants_owner_id_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX restaurants_owner_id_unique ON public.restaurants USING btree (owner_id) WHERE (owner_id IS NOT NULL);


--
-- Name: session_collected_payments_client_request_uidx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX session_collected_payments_client_request_uidx ON public.session_collected_payments USING btree (restaurant_id, client_request_id) WHERE (client_request_id IS NOT NULL);


--
-- Name: session_collected_payments_invoice_ticket_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX session_collected_payments_invoice_ticket_idx ON public.session_collected_payments USING btree (invoice_ticket_id) WHERE (invoice_ticket_id IS NOT NULL);


--
-- Name: session_collected_payments_session_party_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX session_collected_payments_session_party_idx ON public.session_collected_payments USING btree (session_id, party_id) WHERE (party_id IS NOT NULL);


--
-- Name: store_upgrade_tasks_one_active_per_restaurant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX store_upgrade_tasks_one_active_per_restaurant_idx ON public.store_upgrade_tasks USING btree (restaurant_id) WHERE (status = ANY (ARRAY['queued'::text, 'downloading'::text, 'staged'::text, 'applying'::text]));


--
-- Name: store_upgrade_tasks_restaurant_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX store_upgrade_tasks_restaurant_created_idx ON public.store_upgrade_tasks USING btree (restaurant_id, created_at DESC);


--
-- Name: store_upgrade_tasks_rollout_ring_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX store_upgrade_tasks_rollout_ring_idx ON public.store_upgrade_tasks USING btree (rollout_id, ring) WHERE (rollout_id IS NOT NULL);


--
-- Name: table_checkout_signals_session_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX table_checkout_signals_session_idx ON public.table_checkout_signals USING btree (session_id, created_at DESC);


--
-- Name: table_party_group_members_restaurant_table_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX table_party_group_members_restaurant_table_unique ON public.table_party_group_members USING btree (restaurant_id, table_id);


--
-- Name: table_party_groups_restaurant_name_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX table_party_groups_restaurant_name_unique ON public.table_party_groups USING btree (restaurant_id, lower(btrim(name)));


--
-- Name: uniq_active_table_session; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uniq_active_table_session ON public.table_sessions USING btree (restaurant_id, table_id) WHERE (status = ANY (ARRAY['open'::text, 'billing'::text]));


--
-- Name: uniq_dish_feedback_session_item; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uniq_dish_feedback_session_item ON public.dish_feedback USING btree (session_id, menu_item_id);


--
-- Name: uniq_feedback_session; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uniq_feedback_session ON public.feedback_sessions USING btree (session_id);


--
-- Name: uniq_table_order_round_lines_round_item_guest_note; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uniq_table_order_round_lines_round_item_guest_note ON public.table_order_round_lines USING btree (round_id, menu_item_id, guest_client_id, note);


--
-- Name: INDEX uniq_table_order_round_lines_round_item_guest_note; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON INDEX public.uniq_table_order_round_lines_round_item_guest_note IS 'One round line per (item, guest, note); different notes stay separate rows.';


--
-- Name: uniq_table_order_rounds_active_session; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uniq_table_order_rounds_active_session ON public.table_order_rounds USING btree (session_id) WHERE (status = ANY (ARRAY['collecting'::text, 'pending_confirm'::text, 'cooldown'::text, 'finalize_failed'::text]));


--
-- Name: uq_print_jobs_station_ticket_batch_station; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_print_jobs_station_ticket_batch_station ON public.print_jobs USING btree (restaurant_id, ((payload ->> 'order_id'::text)), ((payload ->> 'batch_id'::text)), ((payload ->> 'print_station_id'::text))) WHERE ((type = 'station_ticket'::text) AND (NOT (payload ? 'duplicate_of'::text)));


--
-- Name: abnormal_operations abnormal_operations_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER abnormal_operations_updated_at BEFORE UPDATE ON public.abnormal_operations FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();


--
-- Name: bill_splits bill_splits_bump_revision; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER bill_splits_bump_revision BEFORE UPDATE ON public.bill_splits FOR EACH ROW EXECUTE FUNCTION public.bill_splits_bump_revision();


--
-- Name: bill_splits bill_splits_individual_sync; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER bill_splits_individual_sync AFTER INSERT OR UPDATE ON public.bill_splits FOR EACH ROW EXECUTE FUNCTION public.bill_splits_individual_sync();


--
-- Name: buffet_time_slots buffet_time_slots_cleanup_menu_blocked_availability; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER buffet_time_slots_cleanup_menu_blocked_availability AFTER DELETE ON public.buffet_time_slots FOR EACH ROW EXECUTE FUNCTION public.cleanup_menu_blocked_availability_on_slot_delete();


--
-- Name: buffets buffets_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER buffets_updated_at BEFORE UPDATE ON public.buffets FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();


--
-- Name: checkout_invoice_tickets checkout_invoice_tickets_guard_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER checkout_invoice_tickets_guard_update BEFORE UPDATE ON public.checkout_invoice_tickets FOR EACH ROW EXECUTE FUNCTION public.checkout_invoice_tickets_guard_update();


--
-- Name: dish_feedback dish_feedback_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER dish_feedback_updated_at BEFORE UPDATE ON public.dish_feedback FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();


--
-- Name: menu_categories menu_categories_print_station_restaurant; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER menu_categories_print_station_restaurant BEFORE INSERT OR UPDATE OF print_station_id, restaurant_id ON public.menu_categories FOR EACH ROW EXECUTE FUNCTION public.enforce_print_station_same_restaurant();


--
-- Name: menu_choice_options menu_choice_options_same_restaurant; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER menu_choice_options_same_restaurant BEFORE INSERT OR UPDATE OF restaurant_id, group_id ON public.menu_choice_options FOR EACH ROW EXECUTE FUNCTION public.enforce_menu_choice_option_same_restaurant();


--
-- Name: menu_item_buffet_prices menu_item_buffet_prices_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER menu_item_buffet_prices_updated_at BEFORE UPDATE ON public.menu_item_buffet_prices FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();


--
-- Name: menu_items menu_items_print_station_ids_restaurant; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER menu_items_print_station_ids_restaurant BEFORE INSERT OR UPDATE OF print_station_ids, restaurant_id ON public.menu_items FOR EACH ROW EXECUTE FUNCTION public.enforce_menu_item_print_station_ids_same_restaurant();


--
-- Name: menu_note_presets menu_note_presets_same_restaurant; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER menu_note_presets_same_restaurant BEFORE INSERT OR UPDATE OF restaurant_id, group_id ON public.menu_note_presets FOR EACH ROW EXECUTE FUNCTION public.enforce_menu_note_preset_same_restaurant();


--
-- Name: menu_recommended_items menu_recommended_items_same_restaurant; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER menu_recommended_items_same_restaurant BEFORE INSERT OR UPDATE OF restaurant_id, menu_item_id ON public.menu_recommended_items FOR EACH ROW EXECUTE FUNCTION public.enforce_menu_recommended_item_same_restaurant();


--
-- Name: orders orders_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER orders_updated_at BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();


--
-- Name: print_agent_devices print_agent_devices_version_change; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER print_agent_devices_version_change AFTER UPDATE OF agent_version ON public.print_agent_devices FOR EACH ROW WHEN (((new.agent_version IS NOT NULL) AND (new.agent_version IS DISTINCT FROM old.agent_version))) EXECUTE FUNCTION public.record_print_agent_version_change();


--
-- Name: print_jobs print_jobs_set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER print_jobs_set_updated_at BEFORE UPDATE ON public.print_jobs FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();


--
-- Name: print_stations print_stations_strip_menu_item_ids; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER print_stations_strip_menu_item_ids BEFORE DELETE ON public.print_stations FOR EACH ROW EXECUTE FUNCTION public.strip_deleted_print_station_from_menu_items();


--
-- Name: restaurant_staff_accounts restaurant_staff_accounts_enforce_membership_rules; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER restaurant_staff_accounts_enforce_membership_rules BEFORE INSERT OR UPDATE OF user_id, role ON public.restaurant_staff_accounts FOR EACH ROW EXECUTE FUNCTION public.enforce_staff_membership_rules();


--
-- Name: restaurant_staff_accounts restaurant_staff_accounts_mirror_login_name; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER restaurant_staff_accounts_mirror_login_name BEFORE INSERT OR UPDATE OF login_name, user_id ON public.restaurant_staff_accounts FOR EACH ROW EXECUTE FUNCTION public.mirror_membership_login_name();


--
-- Name: restaurant_table_group_members restaurant_table_group_members_same_restaurant; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER restaurant_table_group_members_same_restaurant BEFORE INSERT OR UPDATE OF group_id, table_id, restaurant_id ON public.restaurant_table_group_members FOR EACH ROW EXECUTE FUNCTION public.enforce_table_group_member_same_restaurant();


--
-- Name: restaurant_tables restaurant_tables_soft_delete_purge_group_member; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER restaurant_tables_soft_delete_purge_group_member AFTER UPDATE OF deleted_at ON public.restaurant_tables FOR EACH ROW EXECUTE FUNCTION public.purge_table_group_member_on_soft_delete();


--
-- Name: restaurant_tables restaurant_tables_soft_delete_purge_party_member; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER restaurant_tables_soft_delete_purge_party_member AFTER UPDATE OF deleted_at ON public.restaurant_tables FOR EACH ROW EXECUTE FUNCTION public.purge_table_party_member_on_soft_delete();


--
-- Name: restaurants restaurants_after_insert_seed_print_stations; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER restaurants_after_insert_seed_print_stations AFTER INSERT ON public.restaurants FOR EACH ROW EXECUTE FUNCTION public.seed_default_print_stations_for_restaurant();


--
-- Name: restaurants restaurants_after_insert_seed_restaurant_tables; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER restaurants_after_insert_seed_restaurant_tables AFTER INSERT ON public.restaurants FOR EACH ROW EXECUTE FUNCTION public.seed_default_restaurant_tables_for_restaurant();


--
-- Name: restaurants restaurants_enforce_owner_not_staff; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER restaurants_enforce_owner_not_staff BEFORE INSERT OR UPDATE OF owner_id ON public.restaurants FOR EACH ROW EXECUTE FUNCTION public.enforce_restaurant_owner_not_staff();


--
-- Name: staff_identities staff_identities_set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER staff_identities_set_updated_at BEFORE UPDATE ON public.staff_identities FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();


--
-- Name: staff_identities staff_identities_sync_membership_login_name; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER staff_identities_sync_membership_login_name AFTER UPDATE OF login_name ON public.staff_identities FOR EACH ROW EXECUTE FUNCTION public.sync_membership_login_name_from_identity();


--
-- Name: table_party_group_members table_party_group_members_same_restaurant; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER table_party_group_members_same_restaurant BEFORE INSERT OR UPDATE OF party_id, table_id, restaurant_id ON public.table_party_group_members FOR EACH ROW EXECUTE FUNCTION public.enforce_table_party_member_same_restaurant();


--
-- Name: table_sessions trg_close_table_order_rounds_on_session_status; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_close_table_order_rounds_on_session_status AFTER UPDATE OF status ON public.table_sessions FOR EACH ROW EXECUTE FUNCTION public.close_table_order_rounds_on_session_status();


--
-- Name: kitchen_screen_stations trg_kitchen_screen_station_limit; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_kitchen_screen_station_limit BEFORE INSERT OR UPDATE ON public.kitchen_screen_stations FOR EACH ROW EXECUTE FUNCTION public.enforce_kitchen_screen_station_limit();


--
-- Name: table_sessions trg_reject_cross_channel_session_merge; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_reject_cross_channel_session_merge BEFORE UPDATE OF merge_into_session_id ON public.table_sessions FOR EACH ROW EXECUTE FUNCTION public.reject_cross_channel_session_merge();


--
-- Name: table_sessions trg_sync_online_takeaway_orders_on_session_close; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_sync_online_takeaway_orders_on_session_close AFTER UPDATE OF status ON public.table_sessions FOR EACH ROW WHEN (((old.status IS DISTINCT FROM new.status) AND (new.status = 'closed'::text))) EXECUTE FUNCTION public.sync_online_takeaway_orders_on_session_close();


--
-- Name: online_takeaway_orders trg_validate_online_takeaway_order_table_session; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_validate_online_takeaway_order_table_session BEFORE INSERT OR UPDATE OF table_session_id, restaurant_id ON public.online_takeaway_orders FOR EACH ROW EXECUTE FUNCTION public.validate_online_takeaway_order_table_session();


--
-- Name: abnormal_operations abnormal_operations_confirmed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.abnormal_operations
    ADD CONSTRAINT abnormal_operations_confirmed_by_fkey FOREIGN KEY (confirmed_by) REFERENCES auth.users(id) ON DELETE SET NULL;


--
-- Name: abnormal_operations abnormal_operations_operator_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.abnormal_operations
    ADD CONSTRAINT abnormal_operations_operator_id_fkey FOREIGN KEY (operator_id) REFERENCES auth.users(id) ON DELETE RESTRICT;


--
-- Name: abnormal_operations abnormal_operations_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.abnormal_operations
    ADD CONSTRAINT abnormal_operations_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE SET NULL;


--
-- Name: abnormal_operations abnormal_operations_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.abnormal_operations
    ADD CONSTRAINT abnormal_operations_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: abnormal_operations abnormal_operations_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.abnormal_operations
    ADD CONSTRAINT abnormal_operations_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.table_sessions(id) ON DELETE SET NULL;


--
-- Name: abnormal_operations abnormal_operations_source_action_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.abnormal_operations
    ADD CONSTRAINT abnormal_operations_source_action_id_fkey FOREIGN KEY (source_action_id) REFERENCES public.operation_logs(id) ON DELETE SET NULL;


--
-- Name: abnormal_operations abnormal_operations_table_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.abnormal_operations
    ADD CONSTRAINT abnormal_operations_table_id_fkey FOREIGN KEY (table_id) REFERENCES public.restaurant_tables(id) ON DELETE SET NULL;


--
-- Name: analytics_daily_menu_item_consumption analytics_daily_menu_item_consumption_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.analytics_daily_menu_item_consumption
    ADD CONSTRAINT analytics_daily_menu_item_consumption_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: analytics_daily_menu_item_stats analytics_daily_menu_item_stats_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.analytics_daily_menu_item_stats
    ADD CONSTRAINT analytics_daily_menu_item_stats_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: analytics_daily_restaurant_stats analytics_daily_restaurant_stats_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.analytics_daily_restaurant_stats
    ADD CONSTRAINT analytics_daily_restaurant_stats_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: bill_split_ticket_calls bill_split_ticket_calls_bill_split_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bill_split_ticket_calls
    ADD CONSTRAINT bill_split_ticket_calls_bill_split_id_fkey FOREIGN KEY (bill_split_id) REFERENCES public.bill_splits(id) ON DELETE CASCADE;


--
-- Name: bill_split_ticket_calls bill_split_ticket_calls_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bill_split_ticket_calls
    ADD CONSTRAINT bill_split_ticket_calls_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: bill_split_ticket_calls bill_split_ticket_calls_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bill_split_ticket_calls
    ADD CONSTRAINT bill_split_ticket_calls_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.table_sessions(id) ON DELETE CASCADE;


--
-- Name: bill_splits bill_splits_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bill_splits
    ADD CONSTRAINT bill_splits_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: bill_splits bill_splits_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bill_splits
    ADD CONSTRAINT bill_splits_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.table_sessions(id) ON DELETE SET NULL;


--
-- Name: bill_splits bill_splits_table_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bill_splits
    ADD CONSTRAINT bill_splits_table_id_fkey FOREIGN KEY (table_id) REFERENCES public.restaurant_tables(id) ON DELETE RESTRICT;


--
-- Name: bill_sync_jobs bill_sync_jobs_consulta_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bill_sync_jobs
    ADD CONSTRAINT bill_sync_jobs_consulta_session_id_fkey FOREIGN KEY (consulta_session_id) REFERENCES public.table_sessions(id) ON DELETE CASCADE;


--
-- Name: bill_sync_jobs bill_sync_jobs_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bill_sync_jobs
    ADD CONSTRAINT bill_sync_jobs_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: bill_sync_jobs bill_sync_jobs_ticket_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bill_sync_jobs
    ADD CONSTRAINT bill_sync_jobs_ticket_id_fkey FOREIGN KEY (ticket_id) REFERENCES public.checkout_invoice_tickets(id) ON DELETE CASCADE;


--
-- Name: buffet_calendar_overrides buffet_calendar_overrides_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.buffet_calendar_overrides
    ADD CONSTRAINT buffet_calendar_overrides_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: buffet_price_rules buffet_price_rules_buffet_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.buffet_price_rules
    ADD CONSTRAINT buffet_price_rules_buffet_id_fkey FOREIGN KEY (buffet_id) REFERENCES public.buffets(id) ON DELETE CASCADE;


--
-- Name: buffet_price_rules buffet_price_rules_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.buffet_price_rules
    ADD CONSTRAINT buffet_price_rules_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: buffet_price_rules buffet_price_rules_time_slot_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.buffet_price_rules
    ADD CONSTRAINT buffet_price_rules_time_slot_id_fkey FOREIGN KEY (time_slot_id) REFERENCES public.buffet_time_slots(id) ON DELETE CASCADE;


--
-- Name: buffet_time_slots buffet_time_slots_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.buffet_time_slots
    ADD CONSTRAINT buffet_time_slots_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: buffets buffets_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.buffets
    ADD CONSTRAINT buffets_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: cash_drawer_jobs cash_drawer_jobs_collected_payment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cash_drawer_jobs
    ADD CONSTRAINT cash_drawer_jobs_collected_payment_id_fkey FOREIGN KEY (collected_payment_id) REFERENCES public.session_collected_payments(id) ON DELETE SET NULL;


--
-- Name: cash_drawer_jobs cash_drawer_jobs_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cash_drawer_jobs
    ADD CONSTRAINT cash_drawer_jobs_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: cash_drawer_jobs cash_drawer_jobs_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cash_drawer_jobs
    ADD CONSTRAINT cash_drawer_jobs_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.table_sessions(id) ON DELETE SET NULL;


--
-- Name: chain_owner_accounts chain_owner_accounts_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chain_owner_accounts
    ADD CONSTRAINT chain_owner_accounts_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;


--
-- Name: chain_owner_accounts chain_owner_accounts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chain_owner_accounts
    ADD CONSTRAINT chain_owner_accounts_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: chain_owner_link_codes chain_owner_link_codes_owner_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chain_owner_link_codes
    ADD CONSTRAINT chain_owner_link_codes_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES public.chain_owner_accounts(user_id) ON DELETE CASCADE;


--
-- Name: chain_owner_links chain_owner_links_owner_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chain_owner_links
    ADD CONSTRAINT chain_owner_links_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES public.chain_owner_accounts(user_id) ON DELETE CASCADE;


--
-- Name: chain_owner_restaurants chain_owner_restaurants_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chain_owner_restaurants
    ADD CONSTRAINT chain_owner_restaurants_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;


--
-- Name: chain_owner_restaurants chain_owner_restaurants_owner_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chain_owner_restaurants
    ADD CONSTRAINT chain_owner_restaurants_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES public.chain_owner_accounts(user_id) ON DELETE CASCADE;


--
-- Name: chain_owner_restaurants chain_owner_restaurants_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chain_owner_restaurants
    ADD CONSTRAINT chain_owner_restaurants_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: chain_synced_abnormal_operations chain_synced_abnormal_operations_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chain_synced_abnormal_operations
    ADD CONSTRAINT chain_synced_abnormal_operations_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: chain_synced_days chain_synced_days_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chain_synced_days
    ADD CONSTRAINT chain_synced_days_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: chain_synced_table_sessions chain_synced_table_sessions_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chain_synced_table_sessions
    ADD CONSTRAINT chain_synced_table_sessions_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: checkout_invoice_tickets checkout_invoice_tickets_bill_split_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checkout_invoice_tickets
    ADD CONSTRAINT checkout_invoice_tickets_bill_split_id_fkey FOREIGN KEY (bill_split_id) REFERENCES public.bill_splits(id);


--
-- Name: checkout_invoice_tickets checkout_invoice_tickets_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checkout_invoice_tickets
    ADD CONSTRAINT checkout_invoice_tickets_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: checkout_invoice_tickets checkout_invoice_tickets_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checkout_invoice_tickets
    ADD CONSTRAINT checkout_invoice_tickets_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.table_sessions(id) ON DELETE CASCADE;


--
-- Name: dish_feedback dish_feedback_menu_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dish_feedback
    ADD CONSTRAINT dish_feedback_menu_item_id_fkey FOREIGN KEY (menu_item_id) REFERENCES public.menu_items(id) ON DELETE CASCADE;


--
-- Name: dish_feedback dish_feedback_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dish_feedback
    ADD CONSTRAINT dish_feedback_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE CASCADE;


--
-- Name: dish_feedback dish_feedback_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dish_feedback
    ADD CONSTRAINT dish_feedback_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: dish_feedback dish_feedback_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dish_feedback
    ADD CONSTRAINT dish_feedback_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.table_sessions(id) ON DELETE CASCADE;


--
-- Name: feedback_sessions feedback_sessions_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feedback_sessions
    ADD CONSTRAINT feedback_sessions_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: feedback_sessions feedback_sessions_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.feedback_sessions
    ADD CONSTRAINT feedback_sessions_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.table_sessions(id) ON DELETE CASCADE;


--
-- Name: fiscal_signing_installations fiscal_signing_installations_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fiscal_signing_installations
    ADD CONSTRAINT fiscal_signing_installations_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: fiscal_terminal_pairings fiscal_terminal_pairings_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fiscal_terminal_pairings
    ADD CONSTRAINT fiscal_terminal_pairings_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: fiscal_terminals fiscal_terminals_pairing_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fiscal_terminals
    ADD CONSTRAINT fiscal_terminals_pairing_id_fkey FOREIGN KEY (pairing_id) REFERENCES public.fiscal_terminal_pairings(id);


--
-- Name: fiscal_terminals fiscal_terminals_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fiscal_terminals
    ADD CONSTRAINT fiscal_terminals_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: fleet_releases fleet_releases_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fleet_releases
    ADD CONSTRAINT fleet_releases_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;


--
-- Name: fleet_rollouts fleet_rollouts_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fleet_rollouts
    ADD CONSTRAINT fleet_rollouts_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;


--
-- Name: fleet_rollouts fleet_rollouts_target_release_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fleet_rollouts
    ADD CONSTRAINT fleet_rollouts_target_release_id_fkey FOREIGN KEY (target_release_id) REFERENCES public.fleet_releases(release_id) ON DELETE RESTRICT;


--
-- Name: kitchen_screen_stations kitchen_screen_stations_print_station_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kitchen_screen_stations
    ADD CONSTRAINT kitchen_screen_stations_print_station_id_fkey FOREIGN KEY (print_station_id) REFERENCES public.print_stations(id) ON DELETE CASCADE;


--
-- Name: kitchen_screen_stations kitchen_screen_stations_screen_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kitchen_screen_stations
    ADD CONSTRAINT kitchen_screen_stations_screen_id_fkey FOREIGN KEY (screen_id) REFERENCES public.kitchen_screens(id) ON DELETE CASCADE;


--
-- Name: kitchen_screens kitchen_screens_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kitchen_screens
    ADD CONSTRAINT kitchen_screens_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: menu_catalog_signals menu_catalog_signals_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_catalog_signals
    ADD CONSTRAINT menu_catalog_signals_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: menu_categories menu_categories_parent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_categories
    ADD CONSTRAINT menu_categories_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.menu_categories(id) ON DELETE CASCADE;


--
-- Name: menu_categories menu_categories_print_station_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_categories
    ADD CONSTRAINT menu_categories_print_station_id_fkey FOREIGN KEY (print_station_id) REFERENCES public.print_stations(id) ON DELETE SET NULL;


--
-- Name: menu_categories menu_categories_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_categories
    ADD CONSTRAINT menu_categories_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: menu_choice_groups menu_choice_groups_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_choice_groups
    ADD CONSTRAINT menu_choice_groups_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: menu_choice_options menu_choice_options_group_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_choice_options
    ADD CONSTRAINT menu_choice_options_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.menu_choice_groups(id) ON DELETE RESTRICT;


--
-- Name: menu_choice_options menu_choice_options_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_choice_options
    ADD CONSTRAINT menu_choice_options_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: menu_item_buffet_prices menu_item_buffet_prices_buffet_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_item_buffet_prices
    ADD CONSTRAINT menu_item_buffet_prices_buffet_fkey FOREIGN KEY (restaurant_id, buffet_id) REFERENCES public.buffets(restaurant_id, id) ON DELETE CASCADE;


--
-- Name: menu_item_buffet_prices menu_item_buffet_prices_menu_item_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_item_buffet_prices
    ADD CONSTRAINT menu_item_buffet_prices_menu_item_fkey FOREIGN KEY (restaurant_id, menu_item_id) REFERENCES public.menu_items(restaurant_id, id) ON DELETE CASCADE;


--
-- Name: menu_item_buffet_prices menu_item_buffet_prices_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_item_buffet_prices
    ADD CONSTRAINT menu_item_buffet_prices_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: menu_items menu_items_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_items
    ADD CONSTRAINT menu_items_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.menu_categories(id) ON DELETE SET NULL;


--
-- Name: menu_items menu_items_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_items
    ADD CONSTRAINT menu_items_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: menu_note_preset_groups menu_note_preset_groups_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_note_preset_groups
    ADD CONSTRAINT menu_note_preset_groups_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: menu_note_presets menu_note_presets_group_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_note_presets
    ADD CONSTRAINT menu_note_presets_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.menu_note_preset_groups(id) ON DELETE RESTRICT;


--
-- Name: menu_note_presets menu_note_presets_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_note_presets
    ADD CONSTRAINT menu_note_presets_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: menu_recommended_items menu_recommended_items_menu_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_recommended_items
    ADD CONSTRAINT menu_recommended_items_menu_item_id_fkey FOREIGN KEY (menu_item_id) REFERENCES public.menu_items(id) ON DELETE CASCADE;


--
-- Name: menu_recommended_items menu_recommended_items_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menu_recommended_items
    ADD CONSTRAINT menu_recommended_items_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: online_takeaway_orders online_takeaway_orders_collected_by_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.online_takeaway_orders
    ADD CONSTRAINT online_takeaway_orders_collected_by_user_id_fkey FOREIGN KEY (collected_by_user_id) REFERENCES auth.users(id) ON DELETE SET NULL;


--
-- Name: online_takeaway_orders online_takeaway_orders_handled_by_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.online_takeaway_orders
    ADD CONSTRAINT online_takeaway_orders_handled_by_user_id_fkey FOREIGN KEY (handled_by_user_id) REFERENCES auth.users(id) ON DELETE SET NULL;


--
-- Name: online_takeaway_orders online_takeaway_orders_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.online_takeaway_orders
    ADD CONSTRAINT online_takeaway_orders_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: online_takeaway_orders online_takeaway_orders_table_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.online_takeaway_orders
    ADD CONSTRAINT online_takeaway_orders_table_session_id_fkey FOREIGN KEY (table_session_id) REFERENCES public.table_sessions(id) ON DELETE SET NULL;


--
-- Name: operation_logs operation_logs_operator_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.operation_logs
    ADD CONSTRAINT operation_logs_operator_id_fkey FOREIGN KEY (operator_id) REFERENCES auth.users(id) ON DELETE RESTRICT;


--
-- Name: operation_logs operation_logs_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.operation_logs
    ADD CONSTRAINT operation_logs_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: order_append_idempotency order_append_idempotency_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_append_idempotency
    ADD CONSTRAINT order_append_idempotency_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE SET NULL;


--
-- Name: order_append_idempotency order_append_idempotency_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_append_idempotency
    ADD CONSTRAINT order_append_idempotency_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: order_append_idempotency order_append_idempotency_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.order_append_idempotency
    ADD CONSTRAINT order_append_idempotency_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.table_sessions(id) ON DELETE CASCADE;


--
-- Name: orders orders_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: orders orders_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.table_sessions(id) ON DELETE SET NULL;


--
-- Name: orders orders_table_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_table_id_fkey FOREIGN KEY (table_id) REFERENCES public.restaurant_tables(id) ON DELETE RESTRICT;


--
-- Name: platform_admin_accounts platform_admin_accounts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_admin_accounts
    ADD CONSTRAINT platform_admin_accounts_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: platform_admin_audit_log platform_admin_audit_log_actor_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_admin_audit_log
    ADD CONSTRAINT platform_admin_audit_log_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES auth.users(id) ON DELETE SET NULL;


--
-- Name: platform_admin_audit_log platform_admin_audit_log_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_admin_audit_log
    ADD CONSTRAINT platform_admin_audit_log_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE SET NULL;


--
-- Name: print_agent_devices print_agent_devices_pairing_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.print_agent_devices
    ADD CONSTRAINT print_agent_devices_pairing_id_fkey FOREIGN KEY (pairing_id) REFERENCES public.print_agent_pairings(id) ON DELETE SET NULL;


--
-- Name: print_agent_devices print_agent_devices_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.print_agent_devices
    ADD CONSTRAINT print_agent_devices_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: print_agent_pairings print_agent_pairings_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.print_agent_pairings
    ADD CONSTRAINT print_agent_pairings_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;


--
-- Name: print_agent_pairings print_agent_pairings_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.print_agent_pairings
    ADD CONSTRAINT print_agent_pairings_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: print_agent_support_tokens print_agent_support_tokens_actor_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.print_agent_support_tokens
    ADD CONSTRAINT print_agent_support_tokens_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: print_agent_support_tokens print_agent_support_tokens_device_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.print_agent_support_tokens
    ADD CONSTRAINT print_agent_support_tokens_device_id_fkey FOREIGN KEY (device_id) REFERENCES public.print_agent_devices(id) ON DELETE CASCADE;


--
-- Name: print_agent_support_tokens print_agent_support_tokens_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.print_agent_support_tokens
    ADD CONSTRAINT print_agent_support_tokens_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: print_agent_version_changes print_agent_version_changes_device_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.print_agent_version_changes
    ADD CONSTRAINT print_agent_version_changes_device_id_fkey FOREIGN KEY (device_id) REFERENCES public.print_agent_devices(id) ON DELETE CASCADE;


--
-- Name: print_jobs print_jobs_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.print_jobs
    ADD CONSTRAINT print_jobs_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: print_stations print_stations_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.print_stations
    ADD CONSTRAINT print_stations_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: reservation_tables reservation_tables_assigned_by_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reservation_tables
    ADD CONSTRAINT reservation_tables_assigned_by_user_id_fkey FOREIGN KEY (assigned_by_user_id) REFERENCES auth.users(id) ON DELETE SET NULL;


--
-- Name: reservation_tables reservation_tables_reservation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reservation_tables
    ADD CONSTRAINT reservation_tables_reservation_id_fkey FOREIGN KEY (reservation_id) REFERENCES public.reservations(id) ON DELETE CASCADE;


--
-- Name: reservation_tables reservation_tables_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reservation_tables
    ADD CONSTRAINT reservation_tables_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: reservation_tables reservation_tables_table_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reservation_tables
    ADD CONSTRAINT reservation_tables_table_id_fkey FOREIGN KEY (table_id) REFERENCES public.restaurant_tables(id) ON DELETE CASCADE;


--
-- Name: reservations reservations_handled_by_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reservations
    ADD CONSTRAINT reservations_handled_by_user_id_fkey FOREIGN KEY (handled_by_user_id) REFERENCES auth.users(id) ON DELETE SET NULL;


--
-- Name: reservations reservations_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reservations
    ADD CONSTRAINT reservations_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: restaurant_installations restaurant_installations_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.restaurant_installations
    ADD CONSTRAINT restaurant_installations_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id);


--
-- Name: restaurant_installations restaurant_installations_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.restaurant_installations
    ADD CONSTRAINT restaurant_installations_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: restaurant_pro_feature_grants restaurant_pro_feature_grants_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.restaurant_pro_feature_grants
    ADD CONSTRAINT restaurant_pro_feature_grants_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: restaurant_roles restaurant_roles_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.restaurant_roles
    ADD CONSTRAINT restaurant_roles_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: restaurant_staff_accounts restaurant_staff_accounts_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.restaurant_staff_accounts
    ADD CONSTRAINT restaurant_staff_accounts_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;


--
-- Name: restaurant_staff_accounts restaurant_staff_accounts_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.restaurant_staff_accounts
    ADD CONSTRAINT restaurant_staff_accounts_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: restaurant_staff_accounts restaurant_staff_accounts_role_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.restaurant_staff_accounts
    ADD CONSTRAINT restaurant_staff_accounts_role_id_fkey FOREIGN KEY (role_id) REFERENCES public.restaurant_roles(id) ON DELETE RESTRICT;


--
-- Name: restaurant_staff_accounts restaurant_staff_accounts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.restaurant_staff_accounts
    ADD CONSTRAINT restaurant_staff_accounts_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: restaurant_table_group_members restaurant_table_group_members_group_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.restaurant_table_group_members
    ADD CONSTRAINT restaurant_table_group_members_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.restaurant_table_groups(id) ON DELETE CASCADE;


--
-- Name: restaurant_table_group_members restaurant_table_group_members_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.restaurant_table_group_members
    ADD CONSTRAINT restaurant_table_group_members_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: restaurant_table_group_members restaurant_table_group_members_table_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.restaurant_table_group_members
    ADD CONSTRAINT restaurant_table_group_members_table_id_fkey FOREIGN KEY (table_id) REFERENCES public.restaurant_tables(id) ON DELETE CASCADE;


--
-- Name: restaurant_table_groups restaurant_table_groups_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.restaurant_table_groups
    ADD CONSTRAINT restaurant_table_groups_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: restaurant_tables restaurant_tables_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.restaurant_tables
    ADD CONSTRAINT restaurant_tables_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: restaurants restaurants_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.restaurants
    ADD CONSTRAINT restaurants_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: session_collected_payments session_collected_payments_bill_split_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.session_collected_payments
    ADD CONSTRAINT session_collected_payments_bill_split_id_fkey FOREIGN KEY (bill_split_id) REFERENCES public.bill_splits(id) ON DELETE SET NULL;


--
-- Name: session_collected_payments session_collected_payments_created_by_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.session_collected_payments
    ADD CONSTRAINT session_collected_payments_created_by_user_id_fkey FOREIGN KEY (created_by_user_id) REFERENCES auth.users(id) ON DELETE SET NULL;


--
-- Name: session_collected_payments session_collected_payments_invoice_ticket_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.session_collected_payments
    ADD CONSTRAINT session_collected_payments_invoice_ticket_id_fkey FOREIGN KEY (invoice_ticket_id) REFERENCES public.checkout_invoice_tickets(id) ON DELETE SET NULL;


--
-- Name: session_collected_payments session_collected_payments_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.session_collected_payments
    ADD CONSTRAINT session_collected_payments_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: session_collected_payments session_collected_payments_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.session_collected_payments
    ADD CONSTRAINT session_collected_payments_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.table_sessions(id) ON DELETE CASCADE;


--
-- Name: staff_identities staff_identities_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff_identities
    ADD CONSTRAINT staff_identities_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: store_upgrade_tasks store_upgrade_tasks_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.store_upgrade_tasks
    ADD CONSTRAINT store_upgrade_tasks_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;


--
-- Name: store_upgrade_tasks store_upgrade_tasks_installation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.store_upgrade_tasks
    ADD CONSTRAINT store_upgrade_tasks_installation_id_fkey FOREIGN KEY (installation_id) REFERENCES public.restaurant_installations(id) ON DELETE SET NULL;


--
-- Name: store_upgrade_tasks store_upgrade_tasks_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.store_upgrade_tasks
    ADD CONSTRAINT store_upgrade_tasks_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: store_upgrade_tasks store_upgrade_tasks_rollout_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.store_upgrade_tasks
    ADD CONSTRAINT store_upgrade_tasks_rollout_id_fkey FOREIGN KEY (rollout_id) REFERENCES public.fleet_rollouts(id) ON DELETE SET NULL;


--
-- Name: table_checkout_signals table_checkout_signals_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_checkout_signals
    ADD CONSTRAINT table_checkout_signals_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: table_checkout_signals table_checkout_signals_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_checkout_signals
    ADD CONSTRAINT table_checkout_signals_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.table_sessions(id) ON DELETE CASCADE;


--
-- Name: table_order_round_clients table_order_round_clients_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_order_round_clients
    ADD CONSTRAINT table_order_round_clients_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: table_order_round_clients table_order_round_clients_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_order_round_clients
    ADD CONSTRAINT table_order_round_clients_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.table_sessions(id) ON DELETE CASCADE;


--
-- Name: table_order_round_lines table_order_round_lines_menu_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_order_round_lines
    ADD CONSTRAINT table_order_round_lines_menu_item_id_fkey FOREIGN KEY (menu_item_id) REFERENCES public.menu_items(id) ON DELETE CASCADE;


--
-- Name: table_order_round_lines table_order_round_lines_round_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_order_round_lines
    ADD CONSTRAINT table_order_round_lines_round_id_fkey FOREIGN KEY (round_id) REFERENCES public.table_order_rounds(id) ON DELETE CASCADE;


--
-- Name: table_order_rounds table_order_rounds_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_order_rounds
    ADD CONSTRAINT table_order_rounds_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: table_order_rounds table_order_rounds_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_order_rounds
    ADD CONSTRAINT table_order_rounds_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.table_sessions(id) ON DELETE CASCADE;


--
-- Name: table_order_rounds table_order_rounds_table_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_order_rounds
    ADD CONSTRAINT table_order_rounds_table_id_fkey FOREIGN KEY (table_id) REFERENCES public.restaurant_tables(id);


--
-- Name: table_party_group_members table_party_group_members_party_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_party_group_members
    ADD CONSTRAINT table_party_group_members_party_id_fkey FOREIGN KEY (party_id) REFERENCES public.table_party_groups(id) ON DELETE CASCADE;


--
-- Name: table_party_group_members table_party_group_members_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_party_group_members
    ADD CONSTRAINT table_party_group_members_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: table_party_group_members table_party_group_members_table_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_party_group_members
    ADD CONSTRAINT table_party_group_members_table_id_fkey FOREIGN KEY (table_id) REFERENCES public.restaurant_tables(id) ON DELETE CASCADE;


--
-- Name: table_party_groups table_party_groups_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_party_groups
    ADD CONSTRAINT table_party_groups_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: table_session_events table_session_events_from_table_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_session_events
    ADD CONSTRAINT table_session_events_from_table_id_fkey FOREIGN KEY (from_table_id) REFERENCES public.restaurant_tables(id);


--
-- Name: table_session_events table_session_events_operator_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_session_events
    ADD CONSTRAINT table_session_events_operator_user_id_fkey FOREIGN KEY (operator_user_id) REFERENCES auth.users(id) ON DELETE RESTRICT;


--
-- Name: table_session_events table_session_events_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_session_events
    ADD CONSTRAINT table_session_events_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: table_session_events table_session_events_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_session_events
    ADD CONSTRAINT table_session_events_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.table_sessions(id) ON DELETE CASCADE;


--
-- Name: table_session_events table_session_events_to_table_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_session_events
    ADD CONSTRAINT table_session_events_to_table_id_fkey FOREIGN KEY (to_table_id) REFERENCES public.restaurant_tables(id);


--
-- Name: table_sessions table_sessions_closed_by_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_sessions
    ADD CONSTRAINT table_sessions_closed_by_user_id_fkey FOREIGN KEY (closed_by_user_id) REFERENCES auth.users(id);


--
-- Name: table_sessions table_sessions_merge_into_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_sessions
    ADD CONSTRAINT table_sessions_merge_into_session_id_fkey FOREIGN KEY (merge_into_session_id) REFERENCES public.table_sessions(id) ON DELETE SET NULL;


--
-- Name: table_sessions table_sessions_opened_by_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_sessions
    ADD CONSTRAINT table_sessions_opened_by_user_id_fkey FOREIGN KEY (opened_by_user_id) REFERENCES auth.users(id) ON DELETE SET NULL;


--
-- Name: table_sessions table_sessions_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_sessions
    ADD CONSTRAINT table_sessions_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES public.restaurants(id) ON DELETE CASCADE;


--
-- Name: table_sessions table_sessions_table_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.table_sessions
    ADD CONSTRAINT table_sessions_table_id_fkey FOREIGN KEY (table_id) REFERENCES public.restaurant_tables(id) ON DELETE RESTRICT;


--
-- Name: abnormal_operations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.abnormal_operations ENABLE ROW LEVEL SECURITY;

--
-- Name: abnormal_operations abnormal_operations_owner_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY abnormal_operations_owner_select ON public.abnormal_operations FOR SELECT TO authenticated USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: abnormal_operations abnormal_operations_owner_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY abnormal_operations_owner_update ON public.abnormal_operations FOR UPDATE TO authenticated USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid))))) WITH CHECK ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: analytics_daily_menu_item_consumption; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.analytics_daily_menu_item_consumption ENABLE ROW LEVEL SECURITY;

--
-- Name: analytics_daily_menu_item_consumption analytics_daily_menu_item_consumption_owner_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY analytics_daily_menu_item_consumption_owner_select ON public.analytics_daily_menu_item_consumption FOR SELECT TO authenticated USING ((restaurant_id IN ( SELECT r.id
   FROM public.restaurants r
  WHERE (r.owner_id = auth.uid()))));


--
-- Name: analytics_daily_menu_item_consumption analytics_daily_menu_item_consumption_select_chain_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY analytics_daily_menu_item_consumption_select_chain_owner ON public.analytics_daily_menu_item_consumption FOR SELECT TO authenticated USING (public.is_active_chain_owner_for_restaurant(restaurant_id));


--
-- Name: analytics_daily_menu_item_stats; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.analytics_daily_menu_item_stats ENABLE ROW LEVEL SECURITY;

--
-- Name: analytics_daily_menu_item_stats analytics_daily_menu_item_stats_owner_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY analytics_daily_menu_item_stats_owner_select ON public.analytics_daily_menu_item_stats FOR SELECT TO authenticated USING ((restaurant_id IN ( SELECT r.id
   FROM public.restaurants r
  WHERE (r.owner_id = auth.uid()))));


--
-- Name: analytics_daily_restaurant_stats; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.analytics_daily_restaurant_stats ENABLE ROW LEVEL SECURITY;

--
-- Name: analytics_daily_restaurant_stats analytics_daily_restaurant_stats_owner_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY analytics_daily_restaurant_stats_owner_select ON public.analytics_daily_restaurant_stats FOR SELECT TO authenticated USING ((restaurant_id IN ( SELECT r.id
   FROM public.restaurants r
  WHERE (r.owner_id = auth.uid()))));


--
-- Name: analytics_daily_restaurant_stats analytics_daily_restaurant_stats_select_chain_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY analytics_daily_restaurant_stats_select_chain_owner ON public.analytics_daily_restaurant_stats FOR SELECT TO authenticated USING (public.is_active_chain_owner_for_restaurant(restaurant_id));


--
-- Name: bill_split_ticket_calls; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.bill_split_ticket_calls ENABLE ROW LEVEL SECURITY;

--
-- Name: bill_splits; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.bill_splits ENABLE ROW LEVEL SECURITY;

--
-- Name: bill_splits bill_splits_cashier_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY bill_splits_cashier_select ON public.bill_splits FOR SELECT TO authenticated USING (public.is_active_restaurant_staff(restaurant_id, ARRAY['cashier'::text]));


--
-- Name: bill_splits bill_splits_frontdesk_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY bill_splits_frontdesk_select ON public.bill_splits FOR SELECT TO authenticated USING (public.is_active_restaurant_staff(restaurant_id, ARRAY['frontdesk'::text, 'cashier'::text, 'custom'::text, 'owner'::text]));


--
-- Name: bill_splits bill_splits_owner_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY bill_splits_owner_select ON public.bill_splits FOR SELECT TO authenticated USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: bill_splits bill_splits_owner_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY bill_splits_owner_update ON public.bill_splits FOR UPDATE TO authenticated USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid))))) WITH CHECK ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: bill_sync_jobs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.bill_sync_jobs ENABLE ROW LEVEL SECURITY;

--
-- Name: bill_sync_jobs bill_sync_jobs_print_agent_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY bill_sync_jobs_print_agent_select ON public.bill_sync_jobs FOR SELECT TO authenticated USING (public.is_active_restaurant_staff(restaurant_id, ARRAY['print_agent'::text]));


--
-- Name: bill_sync_jobs bill_sync_jobs_staff_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY bill_sync_jobs_staff_select ON public.bill_sync_jobs FOR SELECT TO authenticated USING ((public.is_active_restaurant_staff(restaurant_id, ARRAY['kitchen'::text, 'waiter'::text, 'cashier'::text, 'frontdesk'::text, 'print_agent'::text]) OR (restaurant_id IN ( SELECT r.id
   FROM public.restaurants r
  WHERE (r.owner_id = auth.uid())))));


--
-- Name: buffet_calendar_overrides; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.buffet_calendar_overrides ENABLE ROW LEVEL SECURITY;

--
-- Name: buffet_calendar_overrides buffet_calendar_owner_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY buffet_calendar_owner_delete ON public.buffet_calendar_overrides FOR DELETE USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: buffet_calendar_overrides buffet_calendar_owner_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY buffet_calendar_owner_insert ON public.buffet_calendar_overrides FOR INSERT WITH CHECK ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: buffet_calendar_overrides buffet_calendar_owner_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY buffet_calendar_owner_update ON public.buffet_calendar_overrides FOR UPDATE USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: buffet_calendar_overrides buffet_calendar_public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY buffet_calendar_public_read ON public.buffet_calendar_overrides FOR SELECT USING (true);


--
-- Name: buffet_price_rules; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.buffet_price_rules ENABLE ROW LEVEL SECURITY;

--
-- Name: buffet_price_rules buffet_price_rules_owner_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY buffet_price_rules_owner_delete ON public.buffet_price_rules FOR DELETE USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: buffet_price_rules buffet_price_rules_owner_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY buffet_price_rules_owner_insert ON public.buffet_price_rules FOR INSERT WITH CHECK ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: buffet_price_rules buffet_price_rules_owner_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY buffet_price_rules_owner_update ON public.buffet_price_rules FOR UPDATE USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: buffet_price_rules buffet_price_rules_public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY buffet_price_rules_public_read ON public.buffet_price_rules FOR SELECT USING (true);


--
-- Name: buffet_time_slots; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.buffet_time_slots ENABLE ROW LEVEL SECURITY;

--
-- Name: buffet_time_slots buffet_time_slots_owner_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY buffet_time_slots_owner_delete ON public.buffet_time_slots FOR DELETE USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: buffet_time_slots buffet_time_slots_owner_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY buffet_time_slots_owner_insert ON public.buffet_time_slots FOR INSERT WITH CHECK ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: buffet_time_slots buffet_time_slots_owner_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY buffet_time_slots_owner_update ON public.buffet_time_slots FOR UPDATE USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: buffet_time_slots buffet_time_slots_public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY buffet_time_slots_public_read ON public.buffet_time_slots FOR SELECT USING (true);


--
-- Name: buffets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.buffets ENABLE ROW LEVEL SECURITY;

--
-- Name: buffets buffets_owner_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY buffets_owner_delete ON public.buffets FOR DELETE USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: buffets buffets_owner_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY buffets_owner_insert ON public.buffets FOR INSERT WITH CHECK ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: buffets buffets_owner_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY buffets_owner_update ON public.buffets FOR UPDATE USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: buffets buffets_public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY buffets_public_read ON public.buffets FOR SELECT USING (true);


--
-- Name: cash_drawer_jobs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.cash_drawer_jobs ENABLE ROW LEVEL SECURITY;

--
-- Name: cash_drawer_jobs cash_drawer_jobs_print_agent_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY cash_drawer_jobs_print_agent_select ON public.cash_drawer_jobs FOR SELECT TO authenticated USING (public.is_active_restaurant_staff(restaurant_id, ARRAY['print_agent'::text]));


--
-- Name: chain_owner_accounts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.chain_owner_accounts ENABLE ROW LEVEL SECURITY;

--
-- Name: chain_owner_accounts chain_owner_accounts_select_self; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY chain_owner_accounts_select_self ON public.chain_owner_accounts FOR SELECT TO authenticated USING (((user_id = auth.uid()) AND (disabled_at IS NULL)));


--
-- Name: chain_owner_link_codes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.chain_owner_link_codes ENABLE ROW LEVEL SECURITY;

--
-- Name: chain_owner_links; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.chain_owner_links ENABLE ROW LEVEL SECURITY;

--
-- Name: chain_owner_restaurants; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.chain_owner_restaurants ENABLE ROW LEVEL SECURITY;

--
-- Name: chain_owner_restaurants chain_owner_restaurants_select_self; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY chain_owner_restaurants_select_self ON public.chain_owner_restaurants FOR SELECT TO authenticated USING (public.is_active_chain_owner_for_restaurant(restaurant_id));


--
-- Name: chain_synced_abnormal_operations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.chain_synced_abnormal_operations ENABLE ROW LEVEL SECURITY;

--
-- Name: chain_synced_abnormal_operations chain_synced_abnormal_ops_select_chain_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY chain_synced_abnormal_ops_select_chain_owner ON public.chain_synced_abnormal_operations FOR SELECT TO authenticated USING (public.is_active_chain_owner_for_restaurant(restaurant_id));


--
-- Name: chain_synced_days; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.chain_synced_days ENABLE ROW LEVEL SECURITY;

--
-- Name: chain_synced_table_sessions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.chain_synced_table_sessions ENABLE ROW LEVEL SECURITY;

--
-- Name: chain_synced_table_sessions chain_synced_table_sessions_select_chain_owner; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY chain_synced_table_sessions_select_chain_owner ON public.chain_synced_table_sessions FOR SELECT TO authenticated USING (public.is_active_chain_owner_for_restaurant(restaurant_id));


--
-- Name: checkout_invoice_tickets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.checkout_invoice_tickets ENABLE ROW LEVEL SECURITY;

--
-- Name: checkout_invoice_tickets checkout_invoice_tickets_staff_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY checkout_invoice_tickets_staff_select ON public.checkout_invoice_tickets FOR SELECT TO authenticated USING (((restaurant_id IN ( SELECT public.auth_owned_restaurant_ids() AS auth_owned_restaurant_ids)) OR public.staff_has_restaurant_permission(restaurant_id, ARRAY['checkout.confirm_payment'::text, 'checkout.sync_bill'::text])));


--
-- Name: dish_feedback; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.dish_feedback ENABLE ROW LEVEL SECURITY;

--
-- Name: feedback_sessions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.feedback_sessions ENABLE ROW LEVEL SECURITY;

--
-- Name: fiscal_signing_installations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.fiscal_signing_installations ENABLE ROW LEVEL SECURITY;

--
-- Name: fiscal_terminal_pairings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.fiscal_terminal_pairings ENABLE ROW LEVEL SECURITY;

--
-- Name: fiscal_terminals; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.fiscal_terminals ENABLE ROW LEVEL SECURITY;

--
-- Name: fleet_releases; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.fleet_releases ENABLE ROW LEVEL SECURITY;

--
-- Name: fleet_rollouts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.fleet_rollouts ENABLE ROW LEVEL SECURITY;

--
-- Name: fleet_upgrade_signals; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.fleet_upgrade_signals ENABLE ROW LEVEL SECURITY;

--
-- Name: fleet_upgrade_signals fleet_upgrade_signals_authenticated_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY fleet_upgrade_signals_authenticated_select ON public.fleet_upgrade_signals FOR SELECT TO authenticated USING (true);


--
-- Name: kitchen_screen_stations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.kitchen_screen_stations ENABLE ROW LEVEL SECURITY;

--
-- Name: kitchen_screen_stations kitchen_screen_stations_owner_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY kitchen_screen_stations_owner_all ON public.kitchen_screen_stations TO authenticated USING ((screen_id IN ( SELECT ks.id
   FROM public.kitchen_screens ks
  WHERE (ks.restaurant_id IN ( SELECT restaurants.id
           FROM public.restaurants
          WHERE (restaurants.owner_id = auth.uid())))))) WITH CHECK ((screen_id IN ( SELECT ks.id
   FROM public.kitchen_screens ks
  WHERE (ks.restaurant_id IN ( SELECT restaurants.id
           FROM public.restaurants
          WHERE (restaurants.owner_id = auth.uid()))))));


--
-- Name: kitchen_screen_stations kitchen_screen_stations_staff_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY kitchen_screen_stations_staff_select ON public.kitchen_screen_stations FOR SELECT TO authenticated USING ((screen_id IN ( SELECT ks.id
   FROM public.kitchen_screens ks
  WHERE public.is_active_restaurant_staff(ks.restaurant_id))));


--
-- Name: kitchen_screens; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.kitchen_screens ENABLE ROW LEVEL SECURITY;

--
-- Name: kitchen_screens kitchen_screens_owner_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY kitchen_screens_owner_all ON public.kitchen_screens TO authenticated USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = auth.uid())))) WITH CHECK ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = auth.uid()))));


--
-- Name: kitchen_screens kitchen_screens_staff_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY kitchen_screens_staff_select ON public.kitchen_screens FOR SELECT TO authenticated USING (public.is_active_restaurant_staff(restaurant_id));


--
-- Name: menu_catalog_signals; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.menu_catalog_signals ENABLE ROW LEVEL SECURITY;

--
-- Name: menu_catalog_signals menu_catalog_signals_select_public; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY menu_catalog_signals_select_public ON public.menu_catalog_signals FOR SELECT TO authenticated, anon USING (true);


--
-- Name: menu_categories; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.menu_categories ENABLE ROW LEVEL SECURITY;

--
-- Name: menu_categories menu_categories_frontdesk_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY menu_categories_frontdesk_all ON public.menu_categories TO authenticated USING (public.is_active_restaurant_staff(restaurant_id, ARRAY['frontdesk'::text, 'owner'::text])) WITH CHECK (public.is_active_restaurant_staff(restaurant_id, ARRAY['frontdesk'::text, 'owner'::text]));


--
-- Name: menu_categories menu_categories_owner_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY menu_categories_owner_all ON public.menu_categories USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid))))) WITH CHECK ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: menu_categories menu_categories_public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY menu_categories_public_read ON public.menu_categories FOR SELECT USING (true);


--
-- Name: menu_choice_groups; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.menu_choice_groups ENABLE ROW LEVEL SECURITY;

--
-- Name: menu_choice_groups menu_choice_groups_frontdesk_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY menu_choice_groups_frontdesk_all ON public.menu_choice_groups TO authenticated USING (public.is_active_restaurant_staff(restaurant_id, ARRAY['frontdesk'::text, 'owner'::text])) WITH CHECK (public.is_active_restaurant_staff(restaurant_id, ARRAY['frontdesk'::text, 'owner'::text]));


--
-- Name: menu_choice_groups menu_choice_groups_owner_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY menu_choice_groups_owner_all ON public.menu_choice_groups USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid))))) WITH CHECK ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: menu_choice_groups menu_choice_groups_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY menu_choice_groups_select ON public.menu_choice_groups FOR SELECT USING (true);


--
-- Name: menu_choice_options; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.menu_choice_options ENABLE ROW LEVEL SECURITY;

--
-- Name: menu_choice_options menu_choice_options_frontdesk_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY menu_choice_options_frontdesk_all ON public.menu_choice_options TO authenticated USING (public.is_active_restaurant_staff(restaurant_id, ARRAY['frontdesk'::text, 'owner'::text])) WITH CHECK (public.is_active_restaurant_staff(restaurant_id, ARRAY['frontdesk'::text, 'owner'::text]));


--
-- Name: menu_choice_options menu_choice_options_owner_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY menu_choice_options_owner_all ON public.menu_choice_options USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid))))) WITH CHECK ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: menu_choice_options menu_choice_options_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY menu_choice_options_select ON public.menu_choice_options FOR SELECT USING (true);


--
-- Name: menu_item_buffet_prices; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.menu_item_buffet_prices ENABLE ROW LEVEL SECURITY;

--
-- Name: menu_item_buffet_prices menu_item_buffet_prices_owner_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY menu_item_buffet_prices_owner_all ON public.menu_item_buffet_prices TO authenticated USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid))))) WITH CHECK ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: menu_item_buffet_prices menu_item_buffet_prices_public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY menu_item_buffet_prices_public_read ON public.menu_item_buffet_prices FOR SELECT USING (true);


--
-- Name: menu_item_buffet_prices menu_item_buffet_prices_staff_menu_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY menu_item_buffet_prices_staff_menu_all ON public.menu_item_buffet_prices TO authenticated USING (public.staff_has_restaurant_permission(restaurant_id, ARRAY['dashboard.menu.view'::text])) WITH CHECK (public.staff_has_restaurant_permission(restaurant_id, ARRAY['dashboard.menu.view'::text]));


--
-- Name: menu_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.menu_items ENABLE ROW LEVEL SECURITY;

--
-- Name: menu_items menu_items_frontdesk_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY menu_items_frontdesk_all ON public.menu_items TO authenticated USING (public.is_active_restaurant_staff(restaurant_id, ARRAY['frontdesk'::text, 'owner'::text])) WITH CHECK (public.is_active_restaurant_staff(restaurant_id, ARRAY['frontdesk'::text, 'owner'::text]));


--
-- Name: menu_items menu_items_owner_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY menu_items_owner_all ON public.menu_items USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid))))) WITH CHECK ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: menu_items menu_items_public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY menu_items_public_read ON public.menu_items FOR SELECT USING (true);


--
-- Name: menu_note_preset_groups; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.menu_note_preset_groups ENABLE ROW LEVEL SECURITY;

--
-- Name: menu_note_preset_groups menu_note_preset_groups_frontdesk_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY menu_note_preset_groups_frontdesk_all ON public.menu_note_preset_groups TO authenticated USING (public.is_active_restaurant_staff(restaurant_id, ARRAY['frontdesk'::text, 'owner'::text])) WITH CHECK (public.is_active_restaurant_staff(restaurant_id, ARRAY['frontdesk'::text, 'owner'::text]));


--
-- Name: menu_note_preset_groups menu_note_preset_groups_owner_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY menu_note_preset_groups_owner_all ON public.menu_note_preset_groups USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid))))) WITH CHECK ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: menu_note_preset_groups menu_note_preset_groups_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY menu_note_preset_groups_select ON public.menu_note_preset_groups FOR SELECT USING (true);


--
-- Name: menu_note_presets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.menu_note_presets ENABLE ROW LEVEL SECURITY;

--
-- Name: menu_note_presets menu_note_presets_frontdesk_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY menu_note_presets_frontdesk_all ON public.menu_note_presets TO authenticated USING (public.is_active_restaurant_staff(restaurant_id, ARRAY['frontdesk'::text, 'owner'::text])) WITH CHECK (public.is_active_restaurant_staff(restaurant_id, ARRAY['frontdesk'::text, 'owner'::text]));


--
-- Name: menu_note_presets menu_note_presets_owner_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY menu_note_presets_owner_all ON public.menu_note_presets USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid))))) WITH CHECK ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: menu_note_presets menu_note_presets_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY menu_note_presets_select ON public.menu_note_presets FOR SELECT USING (true);


--
-- Name: menu_recommended_items; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.menu_recommended_items ENABLE ROW LEVEL SECURITY;

--
-- Name: menu_recommended_items menu_recommended_items_frontdesk_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY menu_recommended_items_frontdesk_all ON public.menu_recommended_items TO authenticated USING (public.is_active_restaurant_staff(restaurant_id, ARRAY['frontdesk'::text])) WITH CHECK (public.is_active_restaurant_staff(restaurant_id, ARRAY['frontdesk'::text]));


--
-- Name: menu_recommended_items menu_recommended_items_owner_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY menu_recommended_items_owner_all ON public.menu_recommended_items USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid))))) WITH CHECK ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: menu_recommended_items menu_recommended_items_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY menu_recommended_items_select ON public.menu_recommended_items FOR SELECT USING (true);


--
-- Name: online_takeaway_orders; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.online_takeaway_orders ENABLE ROW LEVEL SECURITY;

--
-- Name: online_takeaway_orders online_takeaway_orders_staff_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY online_takeaway_orders_staff_select ON public.online_takeaway_orders FOR SELECT TO authenticated USING (((restaurant_id IN ( SELECT public.auth_owned_restaurant_ids() AS auth_owned_restaurant_ids)) OR public.staff_has_restaurant_permission(restaurant_id, ARRAY['dashboard.online_takeaway.view'::text])));


--
-- Name: operation_logs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.operation_logs ENABLE ROW LEVEL SECURITY;

--
-- Name: order_append_idempotency; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.order_append_idempotency ENABLE ROW LEVEL SECURITY;

--
-- Name: orders; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

--
-- Name: orders orders_anon_select_open_session; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY orders_anon_select_open_session ON public.orders FOR SELECT TO anon USING (public.table_session_is_open_or_billing(session_id));


--
-- Name: orders orders_cashier_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY orders_cashier_select ON public.orders FOR SELECT TO authenticated USING (public.is_active_restaurant_staff(restaurant_id, ARRAY['cashier'::text]));


--
-- Name: orders orders_frontdesk_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY orders_frontdesk_select ON public.orders FOR SELECT TO authenticated USING (public.is_active_restaurant_staff(restaurant_id, ARRAY['frontdesk'::text, 'cashier'::text, 'waiter'::text, 'custom'::text, 'owner'::text]));


--
-- Name: orders orders_kitchen_staff_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY orders_kitchen_staff_select ON public.orders FOR SELECT TO authenticated USING (public.is_active_restaurant_staff(restaurant_id, ARRAY['kitchen'::text]));


--
-- Name: orders orders_owner_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY orders_owner_select ON public.orders FOR SELECT TO authenticated USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: orders orders_owner_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY orders_owner_update ON public.orders FOR UPDATE USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: orders orders_staff_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY orders_staff_select ON public.orders FOR SELECT TO authenticated USING (public.is_active_restaurant_staff(restaurant_id));


--
-- Name: orders orders_staff_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY orders_staff_update ON public.orders FOR UPDATE TO authenticated USING (public.is_active_restaurant_staff(restaurant_id, ARRAY['kitchen'::text, 'waiter'::text])) WITH CHECK (public.is_active_restaurant_staff(restaurant_id, ARRAY['kitchen'::text, 'waiter'::text]));


--
-- Name: platform_admin_accounts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.platform_admin_accounts ENABLE ROW LEVEL SECURITY;

--
-- Name: platform_admin_audit_log; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.platform_admin_audit_log ENABLE ROW LEVEL SECURITY;

--
-- Name: platform_pro_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.platform_pro_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: print_agent_devices; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.print_agent_devices ENABLE ROW LEVEL SECURITY;

--
-- Name: print_agent_devices print_agent_devices_owner_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY print_agent_devices_owner_select ON public.print_agent_devices FOR SELECT USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: print_agent_pairings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.print_agent_pairings ENABLE ROW LEVEL SECURITY;

--
-- Name: print_agent_pairings print_agent_pairings_owner_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY print_agent_pairings_owner_insert ON public.print_agent_pairings FOR INSERT WITH CHECK ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: print_agent_pairings print_agent_pairings_owner_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY print_agent_pairings_owner_select ON public.print_agent_pairings FOR SELECT USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: print_agent_pairings print_agent_pairings_owner_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY print_agent_pairings_owner_update ON public.print_agent_pairings FOR UPDATE USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: print_agent_support_tokens; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.print_agent_support_tokens ENABLE ROW LEVEL SECURITY;

--
-- Name: print_agent_version_changes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.print_agent_version_changes ENABLE ROW LEVEL SECURITY;

--
-- Name: print_jobs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.print_jobs ENABLE ROW LEVEL SECURITY;

--
-- Name: print_jobs print_jobs_owner_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY print_jobs_owner_delete ON public.print_jobs FOR DELETE USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: print_jobs print_jobs_owner_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY print_jobs_owner_insert ON public.print_jobs FOR INSERT WITH CHECK ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: print_jobs print_jobs_owner_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY print_jobs_owner_select ON public.print_jobs FOR SELECT USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: print_jobs print_jobs_owner_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY print_jobs_owner_update ON public.print_jobs FOR UPDATE USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: print_jobs print_jobs_print_agent_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY print_jobs_print_agent_select ON public.print_jobs FOR SELECT TO authenticated USING (public.is_active_restaurant_staff(restaurant_id, ARRAY['print_agent'::text]));


--
-- Name: print_stations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.print_stations ENABLE ROW LEVEL SECURITY;

--
-- Name: print_stations print_stations_frontdesk_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY print_stations_frontdesk_all ON public.print_stations TO authenticated USING (public.is_active_restaurant_staff(restaurant_id, ARRAY['frontdesk'::text, 'owner'::text])) WITH CHECK (public.is_active_restaurant_staff(restaurant_id, ARRAY['frontdesk'::text, 'owner'::text]));


--
-- Name: print_stations print_stations_owner_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY print_stations_owner_all ON public.print_stations USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid))))) WITH CHECK ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: print_stations print_stations_public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY print_stations_public_read ON public.print_stations FOR SELECT USING (true);


--
-- Name: pro_feature_products; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pro_feature_products ENABLE ROW LEVEL SECURITY;

--
-- Name: reservation_tables; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.reservation_tables ENABLE ROW LEVEL SECURITY;

--
-- Name: reservation_tables reservation_tables_staff_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY reservation_tables_staff_select ON public.reservation_tables FOR SELECT TO authenticated USING (((restaurant_id IN ( SELECT public.auth_owned_restaurant_ids() AS auth_owned_restaurant_ids)) OR public.staff_has_restaurant_permission(restaurant_id, ARRAY['dashboard.reservations.view'::text])));


--
-- Name: reservations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.reservations ENABLE ROW LEVEL SECURITY;

--
-- Name: reservations reservations_staff_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY reservations_staff_select ON public.reservations FOR SELECT TO authenticated USING (((restaurant_id IN ( SELECT public.auth_owned_restaurant_ids() AS auth_owned_restaurant_ids)) OR public.staff_has_restaurant_permission(restaurant_id, ARRAY['dashboard.reservations.view'::text])));


--
-- Name: restaurant_installations; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.restaurant_installations ENABLE ROW LEVEL SECURITY;

--
-- Name: restaurant_pro_feature_grants; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.restaurant_pro_feature_grants ENABLE ROW LEVEL SECURITY;

--
-- Name: restaurant_roles; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.restaurant_roles ENABLE ROW LEVEL SECURITY;

--
-- Name: restaurant_roles restaurant_roles_owner_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY restaurant_roles_owner_all ON public.restaurant_roles TO authenticated USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid))))) WITH CHECK ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: restaurant_roles restaurant_roles_staff_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY restaurant_roles_staff_select ON public.restaurant_roles FOR SELECT TO authenticated USING (public.is_active_restaurant_staff(restaurant_id, ARRAY['kitchen'::text, 'waiter'::text, 'cashier'::text, 'frontdesk'::text, 'custom'::text, 'owner'::text]));


--
-- Name: restaurant_staff_accounts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.restaurant_staff_accounts ENABLE ROW LEVEL SECURITY;

--
-- Name: restaurant_staff_accounts restaurant_staff_accounts_owner_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY restaurant_staff_accounts_owner_all ON public.restaurant_staff_accounts TO authenticated USING ((restaurant_id IN ( SELECT public.auth_owned_restaurant_ids() AS auth_owned_restaurant_ids))) WITH CHECK ((restaurant_id IN ( SELECT public.auth_owned_restaurant_ids() AS auth_owned_restaurant_ids)));


--
-- Name: restaurant_staff_accounts restaurant_staff_accounts_staff_select_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY restaurant_staff_accounts_staff_select_own ON public.restaurant_staff_accounts FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) AND (disabled_at IS NULL)));


--
-- Name: restaurant_table_group_members; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.restaurant_table_group_members ENABLE ROW LEVEL SECURITY;

--
-- Name: restaurant_table_group_members restaurant_table_group_members_owner_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY restaurant_table_group_members_owner_all ON public.restaurant_table_group_members USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid))))) WITH CHECK ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: restaurant_table_group_members restaurant_table_group_members_staff_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY restaurant_table_group_members_staff_select ON public.restaurant_table_group_members FOR SELECT TO authenticated USING (public.is_active_restaurant_staff(restaurant_id, ARRAY['kitchen'::text, 'waiter'::text, 'cashier'::text]));


--
-- Name: restaurant_table_groups; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.restaurant_table_groups ENABLE ROW LEVEL SECURITY;

--
-- Name: restaurant_table_groups restaurant_table_groups_owner_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY restaurant_table_groups_owner_all ON public.restaurant_table_groups USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid))))) WITH CHECK ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: restaurant_table_groups restaurant_table_groups_staff_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY restaurant_table_groups_staff_select ON public.restaurant_table_groups FOR SELECT TO authenticated USING (public.is_active_restaurant_staff(restaurant_id, ARRAY['kitchen'::text, 'waiter'::text, 'cashier'::text]));


--
-- Name: restaurant_tables; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.restaurant_tables ENABLE ROW LEVEL SECURITY;

--
-- Name: restaurant_tables restaurant_tables_owner_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY restaurant_tables_owner_all ON public.restaurant_tables USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid))))) WITH CHECK ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: restaurant_tables restaurant_tables_staff_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY restaurant_tables_staff_select ON public.restaurant_tables FOR SELECT TO authenticated USING (((deleted_at IS NULL) AND public.is_active_restaurant_staff(restaurant_id, ARRAY['kitchen'::text, 'waiter'::text, 'cashier'::text])));


--
-- Name: restaurants; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.restaurants ENABLE ROW LEVEL SECURITY;

--
-- Name: restaurants restaurants_delete_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY restaurants_delete_own ON public.restaurants FOR DELETE USING ((owner_id = ( SELECT auth.uid() AS uid)));


--
-- Name: restaurants restaurants_insert_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY restaurants_insert_own ON public.restaurants FOR INSERT WITH CHECK ((owner_id = ( SELECT auth.uid() AS uid)));


--
-- Name: restaurants restaurants_select_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY restaurants_select_own ON public.restaurants FOR SELECT USING ((owner_id = ( SELECT auth.uid() AS uid)));


--
-- Name: restaurants restaurants_staff_select_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY restaurants_staff_select_own ON public.restaurants FOR SELECT TO authenticated USING ((id IN ( SELECT public.auth_staff_restaurant_ids() AS auth_staff_restaurant_ids)));


--
-- Name: restaurants restaurants_update_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY restaurants_update_own ON public.restaurants FOR UPDATE USING ((owner_id = ( SELECT auth.uid() AS uid)));


--
-- Name: session_collected_payments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.session_collected_payments ENABLE ROW LEVEL SECURITY;

--
-- Name: session_collected_payments session_collected_payments_cashier_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY session_collected_payments_cashier_select ON public.session_collected_payments FOR SELECT TO authenticated USING (public.is_active_restaurant_staff(restaurant_id, ARRAY['cashier'::text]));


--
-- Name: session_collected_payments session_collected_payments_frontdesk_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY session_collected_payments_frontdesk_select ON public.session_collected_payments FOR SELECT TO authenticated USING (public.is_active_restaurant_staff(restaurant_id, ARRAY['frontdesk'::text]));


--
-- Name: session_collected_payments session_collected_payments_owner_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY session_collected_payments_owner_select ON public.session_collected_payments FOR SELECT TO authenticated USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: staff_identities; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.staff_identities ENABLE ROW LEVEL SECURITY;

--
-- Name: store_upgrade_tasks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.store_upgrade_tasks ENABLE ROW LEVEL SECURITY;

--
-- Name: subscription_base_product; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.subscription_base_product ENABLE ROW LEVEL SECURITY;

--
-- Name: table_checkout_signals; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.table_checkout_signals ENABLE ROW LEVEL SECURITY;

--
-- Name: table_checkout_signals table_checkout_signals_select_open_session; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY table_checkout_signals_select_open_session ON public.table_checkout_signals FOR SELECT TO authenticated, anon USING (public.table_session_allows_checkout_signals(session_id));


--
-- Name: table_order_round_clients; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.table_order_round_clients ENABLE ROW LEVEL SECURITY;

--
-- Name: table_order_round_lines; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.table_order_round_lines ENABLE ROW LEVEL SECURITY;

--
-- Name: table_order_round_lines table_order_round_lines_select_open_session; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY table_order_round_lines_select_open_session ON public.table_order_round_lines FOR SELECT TO authenticated, anon USING ((EXISTS ( SELECT 1
   FROM public.table_order_rounds r
  WHERE ((r.id = table_order_round_lines.round_id) AND public.table_session_is_open_or_billing(r.session_id)))));


--
-- Name: table_order_rounds; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.table_order_rounds ENABLE ROW LEVEL SECURITY;

--
-- Name: table_order_rounds table_order_rounds_select_open_session; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY table_order_rounds_select_open_session ON public.table_order_rounds FOR SELECT TO authenticated, anon USING (public.table_session_is_open_or_billing(session_id));


--
-- Name: table_party_group_members; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.table_party_group_members ENABLE ROW LEVEL SECURITY;

--
-- Name: table_party_group_members table_party_group_members_owner_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY table_party_group_members_owner_all ON public.table_party_group_members USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid))))) WITH CHECK ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: table_party_group_members table_party_group_members_staff_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY table_party_group_members_staff_select ON public.table_party_group_members FOR SELECT TO authenticated USING (public.is_active_restaurant_staff(restaurant_id, ARRAY['kitchen'::text, 'waiter'::text, 'cashier'::text]));


--
-- Name: table_party_groups; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.table_party_groups ENABLE ROW LEVEL SECURITY;

--
-- Name: table_party_groups table_party_groups_owner_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY table_party_groups_owner_all ON public.table_party_groups USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid))))) WITH CHECK ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: table_party_groups table_party_groups_staff_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY table_party_groups_staff_select ON public.table_party_groups FOR SELECT TO authenticated USING (public.is_active_restaurant_staff(restaurant_id, ARRAY['kitchen'::text, 'waiter'::text, 'cashier'::text]));


--
-- Name: table_session_events; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.table_session_events ENABLE ROW LEVEL SECURITY;

--
-- Name: table_session_events table_session_events_owner_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY table_session_events_owner_select ON public.table_session_events FOR SELECT TO authenticated USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: table_session_events table_session_events_staff_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY table_session_events_staff_select ON public.table_session_events FOR SELECT TO authenticated USING (public.is_active_restaurant_staff(restaurant_id, ARRAY['waiter'::text, 'frontdesk'::text, 'cashier'::text, 'owner'::text]));


--
-- Name: table_sessions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.table_sessions ENABLE ROW LEVEL SECURITY;

--
-- Name: table_sessions table_sessions_anon_select_open_billing; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY table_sessions_anon_select_open_billing ON public.table_sessions FOR SELECT TO anon USING ((status = ANY (ARRAY['open'::text, 'billing'::text])));


--
-- Name: POLICY table_sessions_anon_select_open_billing ON table_sessions; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON POLICY table_sessions_anon_select_open_billing ON public.table_sessions IS 'Anon Realtime CDC for guest menu table_id doorbell (开台 discovery). Only open|billing; closed rows remain hidden.';


--
-- Name: table_sessions table_sessions_owner_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY table_sessions_owner_select ON public.table_sessions FOR SELECT TO authenticated USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: table_sessions table_sessions_owner_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY table_sessions_owner_update ON public.table_sessions FOR UPDATE TO authenticated USING ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid))))) WITH CHECK ((restaurant_id IN ( SELECT restaurants.id
   FROM public.restaurants
  WHERE (restaurants.owner_id = ( SELECT auth.uid() AS uid)))));


--
-- Name: table_sessions table_sessions_staff_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY table_sessions_staff_select ON public.table_sessions FOR SELECT TO authenticated USING (public.staff_has_restaurant_permission(restaurant_id, ARRAY['dashboard.waiter_board.view'::text, 'floor.waiter_board.view'::text]));


--
-- Name: SCHEMA public; Type: ACL; Schema: -; Owner: -
--

REVOKE USAGE ON SCHEMA public FROM PUBLIC;
GRANT ALL ON SCHEMA public TO anon;
GRANT ALL ON SCHEMA public TO authenticated;
GRANT ALL ON SCHEMA public TO service_role;


--
-- Name: FUNCTION abnormal_operations_owner_list(p_restaurant_id uuid, p_start_utc timestamp with time zone, p_end_exclusive_utc timestamp with time zone, p_type text, p_risk_level text, p_operator_id uuid, p_table_id uuid, p_status text, p_page integer, p_page_size integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.abnormal_operations_owner_list(p_restaurant_id uuid, p_start_utc timestamp with time zone, p_end_exclusive_utc timestamp with time zone, p_type text, p_risk_level text, p_operator_id uuid, p_table_id uuid, p_status text, p_page integer, p_page_size integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.abnormal_operations_owner_list(p_restaurant_id uuid, p_start_utc timestamp with time zone, p_end_exclusive_utc timestamp with time zone, p_type text, p_risk_level text, p_operator_id uuid, p_table_id uuid, p_status text, p_page integer, p_page_size integer) TO service_role;


--
-- Name: TABLE online_takeaway_orders; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.online_takeaway_orders TO service_role;
GRANT SELECT ON TABLE public.online_takeaway_orders TO authenticated;


--
-- Name: FUNCTION accept_online_takeaway_order(p_restaurant_id uuid, p_order_id uuid, p_actor_user_id uuid, p_actor_name text, p_merchant_note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.accept_online_takeaway_order(p_restaurant_id uuid, p_order_id uuid, p_actor_user_id uuid, p_actor_name text, p_merchant_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.accept_online_takeaway_order(p_restaurant_id uuid, p_order_id uuid, p_actor_user_id uuid, p_actor_name text, p_merchant_note text) TO service_role;


--
-- Name: FUNCTION allocate_proportional_cents(p_total bigint, p_weights bigint[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.allocate_proportional_cents(p_total bigint, p_weights bigint[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.allocate_proportional_cents(p_total bigint, p_weights bigint[]) TO service_role;


--
-- Name: FUNCTION append_order_items(p_restaurant_id uuid, p_session_id uuid, p_table_id uuid, p_display_name text, p_new_items jsonb, p_priced_buffet_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.append_order_items(p_restaurant_id uuid, p_session_id uuid, p_table_id uuid, p_display_name text, p_new_items jsonb, p_priced_buffet_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.append_order_items(p_restaurant_id uuid, p_session_id uuid, p_table_id uuid, p_display_name text, p_new_items jsonb, p_priced_buffet_id uuid) TO service_role;


--
-- Name: FUNCTION assert_restaurant_session_operator(p_restaurant_id uuid, p_operator_user_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.assert_restaurant_session_operator(p_restaurant_id uuid, p_operator_user_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.assert_restaurant_session_operator(p_restaurant_id uuid, p_operator_user_id uuid) TO service_role;


--
-- Name: FUNCTION assign_reservation_tables(p_restaurant_id uuid, p_reservation_id uuid, p_table_ids uuid[], p_start_at timestamp with time zone, p_end_at timestamp with time zone, p_duration_minutes integer, p_update_duration boolean, p_actor_user_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.assign_reservation_tables(p_restaurant_id uuid, p_reservation_id uuid, p_table_ids uuid[], p_start_at timestamp with time zone, p_end_at timestamp with time zone, p_duration_minutes integer, p_update_duration boolean, p_actor_user_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.assign_reservation_tables(p_restaurant_id uuid, p_reservation_id uuid, p_table_ids uuid[], p_start_at timestamp with time zone, p_end_at timestamp with time zone, p_duration_minutes integer, p_update_duration boolean, p_actor_user_id uuid) TO service_role;


--
-- Name: FUNCTION auth_owned_restaurant_ids(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.auth_owned_restaurant_ids() FROM PUBLIC;
GRANT ALL ON FUNCTION public.auth_owned_restaurant_ids() TO service_role;
GRANT ALL ON FUNCTION public.auth_owned_restaurant_ids() TO authenticated;


--
-- Name: FUNCTION auth_staff_restaurant_ids(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.auth_staff_restaurant_ids() FROM PUBLIC;
GRANT ALL ON FUNCTION public.auth_staff_restaurant_ids() TO service_role;
GRANT ALL ON FUNCTION public.auth_staff_restaurant_ids() TO authenticated;


--
-- Name: FUNCTION bill_splits_bump_revision(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.bill_splits_bump_revision() FROM PUBLIC;
GRANT ALL ON FUNCTION public.bill_splits_bump_revision() TO service_role;


--
-- Name: FUNCTION bill_splits_individual_sync(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.bill_splits_individual_sync() FROM PUBLIC;
GRANT ALL ON FUNCTION public.bill_splits_individual_sync() TO service_role;


--
-- Name: FUNCTION buffet_calendar_kind(p_restaurant_id uuid, p_at timestamp with time zone); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.buffet_calendar_kind(p_restaurant_id uuid, p_at timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.buffet_calendar_kind(p_restaurant_id uuid, p_at timestamp with time zone) TO service_role;
GRANT ALL ON FUNCTION public.buffet_calendar_kind(p_restaurant_id uuid, p_at timestamp with time zone) TO authenticated;


--
-- Name: FUNCTION buffet_current_slot_id(p_restaurant_id uuid, p_at timestamp with time zone); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.buffet_current_slot_id(p_restaurant_id uuid, p_at timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.buffet_current_slot_id(p_restaurant_id uuid, p_at timestamp with time zone) TO service_role;


--
-- Name: FUNCTION buffet_openable_ids(p_restaurant_id uuid, p_at timestamp with time zone); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.buffet_openable_ids(p_restaurant_id uuid, p_at timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.buffet_openable_ids(p_restaurant_id uuid, p_at timestamp with time zone) TO service_role;


--
-- Name: FUNCTION buffet_slot_distance_seconds(p_start time without time zone, p_end time without time zone, p_at time without time zone); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.buffet_slot_distance_seconds(p_start time without time zone, p_end time without time zone, p_at time without time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.buffet_slot_distance_seconds(p_start time without time zone, p_end time without time zone, p_at time without time zone) TO service_role;
GRANT ALL ON FUNCTION public.buffet_slot_distance_seconds(p_start time without time zone, p_end time without time zone, p_at time without time zone) TO authenticated;


--
-- Name: TABLE abnormal_operations; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.abnormal_operations TO anon;
GRANT ALL ON TABLE public.abnormal_operations TO authenticated;
GRANT ALL ON TABLE public.abnormal_operations TO service_role;


--
-- Name: TABLE chain_synced_abnormal_operations; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.chain_synced_abnormal_operations TO anon;
GRANT ALL ON TABLE public.chain_synced_abnormal_operations TO authenticated;
GRANT ALL ON TABLE public.chain_synced_abnormal_operations TO service_role;


--
-- Name: TABLE restaurants; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.restaurants TO anon;
GRANT ALL ON TABLE public.restaurants TO authenticated;
GRANT ALL ON TABLE public.restaurants TO service_role;


--
-- Name: TABLE chain_abnormal_rows; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.chain_abnormal_rows TO service_role;


--
-- Name: FUNCTION chain_abnormals(p_windows jsonb, p_risk text, p_pending_only boolean, p_cursor_at timestamp with time zone, p_cursor_store uuid, p_cursor_id uuid, p_limit integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.chain_abnormals(p_windows jsonb, p_risk text, p_pending_only boolean, p_cursor_at timestamp with time zone, p_cursor_store uuid, p_cursor_id uuid, p_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.chain_abnormals(p_windows jsonb, p_risk text, p_pending_only boolean, p_cursor_at timestamp with time zone, p_cursor_store uuid, p_cursor_id uuid, p_limit integer) TO service_role;


--
-- Name: TABLE chain_synced_table_sessions; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.chain_synced_table_sessions TO anon;
GRANT ALL ON TABLE public.chain_synced_table_sessions TO authenticated;
GRANT ALL ON TABLE public.chain_synced_table_sessions TO service_role;


--
-- Name: FUNCTION chain_bills(p_windows jsonb, p_channel text, p_hide_empty boolean, p_query text, p_cursor_at timestamp with time zone, p_cursor_store uuid, p_cursor_id uuid, p_limit integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.chain_bills(p_windows jsonb, p_channel text, p_hide_empty boolean, p_query text, p_cursor_at timestamp with time zone, p_cursor_store uuid, p_cursor_id uuid, p_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.chain_bills(p_windows jsonb, p_channel text, p_hide_empty boolean, p_query text, p_cursor_at timestamp with time zone, p_cursor_store uuid, p_cursor_id uuid, p_limit integer) TO service_role;


--
-- Name: FUNCTION chain_business_day_changes(p_restaurant_id uuid, p_timezone text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.chain_business_day_changes(p_restaurant_id uuid, p_timezone text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.chain_business_day_changes(p_restaurant_id uuid, p_timezone text) TO service_role;


--
-- Name: FUNCTION chain_dish_ranking(p_windows jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.chain_dish_ranking(p_windows jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.chain_dish_ranking(p_windows jsonb) TO service_role;


--
-- Name: FUNCTION chain_ledger_totals(p_windows jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.chain_ledger_totals(p_windows jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.chain_ledger_totals(p_windows jsonb) TO service_role;


--
-- Name: FUNCTION checkout_discount_factor(p_discount_rate numeric); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.checkout_discount_factor(p_discount_rate numeric) FROM PUBLIC;
GRANT ALL ON FUNCTION public.checkout_discount_factor(p_discount_rate numeric) TO service_role;


--
-- Name: FUNCTION checkout_invoice_ticket_adds_up(p_lines jsonb, p_gross_before_discount numeric, p_discount_total numeric, p_gross_total numeric, p_payment_lines jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.checkout_invoice_ticket_adds_up(p_lines jsonb, p_gross_before_discount numeric, p_discount_total numeric, p_gross_total numeric, p_payment_lines jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.checkout_invoice_ticket_adds_up(p_lines jsonb, p_gross_before_discount numeric, p_discount_total numeric, p_gross_total numeric, p_payment_lines jsonb) TO service_role;


--
-- Name: FUNCTION checkout_invoice_tickets_guard_update(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.checkout_invoice_tickets_guard_update() FROM PUBLIC;
GRANT ALL ON FUNCTION public.checkout_invoice_tickets_guard_update() TO service_role;


--
-- Name: FUNCTION checkout_round_discount_amount(p_pre_amount numeric, p_discount_rate numeric); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.checkout_round_discount_amount(p_pre_amount numeric, p_discount_rate numeric) FROM PUBLIC;
GRANT ALL ON FUNCTION public.checkout_round_discount_amount(p_pre_amount numeric, p_discount_rate numeric) TO service_role;


--
-- Name: FUNCTION checkout_seat_dues(p_restaurant_id uuid, p_session_id uuid, p_result jsonb, p_total_amount numeric, p_discount_rate numeric); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.checkout_seat_dues(p_restaurant_id uuid, p_session_id uuid, p_result jsonb, p_total_amount numeric, p_discount_rate numeric) FROM PUBLIC;
GRANT ALL ON FUNCTION public.checkout_seat_dues(p_restaurant_id uuid, p_session_id uuid, p_result jsonb, p_total_amount numeric, p_discount_rate numeric) TO service_role;


--
-- Name: FUNCTION claim_chain_owner_link(p_code_hash text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.claim_chain_owner_link(p_code_hash text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.claim_chain_owner_link(p_code_hash text) TO service_role;


--
-- Name: FUNCTION cleanup_menu_blocked_availability_on_slot_delete(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.cleanup_menu_blocked_availability_on_slot_delete() FROM PUBLIC;
GRANT ALL ON FUNCTION public.cleanup_menu_blocked_availability_on_slot_delete() TO service_role;


--
-- Name: FUNCTION clear_restaurant_business_data(p_restaurant_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.clear_restaurant_business_data(p_restaurant_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.clear_restaurant_business_data(p_restaurant_id uuid) TO service_role;


--
-- Name: FUNCTION close_table_order_rounds_on_session_status(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.close_table_order_rounds_on_session_status() FROM PUBLIC;
GRANT ALL ON FUNCTION public.close_table_order_rounds_on_session_status() TO service_role;


--
-- Name: FUNCTION close_table_session_manual(p_restaurant_id uuid, p_table_id uuid, p_operator_user_id uuid, p_closed_reason text, p_confirm_close boolean, p_unpaid_reason text, p_unpaid_reason_detail text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.close_table_session_manual(p_restaurant_id uuid, p_table_id uuid, p_operator_user_id uuid, p_closed_reason text, p_confirm_close boolean, p_unpaid_reason text, p_unpaid_reason_detail text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.close_table_session_manual(p_restaurant_id uuid, p_table_id uuid, p_operator_user_id uuid, p_closed_reason text, p_confirm_close boolean, p_unpaid_reason text, p_unpaid_reason_detail text) TO service_role;


--
-- Name: FUNCTION close_table_session_operational(p_restaurant_id uuid, p_table_id uuid, p_closed_reason text, p_closed_by_user_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.close_table_session_operational(p_restaurant_id uuid, p_table_id uuid, p_closed_reason text, p_closed_by_user_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.close_table_session_operational(p_restaurant_id uuid, p_table_id uuid, p_closed_reason text, p_closed_by_user_id uuid) TO service_role;


--
-- Name: FUNCTION close_table_session_settled(p_restaurant_id uuid, p_table_id uuid, p_closed_reason text, p_closed_by_user_id uuid, p_settled_payable_amount numeric); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.close_table_session_settled(p_restaurant_id uuid, p_table_id uuid, p_closed_reason text, p_closed_by_user_id uuid, p_settled_payable_amount numeric) FROM PUBLIC;
GRANT ALL ON FUNCTION public.close_table_session_settled(p_restaurant_id uuid, p_table_id uuid, p_closed_reason text, p_closed_by_user_id uuid, p_settled_payable_amount numeric) TO service_role;


--
-- Name: FUNCTION compute_session_payment_gap(p_restaurant_id uuid, p_session_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.compute_session_payment_gap(p_restaurant_id uuid, p_session_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.compute_session_payment_gap(p_restaurant_id uuid, p_session_id uuid) TO service_role;


--
-- Name: FUNCTION confirm_bill_split_payment(p_restaurant_id uuid, p_bill_split_id uuid, p_party_id uuid, p_invoice_ticket jsonb, p_collected_amount numeric, p_created_by_user_id uuid, p_payment_method text, p_hold_open boolean, p_payment_lines jsonb, p_client_request_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.confirm_bill_split_payment(p_restaurant_id uuid, p_bill_split_id uuid, p_party_id uuid, p_invoice_ticket jsonb, p_collected_amount numeric, p_created_by_user_id uuid, p_payment_method text, p_hold_open boolean, p_payment_lines jsonb, p_client_request_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.confirm_bill_split_payment(p_restaurant_id uuid, p_bill_split_id uuid, p_party_id uuid, p_invoice_ticket jsonb, p_collected_amount numeric, p_created_by_user_id uuid, p_payment_method text, p_hold_open boolean, p_payment_lines jsonb, p_client_request_id uuid) TO service_role;


--
-- Name: FUNCTION confirm_bill_split_remaining_payments(p_restaurant_id uuid, p_bill_split_id uuid, p_invoice_ticket jsonb, p_collected_amount numeric, p_created_by_user_id uuid, p_payment_method text, p_client_request_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.confirm_bill_split_remaining_payments(p_restaurant_id uuid, p_bill_split_id uuid, p_invoice_ticket jsonb, p_collected_amount numeric, p_created_by_user_id uuid, p_payment_method text, p_client_request_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.confirm_bill_split_remaining_payments(p_restaurant_id uuid, p_bill_split_id uuid, p_invoice_ticket jsonb, p_collected_amount numeric, p_created_by_user_id uuid, p_payment_method text, p_client_request_id uuid) TO service_role;


--
-- Name: FUNCTION create_reservation(p_restaurant_id uuid, p_client_request_id uuid, p_reservation_date date, p_slot_time text, p_party_size integer, p_guest_name text, p_guest_phone text, p_guest_email text, p_guest_locale text, p_guest_note text, p_source text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.create_reservation(p_restaurant_id uuid, p_client_request_id uuid, p_reservation_date date, p_slot_time text, p_party_size integer, p_guest_name text, p_guest_phone text, p_guest_email text, p_guest_locale text, p_guest_note text, p_source text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.create_reservation(p_restaurant_id uuid, p_client_request_id uuid, p_reservation_date date, p_slot_time text, p_party_size integer, p_guest_name text, p_guest_phone text, p_guest_email text, p_guest_locale text, p_guest_note text, p_source text) TO service_role;


--
-- Name: FUNCTION dashboard_overview_revenue_bundle(p_restaurant_id uuid, p_start_utc timestamp with time zone, p_end_exclusive_utc timestamp with time zone, p_max_sessions integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.dashboard_overview_revenue_bundle(p_restaurant_id uuid, p_start_utc timestamp with time zone, p_end_exclusive_utc timestamp with time zone, p_max_sessions integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.dashboard_overview_revenue_bundle(p_restaurant_id uuid, p_start_utc timestamp with time zone, p_end_exclusive_utc timestamp with time zone, p_max_sessions integer) TO service_role;


--
-- Name: FUNCTION dashboard_overview_revenue_bundles(p_restaurant_ids uuid[], p_start_utc timestamp with time zone, p_end_exclusive_utc timestamp with time zone, p_max_sessions integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.dashboard_overview_revenue_bundles(p_restaurant_ids uuid[], p_start_utc timestamp with time zone, p_end_exclusive_utc timestamp with time zone, p_max_sessions integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.dashboard_overview_revenue_bundles(p_restaurant_ids uuid[], p_start_utc timestamp with time zone, p_end_exclusive_utc timestamp with time zone, p_max_sessions integer) TO service_role;


--
-- Name: FUNCTION delete_menu_items(p_restaurant_id uuid, p_item_ids uuid[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.delete_menu_items(p_restaurant_id uuid, p_item_ids uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.delete_menu_items(p_restaurant_id uuid, p_item_ids uuid[]) TO service_role;


--
-- Name: FUNCTION delete_table_order_round_line(p_session_id uuid, p_guest_client_id uuid, p_line_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.delete_table_order_round_line(p_session_id uuid, p_guest_client_id uuid, p_line_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.delete_table_order_round_line(p_session_id uuid, p_guest_client_id uuid, p_line_id uuid) TO service_role;


--
-- Name: FUNCTION enforce_kitchen_screen_station_limit(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.enforce_kitchen_screen_station_limit() FROM PUBLIC;
GRANT ALL ON FUNCTION public.enforce_kitchen_screen_station_limit() TO service_role;


--
-- Name: FUNCTION enforce_menu_choice_option_same_restaurant(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.enforce_menu_choice_option_same_restaurant() FROM PUBLIC;
GRANT ALL ON FUNCTION public.enforce_menu_choice_option_same_restaurant() TO service_role;


--
-- Name: FUNCTION enforce_menu_item_print_station_ids_same_restaurant(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.enforce_menu_item_print_station_ids_same_restaurant() FROM PUBLIC;
GRANT ALL ON FUNCTION public.enforce_menu_item_print_station_ids_same_restaurant() TO service_role;


--
-- Name: FUNCTION enforce_menu_note_preset_same_restaurant(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.enforce_menu_note_preset_same_restaurant() FROM PUBLIC;
GRANT ALL ON FUNCTION public.enforce_menu_note_preset_same_restaurant() TO service_role;


--
-- Name: FUNCTION enforce_menu_recommended_item_same_restaurant(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.enforce_menu_recommended_item_same_restaurant() FROM PUBLIC;
GRANT ALL ON FUNCTION public.enforce_menu_recommended_item_same_restaurant() TO service_role;


--
-- Name: FUNCTION enforce_print_station_same_restaurant(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.enforce_print_station_same_restaurant() FROM PUBLIC;
GRANT ALL ON FUNCTION public.enforce_print_station_same_restaurant() TO service_role;


--
-- Name: FUNCTION enforce_restaurant_owner_not_staff(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.enforce_restaurant_owner_not_staff() FROM PUBLIC;
GRANT ALL ON FUNCTION public.enforce_restaurant_owner_not_staff() TO service_role;


--
-- Name: FUNCTION enforce_staff_membership_rules(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.enforce_staff_membership_rules() FROM PUBLIC;
GRANT ALL ON FUNCTION public.enforce_staff_membership_rules() TO service_role;


--
-- Name: FUNCTION enforce_table_group_member_same_restaurant(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.enforce_table_group_member_same_restaurant() FROM PUBLIC;
GRANT ALL ON FUNCTION public.enforce_table_group_member_same_restaurant() TO service_role;


--
-- Name: FUNCTION enforce_table_party_member_same_restaurant(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.enforce_table_party_member_same_restaurant() FROM PUBLIC;
GRANT ALL ON FUNCTION public.enforce_table_party_member_same_restaurant() TO service_role;


--
-- Name: FUNCTION generate_table_short_code(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.generate_table_short_code() FROM PUBLIC;
GRANT ALL ON FUNCTION public.generate_table_short_code() TO service_role;
GRANT ALL ON FUNCTION public.generate_table_short_code() TO authenticated;


--
-- Name: TABLE restaurant_tables; Type: ACL; Schema: public; Owner: -
--

GRANT INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,MAINTAIN,UPDATE ON TABLE public.restaurant_tables TO anon;
GRANT ALL ON TABLE public.restaurant_tables TO authenticated;
GRANT ALL ON TABLE public.restaurant_tables TO service_role;


--
-- Name: FUNCTION get_active_restaurant_table(p_restaurant_id uuid, p_table_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.get_active_restaurant_table(p_restaurant_id uuid, p_table_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.get_active_restaurant_table(p_restaurant_id uuid, p_table_id uuid) TO service_role;


--
-- Name: FUNCTION handle_updated_at(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.handle_updated_at() FROM PUBLIC;
GRANT ALL ON FUNCTION public.handle_updated_at() TO service_role;


--
-- Name: FUNCTION individual_checkout_apply(p_restaurant_id uuid, p_session_id uuid, p_table_id uuid, p_display_name text, p_order_ids uuid[], p_action text, p_actor text, p_client_id uuid, p_party_keys text[], p_base_revision integer, p_persons jsonb, p_result jsonb, p_total_amount numeric, p_ticket_signal_items jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.individual_checkout_apply(p_restaurant_id uuid, p_session_id uuid, p_table_id uuid, p_display_name text, p_order_ids uuid[], p_action text, p_actor text, p_client_id uuid, p_party_keys text[], p_base_revision integer, p_persons jsonb, p_result jsonb, p_total_amount numeric, p_ticket_signal_items jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.individual_checkout_apply(p_restaurant_id uuid, p_session_id uuid, p_table_id uuid, p_display_name text, p_order_ids uuid[], p_action text, p_actor text, p_client_id uuid, p_party_keys text[], p_base_revision integer, p_persons jsonb, p_result jsonb, p_total_amount numeric, p_ticket_signal_items jsonb) TO service_role;


--
-- Name: FUNCTION individual_refresh_split_status(p_split_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.individual_refresh_split_status(p_split_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.individual_refresh_split_status(p_split_id uuid) TO service_role;


--
-- Name: FUNCTION individual_split_has_called_unpaid(p_split_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.individual_split_has_called_unpaid(p_split_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.individual_split_has_called_unpaid(p_split_id uuid) TO service_role;


--
-- Name: FUNCTION individual_ticket_key(p_row jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.individual_ticket_key(p_row jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.individual_ticket_key(p_row jsonb) TO service_role;


--
-- Name: FUNCTION is_active_chain_owner_for_restaurant(p_restaurant_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.is_active_chain_owner_for_restaurant(p_restaurant_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.is_active_chain_owner_for_restaurant(p_restaurant_id uuid) TO service_role;
GRANT ALL ON FUNCTION public.is_active_chain_owner_for_restaurant(p_restaurant_id uuid) TO authenticated;


--
-- Name: FUNCTION is_active_restaurant_staff(p_restaurant_id uuid, p_roles text[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.is_active_restaurant_staff(p_restaurant_id uuid, p_roles text[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.is_active_restaurant_staff(p_restaurant_id uuid, p_roles text[]) TO service_role;
GRANT ALL ON FUNCTION public.is_active_restaurant_staff(p_restaurant_id uuid, p_roles text[]) TO authenticated;


--
-- Name: FUNCTION load_active_board_orders(p_restaurant_id uuid, p_include_orphans boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.load_active_board_orders(p_restaurant_id uuid, p_include_orphans boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.load_active_board_orders(p_restaurant_id uuid, p_include_orphans boolean) TO service_role;


--
-- Name: FUNCTION load_active_board_session_relations(p_restaurant_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.load_active_board_session_relations(p_restaurant_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.load_active_board_session_relations(p_restaurant_id uuid) TO service_role;


--
-- Name: FUNCTION mark_bill_split_staff_checkout(p_restaurant_id uuid, p_bill_split_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.mark_bill_split_staff_checkout(p_restaurant_id uuid, p_bill_split_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.mark_bill_split_staff_checkout(p_restaurant_id uuid, p_bill_split_id uuid) TO service_role;


--
-- Name: FUNCTION merge_by_item_split_result_with_ledger(p_incoming jsonb, p_existing jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.merge_by_item_split_result_with_ledger(p_incoming jsonb, p_existing jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.merge_by_item_split_result_with_ledger(p_incoming jsonb, p_existing jsonb) TO service_role;


--
-- Name: FUNCTION merge_even_split_result_with_ledger(p_incoming jsonb, p_existing jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.merge_even_split_result_with_ledger(p_incoming jsonb, p_existing jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.merge_even_split_result_with_ledger(p_incoming jsonb, p_existing jsonb) TO service_role;


--
-- Name: FUNCTION merge_multiple_table_sessions(p_restaurant_id uuid, p_source_table_ids uuid[], p_target_table_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.merge_multiple_table_sessions(p_restaurant_id uuid, p_source_table_ids uuid[], p_target_table_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.merge_multiple_table_sessions(p_restaurant_id uuid, p_source_table_ids uuid[], p_target_table_id uuid) TO service_role;


--
-- Name: FUNCTION merge_multiple_table_sessions(p_restaurant_id uuid, p_source_table_ids uuid[], p_target_table_id uuid, p_operator_user_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.merge_multiple_table_sessions(p_restaurant_id uuid, p_source_table_ids uuid[], p_target_table_id uuid, p_operator_user_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.merge_multiple_table_sessions(p_restaurant_id uuid, p_source_table_ids uuid[], p_target_table_id uuid, p_operator_user_id uuid) TO service_role;


--
-- Name: FUNCTION merge_split_result_paid(p_incoming jsonb, p_existing jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.merge_split_result_paid(p_incoming jsonb, p_existing jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.merge_split_result_paid(p_incoming jsonb, p_existing jsonb) TO service_role;


--
-- Name: FUNCTION merge_split_result_with_ledger(p_incoming jsonb, p_existing jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.merge_split_result_with_ledger(p_incoming jsonb, p_existing jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.merge_split_result_with_ledger(p_incoming jsonb, p_existing jsonb) TO service_role;


--
-- Name: FUNCTION merge_table_sessions(p_restaurant_id uuid, p_source_table_id uuid, p_target_table_id uuid, p_operator_user_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.merge_table_sessions(p_restaurant_id uuid, p_source_table_id uuid, p_target_table_id uuid, p_operator_user_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.merge_table_sessions(p_restaurant_id uuid, p_source_table_id uuid, p_target_table_id uuid, p_operator_user_id uuid) TO service_role;


--
-- Name: FUNCTION mirror_membership_login_name(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.mirror_membership_login_name() FROM PUBLIC;
GRANT ALL ON FUNCTION public.mirror_membership_login_name() TO service_role;


--
-- Name: FUNCTION order_history_feed_page(p_restaurant_id uuid, p_closed_from timestamp with time zone, p_closed_to timestamp with time zone, p_table_ids uuid[], p_session_id uuid, p_include_transfers boolean, p_offset integer, p_limit integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.order_history_feed_page(p_restaurant_id uuid, p_closed_from timestamp with time zone, p_closed_to timestamp with time zone, p_table_ids uuid[], p_session_id uuid, p_include_transfers boolean, p_offset integer, p_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.order_history_feed_page(p_restaurant_id uuid, p_closed_from timestamp with time zone, p_closed_to timestamp with time zone, p_table_ids uuid[], p_session_id uuid, p_include_transfers boolean, p_offset integer, p_limit integer) TO service_role;


--
-- Name: FUNCTION order_item_is_buffet_priced(p_item jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.order_item_is_buffet_priced(p_item jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.order_item_is_buffet_priced(p_item jsonb) TO service_role;


--
-- Name: FUNCTION purge_table_group_member_on_soft_delete(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.purge_table_group_member_on_soft_delete() FROM PUBLIC;
GRANT ALL ON FUNCTION public.purge_table_group_member_on_soft_delete() TO service_role;


--
-- Name: FUNCTION purge_table_party_member_on_soft_delete(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.purge_table_party_member_on_soft_delete() FROM PUBLIC;
GRANT ALL ON FUNCTION public.purge_table_party_member_on_soft_delete() TO service_role;


--
-- Name: FUNCTION recalc_order_total_from_items(p_items jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.recalc_order_total_from_items(p_items jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.recalc_order_total_from_items(p_items jsonb) TO service_role;


--
-- Name: FUNCTION reconcile_split_result_paid_from_ledger(p_result jsonb, p_restaurant_id uuid, p_session_id uuid, p_total_amount numeric, p_discount_rate numeric); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.reconcile_split_result_paid_from_ledger(p_result jsonb, p_restaurant_id uuid, p_session_id uuid, p_total_amount numeric, p_discount_rate numeric) FROM PUBLIC;
GRANT ALL ON FUNCTION public.reconcile_split_result_paid_from_ledger(p_result jsonb, p_restaurant_id uuid, p_session_id uuid, p_total_amount numeric, p_discount_rate numeric) TO service_role;


--
-- Name: FUNCTION record_print_agent_version_change(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.record_print_agent_version_change() FROM PUBLIC;
GRANT ALL ON FUNCTION public.record_print_agent_version_change() TO service_role;


--
-- Name: FUNCTION reject_cross_channel_session_merge(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.reject_cross_channel_session_merge() FROM PUBLIC;
GRANT ALL ON FUNCTION public.reject_cross_channel_session_merge() TO service_role;


--
-- Name: FUNCTION replace_chain_synced_day(p_restaurant_id uuid, p_day jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.replace_chain_synced_day(p_restaurant_id uuid, p_day jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.replace_chain_synced_day(p_restaurant_id uuid, p_day jsonb) TO service_role;


--
-- Name: FUNCTION replace_menu_item_buffet_prices(p_restaurant_id uuid, p_menu_item_id uuid, p_prices jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.replace_menu_item_buffet_prices(p_restaurant_id uuid, p_menu_item_id uuid, p_prices jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.replace_menu_item_buffet_prices(p_restaurant_id uuid, p_menu_item_id uuid, p_prices jsonb) TO service_role;


--
-- Name: FUNCTION replace_restaurant_pro_feature_grants(p_restaurant_id uuid, p_feature_keys text[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.replace_restaurant_pro_feature_grants(p_restaurant_id uuid, p_feature_keys text[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.replace_restaurant_pro_feature_grants(p_restaurant_id uuid, p_feature_keys text[]) TO service_role;


--
-- Name: FUNCTION replace_table_group_members(p_group_id uuid, p_table_ids uuid[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.replace_table_group_members(p_group_id uuid, p_table_ids uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.replace_table_group_members(p_group_id uuid, p_table_ids uuid[]) TO service_role;


--
-- Name: FUNCTION resolve_buffet_prices(p_restaurant_id uuid, p_buffet_id uuid, p_at timestamp with time zone); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.resolve_buffet_prices(p_restaurant_id uuid, p_buffet_id uuid, p_at timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.resolve_buffet_prices(p_restaurant_id uuid, p_buffet_id uuid, p_at timestamp with time zone) TO service_role;
GRANT ALL ON FUNCTION public.resolve_buffet_prices(p_restaurant_id uuid, p_buffet_id uuid, p_at timestamp with time zone) TO authenticated;


--
-- Name: FUNCTION restaurant_timezone(p_restaurant_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.restaurant_timezone(p_restaurant_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.restaurant_timezone(p_restaurant_id uuid) TO service_role;
GRANT ALL ON FUNCTION public.restaurant_timezone(p_restaurant_id uuid) TO authenticated;


--
-- Name: FUNCTION resume_table_session_ordering(p_restaurant_id uuid, p_table_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.resume_table_session_ordering(p_restaurant_id uuid, p_table_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.resume_table_session_ordering(p_restaurant_id uuid, p_table_id uuid) TO service_role;


--
-- Name: FUNCTION rls_auto_enable(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC;
GRANT ALL ON FUNCTION public.rls_auto_enable() TO service_role;


--
-- Name: TABLE bill_splits; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.bill_splits TO anon;
GRANT ALL ON TABLE public.bill_splits TO authenticated;
GRANT ALL ON TABLE public.bill_splits TO service_role;


--
-- Name: FUNCTION save_checkout_invoice_ticket(p_split public.bill_splits, p_ticket jsonb, p_unpaid_gross numeric, p_due numeric); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.save_checkout_invoice_ticket(p_split public.bill_splits, p_ticket jsonb, p_unpaid_gross numeric, p_due numeric) FROM PUBLIC;
GRANT ALL ON FUNCTION public.save_checkout_invoice_ticket(p_split public.bill_splits, p_ticket jsonb, p_unpaid_gross numeric, p_due numeric) TO service_role;


--
-- Name: FUNCTION seed_default_menu_note_presets(p_restaurant_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.seed_default_menu_note_presets(p_restaurant_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.seed_default_menu_note_presets(p_restaurant_id uuid) TO service_role;


--
-- Name: FUNCTION seed_default_print_stations_for_restaurant(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.seed_default_print_stations_for_restaurant() FROM PUBLIC;
GRANT ALL ON FUNCTION public.seed_default_print_stations_for_restaurant() TO service_role;


--
-- Name: FUNCTION seed_default_restaurant_tables_for_restaurant(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.seed_default_restaurant_tables_for_restaurant() FROM PUBLIC;
GRANT ALL ON FUNCTION public.seed_default_restaurant_tables_for_restaurant() TO service_role;


--
-- Name: FUNCTION session_person_collected_amount(p_restaurant_id uuid, p_session_id uuid, p_person_name text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.session_person_collected_amount(p_restaurant_id uuid, p_session_id uuid, p_person_name text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.session_person_collected_amount(p_restaurant_id uuid, p_session_id uuid, p_person_name text) TO service_role;


--
-- Name: FUNCTION session_seat_collected(p_restaurant_id uuid, p_session_id uuid, p_person_index integer, p_party_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.session_seat_collected(p_restaurant_id uuid, p_session_id uuid, p_person_index integer, p_party_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.session_seat_collected(p_restaurant_id uuid, p_session_id uuid, p_person_index integer, p_party_id uuid) TO service_role;


--
-- Name: TABLE session_collected_payments; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.session_collected_payments TO anon;
GRANT ALL ON TABLE public.session_collected_payments TO authenticated;
GRANT ALL ON TABLE public.session_collected_payments TO service_role;


--
-- Name: FUNCTION session_seat_payments(p_restaurant_id uuid, p_session_id uuid, p_person_index integer, p_party_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.session_seat_payments(p_restaurant_id uuid, p_session_id uuid, p_person_index integer, p_party_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.session_seat_payments(p_restaurant_id uuid, p_session_id uuid, p_person_index integer, p_party_id uuid) TO service_role;


--
-- Name: FUNCTION session_total_collected(p_restaurant_id uuid, p_session_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.session_total_collected(p_restaurant_id uuid, p_session_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.session_total_collected(p_restaurant_id uuid, p_session_id uuid) TO service_role;


--
-- Name: FUNCTION settle_expired_table_order_round_cooldown(p_session_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.settle_expired_table_order_round_cooldown(p_session_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.settle_expired_table_order_round_cooldown(p_session_id uuid) TO service_role;


--
-- Name: FUNCTION staff_has_restaurant_permission(p_restaurant_id uuid, p_permissions text[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.staff_has_restaurant_permission(p_restaurant_id uuid, p_permissions text[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.staff_has_restaurant_permission(p_restaurant_id uuid, p_permissions text[]) TO service_role;
GRANT ALL ON FUNCTION public.staff_has_restaurant_permission(p_restaurant_id uuid, p_permissions text[]) TO authenticated;


--
-- Name: FUNCTION strip_deleted_print_station_from_menu_items(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.strip_deleted_print_station_from_menu_items() FROM PUBLIC;
GRANT ALL ON FUNCTION public.strip_deleted_print_station_from_menu_items() TO service_role;


--
-- Name: FUNCTION sync_even_persons_to_result(p_persons jsonb, p_result jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.sync_even_persons_to_result(p_persons jsonb, p_result jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.sync_even_persons_to_result(p_persons jsonb, p_result jsonb) TO service_role;


--
-- Name: FUNCTION sync_membership_login_name_from_identity(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.sync_membership_login_name_from_identity() FROM PUBLIC;
GRANT ALL ON FUNCTION public.sync_membership_login_name_from_identity() TO service_role;


--
-- Name: FUNCTION sync_online_takeaway_orders_on_session_close(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.sync_online_takeaway_orders_on_session_close() FROM PUBLIC;
GRANT ALL ON FUNCTION public.sync_online_takeaway_orders_on_session_close() TO service_role;


--
-- Name: FUNCTION sync_staff_identity_must_change_password(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.sync_staff_identity_must_change_password() FROM PUBLIC;
GRANT ALL ON FUNCTION public.sync_staff_identity_must_change_password() TO service_role;


--
-- Name: FUNCTION table_session_allows_checkout_signals(p_session_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.table_session_allows_checkout_signals(p_session_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.table_session_allows_checkout_signals(p_session_id uuid) TO service_role;
GRANT ALL ON FUNCTION public.table_session_allows_checkout_signals(p_session_id uuid) TO anon;
GRANT ALL ON FUNCTION public.table_session_allows_checkout_signals(p_session_id uuid) TO authenticated;


--
-- Name: TABLE table_sessions; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.table_sessions TO anon;
GRANT ALL ON TABLE public.table_sessions TO authenticated;
GRANT ALL ON TABLE public.table_sessions TO service_role;


--
-- Name: FUNCTION table_session_current_buffet_id(s public.table_sessions); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.table_session_current_buffet_id(s public.table_sessions) FROM PUBLIC;
GRANT ALL ON FUNCTION public.table_session_current_buffet_id(s public.table_sessions) TO service_role;


--
-- Name: FUNCTION table_session_is_open_or_billing(p_session_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.table_session_is_open_or_billing(p_session_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.table_session_is_open_or_billing(p_session_id uuid) TO service_role;
GRANT ALL ON FUNCTION public.table_session_is_open_or_billing(p_session_id uuid) TO anon;
GRANT ALL ON FUNCTION public.table_session_is_open_or_billing(p_session_id uuid) TO authenticated;


--
-- Name: FUNCTION table_would_be_takeaway_channel(p_restaurant_id uuid, p_table_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.table_would_be_takeaway_channel(p_restaurant_id uuid, p_table_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.table_would_be_takeaway_channel(p_restaurant_id uuid, p_table_id uuid) TO service_role;


--
-- Name: FUNCTION transfer_table_session(p_restaurant_id uuid, p_from_table_id uuid, p_to_table_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.transfer_table_session(p_restaurant_id uuid, p_from_table_id uuid, p_to_table_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.transfer_table_session(p_restaurant_id uuid, p_from_table_id uuid, p_to_table_id uuid) TO service_role;


--
-- Name: FUNCTION transfer_table_session(p_restaurant_id uuid, p_from_table_id uuid, p_to_table_id uuid, p_operator_user_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.transfer_table_session(p_restaurant_id uuid, p_from_table_id uuid, p_to_table_id uuid, p_operator_user_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.transfer_table_session(p_restaurant_id uuid, p_from_table_id uuid, p_to_table_id uuid, p_operator_user_id uuid) TO service_role;


--
-- Name: FUNCTION upsert_bill_split_request(p_restaurant_id uuid, p_session_id uuid, p_table_id uuid, p_display_name text, p_order_ids uuid[], p_split_mode text, p_persons jsonb, p_result jsonb, p_total_amount numeric); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.upsert_bill_split_request(p_restaurant_id uuid, p_session_id uuid, p_table_id uuid, p_display_name text, p_order_ids uuid[], p_split_mode text, p_persons jsonb, p_result jsonb, p_total_amount numeric) FROM PUBLIC;
GRANT ALL ON FUNCTION public.upsert_bill_split_request(p_restaurant_id uuid, p_session_id uuid, p_table_id uuid, p_display_name text, p_order_ids uuid[], p_split_mode text, p_persons jsonb, p_result jsonb, p_total_amount numeric) TO service_role;


--
-- Name: FUNCTION upsert_bill_split_request(p_restaurant_id uuid, p_session_id uuid, p_table_id uuid, p_display_name text, p_order_ids uuid[], p_split_mode text, p_persons jsonb, p_result jsonb, p_total_amount numeric, p_customer_nif text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.upsert_bill_split_request(p_restaurant_id uuid, p_session_id uuid, p_table_id uuid, p_display_name text, p_order_ids uuid[], p_split_mode text, p_persons jsonb, p_result jsonb, p_total_amount numeric, p_customer_nif text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.upsert_bill_split_request(p_restaurant_id uuid, p_session_id uuid, p_table_id uuid, p_display_name text, p_order_ids uuid[], p_split_mode text, p_persons jsonb, p_result jsonb, p_total_amount numeric, p_customer_nif text) TO service_role;


--
-- Name: FUNCTION upsert_table_order_round_line(p_restaurant_id uuid, p_session_id uuid, p_table_id uuid, p_guest_client_id uuid, p_menu_item_id uuid, p_qty integer, p_note text, p_qty_mode text, p_live_guest_count integer, p_per_person_round_cap integer, p_session_ordered_qty integer, p_apply_meal_limit boolean, p_per_person_meal_limit integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.upsert_table_order_round_line(p_restaurant_id uuid, p_session_id uuid, p_table_id uuid, p_guest_client_id uuid, p_menu_item_id uuid, p_qty integer, p_note text, p_qty_mode text, p_live_guest_count integer, p_per_person_round_cap integer, p_session_ordered_qty integer, p_apply_meal_limit boolean, p_per_person_meal_limit integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.upsert_table_order_round_line(p_restaurant_id uuid, p_session_id uuid, p_table_id uuid, p_guest_client_id uuid, p_menu_item_id uuid, p_qty integer, p_note text, p_qty_mode text, p_live_guest_count integer, p_per_person_round_cap integer, p_session_ordered_qty integer, p_apply_meal_limit boolean, p_per_person_meal_limit integer) TO service_role;


--
-- Name: FUNCTION validate_menu_blocked_availability(p_restaurant_id uuid, p_entries jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.validate_menu_blocked_availability(p_restaurant_id uuid, p_entries jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.validate_menu_blocked_availability(p_restaurant_id uuid, p_entries jsonb) TO service_role;


--
-- Name: FUNCTION validate_online_takeaway_order_table_session(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.validate_online_takeaway_order_table_session() FROM PUBLIC;
GRANT ALL ON FUNCTION public.validate_online_takeaway_order_table_session() TO service_role;


--
-- Name: FUNCTION void_active_buffet_lines_in_items(p_items jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.void_active_buffet_lines_in_items(p_items jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.void_active_buffet_lines_in_items(p_items jsonb) TO service_role;


--
-- Name: FUNCTION void_all_line_items_for_forced_close(p_items jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.void_all_line_items_for_forced_close(p_items jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.void_all_line_items_for_forced_close(p_items jsonb) TO service_role;


--
-- Name: TABLE analytics_daily_menu_item_consumption; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.analytics_daily_menu_item_consumption TO anon;
GRANT ALL ON TABLE public.analytics_daily_menu_item_consumption TO authenticated;
GRANT ALL ON TABLE public.analytics_daily_menu_item_consumption TO service_role;


--
-- Name: TABLE analytics_daily_menu_item_stats; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.analytics_daily_menu_item_stats TO anon;
GRANT ALL ON TABLE public.analytics_daily_menu_item_stats TO authenticated;
GRANT ALL ON TABLE public.analytics_daily_menu_item_stats TO service_role;


--
-- Name: TABLE analytics_daily_restaurant_stats; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.analytics_daily_restaurant_stats TO anon;
GRANT ALL ON TABLE public.analytics_daily_restaurant_stats TO authenticated;
GRANT ALL ON TABLE public.analytics_daily_restaurant_stats TO service_role;


--
-- Name: TABLE bill_split_ticket_calls; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.bill_split_ticket_calls TO anon;
GRANT ALL ON TABLE public.bill_split_ticket_calls TO authenticated;
GRANT ALL ON TABLE public.bill_split_ticket_calls TO service_role;


--
-- Name: TABLE bill_sync_jobs; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.bill_sync_jobs TO anon;
GRANT ALL ON TABLE public.bill_sync_jobs TO authenticated;
GRANT ALL ON TABLE public.bill_sync_jobs TO service_role;


--
-- Name: TABLE buffet_calendar_overrides; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.buffet_calendar_overrides TO anon;
GRANT ALL ON TABLE public.buffet_calendar_overrides TO authenticated;
GRANT ALL ON TABLE public.buffet_calendar_overrides TO service_role;


--
-- Name: TABLE buffet_price_rules; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.buffet_price_rules TO anon;
GRANT ALL ON TABLE public.buffet_price_rules TO authenticated;
GRANT ALL ON TABLE public.buffet_price_rules TO service_role;


--
-- Name: TABLE buffet_time_slots; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.buffet_time_slots TO anon;
GRANT ALL ON TABLE public.buffet_time_slots TO authenticated;
GRANT ALL ON TABLE public.buffet_time_slots TO service_role;


--
-- Name: TABLE buffets; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.buffets TO anon;
GRANT ALL ON TABLE public.buffets TO authenticated;
GRANT ALL ON TABLE public.buffets TO service_role;


--
-- Name: TABLE cash_drawer_jobs; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.cash_drawer_jobs TO anon;
GRANT ALL ON TABLE public.cash_drawer_jobs TO authenticated;
GRANT ALL ON TABLE public.cash_drawer_jobs TO service_role;


--
-- Name: TABLE chain_owner_accounts; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.chain_owner_accounts TO anon;
GRANT ALL ON TABLE public.chain_owner_accounts TO authenticated;
GRANT ALL ON TABLE public.chain_owner_accounts TO service_role;


--
-- Name: TABLE chain_owner_link_codes; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.chain_owner_link_codes TO service_role;


--
-- Name: TABLE chain_owner_links; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.chain_owner_links TO service_role;


--
-- Name: TABLE chain_owner_restaurants; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.chain_owner_restaurants TO anon;
GRANT ALL ON TABLE public.chain_owner_restaurants TO authenticated;
GRANT ALL ON TABLE public.chain_owner_restaurants TO service_role;


--
-- Name: TABLE chain_synced_days; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.chain_synced_days TO service_role;


--
-- Name: TABLE checkout_invoice_tickets; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.checkout_invoice_tickets TO service_role;
GRANT SELECT ON TABLE public.checkout_invoice_tickets TO authenticated;


--
-- Name: TABLE dish_feedback; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.dish_feedback TO anon;
GRANT ALL ON TABLE public.dish_feedback TO authenticated;
GRANT ALL ON TABLE public.dish_feedback TO service_role;


--
-- Name: TABLE feedback_sessions; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.feedback_sessions TO anon;
GRANT ALL ON TABLE public.feedback_sessions TO authenticated;
GRANT ALL ON TABLE public.feedback_sessions TO service_role;


--
-- Name: TABLE fiscal_signing_installations; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.fiscal_signing_installations TO anon;
GRANT ALL ON TABLE public.fiscal_signing_installations TO authenticated;
GRANT ALL ON TABLE public.fiscal_signing_installations TO service_role;


--
-- Name: TABLE fiscal_terminal_pairings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.fiscal_terminal_pairings TO anon;
GRANT ALL ON TABLE public.fiscal_terminal_pairings TO authenticated;
GRANT ALL ON TABLE public.fiscal_terminal_pairings TO service_role;


--
-- Name: TABLE fiscal_terminals; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.fiscal_terminals TO anon;
GRANT ALL ON TABLE public.fiscal_terminals TO authenticated;
GRANT ALL ON TABLE public.fiscal_terminals TO service_role;


--
-- Name: TABLE fleet_releases; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.fleet_releases TO service_role;


--
-- Name: TABLE fleet_rollouts; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.fleet_rollouts TO service_role;


--
-- Name: TABLE fleet_upgrade_signals; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.fleet_upgrade_signals TO service_role;
GRANT SELECT ON TABLE public.fleet_upgrade_signals TO authenticated;


--
-- Name: TABLE kitchen_screen_stations; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.kitchen_screen_stations TO anon;
GRANT ALL ON TABLE public.kitchen_screen_stations TO authenticated;
GRANT ALL ON TABLE public.kitchen_screen_stations TO service_role;


--
-- Name: TABLE kitchen_screens; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.kitchen_screens TO anon;
GRANT ALL ON TABLE public.kitchen_screens TO authenticated;
GRANT ALL ON TABLE public.kitchen_screens TO service_role;


--
-- Name: TABLE menu_catalog_signals; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.menu_catalog_signals TO anon;
GRANT ALL ON TABLE public.menu_catalog_signals TO authenticated;
GRANT ALL ON TABLE public.menu_catalog_signals TO service_role;


--
-- Name: TABLE menu_categories; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.menu_categories TO anon;
GRANT ALL ON TABLE public.menu_categories TO authenticated;
GRANT ALL ON TABLE public.menu_categories TO service_role;


--
-- Name: TABLE menu_choice_groups; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.menu_choice_groups TO anon;
GRANT ALL ON TABLE public.menu_choice_groups TO authenticated;
GRANT ALL ON TABLE public.menu_choice_groups TO service_role;


--
-- Name: TABLE menu_choice_options; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.menu_choice_options TO anon;
GRANT ALL ON TABLE public.menu_choice_options TO authenticated;
GRANT ALL ON TABLE public.menu_choice_options TO service_role;


--
-- Name: TABLE menu_item_buffet_prices; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.menu_item_buffet_prices TO anon;
GRANT ALL ON TABLE public.menu_item_buffet_prices TO authenticated;
GRANT ALL ON TABLE public.menu_item_buffet_prices TO service_role;


--
-- Name: TABLE menu_items; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.menu_items TO anon;
GRANT ALL ON TABLE public.menu_items TO authenticated;
GRANT ALL ON TABLE public.menu_items TO service_role;


--
-- Name: TABLE menu_note_preset_groups; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.menu_note_preset_groups TO anon;
GRANT ALL ON TABLE public.menu_note_preset_groups TO authenticated;
GRANT ALL ON TABLE public.menu_note_preset_groups TO service_role;


--
-- Name: TABLE menu_note_presets; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.menu_note_presets TO anon;
GRANT ALL ON TABLE public.menu_note_presets TO authenticated;
GRANT ALL ON TABLE public.menu_note_presets TO service_role;


--
-- Name: TABLE menu_recommended_items; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.menu_recommended_items TO anon;
GRANT ALL ON TABLE public.menu_recommended_items TO authenticated;
GRANT ALL ON TABLE public.menu_recommended_items TO service_role;


--
-- Name: TABLE operation_logs; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.operation_logs TO anon;
GRANT ALL ON TABLE public.operation_logs TO authenticated;
GRANT ALL ON TABLE public.operation_logs TO service_role;


--
-- Name: TABLE order_append_idempotency; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.order_append_idempotency TO anon;
GRANT ALL ON TABLE public.order_append_idempotency TO authenticated;
GRANT ALL ON TABLE public.order_append_idempotency TO service_role;


--
-- Name: TABLE orders; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.orders TO anon;
GRANT ALL ON TABLE public.orders TO authenticated;
GRANT ALL ON TABLE public.orders TO service_role;


--
-- Name: TABLE platform_admin_accounts; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.platform_admin_accounts TO anon;
GRANT ALL ON TABLE public.platform_admin_accounts TO authenticated;
GRANT ALL ON TABLE public.platform_admin_accounts TO service_role;


--
-- Name: TABLE platform_admin_audit_log; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.platform_admin_audit_log TO anon;
GRANT ALL ON TABLE public.platform_admin_audit_log TO authenticated;
GRANT ALL ON TABLE public.platform_admin_audit_log TO service_role;


--
-- Name: TABLE platform_pro_settings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.platform_pro_settings TO anon;
GRANT ALL ON TABLE public.platform_pro_settings TO authenticated;
GRANT ALL ON TABLE public.platform_pro_settings TO service_role;


--
-- Name: TABLE print_agent_devices; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.print_agent_devices TO anon;
GRANT ALL ON TABLE public.print_agent_devices TO authenticated;
GRANT ALL ON TABLE public.print_agent_devices TO service_role;


--
-- Name: TABLE print_agent_pairings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.print_agent_pairings TO anon;
GRANT ALL ON TABLE public.print_agent_pairings TO authenticated;
GRANT ALL ON TABLE public.print_agent_pairings TO service_role;


--
-- Name: TABLE print_agent_support_tokens; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.print_agent_support_tokens TO anon;
GRANT ALL ON TABLE public.print_agent_support_tokens TO authenticated;
GRANT ALL ON TABLE public.print_agent_support_tokens TO service_role;


--
-- Name: TABLE print_agent_version_changes; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.print_agent_version_changes TO service_role;


--
-- Name: SEQUENCE print_agent_version_changes_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.print_agent_version_changes_id_seq TO anon;
GRANT ALL ON SEQUENCE public.print_agent_version_changes_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.print_agent_version_changes_id_seq TO service_role;


--
-- Name: TABLE print_jobs; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.print_jobs TO anon;
GRANT ALL ON TABLE public.print_jobs TO authenticated;
GRANT ALL ON TABLE public.print_jobs TO service_role;


--
-- Name: TABLE print_stations; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.print_stations TO anon;
GRANT ALL ON TABLE public.print_stations TO authenticated;
GRANT ALL ON TABLE public.print_stations TO service_role;


--
-- Name: TABLE pro_feature_products; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.pro_feature_products TO anon;
GRANT ALL ON TABLE public.pro_feature_products TO authenticated;
GRANT ALL ON TABLE public.pro_feature_products TO service_role;


--
-- Name: TABLE reservation_tables; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.reservation_tables TO authenticated;
GRANT ALL ON TABLE public.reservation_tables TO service_role;


--
-- Name: TABLE reservations; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.reservations TO service_role;
GRANT SELECT ON TABLE public.reservations TO authenticated;


--
-- Name: TABLE restaurant_installations; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.restaurant_installations TO anon;
GRANT ALL ON TABLE public.restaurant_installations TO authenticated;
GRANT ALL ON TABLE public.restaurant_installations TO service_role;


--
-- Name: TABLE restaurant_pro_feature_grants; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.restaurant_pro_feature_grants TO anon;
GRANT ALL ON TABLE public.restaurant_pro_feature_grants TO authenticated;
GRANT ALL ON TABLE public.restaurant_pro_feature_grants TO service_role;


--
-- Name: TABLE restaurant_roles; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.restaurant_roles TO anon;
GRANT ALL ON TABLE public.restaurant_roles TO authenticated;
GRANT ALL ON TABLE public.restaurant_roles TO service_role;


--
-- Name: TABLE restaurant_staff_accounts; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.restaurant_staff_accounts TO anon;
GRANT ALL ON TABLE public.restaurant_staff_accounts TO authenticated;
GRANT ALL ON TABLE public.restaurant_staff_accounts TO service_role;


--
-- Name: TABLE restaurant_table_group_members; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.restaurant_table_group_members TO anon;
GRANT ALL ON TABLE public.restaurant_table_group_members TO authenticated;
GRANT ALL ON TABLE public.restaurant_table_group_members TO service_role;


--
-- Name: TABLE restaurant_table_groups; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.restaurant_table_groups TO anon;
GRANT ALL ON TABLE public.restaurant_table_groups TO authenticated;
GRANT ALL ON TABLE public.restaurant_table_groups TO service_role;


--
-- Name: TABLE restaurants_public; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.restaurants_public TO anon;
GRANT ALL ON TABLE public.restaurants_public TO authenticated;
GRANT ALL ON TABLE public.restaurants_public TO service_role;


--
-- Name: TABLE staff_identities; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.staff_identities TO service_role;


--
-- Name: TABLE store_upgrade_tasks; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.store_upgrade_tasks TO service_role;


--
-- Name: TABLE subscription_base_product; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.subscription_base_product TO anon;
GRANT ALL ON TABLE public.subscription_base_product TO authenticated;
GRANT ALL ON TABLE public.subscription_base_product TO service_role;


--
-- Name: TABLE table_checkout_signals; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.table_checkout_signals TO anon;
GRANT ALL ON TABLE public.table_checkout_signals TO authenticated;
GRANT ALL ON TABLE public.table_checkout_signals TO service_role;


--
-- Name: TABLE table_order_round_clients; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.table_order_round_clients TO anon;
GRANT ALL ON TABLE public.table_order_round_clients TO authenticated;
GRANT ALL ON TABLE public.table_order_round_clients TO service_role;


--
-- Name: TABLE table_order_round_lines; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.table_order_round_lines TO anon;
GRANT ALL ON TABLE public.table_order_round_lines TO authenticated;
GRANT ALL ON TABLE public.table_order_round_lines TO service_role;


--
-- Name: TABLE table_order_rounds; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.table_order_rounds TO anon;
GRANT ALL ON TABLE public.table_order_rounds TO authenticated;
GRANT ALL ON TABLE public.table_order_rounds TO service_role;


--
-- Name: TABLE table_party_group_members; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.table_party_group_members TO anon;
GRANT ALL ON TABLE public.table_party_group_members TO authenticated;
GRANT ALL ON TABLE public.table_party_group_members TO service_role;


--
-- Name: TABLE table_party_groups; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.table_party_groups TO anon;
GRANT ALL ON TABLE public.table_party_groups TO authenticated;
GRANT ALL ON TABLE public.table_party_groups TO service_role;


--
-- Name: TABLE table_session_events; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.table_session_events TO anon;
GRANT ALL ON TABLE public.table_session_events TO authenticated;
GRANT ALL ON TABLE public.table_session_events TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR FUNCTIONS; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO service_role;


--
-- PostgreSQL database dump complete
--

\unrestrict X4yr1UtxT0JkOheF8OFMVg9vcCxg9lsZQH7tuWxKFd9StVeS3KJG0Lp6iH2sTje


-- Triggers on non-public tables calling public functions (not in --schema=public dump).
CREATE TRIGGER auth_users_sync_staff_identity_must_change_password AFTER UPDATE OF raw_user_meta_data ON auth.users FOR EACH ROW EXECUTE FUNCTION public.sync_staff_identity_must_change_password();
