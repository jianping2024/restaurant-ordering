import { loadChainBills } from '@/lib/chain/chain-data';
import { toPartnerBill } from '@/lib/chain/chain-partner-ledger';
import { chainPartnerGet } from '@/lib/chain/chain-partner-read';

export const dynamic = 'force-dynamic';

export const GET = chainPartnerGet(async (read) => {
  const windows = read.windows();
  const filter = {
    channel: read.choice('channel', ['dine_in', 'takeaway'] as const),
    hideEmpty: read.choice('hideEmpty', ['1']) !== null,
    query: read.search.get('q')?.trim().slice(0, 50),
  };
  const { rows, nextCursor } = await read.page(
    (page) => loadChainBills(read.admin, windows, page, filter),
    (b) => ({ at: b.closed_at, storeId: b.restaurant_id, id: b.source_session_id }),
  );
  return { items: rows.map((b) => toPartnerBill(b, read.store(b.restaurant_id))), nextCursor };
});
