-- Online takeaway invoice tickets: reuse checkout_invoice_tickets for standalone online takeaway
-- orders (decoupled from table_sessions), and make takeaway payment + ticket creation atomic.
-- Plan: docs/technical/checkout-invoice-ticket-plan.zh.md §14.

-- 1. Allow checkout_invoice_tickets to belong to either a dine-in bill_split OR an online_takeaway_order.

alter table public.checkout_invoice_tickets
  add column online_takeaway_order_id uuid
    references public.online_takeaway_orders (id) on delete cascade;

alter table public.checkout_invoice_tickets
  alter column session_id drop not null,
  alter column bill_split_id drop not null;

alter table public.checkout_invoice_tickets
  add constraint checkout_invoice_tickets_owner_check check (
    (
      session_id is not null
      and bill_split_id is not null
      and online_takeaway_order_id is null
    )
    or (
      session_id is null
      and bill_split_id is null
      and online_takeaway_order_id is not null
    )
  );

create unique index checkout_invoice_tickets_online_takeaway_order_uidx
  on public.checkout_invoice_tickets (online_takeaway_order_id)
  where online_takeaway_order_id is not null;

comment on column public.checkout_invoice_tickets.online_takeaway_order_id is
  'Standalone online takeaway order paid by this ticket; mutually exclusive with session_id / bill_split_id.';

-- 2. Atomic payment + ticket insert for standalone online takeaway orders.

create or replace function public.collect_online_takeaway_payment(
  p_restaurant_id uuid,
  p_order_id uuid,
  p_payment_method text,
  p_payment_lines jsonb,
  p_actor_user_id uuid,
  p_actor_name text,
  p_ticket jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_order public.online_takeaway_orders%rowtype;
  v_updated public.online_takeaway_orders%rowtype;
  v_ticket_id uuid;
  v_now timestamptz := now();
begin
  if p_restaurant_id is null or p_order_id is null then
    return jsonb_build_object('ok', false, 'error', 'invalid_input');
  end if;

  if p_ticket is null or jsonb_typeof(p_ticket) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'ticket_required');
  end if;

  select *
    into v_order
    from public.online_takeaway_orders
   where id = p_order_id
     and restaurant_id = p_restaurant_id
   for update;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'order_not_found');
  end if;

  if v_order.table_session_id is not null then
    return jsonb_build_object('ok', false, 'error', 'use_table_checkout_to_complete');
  end if;

  if v_order.payment_status = 'paid' then
    return jsonb_build_object('ok', false, 'error', 'already_paid');
  end if;

  if v_order.status in ('declined', 'cancelled', 'refunded') then
    return jsonb_build_object('ok', false, 'error', 'invalid_state_transition');
  end if;

  if (p_ticket ->> 'gross_total')::numeric is distinct from v_order.total_eur then
    return jsonb_build_object('ok', false, 'error', 'ticket_total_mismatch');
  end if;

  if (p_ticket ->> 'payment_method') is distinct from p_payment_method then
    return jsonb_build_object('ok', false, 'error', 'ticket_payment_mismatch');
  end if;

  insert into public.checkout_invoice_tickets (
    restaurant_id,
    online_takeaway_order_id,
    lines,
    gross_before_discount,
    discount_total,
    gross_total,
    payment_method,
    payment_lines
  )
  values (
    p_restaurant_id,
    p_order_id,
    p_ticket -> 'lines',
    (p_ticket ->> 'gross_before_discount')::numeric,
    (p_ticket ->> 'discount_total')::numeric,
    (p_ticket ->> 'gross_total')::numeric,
    p_ticket ->> 'payment_method',
    p_ticket -> 'payment_lines'
  )
  returning id into v_ticket_id;

  update public.online_takeaway_orders
     set payment_provider = 'mock',
         payment_method = p_payment_method,
         payment_lines = p_payment_lines,
         payment_status = 'paid',
         paid_at = v_now,
         collected_by_user_id = p_actor_user_id,
         collected_by_name = p_actor_name,
         status = case
           when status in ('ready', 'out_for_delivery') then 'completed'
           else status
         end,
         completed_at = case
           when status in ('ready', 'out_for_delivery') then v_now
           else completed_at
         end,
         updated_at = v_now
   where id = p_order_id
     and restaurant_id = p_restaurant_id
   returning * into v_updated;

  return jsonb_build_object(
    'ok', true,
    'order', to_jsonb(v_updated),
    'ticket_id', v_ticket_id
  );
end;
$function$;

revoke all on function public.collect_online_takeaway_payment(
  uuid, uuid, text, jsonb, uuid, text, jsonb
) from public, anon, authenticated;

grant execute on function public.collect_online_takeaway_payment(
  uuid, uuid, text, jsonb, uuid, text, jsonb
) to service_role;
