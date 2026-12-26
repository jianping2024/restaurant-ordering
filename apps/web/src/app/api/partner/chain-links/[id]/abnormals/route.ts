import { loadChainAbnormals } from '@/lib/chain/chain-data';
import { toPartnerAbnormal } from '@/lib/chain/chain-partner-ledger';
import { chainPartnerGet } from '@/lib/chain/chain-partner-read';

export const dynamic = 'force-dynamic';

export const GET = chainPartnerGet(async (read) => {
  const windows = read.windows();
  const filter = {
    risk: read.choice('risk', ['HIGH', 'MEDIUM', 'LOW'] as const),
    pendingOnly: read.choice('pending', ['1']) !== null,
  };
  const { rows, nextCursor } = await read.page(
    (page) => loadChainAbnormals(read.admin, windows, page, filter),
    (a) => ({ at: a.occurred_at, storeId: a.restaurant_id, id: a.abnormal_id }),
  );
  return { items: rows.map((a) => toPartnerAbnormal(a, read.store(a.restaurant_id))), nextCursor };
});
