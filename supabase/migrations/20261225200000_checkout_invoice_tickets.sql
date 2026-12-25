-- Invoice tickets: every collection stores what it paid for, in the same transaction.
-- One collection = one ticket = at most one invoice. Invoices are issued from the ticket only.
-- Plan: docs/technical/checkout-invoice-ticket-plan.zh.md §3, §5. Web builder: buildCheckoutInvoiceTicket.

-- 1. Tickets ------------------------------------------------------------------------------------

-- Every line: menu price − discount = paid, none negative. Totals and payments equal the lines.
create function public.checkout_invoice_ticket_adds_up(
  p_lines jsonb,
  p_gross_before_discount numeric,
  p_discount_total numeric,
  p_gross_total numeric,
  p_payment_lines jsonb
)
returns boolean
language sql
immutable
set search_path to 'public'
as $function$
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
$function$;

create table public.checkout_invoice_tickets (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  session_id uuid not null references public.table_sessions (id) on delete cascade,
  bill_split_id uuid not null references public.bill_splits (id),
  party_id uuid,
  lines jsonb not null,
  gross_before_discount numeric not null,
  discount_total numeric not null,
  gross_total numeric not null check (gross_total > 0),
  payment_method text not null check (payment_method in ('CASH', 'MULTIBANCO', 'MIXED')),
  payment_lines jsonb not null,
  created_at timestamptz not null default now(),
  constraint checkout_invoice_tickets_adds_up check (
    public.checkout_invoice_ticket_adds_up(
      lines, gross_before_discount, discount_total, gross_total, payment_lines
    )
  )
);

create index checkout_invoice_tickets_restaurant_idx
  on public.checkout_invoice_tickets (restaurant_id, created_at desc);
create index checkout_invoice_tickets_session_idx on public.checkout_invoice_tickets (session_id);
create index checkout_invoice_tickets_split_idx on public.checkout_invoice_tickets (bill_split_id);

comment on table public.checkout_invoice_tickets is
  'What one collection paid for. Written only by the confirm payment functions; money never changes afterwards.';
comment on column public.checkout_invoice_tickets.party_id is
  'Seat that paid; null for the whole table or several seats collected together.';

-- A dish without item code or VAT rate does not block collection; only those two can be filled in later.
create function public.checkout_invoice_tickets_guard_update()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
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
$function$;

create trigger checkout_invoice_tickets_guard_update
  before update on public.checkout_invoice_tickets
  for each row execute function public.checkout_invoice_tickets_guard_update();

alter table public.checkout_invoice_tickets enable row level security;

create policy checkout_invoice_tickets_staff_select
  on public.checkout_invoice_tickets
  for select
  to authenticated
  using (
    restaurant_id in (select public.auth_owned_restaurant_ids())
    or public.staff_has_restaurant_permission(
      restaurant_id,
      array['checkout.confirm_payment', 'checkout.sync_bill']::text[]
    )
  );

revoke all on table public.checkout_invoice_tickets from public, anon, authenticated;
grant select on table public.checkout_invoice_tickets to authenticated;
grant all on table public.checkout_invoice_tickets to service_role;

-- Payments made before this release have no ticket and cannot be invoiced.
alter table public.session_collected_payments
  add column invoice_ticket_id uuid references public.checkout_invoice_tickets (id) on delete set null;

create index session_collected_payments_invoice_ticket_idx
  on public.session_collected_payments (invoice_ticket_id)
  where invoice_ticket_id is not null;

-- 2. Collecting saves the ticket ----------------------------------------------------------------

-- Null when the ticket is missing or is not for exactly this money: the bill changed after the
-- server read it. The caller then collects nothing.
create function public.save_checkout_invoice_ticket(
  p_split public.bill_splits,
  p_ticket jsonb,
  p_unpaid_gross numeric,
  p_due numeric
)
returns uuid
language plpgsql
set search_path to 'public'
as $function$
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
$function$;

-- p_invoice_ticket has no default on purpose: a caller that does not know tickets must fail.
drop function public.confirm_bill_split_payment(uuid, uuid, uuid, numeric, uuid, text, boolean, jsonb, uuid);
drop function public.confirm_bill_split_remaining_payments(uuid, uuid, numeric, uuid, text, uuid);

CREATE FUNCTION public.confirm_bill_split_payment(p_restaurant_id uuid, p_bill_split_id uuid, p_party_id uuid, p_invoice_ticket jsonb, p_collected_amount numeric DEFAULT NULL::numeric, p_created_by_user_id uuid DEFAULT NULL::uuid, p_payment_method text DEFAULT NULL::text, p_hold_open boolean DEFAULT false, p_payment_lines jsonb DEFAULT NULL::jsonb, p_client_request_id uuid DEFAULT NULL::uuid)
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
$function$;

CREATE FUNCTION public.confirm_bill_split_remaining_payments(p_restaurant_id uuid, p_bill_split_id uuid, p_invoice_ticket jsonb, p_collected_amount numeric DEFAULT NULL::numeric, p_created_by_user_id uuid DEFAULT NULL::uuid, p_payment_method text DEFAULT NULL::text, p_client_request_id uuid DEFAULT NULL::uuid)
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
$function$;

-- 3. Invoice jobs belong to a ticket ------------------------------------------------------------

drop index public.bill_sync_jobs_sale_issued_idx;

-- Jobs created before this release have no ticket.
alter table public.bill_sync_jobs
  drop column scope_type,
  add column ticket_id uuid references public.checkout_invoice_tickets (id) on delete cascade;

create index bill_sync_jobs_ticket_idx on public.bill_sync_jobs (ticket_id, created_at desc);

-- Two devices printing the same ticket share one job.
create unique index bill_sync_jobs_ticket_unfinished_uidx
  on public.bill_sync_jobs (ticket_id)
  where status in ('pending', 'processing');

-- 4. No bill is discounted to zero --------------------------------------------------------------

-- NOT VALID: closed bills from before this rule may hold 100.
alter table public.bill_splits
  drop constraint bill_splits_discount_rate_range,
  add constraint bill_splits_discount_rate_range
    check (discount_rate >= 0 and discount_rate < 100) not valid;

-- 5. Clearing a store's business data -----------------------------------------------------------

CREATE OR REPLACE FUNCTION public.clear_restaurant_business_data(p_restaurant_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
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
-- 6. Grants -------------------------------------------------------------------------------------

revoke all on function public.checkout_invoice_ticket_adds_up(jsonb, numeric, numeric, numeric, jsonb)
  from public, anon, authenticated;
revoke all on function public.checkout_invoice_tickets_guard_update()
  from public, anon, authenticated;
revoke all on function public.save_checkout_invoice_ticket(public.bill_splits, jsonb, numeric, numeric)
  from public, anon, authenticated;
revoke all on function public.confirm_bill_split_payment(uuid, uuid, uuid, jsonb, numeric, uuid, text, boolean, jsonb, uuid)
  from public, anon, authenticated;
revoke all on function public.confirm_bill_split_remaining_payments(uuid, uuid, jsonb, numeric, uuid, text, uuid)
  from public, anon, authenticated;
grant execute on function public.checkout_invoice_ticket_adds_up(jsonb, numeric, numeric, numeric, jsonb)
  to service_role;
grant execute on function public.confirm_bill_split_payment(uuid, uuid, uuid, jsonb, numeric, uuid, text, boolean, jsonb, uuid)
  to service_role;
grant execute on function public.confirm_bill_split_remaining_payments(uuid, uuid, jsonb, numeric, uuid, text, uuid)
  to service_role;
