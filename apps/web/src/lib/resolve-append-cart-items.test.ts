import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { APPEND_CART_MAX_LINES, APPEND_CART_NOTE_MAX_LEN } from '@/types';
import {
  generateAppendBatchId,
  parseAppendCartRawItems,
  resolveAppendCartItems,
} from './resolve-append-cart-items';

const RESTAURANT_ID = '11111111-1111-4111-8111-111111111111';

const CAT_RE = 'bc6b075f-dd1f-4246-9bdf-314475f86024';

function uuidAt(n: number): string {
  const hex = n.toString(16).padStart(12, '0');
  return `00000000-0000-4000-8000-${hex}`;
}

function mockAdminForAppend(
  menuRows: Array<Record<string, unknown>>,
  categoryRows: Array<Record<string, unknown>> = [
    { id: CAT_RE, parent_id: null, item_code: 'RE' },
  ],
  slotRows: Array<Record<string, unknown>> = [],
  buffetPriceRows: Array<Record<string, unknown>> = [],
): SupabaseClient {
  return {
    from(table: string) {
      if (table === 'menu_item_buffet_prices') {
        const filters: Record<string, unknown> = {};
        const chain = {
          select: () => chain,
          eq: (col: string, val: unknown) => {
            filters[col] = val;
            return chain;
          },
          in: async (_col: string, ids: string[]) => ({
            data: buffetPriceRows.filter(
              (row) => ids.includes(String(row.menu_item_id)) && row.buffet_id === filters.buffet_id,
            ),
            error: null,
          }),
        };
        return chain;
      }
      if (table === 'buffet_time_slots') {
        const chain = {
          select: () => chain,
          eq: () => chain,
          order: async () => ({ data: slotRows, error: null }),
        };
        return chain;
      }
      if (table === 'restaurants') {
        const chain = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: async () => ({
            data: { timezone: 'Europe/Lisbon', buffet_friday_weekend_from: null },
            error: null,
          }),
        };
        return chain;
      }
      if (table === 'buffet_calendar_overrides') {
        const chain = {
          select: () => chain,
          eq: async () => ({ data: [], error: null }),
        };
        return chain;
      }
      if (table === 'menu_items') {
        const chain = {
          select: () => chain,
          eq: () => chain,
          in: async (_col: string, ids: string[]) => ({
            data: menuRows.filter((row) => ids.includes(String(row.id))),
            error: null,
          }),
        };
        return chain;
      }
      if (table === 'menu_categories') {
        const chain = {
          select: () => chain,
          eq: () => chain,
          in: async (_col: string, ids: string[]) => ({
            data: categoryRows.filter((row) => ids.includes(String(row.id))),
            error: null,
          }),
        };
        return chain;
      }
      throw new Error(`unexpected table: ${table}`);
    },
  } as unknown as SupabaseClient;
}

const MENU_A = 'e098534a-71c5-46f2-b6e4-5fc466519288';
const MENU_B = 'a1b2c3d4-e5f6-4789-a012-3456789abcde';
/** Tuesday 14:50 Lisbon. */
const OPENED_AT_LUNCH = '2026-10-20T13:50:00.000Z';
const SLOT_ROWS = [
  { id: 'slot-lunch', name: '午市', start_time: '12:00:00', end_time: '15:00:00', weekdays: [0, 1, 2, 3, 4, 5, 6], sort_order: 0 },
  { id: 'slot-dinner', name: '夜市', start_time: '19:00:00', end_time: '23:00:00', weekdays: [0, 1, 2, 3, 4, 5, 6], sort_order: 1 },
];

