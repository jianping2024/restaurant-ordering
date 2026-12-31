-- Indexes for order-history feed/merge lookups and dish-history today order scan.
CREATE INDEX IF NOT EXISTS idx_table_sessions_merge_into_session_id
  ON public.table_sessions (restaurant_id, merge_into_session_id)
  WHERE merge_into_session_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_table_session_events_restaurant_type_occurred
  ON public.table_session_events (restaurant_id, event_type, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_restaurant_created_at
  ON public.orders (restaurant_id, created_at DESC);
