/**
 * Shared by the verify-*.mts scripts: a throw-away table with one €100 bill on a LOCAL database.
 * Existing tables and bills are never touched; everything created here is removed again.
 * Import this before product code: the first line makes server-only modules loadable.
 */
import '../../apps/web/src/lib/next-server.test-helper.ts';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const DEFAULT_SLUG = 'restaurant-mohnrib5';

/** Environment wins over apps/web/.env.local; run from apps/web. */
function connectLocal(): SupabaseClient {
  const file = resolve(process.cwd(), '.env.local');
  if (existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m) process.env[m[1]!] ??= m[2]!.replace(/^["']|["']$/g, '');
    }
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url) || !key) {
    console.error('refusing: needs a local Supabase URL and its service role key');
    process.exit(2);
  }
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Stop on any refused write, so a broken fixture never looks like a product failure. */
async function must<T>(what: string, query: PromiseLike<{ data: T; error: { message: string } | null }>) {
  const { data, error } = await query;
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
}

export type DisposableBill = {
  tableId: string;
  tableName: string;
  sessionId: string;
  orderId: string;
  /** Two people, €50 each; null when opened without a checkout request. */
  billSplitId: string | null;
  partyIds: [string, string];
};

export type Verification = {
  admin: SupabaseClient;
  restaurantId: string;
  ownerId: string;
  openBill(options?: { withSplit?: boolean }): Promise<DisposableBill>;
  must: typeof must;
  check(name: string, actual: unknown, expected: unknown): void;
};

/** Runs `body`, cleans up, prints one line per check and exits 1 when any failed. */
export async function verifyOnDisposableBills(body: (v: Verification) => Promise<void>) {
  const admin = connectLocal();
  const slug = process.argv[2] ?? DEFAULT_SLUG;
  const restaurant = await must(
    `restaurant ${slug}`,
    admin.from('restaurants').select('id, owner_id').eq('slug', slug).single(),
  );
  const restaurantId = restaurant!.id as string;
  // A dish from the menu, because receipts and tickets need its VAT rate.
  const dish = await must(
    'a menu dish with a VAT rate and a Portuguese name',
    admin.from('menu_items').select('id, name_pt').eq('restaurant_id', restaurantId)
      .not('vat_rate', 'is', null).neq('name_pt', '').limit(1).single(),
  );
  const bills: DisposableBill[] = [];
  let failed = 0;

  async function openBill({ withSplit = true } = {}): Promise<DisposableBill> {
    const bill: DisposableBill = {
      tableId: randomUUID(),
      tableName: `V${randomUUID().slice(0, 6)}`,
      sessionId: randomUUID(),
      orderId: randomUUID(),
      billSplitId: withSplit ? randomUUID() : null,
      partyIds: [randomUUID(), randomUUID()],
    };
    const place = { restaurant_id: restaurantId, table_id: bill.tableId };
    bills.push(bill);
    await must(
      'table',
      admin.from('restaurant_tables').insert({
        id: bill.tableId, restaurant_id: restaurantId, display_name: bill.tableName, sort_order: 9999,
      }),
    );
    await must(
      'session',
      admin.from('table_sessions').insert({ ...place, id: bill.sessionId, status: withSplit ? 'billing' : 'open' }),
    );
    await must(
      'order',
      admin.from('orders').insert({
        ...place, id: bill.orderId, session_id: bill.sessionId, display_name: bill.tableName, status: 'cooking',
        items: [{ id: dish!.id, name: dish!.name_pt, name_pt: dish!.name_pt, emoji: '', qty: 1, price: 100, item_status: 'cooking' }],
        total_amount: 100,
      }),
    );
    if (bill.billSplitId) {
      const rows = bill.partyIds.map((party_id, i) => ({ name: `Pessoa ${i + 1}`, party_id, amount: 50 }));
      await must(
        'split',
        admin.from('bill_splits').insert({
          ...place, id: bill.billSplitId, session_id: bill.sessionId, display_name: bill.tableName,
          order_ids: [bill.orderId], split_mode: 'even', persons: rows, result: rows,
          total_amount: 100, status: 'requested',
        }),
      );
    }
    return bill;
  }

  async function removeBill(bill: DisposableBill) {
    const remove = (table: string, column: string, value: string) =>
      must(`remove ${table}`, admin.from(table).delete().eq('restaurant_id', restaurantId).eq(column, value));
    await remove('print_jobs', 'payload->>table_id', bill.tableId);
    await remove('cash_drawer_jobs', 'session_id', bill.sessionId);
    await remove('checkout_invoice_tickets', 'session_id', bill.sessionId);
    await remove('bill_splits', 'session_id', bill.sessionId);
    await remove('orders', 'session_id', bill.sessionId);
    await remove('table_sessions', 'id', bill.sessionId);
    await remove('restaurant_tables', 'id', bill.tableId);
  }

  try {
    await body({
      admin,
      restaurantId,
      ownerId: restaurant!.owner_id as string,
      openBill,
      must,
      check(name, actual, expected) {
        const [got, want] = [JSON.stringify(actual), JSON.stringify(expected)];
        if (got !== want) failed += 1;
        console.log(got === want ? `ok   ${name}` : `FAIL ${name}\n     got  ${got}\n     want ${want}`);
      },
    });
  } finally {
    for (const bill of bills) await removeBill(bill);
  }
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
}
