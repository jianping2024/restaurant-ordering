-- List-size dish photo beside full image_url (kitchen/dashboard thumbs).
-- Null = callers use image_url until backfilled or next photo upload.

alter table public.menu_items
  add column if not exists list_image_url text;

comment on column public.menu_items.list_image_url is
  'Smaller menu-images object for list/kitchen thumbs; null → use image_url';
