-- Allow takeaway_price = 0 for complimentary/free takeaway dishes.

alter table public.menu_items
  drop constraint if exists menu_items_takeaway_price_when_takeaway_menu;

alter table public.menu_items
  add constraint menu_items_takeaway_price_when_takeaway_menu
  check (
    takeaway_role not in ('sellable', 'takeaway_only')
    or (takeaway_price is not null and takeaway_price >= 0)
  );

comment on column public.menu_items.takeaway_price is
  'Unit price (>= 0) when takeaway_role is sellable or takeaway_only; ignored otherwise.';
