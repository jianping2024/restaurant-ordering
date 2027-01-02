import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { capabilitiesFromKeys } from '@/lib/permissions/can';
import { ROLE_TEMPLATES } from '@/lib/permissions/role-templates';
import { buildWaiterTableCard } from './waiter-table-card';
import type { Order } from '@/types';

function orderWithTotal(total_amount: number, id = 'o1'): Order {
  return {
    id,
    restaurant_id: 'r1',
    table_id: 't1',
    display_name: '001',
    status: 'pending',
    items: [],
    total_amount,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };
}

describe('buildWaiterTableCard', () => {
  // Remove unused variables
  it('sets sessionTotal from billable items, not stale order.total_amount', () => {
    const card = buildWaiterTableCard('t1', '001', [
      {
        ...orderWithTotal(12.5, 'o1'),
        items: [
          {
            id: 'd1',
            name: 'Água',
            name_pt: 'Água',
            qty: 1,
            price: 12.5,
            emoji: '💧',
          },
        ],
      },
      {
        ...orderWithTotal(8, 'o2'),
        items: [
          {
            id: 'd2',
            name: 'Cola',
            name_pt: 'Cola',
            qty: 1,
            price: 8,
            emoji: '🥤',
          },
        ],
      },
    ], {}, capabilitiesFromKeys([...ROLE_TEMPLATES.frontdesk]));
    assert.equal(card.sessionTotal, 20.5);
    assert.equal(card.mealsTotal, 20.5);
    assert.equal(card.orderedDishQty, 2);
  });

  it('ignores voided items and inflated total_amount when computing sessionTotal', () => {
    const card = buildWaiterTableCard('t1', '001', [
      {
        id: 'o1',
        restaurant_id: 'r1',
        table_id: 't1',
        display_name: '001',
        status: 'pending',
        items: [
          {
            id: 'd1',
            name: 'Água',
            name_pt: 'Água',
            qty: 1,
            price: 5,
            emoji: '💧',
            item_status: 'voided',
          },
          {
            id: 'd2',
            name: 'Cola',
            name_pt: 'Cola',
            qty: 1,
            price: 3,
            emoji: '🥤',
          },
        ],
        total_amount: 8,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
    ], {}, capabilitiesFromKeys([...ROLE_TEMPLATES.frontdesk]));
    assert.equal(card.sessionTotal, 3);
    assert.equal(card.mealsTotal, 3);
  });

  it('returns zero sessionTotal for empty orders', () => {
    const card = buildWaiterTableCard('t1', '001', [], {}, capabilitiesFromKeys([...ROLE_TEMPLATES.frontdesk]));
    assert.equal(card.sessionTotal, 0);
    assert.equal(card.mealsTotal, 0);
  });

  it('formats menu lines as code plus plain name without emoji', () => {
    const card = buildWaiterTableCard(
      't1',
      '001',
      [
        {
          id: 'o1',
          restaurant_id: 'r1',
          table_id: 't1',
          display_name: '001',
          status: 'pending',
          items: [
            {
              id: 'd1',
              name: 'Água 500ml',
              name_pt: 'Água 500ml',
              qty: 1,
              price: 1.85,
              emoji: '💧',
              item_code: '001',
            },
          ],
          total_amount: 1.85,
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: '2026-01-01T00:00:00.000Z',
        },
      ],
      {},
      capabilitiesFromKeys([...ROLE_TEMPLATES.frontdesk]),
    );
    assert.equal(card.orderLines.length, 1);
    assert.equal(card.orderLines[0]?.itemCode, '001');
    assert.equal(card.orderLines[0]?.label, 'Água 500ml');
    assert.equal(card.orderLines[0]?.unitPrice, 1.85);
    assert.equal(card.orderLines[0]?.quantityLabel, '× 1');
  });

  it('formats buffet lines without emoji', () => {
    const card = buildWaiterTableCard('t1', '001', [
      {
        id: 'o1',
        restaurant_id: 'r1',
        table_id: 't1',
        display_name: '001',
        status: 'pending',
        items: [
          {
            id: 'buffet:1',
            kind: 'buffet_base',
            name: 'Buffet livre',
            name_pt: 'Buffet livre',
            qty: 1,
            price: 55.9,
            emoji: '🍽️',
            adult_count: 2,
            child_count: 1,
            buffet_id: 'b1',
          },
        ],
        total_amount: 55.9,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
    ], {}, capabilitiesFromKeys([...ROLE_TEMPLATES.frontdesk]));
    assert.equal(card.orderLines.length, 0);
    assert.equal(card.buffetOrderedTitle, 'Buffet livre · A2-C1');
    assert.equal(card.sessionTotal, 55.9);
    assert.equal(card.mealsTotal, 0);
  });

  it('splits mealsTotal from buffet head fee in sessionTotal', () => {
    const card = buildWaiterTableCard(
      't1',
      '001',
      [
        {
          id: 'o1',
          restaurant_id: 'r1',
          table_id: 't1',
          display_name: '001',
          status: 'pending',
          items: [
            {
              id: 'buffet:1',
              kind: 'buffet_base',
              name: 'Buffet livre',
              name_pt: 'Buffet livre',
              qty: 1,
              price: 295.35,
              emoji: '',
              adult_count: 10,
              child_count: 0,
              buffet_id: 'b1',
              adult_unit_price: 29.535,
              child_unit_price: 0,
              item_status: 'done',
            },
            {
              id: 'd1',
              name: 'Água',
              name_pt: 'Água',
              qty: 2,
              price: 150,
              emoji: '',
              item_status: 'pending',
            },
          ],
          total_amount: 595.35,
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: '2026-01-01T00:00:00.000Z',
        },
      ],
      {},
      capabilitiesFromKeys([...ROLE_TEMPLATES.frontdesk]),
    );
    assert.equal(card.sessionTotal, 595.35);
    assert.equal(card.mealsTotal, 300);
    assert.equal(card.buffetOrderedTitle, 'Buffet livre · A10');
    assert.equal(card.orderLines.find((l) => l.label.startsWith('Buffet')), undefined);
    const mealLine = card.orderLines.find((l) => l.label === 'Água');
    assert.equal(mealLine?.unitPrice, 150);
  });

  it('splits identical menu lines when notes differ; merges when note matches', () => {
    const card = buildWaiterTableCard(
      't1',
      '001',
      [
        {
          id: 'o1',
          restaurant_id: 'r1',
          table_id: 't1',
          display_name: '001',
          status: 'pending',
          items: [
            {
              id: 'd1',
              name: 'Água 500ml',
              name_pt: 'Água 500ml',
              qty: 1,
              price: 1.85,
              emoji: '💧',
              item_code: '001',
              note: 'cold',
            },
            {
              id: 'd1',
              name: 'Água 500ml',
              name_pt: 'Água 500ml',
              qty: 1,
              price: 1.85,
              emoji: '💧',
              item_code: '001',
              note: 'room',
            },
          ],
          total_amount: 3.7,
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: '2026-01-01T00:00:00.000Z',
        },
        {
          id: 'o2',
          restaurant_id: 'r1',
          table_id: 't1',
          display_name: '001',
          status: 'cooking',
          items: [
            {
              id: 'd1',
              name: 'Água 500ml',
              name_pt: 'Água 500ml',
              qty: 1,
              price: 1.85,
              emoji: '💧',
              item_code: '001',
              note: 'cold',
            },
          ],
          total_amount: 1.85,
          created_at: '2026-01-01T00:01:00.000Z',
          updated_at: '2026-01-01T00:01:00.000Z',
        },
      ],
      {},
      capabilitiesFromKeys([...ROLE_TEMPLATES.frontdesk]),
    );

    assert.equal(card.orderLines.length, 2);
    const cold = card.orderLines.find((l) => l.note === 'cold');
    const room = card.orderLines.find((l) => l.note === 'room');
    assert.equal(cold?.quantityLabel, '× 2');
    assert.equal(room?.quantityLabel, '× 1');
    assert.equal(cold?.canDecrement, true);
    assert.equal(card.orderedDishQty, 3);
  });

  it('keeps menu lines separate when unit price differs', () => {
    const card = buildWaiterTableCard('t1', '001', [
      {
        id: 'o1',
        restaurant_id: 'r1',
        table_id: 't1',
        display_name: '001',
        status: 'pending',
        items: [
          {
            id: 'd1',
            name: 'Água 500ml',
            name_pt: 'Água 500ml',
            qty: 1,
            price: 1.85,
            emoji: '💧',
            item_code: '001',
          },
          {
            id: 'd1',
            name: 'Água 500ml',
            name_pt: 'Água 500ml',
            qty: 1,
            price: 2.0,
            emoji: '💧',
            item_code: '001',
          },
        ],
        total_amount: 3.85,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
    ], {}, capabilitiesFromKeys([...ROLE_TEMPLATES.frontdesk]));

    assert.equal(card.orderLines.length, 2);
    assert.equal(card.orderLines[0]?.quantityLabel, '× 1');
    assert.equal(card.orderLines[1]?.quantityLabel, '× 1');
    const prices = card.orderLines.map((l) => l.unitPrice).sort((a, b) => (a ?? 0) - (b ?? 0));
    assert.deepEqual(prices, [1.85, 2.0]);
  });

  it('prefers a decrementable qty>1 row as the action target on a merged group', () => {
    const card = buildWaiterTableCard(
      't1',
      '001',
      [
        {
          id: 'o1',
          restaurant_id: 'r1',
          table_id: 't1',
          display_name: '001',
          status: 'pending',
          items: [
            {
              id: 'd1',
              name: 'Cola',
              name_pt: 'Cola',
              qty: 1,
              price: 2,
              emoji: '🥤',
              item_code: '010',
            },
          ],
          total_amount: 2,
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: '2026-01-01T00:00:00.000Z',
        },
        {
          id: 'o2',
          restaurant_id: 'r1',
          table_id: 't1',
          display_name: '001',
          status: 'pending',
          items: [
            {
              id: 'd1',
              name: 'Cola',
              name_pt: 'Cola',
              qty: 2,
              price: 2,
              emoji: '🥤',
              item_code: '010',
            },
          ],
          total_amount: 4,
          created_at: '2026-01-01T00:01:00.000Z',
          updated_at: '2026-01-01T00:01:00.000Z',
        },
      ],
      {},
      capabilitiesFromKeys([...ROLE_TEMPLATES.frontdesk]),
    );

    assert.equal(card.orderLines.length, 1);
    assert.equal(card.orderLines[0]?.quantityLabel, '× 3');
    assert.equal(card.orderLines[0]?.orderId, 'o2');
    assert.equal(card.orderLines[0]?.itemIdx, 0);
    assert.equal(card.orderLines[0]?.canDecrement, true);
  });

  it('shows statusLabel and canServe for kitchen-enabled stations when effectively ready', () => {
    const stationId = 'station-kitchen';
    const caps = capabilitiesFromKeys([...ROLE_TEMPLATES.waiter, 'orders.serve_to_table']);
    const card = buildWaiterTableCard(
      't1',
      '001',
      [
        {
          id: 'o1',
          restaurant_id: 'r1',
          table_id: 't1',
          display_name: '001',
          status: 'cooking',
          items: [
            {
              id: 'd1',
              name: 'Bife',
              name_pt: 'Bife',
              qty: 1,
              price: 10,
              emoji: '🥩',
              item_code: '010',
              item_status: 'cooking',
              started_at: '2020-01-01T00:00:00.000Z',
              print_station_ids: [stationId],
            },
          ],
          total_amount: 10,
          created_at: '2020-01-01T00:00:00.000Z',
          updated_at: '2020-01-01T00:00:00.000Z',
        },
      ],
      {},
      caps,
      {
        serveEnabled: true,
        readyAfterMinutes: 0,
        nowMs: Date.parse('2026-01-01T00:00:00.000Z'),
        lang: 'zh',
        kitchenEnabledStationIds: [stationId],
      },
    );
    assert.equal(card.orderLines[0]?.statusLabel, '已出餐');
    assert.equal(card.orderLines[0]?.canServe, true);
  });

  it('hides progress and serve for pending lines on non-kitchen stations', () => {
    const caps = capabilitiesFromKeys([...ROLE_TEMPLATES.waiter]);
    const card = buildWaiterTableCard(
      't1',
      '001',
      [
        {
          id: 'o1',
          restaurant_id: 'r1',
          table_id: 't1',
          display_name: '001',
          status: 'pending',
          items: [
            {
              id: 'd1',
              name: 'Cola',
              name_pt: 'Cola',
              qty: 1,
              price: 2,
              emoji: '🥤',
              item_code: '002',
              print_station_ids: ['station-bar'],
            },
          ],
          total_amount: 2,
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: '2026-01-01T00:00:00.000Z',
        },
      ],
      {},
      caps,
      {
        serveEnabled: true,
        readyAfterMinutes: 0,
        nowMs: Date.parse('2026-01-01T00:00:00.000Z'),
        lang: 'zh',
        kitchenEnabledStationIds: ['station-kitchen'],
      },
    );
    assert.equal(card.orderLines[0]?.statusLabel, null);
    assert.equal(card.orderLines[0]?.canServe, false);
  });

  it('orders charged lines by menu browse order and free lines after charged', () => {
    const card = buildWaiterTableCard(
      't1',
      '001',
      [
        {
          id: 'o2',
          restaurant_id: 'r1',
          table_id: 't1',
          display_name: '001',
          status: 'pending',
          items: [
            {
              id: 'd2',
              name: 'Cola',
              name_pt: 'Cola',
              qty: 3,
              price: 2,
              emoji: '🥤',
              item_code: '006',
              added_at: '2026-01-02T00:00:00.000Z',
            },
          ],
          total_amount: 6,
          created_at: '2026-01-02T00:00:00.000Z',
          updated_at: '2026-01-03T00:00:00.000Z',
        },
        {
          id: 'o1',
          restaurant_id: 'r1',
          table_id: 't1',
          display_name: '001',
          status: 'pending',
          items: [
            {
              id: 'd1',
              name: 'Tomato soup',
              name_pt: 'Tomato soup',
              qty: 5,
              price: 3,
              emoji: '🍅',
              item_code: '112',
              added_at: '2026-01-01T00:00:00.000Z',
            },
            {
              id: 'd-free',
              name: 'Free sushi',
              name_pt: 'Free sushi',
              qty: 2,
              price: 0,
              emoji: '🍣',
              item_code: '200',
              added_at: '2026-01-03T00:00:00.000Z',
            },
          ],
          total_amount: 15,
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: '2026-01-01T00:00:00.000Z',
        },
      ],
      {},
      capabilitiesFromKeys([...ROLE_TEMPLATES.frontdesk]),
      {
        menuBrowseRankByItemId: new Map([
          ['d-free', 0],
          ['d2', 1],
          ['d1', 2],
        ]),
      },
    );

    assert.equal(card.orderLines.length, 3);
    assert.equal(card.orderLines[0]?.itemCode, '006');
    assert.equal(card.orderLines[1]?.itemCode, '112');
    assert.equal(card.orderLines[2]?.itemCode, '200');
    assert.equal(card.orderLines[0]?.catalogKey, 'd2::2\u001f');
    assert.equal(card.orderLines[1]?.catalogKey, 'd1::3\u001f');
    assert.equal(card.orderLines[2]?.catalogKey, 'd-free::0\u001f');
  });
});
