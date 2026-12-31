-- Trilingual display names for buffets and buffet_time_slots.
-- Mirrors menu_categories / menu_items / print_stations convention (name_pt / name_en / name_zh).
-- Existing `name` column stays NOT NULL as the required base/fallback label for all legacy queries,
-- RPCs, audits, checkout, and print paths.

ALTER TABLE public.buffets
  ADD COLUMN IF NOT EXISTS name_pt text,
  ADD COLUMN IF NOT EXISTS name_en text,
  ADD COLUMN IF NOT EXISTS name_zh text;

ALTER TABLE public.buffet_time_slots
  ADD COLUMN IF NOT EXISTS name_pt text,
  ADD COLUMN IF NOT EXISTS name_en text,
  ADD COLUMN IF NOT EXISTS name_zh text;
