-- Chain owner accounts (central boss login) + store bindings + read-only synced table session snapshots.
-- Sole source of truth for cross-store (on_prem + cloud) chain owner access on the central server.

CREATE TABLE IF NOT EXISTS public.chain_owner_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL,
  disabled_at timestamptz NULL,
  created_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.chain_owner_restaurants (
  owner_user_id uuid NOT NULL REFERENCES public.chain_owner_accounts(user_id) ON DELETE CASCADE,
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  created_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_user_id, restaurant_id)
);

CREATE INDEX IF NOT EXISTS idx_chain_owner_restaurants_restaurant
  ON public.chain_owner_restaurants (restaurant_id);

CREATE TABLE IF NOT EXISTS public.chain_synced_table_sessions (
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  source_session_id uuid NOT NULL,
  business_date date NOT NULL,
  display_name text NOT NULL,
  ordering_channel text NOT NULL CHECK (ordering_channel IN ('dine_in', 'takeaway')),
  opened_at timestamptz NOT NULL,
  closed_at timestamptz NOT NULL,
  adult_count int NOT NULL DEFAULT 0 CHECK (adult_count >= 0),
  child_count int NOT NULL DEFAULT 0 CHECK (child_count >= 0),
  payable_amount numeric(12,2) NOT NULL DEFAULT 0,
  discount_amount numeric(12,2) NOT NULL DEFAULT 0,
  payment_method text NOT NULL CHECK (payment_method IN ('MULTIBANCO', 'CASH', 'MIXED')),
  payment_breakdown jsonb NOT NULL DEFAULT '[]'::jsonb,
  operator_name text NULL,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  synced_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (restaurant_id, source_session_id)
);

CREATE INDEX IF NOT EXISTS idx_chain_synced_table_sessions_rest_date
  ON public.chain_synced_table_sessions (restaurant_id, business_date DESC, closed_at DESC);

-- Sole tenant-isolation predicate for chain owner read access (SECURITY DEFINER avoids nested RLS recursion).
CREATE OR REPLACE FUNCTION public.is_active_chain_owner_for_restaurant(p_restaurant_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.chain_owner_accounts a
    JOIN public.chain_owner_restaurants r
      ON r.owner_user_id = a.user_id
    WHERE a.user_id = auth.uid()
      AND a.disabled_at IS NULL
      AND r.restaurant_id = p_restaurant_id
  );
$$;

REVOKE ALL ON FUNCTION public.is_active_chain_owner_for_restaurant(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_active_chain_owner_for_restaurant(uuid) TO authenticated, service_role;

-- RLS: chain_owner_accounts (self read when active; writes via service_role/ops only)
ALTER TABLE public.chain_owner_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS chain_owner_accounts_select_self ON public.chain_owner_accounts;
CREATE POLICY chain_owner_accounts_select_self
  ON public.chain_owner_accounts
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() AND disabled_at IS NULL);

-- RLS: chain_owner_restaurants (self read when active; writes via service_role/ops only)
ALTER TABLE public.chain_owner_restaurants ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS chain_owner_restaurants_select_self ON public.chain_owner_restaurants;
CREATE POLICY chain_owner_restaurants_select_self
  ON public.chain_owner_restaurants
  FOR SELECT
  TO authenticated
  USING (public.is_active_chain_owner_for_restaurant(restaurant_id));

-- RLS: chain_synced_table_sessions (read-only for bound active chain owners; writes via service_role only)
ALTER TABLE public.chain_synced_table_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS chain_synced_table_sessions_select_chain_owner ON public.chain_synced_table_sessions;
CREATE POLICY chain_synced_table_sessions_select_chain_owner
  ON public.chain_synced_table_sessions
  FOR SELECT
  TO authenticated
  USING (public.is_active_chain_owner_for_restaurant(restaurant_id));

-- Extend read-only SELECT on daily analytics tables for bound active chain owners
DROP POLICY IF EXISTS analytics_daily_restaurant_stats_select_chain_owner ON public.analytics_daily_restaurant_stats;
CREATE POLICY analytics_daily_restaurant_stats_select_chain_owner
  ON public.analytics_daily_restaurant_stats
  FOR SELECT
  TO authenticated
  USING (public.is_active_chain_owner_for_restaurant(restaurant_id));

DROP POLICY IF EXISTS analytics_daily_menu_item_consumption_select_chain_owner ON public.analytics_daily_menu_item_consumption;
CREATE POLICY analytics_daily_menu_item_consumption_select_chain_owner
  ON public.analytics_daily_menu_item_consumption
  FOR SELECT
  TO authenticated
  USING (public.is_active_chain_owner_for_restaurant(restaurant_id));
