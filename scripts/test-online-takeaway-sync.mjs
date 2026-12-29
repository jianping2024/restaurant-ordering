#!/usr/bin/env node
/**
 * One-command regression suite for online takeaway ↔ table session sync.
 *
 * Covers:
 *   Suite A (always runs, rolled back in one SQL transaction):
 *     - Cross-restaurant `table_session_id` bind rejected
 *     - Normal close (`cashier_closed`) -> `completed`
 *     - Forced close (`frontdesk_forced`) -> `cancelled`
 *     - Nightly auto close (`auto_nightly`) -> `cancelled`
 *     - Merge (`merged`) -> re-points to `merge_into_session_id` (stays active),
 *       then target close -> `completed`
 *     - Normal dine-in close (no linked takeaway order) unaffected
 *
 *   Suite B (live HTTP E2E against local web server; skip with `--db-only`):
 *     - Owner login (`baiyun@gmail.com` / `123456` on `restaurant-mohnrib5`)
 *     - `GET /online-takeaway` exposes `canCheckout: true`
 *     - Invalid order UUID returns `400`
 *     - Guest submits order -> staff accepts -> opens takeaway table & writes `table_session_id`
 *     - Duplicate accept blocked (`409`), decline while open blocked (`409`)
 *     - Mark ready -> fake direct complete blocked (`409 use_table_checkout_to_complete`)
 *     - `start_checkout` -> enters `billing` queue, staff list reflects live table name & status
 *     - Settled table close -> trigger flips order to `completed`
 *     - Guest tracking returns `completed` and never leaks `table_session_id`
 *     - Restores grant & deletes all throwaway test rows in `finally`
 *
 * Usage:
 *   MESA_UAT_BASE=http://localhost:3002 node scripts/test-online-takeaway-sync.mjs
 *   node scripts/test-online-takeaway-sync.mjs --db-only
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const BASE = (process.env.MESA_UAT_BASE || 'http://localhost:3002').replace(/\/+$/, '');
const SLUG = process.env.MESA_UAT_SLUG || 'restaurant-mohnrib5';
const ACCOUNT = process.env.MESA_UAT_OWNER_EMAIL || 'baiyun@gmail.com';
const PASSWORD = process.env.MESA_UAT_OWNER_PASSWORD || '123456';
const DB_CONTAINER = process.env.MESA_TEST_DB_CONTAINER || 'supabase_db_restaurant-ordering';
const DB_ONLY = process.argv.includes('--db-only');

function psql(sql, { input = false } = {}) {
  const args = ['exec', ...(input ? ['-i'] : []), DB_CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'];
  if (!input) args.push('-tAc', sql);
  return execFileSync('docker', args, {
    encoding: 'utf8',
    ...(input ? { input: sql } : {}),
  }).trim();
}

function runDbTriggerSuite(restaurantId) {
  console.log('\n[Suite A] SQL trigger assertions (rolled back)...');
  const sql = `
BEGIN;
DO $$
DECLARE
  v_r1 uuid := '${restaurantId}';
  v_r2 uuid;
  v_tables uuid[];
  v_t_other uuid;
  v_s_normal uuid := gen_random_uuid();
  v_s_forced uuid := gen_random_uuid();
  v_s_nightly uuid := gen_random_uuid();
  v_s_merge_src uuid := gen_random_uuid();
  v_s_merge_dst uuid := gen_random_uuid();
  v_s_dinein uuid := gen_random_uuid();
  v_s_other_store uuid := gen_random_uuid();
  v_o_normal uuid := gen_random_uuid();
  v_o_forced uuid := gen_random_uuid();
  v_o_nightly uuid := gen_random_uuid();
  v_o_merge uuid := gen_random_uuid();
  v_status text;
  v_linked uuid;
  v_rejected boolean := false;
BEGIN
  SELECT array_agg(t.id) INTO v_tables
  FROM (
    SELECT id FROM public.restaurant_tables rt
    WHERE rt.restaurant_id = v_r1 AND rt.deleted_at IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.table_sessions s
        WHERE s.table_id = rt.id AND s.status IN ('open', 'billing')
      )
    LIMIT 6
  ) t;
  IF coalesce(array_length(v_tables, 1), 0) < 6 THEN
    RAISE EXCEPTION 'need 6 free tables in restaurant %', v_r1;
  END IF;

  SELECT rt.restaurant_id, rt.id INTO v_r2, v_t_other
  FROM public.restaurant_tables rt
  WHERE rt.restaurant_id <> v_r1 AND rt.deleted_at IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM public.table_sessions s
      WHERE s.table_id = rt.id AND s.status IN ('open', 'billing')
    )
  LIMIT 1;
  IF v_r2 IS NULL THEN
    RAISE EXCEPTION 'need a second restaurant with a free table';
  END IF;

  INSERT INTO public.table_sessions (id, restaurant_id, table_id, status) VALUES
    (v_s_normal, v_r1, v_tables[1], 'billing'),
    (v_s_forced, v_r1, v_tables[2], 'open'),
    (v_s_nightly, v_r1, v_tables[3], 'open'),
    (v_s_merge_src, v_r1, v_tables[4], 'open'),
    (v_s_merge_dst, v_r1, v_tables[5], 'open'),
    (v_s_dinein, v_r1, v_tables[6], 'open'),
    (v_s_other_store, v_r2, v_t_other, 'open');

  INSERT INTO public.online_takeaway_orders (
    id, restaurant_id, order_code, fulfillment_type, status, guest_name, guest_phone, guest_locale,
    subtotal_eur, total_eur, items_snapshot, client_request_id, table_session_id
  ) VALUES
    (v_o_normal, v_r1, 'T001', 'pickup', 'ready', 'A', '+351911111111', 'pt', 10, 10, '[]'::jsonb, gen_random_uuid(), v_s_normal),
    (v_o_forced, v_r1, 'T002', 'pickup', 'preparing', 'B', '+351911111112', 'pt', 10, 10, '[]'::jsonb, gen_random_uuid(), v_s_forced),
    (v_o_nightly, v_r1, 'T003', 'pickup', 'preparing', 'C', '+351911111113', 'pt', 10, 10, '[]'::jsonb, gen_random_uuid(), v_s_nightly),
    (v_o_merge, v_r1, 'T004', 'pickup', 'preparing', 'D', '+351911111114', 'pt', 10, 10, '[]'::jsonb, gen_random_uuid(), v_s_merge_src);

  BEGIN
    UPDATE public.online_takeaway_orders SET table_session_id = v_s_other_store WHERE id = v_o_normal;
  EXCEPTION WHEN others THEN
    v_rejected := (SQLERRM LIKE '%online_takeaway_table_session_restaurant_mismatch%');
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'expected cross-restaurant rejection'; END IF;

  UPDATE public.table_sessions SET status = 'closed', closed_reason = 'cashier_closed', closed_at = now() WHERE id = v_s_normal;
  SELECT status INTO v_status FROM public.online_takeaway_orders WHERE id = v_o_normal;
  IF v_status <> 'completed' THEN RAISE EXCEPTION 'normal close expected completed, got %', v_status; END IF;

  UPDATE public.table_sessions SET status = 'closed', closed_reason = 'frontdesk_forced', closed_at = now() WHERE id = v_s_forced;
  SELECT status INTO v_status FROM public.online_takeaway_orders WHERE id = v_o_forced;
  IF v_status <> 'cancelled' THEN RAISE EXCEPTION 'forced close expected cancelled, got %', v_status; END IF;

  UPDATE public.table_sessions SET status = 'closed', closed_reason = 'auto_nightly', closed_at = now() WHERE id = v_s_nightly;
  SELECT status INTO v_status FROM public.online_takeaway_orders WHERE id = v_o_nightly;
  IF v_status <> 'cancelled' THEN RAISE EXCEPTION 'nightly close expected cancelled, got %', v_status; END IF;

  UPDATE public.table_sessions SET status = 'closed', closed_reason = 'merged', merge_into_session_id = v_s_merge_dst, closed_at = now() WHERE id = v_s_merge_src;
  SELECT status, table_session_id INTO v_status, v_linked FROM public.online_takeaway_orders WHERE id = v_o_merge;
  IF v_status <> 'preparing' OR v_linked <> v_s_merge_dst THEN
    RAISE EXCEPTION 'merge expected preparing+relinked, got % / %', v_status, v_linked;
  END IF;

  UPDATE public.table_sessions SET status = 'closed', closed_reason = 'cashier_closed', closed_at = now() WHERE id = v_s_merge_dst;
  SELECT status INTO v_status FROM public.online_takeaway_orders WHERE id = v_o_merge;
  IF v_status <> 'completed' THEN RAISE EXCEPTION 'merged target close expected completed, got %', v_status; END IF;

  UPDATE public.table_sessions SET status = 'closed', closed_reason = 'cashier_closed', closed_at = now() WHERE id = v_s_dinein;
END $$;
ROLLBACK;
`;
  psql(sql, { input: true });
  console.log('  PASS: all 7 SQL trigger assertions passed (rolled back)');
}

function cookieHeaderFromResponse(res) {
  const raw = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  return raw.map((c) => c.split(';')[0]).filter(Boolean).join('; ');
}

async function runLiveHttpSuite(restaurantId) {
  console.log(`\n[Suite B] Live HTTP E2E against ${BASE} (${SLUG})...`);

  const hadGrant =
    psql(
      `SELECT count(*) FROM public.restaurant_pro_feature_grants WHERE restaurant_id = '${restaurantId}' AND feature_key = 'online_takeaway';`,
    ) !== '0';

  const dishId = psql(
    `SELECT id FROM public.menu_items WHERE restaurant_id = '${restaurantId}' AND available = true AND takeaway_role IN ('sellable', 'takeaway_only') ORDER BY sort_order ASC NULLS LAST LIMIT 1;`,
  );
  assert.ok(dishId, `No available takeaway dish found in ${SLUG}`);

  let orderId = null;
  let trackingToken = null;
  let tableSessionId = null;

  try {
    if (!hadGrant) {
      psql(
        `INSERT INTO public.restaurant_pro_feature_grants (restaurant_id, feature_key) VALUES ('${restaurantId}', 'online_takeaway') ON CONFLICT DO NOTHING;`,
      );
    }

    const loginRes = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ account: ACCOUNT, password: PASSWORD }),
    });
    assert.equal(loginRes.status, 200, `Login failed with HTTP ${loginRes.status}`);
    const cookie = cookieHeaderFromResponse(loginRes);
    assert.ok(cookie, 'Login response returned no session cookie');
    const authHeaders = { 'Content-Type': 'application/json', Cookie: cookie };

    const listRes = await fetch(`${BASE}/api/restaurants/${SLUG}/online-takeaway`, { headers: authHeaders });
    assert.equal(listRes.status, 200, `GET online-takeaway returned ${listRes.status}`);
    const listData = await listRes.json();
    assert.equal(listData.canCheckout, true, 'owner must have canCheckout=true');
    console.log('  PASS 1/12: GET staff list exposes canCheckout=true');

    const badRes = await fetch(`${BASE}/api/restaurants/${SLUG}/online-takeaway/not-a-uuid`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ action: 'accept' }),
    });
    assert.equal(badRes.status, 400);
    console.log('  PASS 2/12: invalid order UUID rejected with 400');

    const createRes = await fetch(`${BASE}/api/restaurants/${SLUG}/customer/online-takeaway/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientRequestId: randomUUID(),
        fulfillmentType: 'pickup',
        pickupTimeMode: 'asap',
        guestName: 'UAT Regression Sync',
        guestPhone: '+351912345678',
        guestLocale: 'zh',
        items: [{ menuItemId: dishId, qty: 1 }],
      }),
    });
    const createData = await createRes.json();
    assert.equal(createRes.status, 200, `POST order failed: ${JSON.stringify(createData)}`);
    orderId = createData.orderId;
    trackingToken = createData.trackingToken;
    assert.ok(orderId && trackingToken);
    console.log(`  PASS 3/12: guest order created (${orderId})`);

    const accRes = await fetch(`${BASE}/api/restaurants/${SLUG}/online-takeaway/${orderId}`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ action: 'accept' }),
    });
    const accData = await accRes.json();
    assert.equal(accRes.status, 200, `accept failed: ${JSON.stringify(accData)}`);
    assert.equal(accData.order.status, 'preparing');
    assert.ok(accData.order.table_session_id);
    tableSessionId = accData.order.table_session_id;
    console.log('  PASS 4/12: accept opens takeaway table and saves table_session_id');

    const acc2Res = await fetch(`${BASE}/api/restaurants/${SLUG}/online-takeaway/${orderId}`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ action: 'accept' }),
    });
    assert.equal(acc2Res.status, 409);
    console.log('  PASS 5/12: duplicate accept blocked (409)');

    const decRes = await fetch(`${BASE}/api/restaurants/${SLUG}/online-takeaway/${orderId}`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ action: 'decline' }),
    });
    const decData = await decRes.json();
    assert.equal(decRes.status, 409);
    assert.equal(decData.error, 'close_linked_table_first');
    console.log('  PASS 6/12: decline while linked table open blocked (409)');

    const readyRes = await fetch(`${BASE}/api/restaurants/${SLUG}/online-takeaway/${orderId}`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ action: 'mark_ready' }),
    });
    assert.equal(readyRes.status, 200);
    console.log('  PASS 7/12: mark_ready -> ready');

    const compRes = await fetch(`${BASE}/api/restaurants/${SLUG}/online-takeaway/${orderId}`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ action: 'complete' }),
    });
    const compData = await compRes.json();
    assert.equal(compRes.status, 409);
    assert.equal(compData.error, 'use_table_checkout_to_complete');
    console.log('  PASS 8/12: direct complete while open blocked (409)');

    const chkRes = await fetch(`${BASE}/api/restaurants/${SLUG}/online-takeaway/${orderId}`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ action: 'start_checkout' }),
    });
    const chkData = await chkRes.json();
    assert.equal(chkRes.status, 200, `start_checkout failed: ${JSON.stringify(chkData)}`);
    const tableId = chkData.checkout?.tableId;
    assert.ok(tableId && chkData.checkout?.billSplitId);
    console.log('  PASS 9/12: start_checkout moves table to billing queue');

    const list2Res = await fetch(`${BASE}/api/restaurants/${SLUG}/online-takeaway`, { headers: authHeaders });
    const list2Data = await list2Res.json();
    const enriched = list2Data.orders.find((o) => o.id === orderId);
    assert.equal(enriched?.table_session_status, 'billing');
    assert.ok(enriched?.table_display_name);
    console.log(`  PASS 10/12: staff list enriched live (${enriched.table_display_name} / billing)`);

    psql(`SELECT public.close_table_session_settled('${restaurantId}'::uuid, '${tableId}'::uuid, 'frontdesk_closed', NULL, 9.90);`);
    const dbStatus = psql(`SELECT status FROM public.online_takeaway_orders WHERE id = '${orderId}';`);
    assert.equal(dbStatus, 'completed');
    console.log('  PASS 11/12: settled close auto-completed takeaway order via trigger');

    const trkRes = await fetch(
      `${BASE}/api/restaurants/${SLUG}/customer/online-takeaway/orders/${orderId}?token=${trackingToken}`,
    );
    const trkData = await trkRes.json();
    assert.equal(trkRes.status, 200);
    assert.equal(trkData.order.status, 'completed');
    assert.equal('table_session_id' in trkData.order, false);
    console.log('  PASS 12/12: guest tracking returns completed with no table_session_id leak');
  } finally {
    if (orderId) {
      psql(`DELETE FROM public.online_takeaway_orders WHERE id = '${orderId}';`);
    }
    if (tableSessionId) {
      psql(`DELETE FROM public.bill_splits WHERE session_id = '${tableSessionId}';`);
      psql(`DELETE FROM public.orders WHERE session_id = '${tableSessionId}';`);
      psql(`DELETE FROM public.table_sessions WHERE id = '${tableSessionId}';`);
    }
    if (!hadGrant) {
      psql(
        `DELETE FROM public.restaurant_pro_feature_grants WHERE restaurant_id = '${restaurantId}' AND feature_key = 'online_takeaway';`,
      );
    }
    console.log('  Cleanup complete.');
  }
}

async function main() {
  const restaurantId = psql(`SELECT id FROM public.restaurants WHERE slug = '${SLUG}';`);
  assert.ok(restaurantId, `Restaurant not found for slug=${SLUG}`);
  runDbTriggerSuite(restaurantId);
  if (!DB_ONLY) {
    await runLiveHttpSuite(restaurantId);
  }
  console.log('\nOnline takeaway sync regression PASSED.');
}

main().catch((err) => {
  console.error('\nOnline takeaway sync regression FAILED:', err);
  process.exit(1);
});
