import 'server-only';
import type { createAdminClient } from '@/lib/supabase/admin';
import type { ChainDateWindow } from '@/lib/chain/chain-date-range';
import type {
  ChainAbnormalRow,
  ChainBillRow,
  ChainLedgerTotals,
} from '@/lib/chain/chain-ledger';
import type { ChainCursor } from '@/lib/chain/chain-partner-ledger';
import type { ChainDailyStat, ChainStore } from '@/lib/chain/chain-summary';
import { createClient } from '@/lib/supabase/server';

type Admin = ReturnType<typeof createAdminClient>;

/** PostgREST returns at most 1000 rows per request (PGRST_DB_MAX_ROWS). */
const PAGE_SIZE = 1000;

type ChainOwner = { userId: string; loginName: string | null; displayName: string };

/** Active chain owner account, or null when missing/disabled. Throws on query failure. */
export async function loadActiveChainOwner(admin: Admin, userId: string): Promise<ChainOwner | null> {
  const { data, error } = await admin
    .from('chain_owner_accounts')
    .select('user_id, login_name, display_name, disabled_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw new Error(`chain owner lookup failed: ${error.message}`);
  if (!data || data.disabled_at) return null;
  return { userId: data.user_id, loginName: data.login_name ?? null, displayName: data.display_name };
}

/** The signed-in chain owner for `/api/chain/*` routes. */
export async function loadSessionChainOwner(
  admin: Admin,
): Promise<
  | { ok: true; owner: ChainOwner; email: string | null }
  | { ok: false; status: 401 | 403; error: 'unauthorized' | 'not_chain_owner' }
> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, status: 401, error: 'unauthorized' };
  const owner = await loadActiveChainOwner(admin, user.id);
  if (!owner) return { ok: false, status: 403, error: 'not_chain_owner' };
  return { ok: true, owner, email: user.email ?? null };
}

/** Sole answer to "which stores can this owner see, and how fresh is each". */
export async function loadChainOwnerStores(admin: Admin, ownerUserId: string): Promise<ChainStore[]> {
  const bindings = await admin
    .from('chain_owner_restaurants')
    .select('restaurant_id')
    .eq('owner_user_id', ownerUserId);
  if (bindings.error) throw new Error(`chain bindings failed: ${bindings.error.message}`);
  const ids = (bindings.data ?? []).map((b) => b.restaurant_id as string);
  if (ids.length === 0) return [];

  const [restaurants, installations] = await Promise.all([
    admin
      .from('restaurants')
      .select('id, name, slug, deployment_mode, timezone')
      .in('id', ids)
      .order('name', { ascending: true }),
    admin
      .from('restaurant_installations')
      .select('restaurant_id, last_chain_sync_at')
      .in('restaurant_id', ids)
      .eq('status', 'claimed'),
  ]);
  if (restaurants.error) throw new Error(`chain stores failed: ${restaurants.error.message}`);
  if (installations.error) throw new Error(`chain sync times failed: ${installations.error.message}`);

  const syncedAt = new Map(
    (installations.data ?? []).map((i) => [i.restaurant_id as string, i.last_chain_sync_at as string | null]),
  );
  return (restaurants.data ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    slug: r.slug,
    deploymentMode: r.deployment_mode as ChainStore['deploymentMode'],
    timezone: r.timezone,
    lastSyncedAt: syncedAt.get(r.id) ?? null,
  }));
}

/** Smallest window covering every store's own window (they differ by at most one day). */
function coveringWindow(windows: ReadonlyMap<string, ChainDateWindow>): ChainDateWindow {
  const all = Array.from(windows.values());
  return {
    from: all.reduce((min, w) => (w.from < min ? w.from : min), all[0].from),
    to: all.reduce((max, w) => (w.to > max ? w.to : max), all[0].to),
  };
}

function inStoreWindow(
  windows: ReadonlyMap<string, ChainDateWindow>,
  storeId: string,
  businessDate: string,
): boolean {
  const w = windows.get(storeId);
  return w !== undefined && businessDate >= w.from && businessDate <= w.to;
}

