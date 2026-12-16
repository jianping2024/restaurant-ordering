-- Read-only synced abnormal operation snapshots for cross-store (on_prem + cloud) chain owner dashboard.
-- Mirrors chain_synced_table_sessions: PK (restaurant_id, source_abnormal_id), RLS via is_active_chain_owner_for_restaurant.

CREATE TABLE IF NOT EXISTS public.chain_synced_abnormal_operations (
  restaurant_id uuid NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
  source_abnormal_id uuid NOT NULL,
  source_session_id uuid NULL,
  business_date date NOT NULL,
  type text NOT NULL CHECK (
    type IN ('DISCOUNT_APPLIED', 'ITEM_DELETED', 'UNPAID_TABLE_CLOSED', 'GUEST_COUNT_REDUCED')
  ),
  risk_level text NOT NULL CHECK (risk_level IN ('LOW', 'MEDIUM', 'HIGH')),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'CONFIRMED', 'IGNORED')),
  table_name text NULL,
  operator_name text NOT NULL,
  operator_role text NOT NULL,
  amount_impact numeric(12,2) NOT NULL DEFAULT 0,
  reason text NOT NULL,
  reason_detail text NULL,
  before_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  after_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  owner_note text NULL,
  confirmed_at timestamptz NULL,
  occurred_at timestamptz NOT NULL,
  synced_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (restaurant_id, source_abnormal_id)
);

CREATE INDEX IF NOT EXISTS idx_chain_synced_abnormal_ops_rest_date
  ON public.chain_synced_abnormal_operations (restaurant_id, business_date DESC, occurred_at DESC);

ALTER TABLE public.chain_synced_abnormal_operations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS chain_synced_abnormal_ops_select_chain_owner ON public.chain_synced_abnormal_operations;
CREATE POLICY chain_synced_abnormal_ops_select_chain_owner
  ON public.chain_synced_abnormal_operations
  FOR SELECT
  TO authenticated
  USING (public.is_active_chain_owner_for_restaurant(restaurant_id));
