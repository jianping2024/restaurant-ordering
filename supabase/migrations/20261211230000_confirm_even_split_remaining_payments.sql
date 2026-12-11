-- Atomic batch collection for all remaining unpaid seats of an even split.
-- Only CASH or MULTIBANCO is permitted (MIXED is forbidden for batch collect).

create or replace function public.confirm_bill_split_remaining_payments(
  p_restaurant_id uuid,
  p_bill_split_id uuid,
  p_collected_amount numeric default null::numeric,
  p_created_by_user_id uuid default null::uuid,
  p_payment_method text default null::text,
  p_client_request_id uuid default null::uuid
) returns jsonb
language plpgsql
security definer
set search_path to public
as $function$
declare
  v_split public.bill_splits%rowtype;
  v_raw_result jsonb;
  v_base_rows jsonb;
  v_next_result jsonb;
  v_row jsonb;
  v_all_paid boolean := true;
  v_final_amount numeric := 0;
  v_i integer;
  v_len integer;
  v_session public.table_sessions%rowtype;
  v_session_id uuid;
  v_precheck_status text;
  v_payment_method text;
  v_payment_lines jsonb;
  v_pre_amounts numeric[];
  v_obligations numeric[];
  v_dup public.session_collected_payments%rowtype;
  v_party uuid;
  v_person_name text;
  v_obligation numeric;
  v_prior_collected numeric;
  v_outstanding numeric;
  v_seat_indices integer[] := array[]::integer[];
  v_seat_parties uuid[] := array[]::uuid[];
  v_seat_names text[] := array[]::text[];
  v_seat_amounts numeric[] := array[]::numeric[];
  v_total_outstanding numeric := 0;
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
    return jsonb_build_object(
      'ok', true,
      'all_paid', v_all_paid,
      'result', v_next_result,
      'final_amount', v_final_amount,
      'session_id', v_split.session_id,
      'table_id', v_split.table_id,
      'display_name', v_split.display_name,
      'order_ids', coalesce(to_jsonb(v_split.order_ids), '[]'::jsonb),
      'collected_total', coalesce(p_collected_amount, v_dup.amount),
      'collected_count', 1,
      'collected_party_ids', jsonb_build_array(v_dup.party_id),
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
  v_len := jsonb_array_length(v_base_rows);

  v_pre_amounts := array[]::numeric[];
  for v_i in 0 .. v_len - 1 loop
    v_row := v_base_rows -> v_i;
    v_pre_amounts := array_append(v_pre_amounts, coalesce((v_row ->> 'amount')::numeric, 0));
  end loop;

  v_obligations := public.checkout_allocate_discounted_obligations(
    v_pre_amounts,
    v_split.discount_rate,
    v_split.total_amount,
    null
  );

  for v_i in 0 .. v_len - 1 loop
    v_row := v_base_rows -> v_i;
    begin
      v_party := nullif(btrim(coalesce(v_row ->> 'party_id', '')), '')::uuid;
    exception
      when others then
        v_party := null;
    end;
    v_person_name := coalesce(v_row ->> 'name', '');
    v_obligation := v_obligations[v_i + 1];

    if v_split.session_id is not null then
      v_prior_collected := public.session_seat_collected(
        p_restaurant_id,
        v_split.session_id,
        v_i,
        v_party
      );
    else
      v_prior_collected := 0;
    end if;

    v_outstanding := round(v_obligation - v_prior_collected, 2);
    if v_outstanding > 0 then
      if v_party is null then
        return jsonb_build_object('ok', false, 'code', 'invalid_party_id');
      end if;
      v_seat_indices := array_append(v_seat_indices, v_i);
      v_seat_parties := array_append(v_seat_parties, v_party);
      v_seat_names := array_append(v_seat_names, v_person_name);
      v_seat_amounts := array_append(v_seat_amounts, v_outstanding);
      v_total_outstanding := round(v_total_outstanding + v_outstanding, 2);
      v_party_ids_json := v_party_ids_json || jsonb_build_array(v_party);
    end if;
  end loop;

  if array_length(v_seat_indices, 1) is null or array_length(v_seat_indices, 1) = 0 then
    return jsonb_build_object('ok', false, 'code', 'already_paid');
  end if;

  if p_collected_amount is not null
     and abs(round(p_collected_amount, 2) - round(v_total_outstanding, 2)) > 0.01 then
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
    v_split.discount_rate
  );

  for v_i in 0 .. v_len - 1 loop
    v_obligation := v_obligations[v_i + 1];
    if coalesce(v_obligation, 0) <= 0 then
      continue;
    end if;
    if not coalesce((v_next_result -> v_i ->> 'paid')::boolean, false) then
      v_all_paid := false;
      exit;
    end if;
  end loop;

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
    'collected_total', v_total_outstanding,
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

revoke all on function public.confirm_bill_split_remaining_payments(
  uuid, uuid, numeric, uuid, text, uuid
) from public;
grant execute on function public.confirm_bill_split_remaining_payments(
  uuid, uuid, numeric, uuid, text, uuid
) to authenticated, service_role;
