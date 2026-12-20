-- Online takeaway & delivery (Pro add-on `online_takeaway`).
-- Guests order pickup or delivery via `/{slug}/order` (no login); staff manage
-- orders live on the dashboard (`dashboard.online_takeaway.view|manage|online.manage`).
-- Payment (Ifthenpay) & on-demand delivery (Uber Direct / Glovo) adapters plug into
-- this table's payment_* and delivery_* columns.

-- 1. Pro add-on `online_takeaway` (editable in Ops Pro settings).
ALTER TABLE public.pro_feature_products
  DROP CONSTRAINT IF EXISTS pro_feature_products_feature_key_check;

ALTER TABLE public.pro_feature_products
  ADD CONSTRAINT pro_feature_products_feature_key_check
  CHECK (
    feature_key = ANY (
      ARRAY[
        'value_analytics'::text,
        'abnormal_ops'::text,
        'operation_logs'::text,
        'menu_dish_video'::text,
        'menu_dish_list_video'::text,
        'online_reservation'::text,
        'online_takeaway'::text
      ]
    )
  );

ALTER TABLE public.restaurant_pro_feature_grants
  DROP CONSTRAINT IF EXISTS restaurant_pro_feature_grants_feature_key_check;

ALTER TABLE public.restaurant_pro_feature_grants
  ADD CONSTRAINT restaurant_pro_feature_grants_feature_key_check
  CHECK (
    feature_key = ANY (
      ARRAY[
        'value_analytics'::text,
        'abnormal_ops'::text,
        'operation_logs'::text,
        'menu_dish_video'::text,
        'menu_dish_list_video'::text,
        'online_reservation'::text,
        'online_takeaway'::text
      ]
    )
  );

INSERT INTO public.pro_feature_products (feature_key, price_month_eur, price_year_eur, active)
VALUES ('online_takeaway', 20, 240, true)
ON CONFLICT (feature_key) DO NOTHING;

-- 2. Store settings & online pause switch (separate writers).
ALTER TABLE public.restaurants
  ADD COLUMN IF NOT EXISTS online_takeaway_settings jsonb NOT NULL DEFAULT jsonb_build_object(
    'pickup_enabled', true,
    'delivery_enabled', true,
    'prep_minutes', 20,
    'cutoff_before_close_minutes', 30,
    'min_delivery_order_eur', 10,
    'max_delivery_distance_km', 8,
    'packaging_fee_eur', 0,
    'delivery_provider_preference', 'cheapest'
  );

ALTER TABLE public.restaurants
  ADD COLUMN IF NOT EXISTS online_takeaway_paused boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.restaurants.online_takeaway_settings IS
  'Online takeaway & delivery settings {pickup_enabled, delivery_enabled, prep_minutes, cutoff_before_close_minutes, min_delivery_order_eur, max_delivery_distance_km, packaging_fee_eur, delivery_provider_preference}; hours = business_hours, zone = timezone.';
COMMENT ON COLUMN public.restaurants.online_takeaway_paused IS
  'Staff pause of the guest online takeaway link (线上外卖已暂停).';

