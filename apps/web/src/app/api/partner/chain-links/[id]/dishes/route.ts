import { loadChainDishRanking } from '@/lib/chain/chain-data';
import { chainPartnerGet } from '@/lib/chain/chain-partner-read';

export const dynamic = 'force-dynamic';

export const GET = chainPartnerGet(async (read) => {
  const dishes = await loadChainDishRanking(read.admin, read.windows());
  return {
    items: dishes.map((d) => ({
      code: d.itemCode,
      nameZh: d.nameZh,
      namePt: d.namePt,
      qty: d.qty,
      amount: d.amount,
      rank: d.absoluteRank,
    })),
  };
});