/** Daily stats for each store within its own window, fully paged. */
export async function loadChainDailyStats(
  admin: Admin,
  windows: ReadonlyMap<string, ChainDateWindow>,
): Promise<ChainDailyStat[]> {
  if (windows.size === 0) return [];
  const { from, to } = coveringWindow(windows);
  const out: ChainDailyStat[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await admin
      .from('analytics_daily_restaurant_stats')
      .select(
        'restaurant_id, business_date, revenue, dine_in_revenue, takeaway_revenue, adult_count, child_count, qualifying_session_count',
      )
      .in('restaurant_id', Array.from(windows.keys()))
      .gte('business_date', from)
      .lte('business_date', to)
      .order('business_date', { ascending: true })
      .order('restaurant_id', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error(`chain daily stats failed: ${error.message}`);
    for (const d of data ?? []) {
      if (!inStoreWindow(windows, d.restaurant_id, d.business_date)) continue;
      out.push({
        storeId: d.restaurant_id,
        businessDate: d.business_date,
        revenue: Number(d.revenue ?? 0),
        dineInRevenue: Number(d.dine_in_revenue ?? 0),
        takeawayRevenue: Number(d.takeaway_revenue ?? 0),
        adultCount: Number(d.adult_count ?? 0),
        childCount: Number(d.child_count ?? 0),
        sessionCount: Number(d.qualifying_session_count ?? 0),
      });
    }
    if ((data ?? []).length < PAGE_SIZE) return out;
  }
}

/** Stores and their windows as the `p_windows` argument of the chain read functions. */
function windowRows(windows: ReadonlyMap<string, ChainDateWindow>) {
  return Array.from(windows, ([restaurantId, w]) => ({ restaurantId, from: w.from, to: w.to }));
}

export type ChainDishRank = {
  key: string;
  itemCode: string | null;
  nameZh: string | null;
  namePt: string;
  qty: number;
  amount: number;
  absoluteRank: number;
};

/** Every dish sold, each store in its own window, summed in the database, best seller first. */
export async function loadChainDishRanking(
  admin: Admin,
  windows: ReadonlyMap<string, ChainDateWindow>,
): Promise<ChainDishRank[]> {
  const { data, error } = await admin.rpc('chain_dish_ranking', { p_windows: windowRows(windows) });
  if (error) throw new Error(`chain dish ranking failed: ${error.message}`);
  return data as ChainDishRank[];
}

type LedgerPage = { cursor?: ChainCursor | null; limit: number };

const cursorArgs = ({ cursor, limit }: LedgerPage) => ({
  p_cursor_at: cursor?.at ?? null,
  p_cursor_store: cursor?.storeId ?? null,
  p_cursor_id: cursor?.id ?? null,
  p_limit: limit,
});

/** Closed bills, newest first. */
export async function loadChainBills(
  admin: Admin,
  windows: ReadonlyMap<string, ChainDateWindow>,
  page: LedgerPage,
  filter: { channel?: ChainBillRow['ordering_channel'] | null; hideEmpty?: boolean; query?: string | null } = {},
): Promise<ChainBillRow[]> {
  const { data, error } = await admin.rpc('chain_bills', {
    p_windows: windowRows(windows),
    p_channel: filter.channel ?? null,
    p_hide_empty: filter.hideEmpty ?? false,
    p_query: filter.query || null,
    ...cursorArgs(page),
  });
  if (error) throw new Error(`chain bills failed: ${error.message}`);
  return data as ChainBillRow[];
}

export async function loadChainBill(
  admin: Admin,
  storeId: string,
  billId: string,
): Promise<ChainBillRow | null> {
  const { data, error } = await admin
    .from('chain_synced_table_sessions')
    .select('*')
    .eq('restaurant_id', storeId)
    .eq('source_session_id', billId)
    .maybeSingle();
  if (error) throw new Error(`chain bill failed: ${error.message}`);
  return data as ChainBillRow | null;
}

/** Abnormal operations, newest first. */
export async function loadChainAbnormals(
  admin: Admin,
  windows: ReadonlyMap<string, ChainDateWindow>,
  page: LedgerPage,
  filter: { risk?: ChainAbnormalRow['risk_level'] | null; pendingOnly?: boolean } = {},
): Promise<ChainAbnormalRow[]> {
  const { data, error } = await admin.rpc('chain_abnormals', {
    p_windows: windowRows(windows),
    p_risk: filter.risk ?? null,
    p_pending_only: filter.pendingOnly ?? false,
    ...cursorArgs(page),
  });
  if (error) throw new Error(`chain abnormals failed: ${error.message}`);
  return data as ChainAbnormalRow[];
}

export async function loadChainAbnormal(
  admin: Admin,
  storeId: string,
  abnormalId: string,
): Promise<ChainAbnormalRow | null> {
  const { data, error } = await admin
    .from('chain_abnormal_rows')
    .select('*')
    .eq('restaurant_id', storeId)
    .eq('abnormal_id', abnormalId)
    .maybeSingle();
  if (error) throw new Error(`chain abnormal failed: ${error.message}`);
  return data as ChainAbnormalRow | null;
}

/** Real bill and abnormal counts per store, however long the lists are. */
export async function loadChainLedgerTotals(
  admin: Admin,
  windows: ReadonlyMap<string, ChainDateWindow>,
): Promise<ChainLedgerTotals[]> {
  const { data, error } = await admin.rpc('chain_ledger_totals', { p_windows: windowRows(windows) });
  if (error) throw new Error(`chain ledger totals failed: ${error.message}`);
  return data as ChainLedgerTotals[];
}
