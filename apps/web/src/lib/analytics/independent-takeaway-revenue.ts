import type { SupabaseClient } from '@supabase/supabase-js';
import { auditMoney } from '@/lib/audit/money';
import type { MenuItemAgg } from '@/lib/analytics/aggregate-items';
import type { OnlineTakeawayOrderItemSnapshot } from '@/lib/online-takeaway/online-takeaway-rules';

export type PaidIndependentTakeawayRow = {
  id: string;
  paid_at: string;
  total_eur: number | string;
  items_snapshot: OnlineTakeawayOrderItemSnapshot[] | null;
};

/**
 * Sole analytics loader for paid online takeaway orders that are NOT linked to
 * a `table_session_id` (legacy linked orders are already counted via closed sessions).
 */
export async function loadPaidIndependentTakeawayOrders(
  admin: SupabaseClient,
  restaurantId: string,
  startUtc: string,
  endExclusiveUtc: string,
): Promise<PaidIndependentTakeawayRow[]> {
  const { data, error } = await admin
    .from('online_takeaway_orders')
    .select('id, paid_at, total_eur, items_snapshot')
    .eq('restaurant_id', restaurantId)
    .eq('payment_status', 'paid')
    .is('table_session_id', null)
    .gte('paid_at', startUtc)
    .lt('paid_at', endExclusiveUtc);

  if (error || !data) {
    return [];
  }
  return data as PaidIndependentTakeawayRow[];
}

export function sumIndependentTakeawayRevenue(rows: readonly PaidIndependentTakeawayRow[]): number {
  return auditMoney(rows.reduce((sum, row) => sum + Math.max(0, Number(row.total_eur ?? 0)), 0));
}

export function mergeIndependentTakeawayItems(
  target: Map<string, MenuItemAgg>,
  rows: readonly PaidIndependentTakeawayRow[],
): void {
  for (const row of rows) {
    const snapshot = Array.isArray(row.items_snapshot) ? row.items_snapshot : [];
    for (const line of snapshot) {
      if (!line.menuItemId) continue;
      const qty = Number(line.qty ?? 0);
      if (!(qty > 0)) continue;
      const lineAmount = auditMoney(Math.max(0, Number(line.lineTotalEur ?? 0)));
      const existing = target.get(line.menuItemId);
      if (existing) {
        existing.consumedQuantity += qty;
        existing.amount = auditMoney(existing.amount + lineAmount);
      } else {
        target.set(line.menuItemId, {
          itemId: line.menuItemId,
          namePt: line.namePt || line.name || '',
          nameEn: line.nameEn || null,
          nameZh: line.nameZh || null,
          consumedQuantity: qty,
          amount: lineAmount,
        });
      }
    }
  }
}
