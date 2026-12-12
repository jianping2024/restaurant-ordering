import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  loadMenuItemBuffetConfigMaps,
  parseMenuItemBuffetPricesBody,
} from '@/lib/menu-item-buffet-prices';

function mockAdmin(rows: Array<Record<string, unknown>>): SupabaseClient {
  const chain = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    then: (resolve: (value: { data: unknown; error: null }) => unknown) =>
      Promise.resolve({ data: rows, error: null }).then(resolve),
  };
  return { from: () => chain } as unknown as SupabaseClient;
}

const B1 = 'a0000001-0000-4000-8000-000000000001';
const B2 = 'a0000002-0000-4000-8000-000000000002';
const S1 = 'b0000001-0000-4000-8000-000000000001';

describe('loadMenuItemBuffetConfigMaps', () => {
  it('maps dish → buffet → numeric price + availability override', async () => {
    assert.deepEqual(
      await loadMenuItemBuffetConfigMaps(
        mockAdmin([
          { menu_item_id: 'd1', buffet_id: B1, price: '0.00', blocked_availability: null },
          {
            menu_item_id: 'd1',
            buffet_id: B2,
            price: 2.5,
            blocked_availability: [{ calendar_kind: 'weekday', time_slot_id: S1 }],
          },
          { menu_item_id: 'd2', buffet_id: B1, price: '1.50', blocked_availability: [] },
        ]),
        'r1',
      ),
      {
        prices: { d1: { [B1]: 0, [B2]: 2.5 }, d2: { [B1]: 1.5 } },
        availability: {
          d1: {
            [B1]: null,
            [B2]: [{ calendar_kind: 'weekday', time_slot_id: S1 }],
          },
          d2: { [B1]: [] },
        },
      },
    );
  });

  it('skips the query when a scoped read has no dishes', async () => {
    assert.deepEqual(
      await loadMenuItemBuffetConfigMaps(mockAdmin([]), 'r1', { buffetId: B1, menuItemIds: [] }),
      { prices: {}, availability: {} },
    );
  });
});

describe('parseMenuItemBuffetPricesBody', () => {
  it('accepts ≥ 0 prices (0 included), rounds to cents, and parses blocked_availability', () => {
    assert.deepEqual(
      parseMenuItemBuffetPricesBody([
        { buffet_id: B1, price: 0 },
        {
          buffet_id: B2,
          price: 2.005,
          blocked_availability: [{ calendar_kind: 'weekday', time_slot_id: S1 }],
        },
      ]),
      [
        { buffet_id: B1, price: 0, blocked_availability: null },
        {
          buffet_id: B2,
          price: 2.01,
          blocked_availability: [{ calendar_kind: 'weekday', time_slot_id: S1 }],
        },
      ],
    );
    assert.deepEqual(parseMenuItemBuffetPricesBody([]), []);
  });

  it('rejects missing body, negative / non-number price, bad id, bad blocked_availability, duplicates', () => {
    assert.equal(parseMenuItemBuffetPricesBody(undefined), null);
    assert.equal(parseMenuItemBuffetPricesBody([{ buffet_id: B1, price: -0.01 }]), null);
    assert.equal(parseMenuItemBuffetPricesBody([{ buffet_id: B1, price: '1' }]), null);
    assert.equal(parseMenuItemBuffetPricesBody([{ buffet_id: B1, price: Number.NaN }]), null);
    assert.equal(parseMenuItemBuffetPricesBody([{ buffet_id: 'x', price: 1 }]), null);
    assert.equal(
      parseMenuItemBuffetPricesBody([
        { buffet_id: B1, price: 0, blocked_availability: [{ calendar_kind: 'special', time_slot_id: S1 }] },
      ]),
      null,
    );
    assert.equal(
      parseMenuItemBuffetPricesBody([
        { buffet_id: B1, price: 1 },
        { buffet_id: B1, price: 2 },
      ]),
      null,
    );
  });
});
