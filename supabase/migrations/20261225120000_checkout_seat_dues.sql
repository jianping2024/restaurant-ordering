-- Checkout: one rule for "how much does each seat still owe".
--
-- Every payment stores gross_amount, the menu price of the dishes it covered. What is left of the
-- discounted bill is spread only over dishes no payment covers yet; unclaimed dishes hold their
-- own share. Web twin: resolveCheckoutSeatDues + allocateProportionalCents.

-- 1. gross_amount on the payment ledger -------------------------------------------------------

alter table public.session_collected_payments
  add column gross_amount numeric;

update public.session_collected_payments as p
set gross_amount = greatest(
  p.amount,
  coalesce(
    (
      select round(p.amount / (1 - s.discount_rate / 100), 2)
      from public.bill_splits as s
      where s.id = p.bill_split_id
        and s.discount_rate > 0
        and s.discount_rate < 100
    ),
    p.amount
  )
);

alter table public.session_collected_payments
  alter column gross_amount set not null,
  add constraint session_collected_payments_gross_amount_check check (gross_amount >= amount);

comment on column public.session_collected_payments.gross_amount is
  'Menu price of the dishes this payment covered, before the bill discount. Written only by the confirm payment functions.';

-- 2. Rounding and dues --------------------------------------------------------------------------

create function public.allocate_proportional_cents(p_total bigint, p_weights bigint[])
returns bigint[]
language plpgsql
immutable
set search_path to 'public'
as $function$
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
$function$;

-- Sole "which payments belong to this seat": party_id when the payment has one, else the index.
create function public.session_seat_payments(
  p_restaurant_id uuid,
  p_session_id uuid,
  p_person_index integer,
  p_party_id uuid
)
returns setof public.session_collected_payments
language sql
stable
set search_path to 'public'
as $function$
  select *
  from public.session_collected_payments
  where restaurant_id = p_restaurant_id
    and session_id = p_session_id
    and case
      when party_id is not null then party_id = p_party_id
      else person_index = p_person_index
    end;
$function$;

create or replace function public.session_seat_collected(
  p_restaurant_id uuid,
  p_session_id uuid,
  p_person_index integer,
  p_party_id uuid default null::uuid
)
returns numeric
language sql
stable
set search_path to 'public'
as $function$
  select coalesce(sum(amount), 0)
  from public.session_seat_payments(p_restaurant_id, p_session_id, p_person_index, p_party_id);
$function$;

create function public.checkout_seat_dues(
  p_restaurant_id uuid,
  p_session_id uuid,
  p_result jsonb,
  p_total_amount numeric,
  p_discount_rate numeric
)
returns table (seat_index integer, unpaid_gross numeric, due numeric)
language plpgsql
stable
set search_path to 'public'
as $function$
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
$function$;

-- 3. Paid flags ---------------------------------------------------------------------------------

drop function public.reconcile_split_result_paid_from_ledger(jsonb, uuid, uuid, numeric);

create function public.reconcile_split_result_paid_from_ledger(
  p_result jsonb,
  p_restaurant_id uuid,
  p_session_id uuid,
  p_total_amount numeric,
  p_discount_rate numeric
)
returns jsonb
language plpgsql
stable
set search_path to 'public'
as $function$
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
        (p_result -> d.seat_index) || jsonb_build_object('paid', d.due = 0)
        order by d.seat_index
      ),
      '[]'::jsonb
    )
    from public.checkout_seat_dues(
      p_restaurant_id, p_session_id, p_result, p_total_amount, p_discount_rate
    ) as d
  );
end;
$function$;

