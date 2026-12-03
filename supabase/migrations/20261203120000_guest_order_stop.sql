-- Guest open-table append stop schedule (feature_flags.guest_order_stop_enabled gates it).
ALTER TABLE public.restaurants
  ADD COLUMN IF NOT EXISTS guest_order_stop jsonb NOT NULL DEFAULT '{"times":[],"after_close_minutes":60}'::jsonb;

COMMENT ON COLUMN public.restaurants.guest_order_stop IS
  'Guest dine-in open-table append stop: {times:["HH:mm",...], after_close_minutes:int default 60}. Active during each business-hours window through close+grace; past stop (or close if no times in window) blocks guest append.';
