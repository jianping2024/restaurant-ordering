-- Fix false `paid: true` on uncollected €0.00 / 100%-discount split rows.
-- Previously `reconcile_split_result_paid_from_ledger` marked any row with `due = 0`
-- (and before that `collected >= obligation`) as `paid: true`, even with zero ledger rows.
-- Also align `resume_table_session_ordering` with `hasConfirmedPerson` (`paid && amount > 0`)
-- so legacy €0.00 rows already stamped `paid: true` can resume ordering.

create or replace function public.reconcile_split_result_paid_from_ledger(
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
$function$;

create or replace function public.resume_table_session_ordering(
  p_restaurant_id uuid,
  p_table_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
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
$function$;

revoke all on function public.reconcile_split_result_paid_from_ledger(jsonb, uuid, uuid, numeric, numeric)
  from public, anon, authenticated;
grant execute on function public.reconcile_split_result_paid_from_ledger(jsonb, uuid, uuid, numeric, numeric)
  to service_role;