-- 4. Callers ------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.confirm_bill_split_payment(p_restaurant_id uuid, p_bill_split_id uuid, p_party_id uuid, p_collected_amount numeric DEFAULT NULL::numeric, p_created_by_user_id uuid DEFAULT NULL::uuid, p_payment_method text DEFAULT NULL::text, p_hold_open boolean DEFAULT false, p_payment_lines jsonb DEFAULT NULL::jsonb, p_client_request_id uuid DEFAULT NULL::uuid)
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
  v_collected numeric;
  v_person_name text;
  v_payment_id uuid;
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

  if v_session_id is not null then
    perform pg_advisory_xact_lock(hashtext(v_session_id::text));
  end if;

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
      if v_all_paid and v_split.session_id is not null then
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

  if v_split.session_id is not null then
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
      client_request_id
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
      p_client_request_id
    )
    returning id into v_payment_id;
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

  if v_all_paid and v_split.session_id is not null then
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

  if v_all_paid and v_split.session_id is not null then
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
    'confirmed_party_id', v_party,
    'confirmed_person_index', v_person_index,
    'payment_method', v_payment_method,
    'payment_lines', v_payment_lines,
    'newly_paid', true,
    'should_print_split', false,
    'should_print_final', false,
    'should_close_session',
      v_all_paid and v_split.session_id is not null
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

CREATE OR REPLACE FUNCTION public.confirm_bill_split_remaining_payments(p_restaurant_id uuid, p_bill_split_id uuid, p_collected_amount numeric DEFAULT NULL::numeric, p_created_by_user_id uuid DEFAULT NULL::uuid, p_payment_method text DEFAULT NULL::text, p_client_request_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  if v_session_id is not null then
    perform pg_advisory_xact_lock(hashtext(v_session_id::text));
  end if;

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
    if v_all_paid and v_split.session_id is not null then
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

  if p_collected_amount <> v_total_due then
    return jsonb_build_object('ok', false, 'code', 'invalid_collected_amount');
  end if;

  if v_split.session_id is not null then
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
        client_request_id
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
        v_seat_req_id
      )
      returning id into v_payment_id;

      if v_primary_payment_id is null then
        v_primary_payment_id := v_payment_id;
      end if;
    end loop;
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

  if v_all_paid and v_split.session_id is not null then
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

  if v_all_paid and v_split.session_id is not null then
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
    'payment_method', v_payment_method,
    'newly_paid', true,
    'should_close_session',
      v_all_paid and v_split.session_id is not null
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

CREATE OR REPLACE FUNCTION public.upsert_bill_split_request(p_restaurant_id uuid, p_session_id uuid, p_table_id uuid, p_display_name text, p_order_ids uuid[], p_split_mode text, p_persons jsonb, p_result jsonb, p_total_amount numeric, p_customer_nif text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.resume_table_session_ordering(p_restaurant_id uuid, p_table_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
        if coalesce((v_row->>'paid')::boolean, false) then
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
$function$;

-- 5. Replaced functions and grants --------------------------------------------------------------

drop function public.checkout_allocate_discounted_obligations(numeric[], numeric, numeric, numeric[]);
drop function public.session_person_collected_by_index(uuid, uuid, integer);
drop function public.checkout_payable_from_total(numeric, numeric);

-- Collection runs only through the server, like confirm_bill_split_payment.
revoke all on function public.confirm_bill_split_remaining_payments(uuid, uuid, numeric, uuid, text, uuid)
  from public, anon, authenticated;

revoke all on function public.allocate_proportional_cents(bigint, bigint[])
  from public, anon, authenticated;
revoke all on function public.session_seat_payments(uuid, uuid, integer, uuid)
  from public, anon, authenticated;
revoke all on function public.checkout_seat_dues(uuid, uuid, jsonb, numeric, numeric)
  from public, anon, authenticated;
revoke all on function public.reconcile_split_result_paid_from_ledger(jsonb, uuid, uuid, numeric, numeric)
  from public, anon, authenticated;
grant execute on function public.allocate_proportional_cents(bigint, bigint[]) to service_role;
grant execute on function public.session_seat_payments(uuid, uuid, integer, uuid) to service_role;
grant execute on function public.checkout_seat_dues(uuid, uuid, jsonb, numeric, numeric) to service_role;
grant execute on function public.reconcile_split_result_paid_from_ledger(jsonb, uuid, uuid, numeric, numeric)
  to service_role;
