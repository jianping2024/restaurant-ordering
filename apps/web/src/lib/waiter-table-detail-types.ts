import type { ResolvedBuffetPriceRow } from '@/lib/buffet-order';
import type { WaiterTableSessionMeta } from '@/lib/waiter-board-session';
import type { RestaurantTableRow } from '@/lib/restaurant-tables';
import type { Buffet, Order } from '@/types';
import type { ConsultaFailure } from '@/lib/bill-sync-enqueue';

/** Session / orders / checkout slice shared by SSR, staff API, and client refresh. */
export type WaiterTableDetailData = {
  table: RestaurantTableRow | null;
  sessionMeta: WaiterTableSessionMeta | null;
  orders: Order[];
  checkoutRequested: boolean;
  checkoutRequestedAt: string | null;
  /** Why this meal's last pre-bill did not come out; null when it did. */
  consultaFailure: ConsultaFailure | null;
};

/** Full waiter table detail page payload — single client/server contract. */
export type WaiterTablePageModel = {
  detail: WaiterTableDetailData;
  buffets: Buffet[];
  buffetPricesByBuffetId: Record<string, ResolvedBuffetPriceRow | null>;
  /** True when this table is in any together-group (blocks self transfer/merge). */
  inTableParty: boolean;
};