describe('parseAppendCartRawItems', () => {
  it('accepts menu_item_id rows', () => {
    const r = parseAppendCartRawItems([{ menu_item_id: MENU_A, qty: 2, note: '少辣' }]);
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.deepEqual(r.lines, [{ menuItemId: MENU_A, qty: 2, note: '少辣' }]);
  });

  it('rejects legacy id field', () => {
    assert.equal(parseAppendCartRawItems([{ id: MENU_A, qty: 1 }]).ok, false);
  });

  it('rejects forbidden client fields', () => {
    assert.equal(
      parseAppendCartRawItems([{ menu_item_id: MENU_A, qty: 1, price: 0 }]).ok,
      false,
    );
    assert.equal(
      parseAppendCartRawItems([{ menu_item_id: MENU_A, qty: 1, name_pt: 'x' }]).ok,
      false,
    );
  });

  it('sums qty only when menu_item_id and note match', () => {
    const r = parseAppendCartRawItems([
      { menu_item_id: MENU_A, qty: 1, note: 'a' },
      { menu_item_id: MENU_A, qty: 2, note: 'a' },
    ]);
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.deepEqual(r.lines, [{ menuItemId: MENU_A, qty: 3, note: 'a' }]);
  });

  it('keeps the same item as two lines when notes differ', () => {
    const r = parseAppendCartRawItems([
      { menu_item_id: MENU_A, qty: 1, note: 'a' },
      { menu_item_id: MENU_A, qty: 2, note: 'b' },
    ]);
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.deepEqual(r.lines, [
      { menuItemId: MENU_A, qty: 1, note: 'a' },
      { menuItemId: MENU_A, qty: 2, note: 'b' },
    ]);
  });

  it('clamps note to APPEND_CART_NOTE_MAX_LEN', () => {
    const long = 'x'.repeat(APPEND_CART_NOTE_MAX_LEN + 40);
    const r = parseAppendCartRawItems([{ menu_item_id: MENU_A, qty: 1, note: long }]);
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.equal(r.lines[0].note.length, APPEND_CART_NOTE_MAX_LEN);
  });

  it('rejects empty array and buffet rows', () => {
    assert.equal(parseAppendCartRawItems([]).ok, false);
    assert.equal(
      parseAppendCartRawItems([{ menu_item_id: `buffet:${MENU_A}`, qty: 1 }]).ok,
      false,
    );
    assert.equal(
      parseAppendCartRawItems([{ menu_item_id: MENU_A, qty: 1, kind: 'buffet_base' }]).ok,
      false,
    );
  });

  it('allows full-menu sized carts up to APPEND_CART_MAX_LINES', () => {
    const lines = Array.from({ length: APPEND_CART_MAX_LINES }, (_, i) => ({
      menu_item_id: uuidAt(i + 1),
      qty: 1,
    }));
    assert.equal(parseAppendCartRawItems(lines).ok, true);
    assert.equal(
      parseAppendCartRawItems([...lines, { menu_item_id: uuidAt(APPEND_CART_MAX_LINES + 1), qty: 1 }])
        .ok,
      false,
    );
  });

  it('rejects invalid qty and merged qty over max', () => {
    assert.equal(parseAppendCartRawItems([{ menu_item_id: MENU_A, qty: 0 }]).ok, false);
    assert.equal(parseAppendCartRawItems([{ menu_item_id: MENU_A, qty: 999 }]).ok, true);
    assert.equal(parseAppendCartRawItems([{ menu_item_id: MENU_A, qty: 1000 }]).ok, false);
    assert.equal(
      parseAppendCartRawItems([
        { menu_item_id: MENU_A, qty: 500 },
        { menu_item_id: MENU_A, qty: 500 },
      ]).ok,
      false,
    );
  });

  it('preserves first-seen order when merging', () => {
    const r = parseAppendCartRawItems([
      { menu_item_id: MENU_A, qty: 1 },
      { menu_item_id: MENU_B, qty: 1 },
      { menu_item_id: MENU_A, qty: 1 },
    ]);
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.deepEqual(
      r.lines.map((l) => l.menuItemId),
      [MENU_A, MENU_B],
    );
    assert.equal(r.lines[0].qty, 2);
  });
});

describe('generateAppendBatchId', () => {
  it('uses timestamp prefix', () => {
    const id = generateAppendBatchId(1700000000000);
    assert.match(id, /^1700000000000-[a-z0-9]+$/);
  });
});

