import { loadChainAbnormal, loadChainBill } from '@/lib/chain/chain-data';
import { toPartnerAbnormalDetail } from '@/lib/chain/chain-partner-ledger';
import { chainPartnerGet } from '@/lib/chain/chain-partner-read';

export const dynamic = 'force-dynamic';

type Params = { id: string; storeId: string; abnormalId: string };

export const GET = chainPartnerGet<Params>(async (read, params) => {
  const store = read.store(params.storeId);
  const row = await read.row(params.abnormalId, (id) => loadChainAbnormal(read.admin, store.id, id));
  const bill = row.session_id ? await loadChainBill(read.admin, store.id, row.session_id) : null;
  return toPartnerAbnormalDetail(row, store, bill && bill.source_session_id);
});
