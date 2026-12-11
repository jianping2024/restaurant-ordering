import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { enqueueStationTicketsForPrepSelection } from '@/lib/station-ticket-prep-enqueue';
import { resolveGuestCountsForStationTickets } from '@/lib/station-ticket-enqueue';
import type { OrderItem } from '@/types';

const REST_ID = '11111111-1111-4111-8111-111111111111';
const STATION_ID = '22222222-2222-4222-8222-222222222222';
const CAT_ID = '33333333-3333-4333-8333-333333333333';
const MENU_ID = '44444444-4444-4444-8444-444444444444';
const ORDER_1 = '55555555-5555-4555-8555-555555555551';
const ORDER_2 = '55555555-5555-4555-8555-555555555552';
const TABLE_1 = '66666666-6666-4666-8666-666666666661';
const TABLE_2 = '66666666-6666-4666-8666-666666666662';
const SESSION_2 = '77777777-7777-4777-8777-777777777772';

function makeAdminMock(options?: {
  sessionOrders?: Array<{
    session_id: string;
    status: string;
    items: OrderItem[];
    created_at: string;
    updated_at: string;
  }>;
  activeSessions?: Array<{ id: string; table_id: string }>;
}) {
  const insertedBatches: unknown[][] = [];
  const tableSelectCalls: string[] = [];

  const admin = {
    from(table: string) {
      if (table === 'print_jobs') {
        return {
          async insert(rows: unknown) {
            insertedBatches.push(Array.isArray(rows) ? rows : [rows]);
            return { error: null };
          },
        };
      }
      if (table === 'table_sessions') {
        tableSelectCalls.push('table_sessions');
        return {
          select() {
            return this;
          },
          eq() {
            return this;
          },
          in() {
            return this;
          },
          then(resolve: (val: { data: unknown[]; error: null }) => void) {
            resolve({ data: options?.activeSessions ?? [], error: null });
          },
        };
      }
      if (table === 'orders') {
        tableSelectCalls.push('orders');
        return {
          select() {
            return this;
          },
          eq() {
            return this;
          },
          in() {
            return this;
          },
          then(resolve: (val: { data: unknown[]; error: null }) => void) {
            resolve({ data: options?.sessionOrders ?? [], error: null });
          },
        };
      }
      throw new Error(`Unexpected DB lookup for preloaded path: ${table}`);
    },
  } as unknown as SupabaseClient;

  return { admin, insertedBatches, tableSelectCalls };
}

describe('enqueueStationTicketsForPrepSelection', () => {
  it('batches multi-table print_jobs into a single insert with zero extra reads when buffet_base is present', async () => {
    const { admin, insertedBatches, tableSelectCalls } = makeAdminMock();

    const buffetLine = {
      id: 'buffet-1',
      kind: 'buffet_base',
      name: 'Buffet',
      price: 20,
      qty: 1,
      adult_count: 3,
      child_count: 1,
      added_at: '2026-12-04T12:00:00Z',
    } as OrderItem;

    const dishLine = (name: string) =>
      ({
        id: MENU_ID,
        name,
        name_pt: name,
        price: 0,
        qty: 2,
        item_status: 'cooking',
        added_at: '2026-12-04T12:05:00Z',
      }) as OrderItem;

    const result = await enqueueStationTicketsForPrepSelection({
      admin,
      restaurant: {
        id: REST_ID,
        print_locale: 'zh',
        timezone: 'Europe/Lisbon',
        print_agent_config: {},
      },
      printStationId: STATION_ID,
      selections: [
        { orderId: ORDER_1, itemIndex: 1 },
        { orderId: ORDER_2, itemIndex: 1 },
      ],
      preloaded: {
        station: {
          id: STATION_ID,
          name_pt: 'Sashimi',
          name_en: 'Sashimi',
          name_zh: '生鱼',
          kitchen_enabled: true,
        },
        orders: [
          {
            id: ORDER_1,
            restaurant_id: REST_ID,
            table_id: TABLE_1,
            display_name: '12',
            status: 'cooking',
            items: [buffetLine, dishLine('Sashimi A')],
            session_id: null,
            created_at: '2026-12-04T12:00:00Z',
            updated_at: '2026-12-04T12:05:00Z',
          },
          {
            id: ORDER_2,
            restaurant_id: REST_ID,
            table_id: TABLE_2,
            display_name: '16',
            status: 'cooking',
            items: [buffetLine, dishLine('Sashimi B')],
            session_id: null,
            created_at: '2026-12-04T12:00:00Z',
            updated_at: '2026-12-04T12:05:00Z',
          },
        ],
        categories: [
          {
            id: CAT_ID,
            parent_id: null,
            print_station_id: STATION_ID,
            name_pt: 'Sushi',
            name_en: 'Sushi',
            name_zh: '寿司',
            sort_order: 1,
          },
        ],
        menuRows: [
          {
            id: MENU_ID,
            category_id: CAT_ID,
            print_station_ids: [STATION_ID],
            item_code: 'S1',
          },
        ],
      },
    });

    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.inserted, 2);
    assert.deepEqual(tableSelectCalls, []);
    assert.equal(insertedBatches.length, 1);
    assert.equal(insertedBatches[0]!.length, 2);

    const firstPayload = (insertedBatches[0]![0] as { payload: { guest_count?: number; display_name: string } }).payload;
    const secondPayload = (insertedBatches[0]![1] as { payload: { guest_count?: number; display_name: string } }).payload;
    assert.equal(firstPayload.display_name, '12');
    assert.equal(firstPayload.guest_count, 4);
    assert.equal(secondPayload.display_name, '16');
    assert.equal(secondPayload.guest_count, 4);
  });
});

describe('resolveGuestCountsForStationTickets', () => {
  it('batches missing guest-count lookups into one orders query', async () => {
    const { admin, tableSelectCalls } = makeAdminMock({
      sessionOrders: [
        {
          session_id: SESSION_2,
          status: 'cooking',
          items: [
            {
              id: 'buffet-1',
              kind: 'buffet_base',
              name: 'Buffet',
              price: 20,
              qty: 1,
              adult_count: 5,
              child_count: 0,
              added_at: '2026-12-04T12:00:00Z',
            } as OrderItem,
          ],
          created_at: '2026-12-04T12:00:00Z',
          updated_at: '2026-12-04T12:00:00Z',
        },
      ],
    });

    const counts = await resolveGuestCountsForStationTickets(admin, REST_ID, [
      {
        status: 'cooking',
        items: [
          {
            id: 'buffet-1',
            kind: 'buffet_base',
            name: 'Buffet',
            price: 20,
            qty: 1,
            adult_count: 2,
            child_count: 1,
          } as OrderItem,
        ],
        session_id: null,
        table_id: TABLE_1,
        created_at: '2026-12-04T12:00:00Z',
        updated_at: '2026-12-04T12:00:00Z',
      },
      {
        status: 'cooking',
        items: [{ id: MENU_ID, name: 'Sashimi', price: 0, qty: 1 } as OrderItem],
        session_id: SESSION_2,
        table_id: TABLE_2,
        created_at: '2026-12-04T12:02:00Z',
        updated_at: '2026-12-04T12:02:00Z',
      },
    ]);

    assert.deepEqual(counts, [3, 5]);
    assert.deepEqual(tableSelectCalls, ['orders']);
  });
});
