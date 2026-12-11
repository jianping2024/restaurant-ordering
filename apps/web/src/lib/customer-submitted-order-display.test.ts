import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildCustomerSubmittedDisplayOrders } from '@/lib/customer-submitted-order-display';
import { formatCustomerOrderSubmittedTime } from '@/lib/format-dashboard-date';
import type { Order } from '@/types';

const orderWithItems = (
  items: Order['items'],
  id = 'o1',
  createdAt = '2026-07-15T12:30:00.000Z',
): Order => ({
  id,
  restaurant_id: 'r1',
  table_id: 't1',
  session_id: 's1',
  status: 'pending',
  items,
  total_amount: 10,
  created_at: createdAt,
});

describe('formatCustomerOrderSubmittedTime', () => {
  it('uses Europe/Lisbon so server and client match', () => {
    const label = formatCustomerOrderSubmittedTime('en', '2026-07-15T12:30:00.000Z', 'Europe/Lisbon');
    assert.match(label, /13:30|1:30 PM/i);
  });
});

describe('buildCustomerSubmittedDisplayOrders', () => {
  it('groups visible lines and skips voided items', () => {
    const groups = buildCustomerSubmittedDisplayOrders([
      orderWithItems([
        {
          id: 'i1',
          name: 'Soup',
          name_pt: 'Soup',
          qty: 1,
          price: 3,
          emoji: '🥣',
          batch_id: 'batch-a',
          added_at: '2026-07-15T12:30:00.000Z',
        },
        {
          id: 'i2',
          name: 'Void',
          name_pt: 'Void',
          qty: 1,
          price: 1,
          emoji: '🍽',
          item_status: 'voided',
          batch_id: 'batch-a',
          added_at: '2026-07-15T12:30:00.000Z',
        },
      ]),
    ], 'en', 'Europe/Lisbon');

    assert.equal(groups.length, 1);
    assert.equal(groups[0]?.groupKey, 'batch-a');
    assert.equal(groups[0]?.lines.length, 1);
    assert.match(groups[0]?.lines[0]?.label ?? '', /Soup/);
  });

  it('splits append batches and sorts by submitted time', () => {
    const groups = buildCustomerSubmittedDisplayOrders([
      orderWithItems([
        {
          id: 'i1',
          name: 'Later',
          name_pt: 'Later',
          qty: 1,
          price: 3,
          emoji: '🥤',
          batch_id: 'batch-b',
          added_at: '2026-07-15T13:00:00.000Z',
        },
        {
          id: 'i2',
          name: 'Earlier',
          name_pt: 'Earlier',
          qty: 1,
          price: 3,
          emoji: '🍊',
          batch_id: 'batch-a',
          added_at: '2026-07-15T12:30:00.000Z',
        },
      ]),
    ], 'en', 'Europe/Lisbon');

    assert.equal(groups.length, 2);
    assert.equal(groups[0]?.groupKey, 'batch-a');
    assert.match(groups[0]?.lines[0]?.label ?? '', /Earlier/);
    assert.equal(groups[1]?.groupKey, 'batch-b');
    assert.match(groups[1]?.lines[0]?.label ?? '', /Later/);
    assert.notEqual(groups[0]?.submittedTimeLabel, groups[1]?.submittedTimeLabel);
  });

  it('drops orders whose lines are all voided', () => {
    const groups = buildCustomerSubmittedDisplayOrders([
      orderWithItems([
        { id: 'i1', name: 'Void', name_pt: 'Void', qty: 1, price: 1, emoji: '🍽', item_status: 'voided' },
      ]),
    ], 'en', 'Europe/Lisbon');
    assert.equal(groups.length, 0);
  });

  it('hides kitchen_remake lines from guest submitted list', () => {
    const groups = buildCustomerSubmittedDisplayOrders([
      orderWithItems([
        {
          id: 'i1',
          name: 'Guest',
          name_pt: 'Guest',
          qty: 1,
          price: 3,
          emoji: '🥣',
          batch_id: 'batch-a',
          added_at: '2026-07-15T12:30:00.000Z',
        },
        {
          id: 'i1',
          name: 'Remake',
          name_pt: 'Remake',
          qty: 1,
          price: 0,
          emoji: '🥣',
          kitchen_remake: true,
          batch_id: 'batch-b',
          added_at: '2026-07-15T12:35:00.000Z',
        },
      ]),
    ], 'en', 'Europe/Lisbon');

    assert.equal(groups.length, 1);
    assert.equal(groups[0]?.lines.length, 1);
    assert.match(groups[0]?.lines[0]?.label ?? '', /Guest/);
  });

  it('picks dish names from the UI language snapshot fields', () => {
    const groups = buildCustomerSubmittedDisplayOrders([
      orderWithItems([
        {
          id: 'i1',
          name: 'Água 500ml',
          name_pt: 'Água 500ml',
          name_en: 'Water 500ml',
          name_zh: '矿泉水',
          qty: 1,
          price: 1.5,
          emoji: '💧',
          batch_id: 'batch-a',
          added_at: '2026-07-15T12:30:00.000Z',
        },
      ]),
    ], 'zh', 'Europe/Lisbon');
    assert.match(groups[0]?.lines[0]?.label ?? '', /矿泉水/);
    assert.doesNotMatch(groups[0]?.lines[0]?.label ?? '', /Água/);
    assert.equal(groups[0]?.lines[0]?.label.includes('💧'), false);
  });

  it('uses the live menu photo and does not put emoji in the label', () => {
    const groups = buildCustomerSubmittedDisplayOrders(
      [
        orderWithItems([
          {
            id: 'cola',
            name: 'Cola',
            name_pt: 'Cola',
            name_zh: '可乐',
            qty: 1,
            price: 2,
            emoji: '🍺',
            batch_id: 'batch-a',
            added_at: '2026-07-15T12:30:00.000Z',
          },
        ]),
      ],
      'zh',
      'Europe/Lisbon',
      {
        menuItems: [
          {
            id: 'cola',
            emoji: '🥤',
            image_url: 'https://example.com/cola.jpg',
          },
        ],
      },
    );
    const line = groups[0]?.lines[0];
    assert.equal(line?.label, '可乐');
    assert.equal(line?.quantityLabel, '× 1');
    assert.equal(line?.unitPrice, 2);
    assert.equal(line?.thumb.imageUrl, 'https://example.com/cola.jpg');
    assert.equal(line?.thumb.emoji, '🥤');
  });

  it('falls back to the order emoji when the dish is gone from the menu', () => {
    const groups = buildCustomerSubmittedDisplayOrders(
      [
        orderWithItems([
          {
            id: 'buffet:1',
            name: 'Buffet livre',
            name_pt: 'Buffet livre',
            kind: 'buffet_base',
            qty: 1,
            price: 20,
            emoji: '🍽️',
            adult_count: 2,
            child_count: 2,
            batch_id: 'batch-a',
            added_at: '2026-07-15T12:30:00.000Z',
          },
        ]),
      ],
      'zh', 'Europe/Lisbon',);
    const line = groups[0]?.lines[0];
    assert.equal(line?.label, 'Buffet livre');
    assert.equal(line?.quantityLabel, '· A2-C2');
    assert.equal(line?.unitPrice, null);
    assert.equal(line?.thumb.imageUrl, undefined);
    assert.equal(line?.thumb.emoji, '🍽️');
  });

  it('keeps qty and unit price off the dish name for menu lines', () => {
    const groups = buildCustomerSubmittedDisplayOrders(
      [
        orderWithItems([
          {
            id: 'i1',
            name: 'Cola',
            name_pt: 'Cola',
            qty: 3,
            price: 2.5,
            emoji: '🥤',
            batch_id: 'batch-a',
            added_at: '2026-07-15T12:30:00.000Z',
          },
        ]),
      ],
      'en', 'Europe/Lisbon',);
    const line = groups[0]?.lines[0];
    assert.equal(line?.label, 'Cola');
    assert.equal(line?.quantityLabel, '× 3');
    assert.equal(line?.unitPrice, 2.5);
    assert.doesNotMatch(line?.label ?? '', /×/);
  });

  it('handles missing items array', () => {
    const groups = buildCustomerSubmittedDisplayOrders([
      { ...orderWithItems([]), items: undefined as unknown as Order['items'] },
    ], 'en', 'Europe/Lisbon');
    assert.equal(groups.length, 0);
  });

  it('isolates legacy batches per order', () => {
    const groups = buildCustomerSubmittedDisplayOrders([
      orderWithItems([
        { id: 'i1', name: 'A', name_pt: 'A', qty: 1, price: 1, emoji: '🍽' },
      ], 'o1', '2026-07-15T12:00:00.000Z'),
      orderWithItems([
        { id: 'i2', name: 'B', name_pt: 'B', qty: 1, price: 1, emoji: '🍽' },
      ], 'o2', '2026-07-15T12:10:00.000Z'),
    ], 'en', 'Europe/Lisbon');

    assert.equal(groups.length, 2);
    assert.equal(groups[0]?.groupKey, 'o1:legacy');
    assert.equal(groups[1]?.groupKey, 'o2:legacy');
  });
});