-- 3. Online takeaway orders.
CREATE TABLE IF NOT EXISTS public.online_takeaway_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES public.restaurants (id) ON DELETE CASCADE,
  order_code text NOT NULL,
  fulfillment_type text NOT NULL CHECK (fulfillment_type IN ('pickup', 'delivery')),
  status text NOT NULL DEFAULT 'pending_payment' CHECK (
    status IN (
      'pending_payment',
      'paid',
      'accepted',
      'preparing',
      'ready',
      'out_for_delivery',
      'completed',
      'declined',
      'cancelled',
      'refunded'
    )
  ),
  pickup_time_mode text NOT NULL DEFAULT 'asap' CHECK (pickup_time_mode IN ('asap', 'scheduled')),
  pickup_slot_time text NULL CHECK (pickup_slot_time IS NULL OR pickup_slot_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  guest_name text NOT NULL,
  guest_phone text NOT NULL CHECK (guest_phone ~ '^\+[1-9][0-9]{7,14}$'),
  guest_email text NULL,
  guest_nif text NULL CHECK (guest_nif IS NULL OR guest_nif ~ '^[0-9]{9}$'),
  guest_locale text NOT NULL CHECK (guest_locale IN ('pt', 'en', 'zh')),
  guest_note text NULL,
  delivery_address jsonb NULL,
  delivery_provider text NOT NULL DEFAULT 'none' CHECK (
    delivery_provider IN ('none', 'uber_direct', 'glovo', 'mock')
  ),
  delivery_quote_id text NULL,
  delivery_external_id text NULL,
  delivery_tracking_url text NULL,
  delivery_status text NULL,
  delivery_eta_minutes integer NULL CHECK (delivery_eta_minutes IS NULL OR delivery_eta_minutes >= 0),
  payment_provider text NOT NULL DEFAULT 'mock' CHECK (
    payment_provider IN ('ifthenpay', 'mock')
  ),
  payment_method text NOT NULL DEFAULT 'mock' CHECK (
    payment_method IN ('mbway', 'card', 'mock')
  ),
  payment_status text NOT NULL DEFAULT 'unpaid' CHECK (
    payment_status IN ('unpaid', 'pending', 'paid', 'failed', 'refunded')
  ),
  payment_external_id text NULL,
  paid_at timestamptz NULL,
  subtotal_eur numeric(10, 2) NOT NULL CHECK (subtotal_eur >= 0),
  packaging_fee_eur numeric(10, 2) NOT NULL DEFAULT 0 CHECK (packaging_fee_eur >= 0),
  delivery_fee_eur numeric(10, 2) NOT NULL DEFAULT 0 CHECK (delivery_fee_eur >= 0),
  total_eur numeric(10, 2) NOT NULL CHECK (total_eur >= 0),
  items_snapshot jsonb NOT NULL,
  tracking_token uuid NOT NULL DEFAULT gen_random_uuid(),
  source text NULL CHECK (source IS NULL OR source ~ '^[a-z0-9_-]{1,32}$'),
  client_request_id uuid NOT NULL,
  merchant_note text NULL,
  handled_by_user_id uuid NULL REFERENCES auth.users (id) ON DELETE SET NULL,
  handled_by_name text NULL,
  handled_at timestamptz NULL,
  accepted_at timestamptz NULL,
  ready_at timestamptz NULL,
  completed_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT online_takeaway_orders_restaurant_client_request_unique UNIQUE (restaurant_id, client_request_id)
);

CREATE INDEX IF NOT EXISTS online_takeaway_orders_restaurant_status_created_idx
  ON public.online_takeaway_orders (restaurant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS online_takeaway_orders_restaurant_created_idx
  ON public.online_takeaway_orders (restaurant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS online_takeaway_orders_tracking_idx
  ON public.online_takeaway_orders (id, tracking_token);

ALTER TABLE public.online_takeaway_orders REPLICA IDENTITY FULL;
ALTER TABLE public.online_takeaway_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS online_takeaway_orders_staff_select ON public.online_takeaway_orders;
CREATE POLICY online_takeaway_orders_staff_select
  ON public.online_takeaway_orders
  FOR SELECT
  TO authenticated
  USING (
    restaurant_id IN (SELECT public.auth_owned_restaurant_ids())
    OR public.staff_has_restaurant_permission(
      restaurant_id,
      ARRAY['dashboard.online_takeaway.view']::text[]
    )
  );

REVOKE ALL ON TABLE public.online_takeaway_orders FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.online_takeaway_orders FROM authenticated;
GRANT SELECT ON TABLE public.online_takeaway_orders TO authenticated;
GRANT ALL ON TABLE public.online_takeaway_orders TO service_role;

COMMENT ON TABLE public.online_takeaway_orders IS
  'Guest online takeaway & delivery orders (自取/配送, Ifthenpay + Uber Direct / Glovo). Writes: service_role only.';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'online_takeaway_orders'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.online_takeaway_orders;
    END IF;
  END IF;
END $$;
