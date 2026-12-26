-- Bring function and table privileges back to what the migrations define.
--
-- Why: the on-prem baseline was exported without privileges and the installers opened everything
-- (stores: GRANT ALL … TO anon; central: the built-in PUBLIC execute). Migrations already covered
-- by the baseline never ran there, so their REVOKEs were lost and the public anon key could call
-- server-only SECURITY DEFINER functions such as clear_restaurant_business_data.
-- The baseline now carries privileges; this repairs databases installed before that.
-- Function rule is the one set in 20261124150000, applied to every function:
--   anon          → only functions referenced by anon/public RLS policies.
--   authenticated → functions referenced by authenticated/public RLS policies, plus those that
--                   run as the staff browser: the resolve_buffet_prices chain and the
--                   restaurant_tables.short_code default.
--   service_role  → everything.
-- On a database that replayed every migration this still closes a few grants that later migrations
-- meant to remove: REVOKE … FROM PUBLIC leaves the default authenticated grant in place, so any
-- signed-in user could call delete_menu_items for another store.

DO $$
DECLARE
  r record;
  v_anon_policy boolean;
  v_auth_policy boolean;
  v_auth_browser constant text[] := ARRAY[
    'resolve_buffet_prices',
    'buffet_calendar_kind',
    'buffet_slot_distance_seconds',
    'restaurant_timezone',
    'generate_table_short_code'
  ];
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure::text AS sig, p.proname
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.prokind IN ('f', 'p')
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
  LOOP
    SELECT
      coalesce(bool_or(pol.roles && ARRAY['anon', 'public']::name[]), false),
      coalesce(bool_or(pol.roles && ARRAY['authenticated', 'public']::name[]), false)
    INTO v_anon_policy, v_auth_policy
    FROM pg_policies pol
    WHERE (coalesce(pol.qual, '') || ' ' || coalesce(pol.with_check, ''))
      ~ ('\m' || r.proname || '\M');

    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.sig);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
    IF v_anon_policy THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon', r.sig);
    END IF;
    IF v_auth_policy OR r.proname = ANY (v_auth_browser) THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.sig);
    END IF;
  END LOOP;
END
$$;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM anon;

-- Server-only tables.
REVOKE ALL ON
  public.chain_abnormal_rows,
  public.chain_owner_link_codes,
  public.chain_owner_links,
  public.chain_synced_days,
  public.fleet_releases,
  public.fleet_rollouts,
  public.print_agent_version_changes,
  public.staff_identities,
  public.store_upgrade_tasks
FROM anon, authenticated;

-- Staff may read (RLS decides which rows); only the server writes.
REVOKE ALL ON
  public.checkout_invoice_tickets,
  public.fleet_upgrade_signals,
  public.online_takeaway_orders,
  public.reservations
FROM anon, authenticated;
GRANT SELECT ON
  public.checkout_invoice_tickets,
  public.fleet_upgrade_signals,
  public.online_takeaway_orders,
  public.reservations
TO authenticated;

REVOKE SELECT ON public.restaurant_tables FROM anon;

-- Test leftover that earlier baselines carried to stores; it had no RLS.
DO $$
BEGIN
  IF to_regclass('public._uat_bak_individual_checkout') IS NOT NULL THEN
    ALTER TABLE public._uat_bak_individual_checkout ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON public._uat_bak_individual_checkout FROM anon, authenticated;
  END IF;
END
$$;

NOTIFY pgrst, 'reload schema';
