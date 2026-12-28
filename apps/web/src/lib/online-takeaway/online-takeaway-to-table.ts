import 'server-only';

import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { OrderItem } from '@/types';
import { writeAppendBatch } from '@/lib/append-write-batch';
import { buildTakeawayChargeItem } from '@/lib/checkout-takeaway';
import { enqueueStationTicketsForOrder } from '@/lib/station-ticket-enqueue';
import { openTableSessionIfAbsent } from '@/lib/table-session-open';
import { parseRestaurantTimeZone } from '@/lib/zoned-time';
import type { OnlineTakeawayOrderRow } from '@/lib/online-takeaway/online-takeaway-rules';

export type FreeTakeawayTable = {
  id: string;
  displayName: string;
};

/** Pick the first active takeaway-group table without an open/billing session. */
export async function findFreeTakeawayTable(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<FreeTakeawayTable | null> {
  const { data: groups, error: groupsError } = await admin
    .from('restaurant_table_groups')
    .select('id')
    .eq('restaurant_id', restaurantId)
    .eq('is_takeaway', true);
  if (groupsError || !groups || groups.length === 0) return null;

  const groupIds = groups.map((g) => g.id as string);
  const { data: members, error: membersError } = await admin
    .from('restaurant_table_group_members')
    .select('table_id')
    .eq('restaurant_id', restaurantId)
    .in('group_id', groupIds);
  if (membersError || !members || members.length === 0) return null;

  const candidateIds = Array.from(
    new Set(members.map((m) => m.table_id as string).filter(Boolean)),
  );
  if (candidateIds.length === 0) return null;

  const [{ data: tables, error: tablesError }, { data: sessions, error: sessionsError }] =
    await Promise.all([
      admin
        .from('restaurant_tables')
        .select('id, display_name')
        .eq('restaurant_id', restaurantId)
        .in('id', candidateIds)
        .is('deleted_at', null)
        .order('display_name', { ascending: true }),
      admin
        .from('table_sessions')
        .select('table_id')
        .eq('restaurant_id', restaurantId)
        .in('table_id', candidateIds)
        .in('status', ['open', 'billing']),
    ]);

  if (tablesError || sessionsError || !tables || tables.length === 0) return null;

  const busyIds = new Set((sessions ?? []).map((s) => s.table_id as string));
  const free = tables.find((t) => !busyIds.has(t.id as string));
  if (!free) return null;

  return {
    id: free.id as string,
    displayName: (free.display_name as string) || '—',
  };
}

export type DispatchTakeawayToTableResult =
  | {
      ok: true;
      tableId: string;
      displayName: string;
      sessionId: string;
      orderId: string;
      batchId: string;
      printedTickets: number;
    }
  | { ok: false; status: number; error: string };

/**
 * Sole bridge from an accepted online takeaway order into the store's native
 * takeaway table flow: open free takeaway table -> append order items -> enqueue station tickets.
 */
export async function dispatchOnlineTakeawayToTable(
  admin: SupabaseClient,
  params: {
    restaurantId: string;
    order: OnlineTakeawayOrderRow;
    actorUserId: string;
  },
): Promise<DispatchTakeawayToTableResult> {
  const { restaurantId, order, actorUserId } = params;

  const freeTable = await findFreeTakeawayTable(admin, restaurantId);
  if (!freeTable) {
    return { ok: false, status: 409, error: 'no_free_takeaway_table' };
  }

  const ensured = await openTableSessionIfAbsent(
    admin,
    {
      restaurant_id: restaurantId,
      table_id: freeTable.id,
      opened_by_user_id: actorUserId,
    },
    null,
  );
  if (!ensured.session) {
    return {
      ok: false,
      status: 500,
      error: ensured.error ?? 'session_create_failed',
    };
  }

  const itemIds = Array.from(
    new Set(order.items_snapshot.map((line) => line.menuItemId).filter(Boolean)),
  );
  const { data: menuRows } = itemIds.length
    ? await admin
        .from('menu_items')
        .select(
          'id, emoji, item_code, station_print_pt, station_print_en, station_print_zh',
        )
        .eq('restaurant_id', restaurantId)
        .in('id', itemIds)
    : { data: [] };

  const menuMetaById = new Map<
    string,
    {
      emoji?: string | null;
      item_code?: string | null;
      station_print_pt?: boolean | null;
      station_print_en?: boolean | null;
      station_print_zh?: boolean | null;
    }
  >((menuRows ?? []).map((row) => [row.id as string, row]));

  const batchId = randomUUID();
  const addedAt = new Date().toISOString();
  const slipPrefix = `#${order.order_code} ${order.guest_name}`.trim();

  const newItems: OrderItem[] = order.items_snapshot.map((line, index) => {
    const meta = menuMetaById.get(line.menuItemId);
    const noteParts: string[] = [];
    if (index === 0) noteParts.push(slipPrefix);
    if (line.note?.trim()) noteParts.push(line.note.trim());
    if (index === 0 && order.guest_note?.trim()) {
      noteParts.push(order.guest_note.trim());
    }

    return {
      id: line.menuItemId,
      name: line.namePt || line.name,
      name_pt: line.namePt || line.name,
      name_en: line.nameEn || undefined,
      name_zh: line.nameZh || undefined,
      qty: line.qty,
      price: Number(line.unitPriceEur),
      emoji: meta?.emoji || '🍽️',
      note: noteParts.length > 0 ? noteParts.join(' · ') : undefined,
      item_code: meta?.item_code ?? null,
      station_print_pt:
        typeof meta?.station_print_pt === 'boolean' ? meta.station_print_pt : undefined,
      station_print_en:
        typeof meta?.station_print_en === 'boolean' ? meta.station_print_en : undefined,
      station_print_zh:
        typeof meta?.station_print_zh === 'boolean' ? meta.station_print_zh : undefined,
      item_status: 'pending',
      batch_id: batchId,
      added_at: addedAt,
    };
  });

  const packagingFee = Number(order.packaging_fee_eur);
  if (Number.isFinite(packagingFee) && packagingFee > 0) {
    newItems.push(
      buildTakeawayChargeItem({
        lineId: randomUUID(),
        amount: Number(packagingFee.toFixed(2)),
        qty: 1,
        batchId,
        addedAt,
      }),
    );
  }

  const appendRes = await writeAppendBatch({
    admin,
    restaurantId,
    tableId: freeTable.id,
    displayName: freeTable.displayName,
    sessionId: ensured.session.id,
    context: {
      session: ensured.session,
      sessionOrders: [],
      openOrder: null,
    },
    newItems,
    pricedBuffetId: null,
  });

  if (!appendRes.ok) {
    return { ok: false, status: appendRes.status, error: appendRes.error };
  }

  let printedTickets = 0;
  const { data: restaurant } = await admin
    .from('restaurants')
    .select('name, print_locale, print_agent_config, timezone')
    .eq('id', restaurantId)
    .maybeSingle();

  if (restaurant) {
    const enqueueRes = await enqueueStationTicketsForOrder({
      admin,
      restaurant: {
        id: restaurantId,
        name: (restaurant.name as string | null) ?? null,
        print_locale: (restaurant.print_locale as string | null) ?? null,
        timezone: parseRestaurantTimeZone(restaurant.timezone),
        print_agent_config: restaurant.print_agent_config,
      },
      orderId: appendRes.orderId,
      batchId,
    });
    if (enqueueRes.ok) {
      printedTickets = enqueueRes.inserted;
    }
  }

  return {
    ok: true,
    tableId: freeTable.id,
    displayName: freeTable.displayName,
    sessionId: ensured.session.id,
    orderId: appendRes.orderId,
    batchId,
    printedTickets,
  };
}
