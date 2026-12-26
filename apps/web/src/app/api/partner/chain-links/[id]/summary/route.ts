import { loadChainDailyStats, loadChainLedgerTotals } from '@/lib/chain/chain-data';
import { chainPartnerGet } from '@/lib/chain/chain-partner-read';
import { buildChainSummary } from '@/lib/chain/chain-summary';

export const dynamic = 'force-dynamic';

export const GET = chainPartnerGet(async (read) => {
  const windows = read.windows(null);
  const [rows, ledger] = await Promise.all([
    loadChainDailyStats(read.admin, windows),
    loadChainLedgerTotals(read.admin, windows),
  ]);
  return buildChainSummary({
    ownerName: read.ownerName,
    stores: read.stores,
    rows,
    ledger,
    range: read.range(),
    storeId: read.search.get('storeId'),
    now: read.now,
  });
});
