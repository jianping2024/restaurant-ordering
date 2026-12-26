import { loadChainBill } from '@/lib/chain/chain-data';
import { toPartnerBillDetail } from '@/lib/chain/chain-partner-ledger';
import { chainPartnerGet } from '@/lib/chain/chain-partner-read';

export const dynamic = 'force-dynamic';

type Params = { id: string; storeId: string; billId: string };

export const GET = chainPartnerGet<Params>(async (read, params) => {
  const store = read.store(params.storeId);
  const bill = await read.row(params.billId, (id) => loadChainBill(read.admin, store.id, id));
  return toPartnerBillDetail(bill, store);
});
