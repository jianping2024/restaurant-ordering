-- Mode B: baseline dump does not carry publication membership; covered migrations
-- skip the initial ALTER PUBLICATION. Run every apply-migrations (idempotent).
DO $$
DECLARE
  t text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    RAISE NOTICE 'supabase_realtime publication missing — skip ensure';
    RETURN;
  END IF;
  -- print_jobs / bill_sync_jobs: print-agent Realtime CDC (tickets + bill-sync drafts)
  -- reservations: dashboard new-reservation doorbell (online reservation Pro add-on)
  -- online_takeaway_orders: dashboard new-online-takeaway doorbell (online takeaway Pro add-on)
  -- fleet_upgrade_signals: Ops upgrades page doorbell (central server)
  FOREACH t IN ARRAY ARRAY['orders', 'table_sessions', 'bill_splits', 'print_jobs', 'bill_sync_jobs', 'cash_drawer_jobs', 'table_checkout_signals', 'reservations', 'online_takeaway_orders', 'fleet_upgrade_signals']
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;