describe('resolveAppendCartItems', () => {
  it('maps menu_items price and print snapshots from DB', async () => {
    const r = await resolveAppendCartItems({
      admin: mockAdminForAppend([
        {
          id: MENU_A,
          category_id: CAT_RE,
          name_pt: 'Peixe',
          name_en: null,
          name_zh: null,
          price: '12.5',
          emoji: '🐟',
          available: true,
          item_code: '001',
        },
      ]),
      restaurantId: RESTAURANT_ID,
      rawItems: [{ menu_item_id: MENU_A, qty: 2 }],
      sessionOpenedAt: OPENED_AT_LUNCH,
      sessionOrders: [],
      batchId: 'batch-test',
      addedAt: '2026-05-29T12:00:00.000Z',
    });
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.equal(r.batchId, 'batch-test');
    assert.equal(r.items[0].price, 12.5);
    assert.equal(r.items[0].qty, 2);
    assert.equal(r.items[0].name_pt, 'Peixe');
    assert.equal(r.items[0].item_code, '001');
    assert.deepEqual(r.items[0].category_code_path, ['RE']);
  });

  it('prices by the table current buffet (config, else original); voided buffet line ignored', async () => {
    const BUFFET_LUNCH = 'b0000001-0000-4000-8000-000000000001';
    const BUFFET_OLD = 'b0000002-0000-4000-8000-000000000002';
    const MENU_B = 'a0000002-0000-4000-8000-0000000000b2';
    const menuRow = (id: string, price: string) => ({
      id,
      category_id: CAT_RE,
      name_pt: id === MENU_A ? 'Peixe' : 'Sopa',
      name_en: null,
      name_zh: null,
      price,
      emoji: '🐟',
      available: true,
      item_code: id === MENU_A ? '001' : '002',
    });
    const buffetLine = (buffetId: string, item_status: 'done' | 'voided', added_at: string) => ({
      id: `buffet:${buffetId}`,
      kind: 'buffet_base' as const,
      name: 'Buffet',
      name_pt: 'Buffet',
      qty: 1,
      price: 20,
      emoji: '🍽️',
      item_status,
      buffet_id: buffetId,
      adult_count: 1,
      child_count: 0,
      added_at,
    });
    const r = await resolveAppendCartItems({
      admin: mockAdminForAppend(
        [menuRow(MENU_A, '12.5'), menuRow(MENU_B, '4')],
        undefined,
        [],
        [
          { menu_item_id: MENU_A, buffet_id: BUFFET_LUNCH, price: '0.00' },
          { menu_item_id: MENU_B, buffet_id: BUFFET_OLD, price: '1.00' },
        ],
      ),
      restaurantId: RESTAURANT_ID,
      rawItems: [
        { menu_item_id: MENU_A, qty: 1 },
        { menu_item_id: MENU_B, qty: 1 },
      ],
      sessionOpenedAt: OPENED_AT_LUNCH,
      sessionOrders: [
        {
          status: 'done',
          items: [
            buffetLine(BUFFET_OLD, 'voided', '2026-05-29T11:00:00.000Z'),
            buffetLine(BUFFET_LUNCH, 'done', '2026-05-29T11:30:00.000Z'),
          ],
        },
      ],
    });
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.equal(r.pricedBuffetId, BUFFET_LUNCH);
    assert.equal(r.items.find((i) => i.id === MENU_A)?.price, 0);
    assert.equal(r.items.find((i) => i.id === MENU_B)?.price, 4);
  });

  it('returns menu_item_not_found when id missing from query', async () => {
    const r = await resolveAppendCartItems({
      admin: mockAdminForAppend([]),
      restaurantId: RESTAURANT_ID,
      rawItems: [{ menu_item_id: MENU_A, qty: 1 }],
      sessionOpenedAt: OPENED_AT_LUNCH,
      sessionOrders: [],
    });
    assert.equal(r.ok, false);
    if (r.ok) return;
    assert.equal(r.error, 'menu_item_not_found');
  });

  it('returns menu_item_unavailable when available is false', async () => {
    const r = await resolveAppendCartItems({
      admin: mockAdminForAppend([
        {
          id: MENU_A,
          name_pt: 'Off',
          name_en: null,
          name_zh: null,
          price: 5,
          emoji: null,
          available: false,
        },
      ]),
      restaurantId: RESTAURANT_ID,
      rawItems: [{ menu_item_id: MENU_A, qty: 1 }],
      sessionOpenedAt: OPENED_AT_LUNCH,
      sessionOrders: [],
    });
    assert.equal(r.ok, false);
    if (r.ok) return;
    assert.equal(r.error, 'menu_item_unavailable');
  });

  it('availability schedule: session opened at weekday lunch accepts served dishes, rejects blocked dishes', async () => {
    const rows = [
      {
        id: MENU_A,
        category_id: CAT_RE,
        name_pt: 'Lunch set',
        price: 9,
        emoji: null,
        available: true,
        blocked_availability: [{ calendar_kind: 'weekday', time_slot_id: 'slot-dinner' }],
      },
      {
        id: MENU_B,
        category_id: CAT_RE,
        name_pt: 'Wagyu',
        price: 19,
        emoji: null,
        available: true,
        blocked_availability: [{ calendar_kind: 'weekday', time_slot_id: 'slot-lunch' }],
      },
    ];
    const ok = await resolveAppendCartItems({
      admin: mockAdminForAppend(rows, undefined, SLOT_ROWS),
      restaurantId: RESTAURANT_ID,
      rawItems: [{ menu_item_id: MENU_A, qty: 1 }],
      sessionOpenedAt: OPENED_AT_LUNCH,
      sessionOrders: [],
    });
    assert.equal(ok.ok, true);

    const rejected = await resolveAppendCartItems({
      admin: mockAdminForAppend(rows, undefined, SLOT_ROWS),
      restaurantId: RESTAURANT_ID,
      rawItems: [
        { menu_item_id: MENU_A, qty: 1 },
        { menu_item_id: MENU_B, qty: 1 },
      ],
      sessionOpenedAt: OPENED_AT_LUNCH,
      sessionOrders: [],
    });
    assert.equal(rejected.ok, false);
    if (rejected.ok) return;
    assert.equal(rejected.error, 'menu_item_off_time_slot');

    // Same Wagyu into a session opened at 18:30 (early dinner) → accepted.
    const early = await resolveAppendCartItems({
      admin: mockAdminForAppend(rows, undefined, SLOT_ROWS),
      restaurantId: RESTAURANT_ID,
      rawItems: [{ menu_item_id: MENU_B, qty: 1 }],
      sessionOpenedAt: '2026-10-20T17:30:00.000Z',
      sessionOrders: [],
    });
    assert.equal(early.ok, true);
  });

  it('resolves carts larger than one menu_items .in chunk', async () => {
    const count = 120;
    const menuRows = Array.from({ length: count }, (_, i) => ({
      id: uuidAt(i + 1),
      category_id: CAT_RE,
      name_pt: `Item ${i + 1}`,
      name_en: null,
      name_zh: null,
      price: 1,
      emoji: '🍽️',
      available: true,
      item_code: null,
    }));
    const rawItems = menuRows.map((row) => ({ menu_item_id: String(row.id), qty: 1 }));
    const r = await resolveAppendCartItems({
      admin: mockAdminForAppend(menuRows),
      restaurantId: RESTAURANT_ID,
      rawItems,
      sessionOpenedAt: OPENED_AT_LUNCH,
      sessionOrders: [],
      batchId: 'batch-chunk',
      addedAt: '2026-10-02T12:00:00.000Z',
    });
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.equal(r.items.length, count);
    assert.equal(r.items[0].id, uuidAt(1));
    assert.equal(r.items[count - 1].id, uuidAt(count));
  });
});
