import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  aggregateLinesByDish,
  buildPrepTrayCards,
  collectStationPrepBatches,
  formatKitchenPrepTime,
  groupLineKeysByStation,
  removeTrayKeys,
  setTrayKeysSelected,
  summarizePrepTray,
  toggleTrayChip,
  collectStationBoardLines,
  collectScreenPendingLineKeys,
  groupLinesByTable,
  groupSelectionFrac,
  isKitchenWaitHot,
  lineWaitMinutes,
  summarizeKitchenGroup,
  partitionStationLines,
  toggleGroupSelection,
  type KitchenBoardLine,
} from '@/components/kitchen/kitchen-board-lines';
import type { Order, OrderItem } from '@/types';

function stubLine(partial: {
  key: string;
  tableId: string;
  tableDisplay: string;
  menuItemId: string;
  qty: number;
  name?: string;
  note?: string;
}): KitchenBoardLine {
  const item = {
    id: partial.menuItemId,
    name: partial.name || 'Dish',
    qty: partial.qty,
    ...(partial.note !== undefined ? { note: partial.note } : {}),
  } as OrderItem;
  const order = {
    id: `o-${partial.key}`,
    table_id: partial.tableId,
    display_name: partial.tableDisplay,
    created_at: '2026-08-10T12:00:00.000Z',
    items: [item],
  } as Order;
  return {
    key: partial.key,
    orderId: order.id,
    itemIndex: 0,
    order,
    item,
    tableId: partial.tableId,
    tableDisplay: partial.tableDisplay,
    menuItemId: partial.menuItemId,
    itemCode: null,
    displayName: partial.name || 'Dish',
    effectiveStatus: 'pending',
    prepEligible: true,
    printEligible: false,
    orderedAtMs: Date.parse('2026-08-10T12:00:00.000Z'),
    preppedAtMs: null,
  };
}

describe('groupSelectionFrac', () => {
  it('counts prepEligible order lines only (not qty)', () => {
    const a = stubLine({
      key: 'a',
      tableId: 't1',
      tableDisplay: '90',
      menuItemId: 'm1',
      qty: 9,
    });
    const b = stubLine({
      key: 'b',
      tableId: 't1',
      tableDisplay: '90',
      menuItemId: 'm1',
      qty: 1,
    });
    const c = stubLine({
      key: 'c',
      tableId: 't2',
      tableDisplay: '91',
      menuItemId: 'm1',
      qty: 2,
    });
    const cooking: KitchenBoardLine = {
      ...c,
      key: 'cook',
      prepEligible: false,
      printEligible: true,
      effectiveStatus: 'cooking',
    };
    assert.deepEqual(groupSelectionFrac([a, b, c, cooking], new Set(['a'])), {
      selected: 1,
      total: 3,
      state: 'partial',
    });
    assert.deepEqual(groupSelectionFrac([a, b, c], new Set()), {
      selected: 0,
      total: 3,
      state: 'none',
    });
    assert.deepEqual(groupSelectionFrac([a, b, c], new Set(['a', 'b', 'c'])), {
      selected: 3,
      total: 3,
      state: 'all',
    });
  });

  it('toggleGroupSelection selects then clears prep lines only', () => {
    const a = stubLine({
      key: 'a',
      tableId: 't1',
      tableDisplay: '90',
      menuItemId: 'm1',
      qty: 1,
    });
    const b = stubLine({
      key: 'b',
      tableId: 't1',
      tableDisplay: '90',
      menuItemId: 'm2',
      qty: 1,
    });
    const on = toggleGroupSelection([a, b], new Set(), 'prep');
    assert.deepEqual([...on].sort(), ['a', 'b']);
    const off = toggleGroupSelection([a, b], on, 'prep');
    assert.equal(off.size, 0);
  });

  it('print mode tallies printEligible lines (ready-rail table headers)', () => {
    const prep = stubLine({
      key: 'prep',
      tableId: 't1',
      tableDisplay: '05',
      menuItemId: 'm1',
      qty: 1,
    });
    const printA: KitchenBoardLine = {
      ...prep,
      key: 'p1',
      prepEligible: false,
      printEligible: true,
      effectiveStatus: 'cooking',
    };
    const printB: KitchenBoardLine = {
      ...prep,
      key: 'p2',
      prepEligible: false,
      printEligible: true,
      effectiveStatus: 'ready',
    };
    assert.deepEqual(groupSelectionFrac([prep, printA, printB], new Set(['p1']), 'print'), {
      selected: 1,
      total: 2,
      state: 'partial',
    });
    const on = toggleGroupSelection([prep, printA, printB], new Set(), 'print');
    assert.deepEqual([...on].sort(), ['p1', 'p2']);
  });
});

describe('aggregateLinesByDish', () => {
  it('sums portion qty across order lines for the same dish', () => {
    const lines = [
      stubLine({
        key: 'a',
        tableId: 't1',
        tableDisplay: 'A-01',
        menuItemId: 'm1',
        qty: 1,
        name: 'Chá',
      }),
      stubLine({
        key: 'b',
        tableId: 't1',
        tableDisplay: 'A-01',
        menuItemId: 'm1',
        qty: 1,
        name: 'Chá',
      }),
      stubLine({
        key: 'c',
        tableId: 't2',
        tableDisplay: 'A-02',
        menuItemId: 'm1',
        qty: 3,
        name: 'Chá',
      }),
    ];
    const [agg] = aggregateLinesByDish(lines);
    assert.equal(summarizeKitchenGroup(agg.lines, 0).qty, 5);
    assert.equal(agg.lines.length, 3);
    assert.equal(agg.name, 'Chá');
  });
});

describe('lineWaitMinutes', () => {
  it('floors whole minutes since ordered-at', () => {
    const ordered = Date.parse('2026-08-10T12:00:00.000Z');
    assert.equal(lineWaitMinutes(ordered, ordered + 90_000), 1);
    assert.equal(lineWaitMinutes(ordered, ordered + 59_000), 0);
  });
});

describe('summarizeKitchenGroup', () => {
  it('counts distinct dishes/tables, sums portions, takes the longest wait and latest preppedAtMs', () => {
    const now = Date.parse('2026-08-10T13:00:00.000Z');
    const old = Date.parse('2026-08-10T12:00:00.000Z');
    const fresh = Date.parse('2026-08-10T12:50:00.000Z');
    const preppedEarly = Date.parse('2026-08-10T12:15:00.000Z');
    const preppedLatest = Date.parse('2026-08-10T12:55:00.000Z');
    const lines = [
      { ...stubLine({ key: 'a', tableId: 't1', tableDisplay: '90', menuItemId: 'm1', qty: 4, name: 'X' }), orderedAtMs: old, preppedAtMs: preppedEarly },
      { ...stubLine({ key: 'b', tableId: 't1', tableDisplay: '90', menuItemId: 'm2', qty: 3, name: 'Y' }), orderedAtMs: fresh, preppedAtMs: preppedLatest },
      { ...stubLine({ key: 'c', tableId: 't2', tableDisplay: '91', menuItemId: 'm1', qty: 1, name: 'X' }), orderedAtMs: fresh, preppedAtMs: null },
    ];
    assert.deepEqual(summarizeKitchenGroup(lines, now), {
      dishCount: 2,
      tableCount: 2,
      qty: 8,
      longestWaitMin: 60,
      latestPreppedAtMs: preppedLatest,
    });
  });
  it('returns latestPreppedAtMs null when no line has a recorded prep timestamp', () => {
    const now = Date.parse('2026-08-10T13:00:00.000Z');
    const lines = [stubLine({ key: 'a', tableId: 't1', tableDisplay: '90', menuItemId: 'm1', qty: 2 })];
    assert.equal(summarizeKitchenGroup(lines, now).latestPreppedAtMs, null);
  });
  it('flags waits at or above the hot threshold', () => {
    assert.equal(isKitchenWaitHot(14), false);
    assert.equal(isKitchenWaitHot(15), true);
  });
});

describe('formatKitchenPrepTime', () => {
  it('formats same-day Europe/Lisbon 24h HH:mm (DST UTC+1 in summer)', () => {
    const now = Date.parse('2026-08-10T13:00:00.000Z');
    const prepped = Date.parse('2026-08-10T12:42:00.000Z');
    assert.equal(formatKitchenPrepTime(prepped, now, 'Europe/Lisbon'), '13:42');
  });

  it('prepends MM/DD when prepped on an earlier Lisbon calendar day', () => {
    const now = Date.parse('2026-08-11T01:10:00.000Z');
    const prepped = Date.parse('2026-08-10T22:45:00.000Z');
    assert.equal(formatKitchenPrepTime(prepped, now, 'Europe/Lisbon'), '08/10 23:45');
  });

  it('returns null when unrecorded so order time is never disguised as prep time', () => {
    const now = Date.parse('2026-08-10T13:00:00.000Z');
    assert.equal(formatKitchenPrepTime(null, now, 'Europe/Lisbon'), null);
    assert.equal(formatKitchenPrepTime(0, now, 'Europe/Lisbon'), null);
  });
});

describe('partitionStationLines', () => {
  it('keeps pending on workbench and cooking/ready on bottom rail', () => {
    const pending = stubLine({
      key: 'p',
      tableId: 't1',
      tableDisplay: 'A-01',
      menuItemId: 'm1',
      qty: 1,
    });
    const cooking: KitchenBoardLine = {
      ...pending,
      key: 'c',
      effectiveStatus: 'cooking',
      prepEligible: false,
      printEligible: true,
    };
    const ready: KitchenBoardLine = {
      ...pending,
      key: 'r',
      effectiveStatus: 'ready',
      prepEligible: false,
      printEligible: true,
    };
    const { workbench, bottomRail } = partitionStationLines([pending, cooking, ready]);
    assert.equal(workbench.length, 1);
    assert.equal(workbench[0]?.effectiveStatus, 'pending');
    assert.equal(bottomRail.length, 2);
  });

  it('sorts bottom rail and its grouped tables by latest prepped time descending while workbench stays ordered-at asc', () => {
    const orders: Order[] = [
      {
        id: 'o-early',
        restaurant_id: 'r1',
        table_id: 't1',
        display_name: '01',
        session_id: 's1',
        status: 'cooking',
        created_at: '2026-08-10T12:00:00.000Z',
        items: [
          {
            id: 'm1',
            name: 'Early Prepped First',
            name_pt: 'Early Prepped First',
            qty: 1,
            price: 5,
            emoji: '🍣',
            item_status: 'cooking',
            started_at: '2026-08-10T12:05:00.000Z',
            print_station_ids: ['st1'],
          },
          {
            id: 'm2',
            name: 'Early Prepped Latest',
            name_pt: 'Early Prepped Latest',
            qty: 1,
            price: 5,
            emoji: '🍣',
            item_status: 'cooking',
            started_at: '2026-08-10T12:20:00.000Z',
            print_station_ids: ['st1'],
          },
          {
            id: 'm3',
            name: 'Pending Early',
            name_pt: 'Pending Early',
            qty: 1,
            price: 5,
            emoji: '🍣',
            item_status: 'pending',
            print_station_ids: ['st1'],
          },
        ],
      },
      {
        id: 'o-late',
        restaurant_id: 'r1',
        table_id: 't2',
        display_name: '02',
        session_id: 's2',
        status: 'cooking',
        created_at: '2026-08-10T12:10:00.000Z',
        items: [
          {
            id: 'm4',
            name: 'Late Prepped Mid',
            name_pt: 'Late Prepped Mid',
            qty: 1,
            price: 5,
            emoji: '🍣',
            item_status: 'cooking',
            started_at: '2026-08-10T12:15:00.000Z',
            print_station_ids: ['st1'],
          },
          {
            id: 'm5',
            name: 'Pending Late',
            name_pt: 'Pending Late',
            qty: 1,
            price: 5,
            emoji: '🍣',
            item_status: 'pending',
            print_station_ids: ['st1'],
          },
        ],
      },
      {
        id: 'o-legacy',
        restaurant_id: 'r1',
        table_id: 't3',
        display_name: '03',
        session_id: 's3',
        status: 'cooking',
        created_at: '2026-08-10T12:01:00.000Z',
        items: [
          {
            id: 'm6',
            name: 'Legacy Ready Fallback',
            name_pt: 'Legacy Ready Fallback',
            qty: 1,
            price: 5,
            emoji: '🍣',
            item_status: 'ready',
            print_station_ids: ['st1'],
          },
        ],
      },
    ];

    const lines = collectStationBoardLines({
      orders,
      printStationId: 'st1',
      lang: 'pt',
    });
    const { workbench, bottomRail } = partitionStationLines(lines);

    assert.deepEqual(
      workbench.map((l) => l.key),
      ['o-early:2', 'o-late:1'],
    );
    assert.deepEqual(
      bottomRail.map((l) => l.key),
      ['o-early:1', 'o-late:0', 'o-early:0', 'o-legacy:0'],
    );

    const readyTables = groupLinesByTable(bottomRail);
    assert.deepEqual(
      readyTables.map((g) => ({
        table: g.tableDisplay,
        keys: g.lines.map((l) => l.key),
      })),
      [
        { table: '01', keys: ['o-early:1', 'o-early:0'] },
        { table: '02', keys: ['o-late:0'] },
        { table: '03', keys: ['o-legacy:0'] },
      ],
    );
    const legacyLine = bottomRail.find((l) => l.key === 'o-legacy:0');
    assert.equal(legacyLine?.preppedAtMs, null);
  });

  it('keeps deterministic ticket order within a simultaneous prep batch', () => {
    const orders: Order[] = [
      {
        id: 'o1',
        restaurant_id: 'r1',
        table_id: 't1',
        display_name: '05',
        session_id: 's1',
        status: 'cooking',
        created_at: '2026-08-10T12:00:00.000Z',
        items: [
          {
            id: 'm1',
            name: 'First',
            name_pt: 'First',
            qty: 1,
            price: 5,
            emoji: '🍣',
            item_status: 'cooking',
            started_at: '2026-08-10T12:05:00.000Z',
            print_station_ids: ['st1'],
          },
          {
            id: 'm2',
            name: 'Second',
            name_pt: 'Second',
            qty: 1,
            price: 5,
            emoji: '🍣',
            item_status: 'cooking',
            started_at: '2026-08-10T12:05:00.000Z',
            print_station_ids: ['st1'],
          },
        ],
      },
    ];
    const lines = collectStationBoardLines({
      orders,
      printStationId: 'st1',
      lang: 'pt',
    });
    const { bottomRail } = partitionStationLines(lines);
    assert.deepEqual(
      bottomRail.map((l) => l.key),
      ['o1:0', 'o1:1'],
    );
  });

  it('keeps served done lines in bottomRail as printEligible and sorts with prepped/done time', () => {
    const orders: Order[] = [
      {
        id: 'o-done',
        restaurant_id: 'r1',
        table_id: 't1',
        display_name: '08',
        session_id: 's1',
        status: 'done',
        created_at: '2026-08-10T12:00:00.000Z',
        items: [
          {
            id: 'm1',
            name: 'Prepped Dish',
            name_pt: 'Prepped Dish',
            qty: 1,
            price: 5,
            emoji: '🍣',
            item_status: 'cooking',
            started_at: '2026-08-10T12:05:00.000Z',
            print_station_ids: ['st1'],
          },
          {
            id: 'm2',
            name: 'Served Dish',
            name_pt: 'Served Dish',
            qty: 1,
            price: 5,
            emoji: '🍣',
            item_status: 'done',
            started_at: '2026-08-10T12:08:00.000Z',
            done_at: '2026-08-10T12:18:00.000Z',
            print_station_ids: ['st1'],
          },
          {
            id: 'm3',
            name: 'Served Legacy No Started',
            name_pt: 'Served Legacy No Started',
            qty: 1,
            price: 5,
            emoji: '🍣',
            item_status: 'done',
            done_at: '2026-08-10T12:20:00.000Z',
            print_station_ids: ['st1'],
          },
          {
            id: 'm4',
            name: 'Voided Dish',
            name_pt: 'Voided Dish',
            qty: 1,
            price: 5,
            emoji: '🍣',
            item_status: 'voided',
            print_station_ids: ['st1'],
          },
        ],
      },
    ];
    const lines = collectStationBoardLines({
      orders,
      printStationId: 'st1',
      lang: 'pt',
    });
    const { workbench, bottomRail } = partitionStationLines(lines);
    assert.equal(workbench.length, 0);
    assert.deepEqual(
      bottomRail.map((l) => l.key),
      ['o-done:2', 'o-done:1', 'o-done:0'],
    );
    assert.ok(bottomRail.every((l) => l.printEligible && !l.prepEligible));
  });
});

describe('collectStationBoardLines', () => {
  it('uses UI language for on-screen dish names', () => {
    const orders: Order[] = [
      {
        id: 'o1',
        restaurant_id: 'r1',
        table_id: 't1',
        display_name: 'A-01',
        session_id: 's1',
        status: 'pending',
        items: [
          {
            id: 'm1',
            name: 'Água 500ml',
            name_pt: 'Água 500ml',
            name_en: 'Water 500ml',
            name_zh: '矿泉水',
            qty: 1,
            price: 1.5,
            emoji: '💧',
            item_status: 'pending',
            print_station_ids: ['st1'],
            item_code: '001',
          },
        ],
        total_amount: 1.5,
        created_at: '2026-08-10T12:00:00.000Z',
      },
    ];
    const lines = collectStationBoardLines({
      orders,
      printStationId: 'st1',
      lang: 'zh',
    });
    assert.equal(lines.length, 1);
    assert.equal(lines[0]?.displayName, '001 矿泉水');
  });

  it('keeps active open lines across dates without cutoff and keeps done reprintable', () => {
    const orders: Order[] = [
      {
        id: 'o-mix',
        restaurant_id: 'r1',
        table_id: 't1',
        display_name: '01',
        session_id: 's1',
        status: 'done',
        created_at: '2026-08-01T12:00:00.000Z',
        items: [
          {
            id: 'm1',
            name: 'Earlier Pending',
            qty: 1,
            price: 5,
            emoji: '🍣',
            item_status: 'pending',
            added_at: '2026-08-01T12:05:00.000Z',
            print_station_ids: ['st1'],
          },
          {
            id: 'm2',
            name: 'Earlier Cooking',
            qty: 1,
            price: 5,
            emoji: '🍣',
            item_status: 'cooking',
            added_at: '2026-08-02T12:00:00.000Z',
            started_at: '2026-08-02T12:05:00.000Z',
            print_station_ids: ['st1'],
          },
          {
            id: 'm3',
            name: 'Served Done',
            qty: 1,
            price: 5,
            emoji: '🍣',
            item_status: 'done',
            added_at: '2026-08-10T10:00:00.000Z',
            started_at: '2026-08-10T10:05:00.000Z',
            done_at: '2026-08-10T10:20:00.000Z',
            print_station_ids: ['st1'],
          },
          {
            id: 'm4',
            name: 'Voided Item',
            qty: 1,
            price: 5,
            emoji: '🍣',
            item_status: 'voided',
            added_at: '2026-08-10T11:00:00.000Z',
            print_station_ids: ['st1'],
          },
        ],
      },
    ];
    const lines = collectStationBoardLines({
      orders,
      printStationId: 'st1',
      lang: 'en',
    });
    assert.deepEqual(
      lines.map((l) => l.key),
      ['o-mix:0', 'o-mix:1', 'o-mix:2'],
    );
    assert.equal(lines[2]?.printEligible, true);
    const { workbench, bottomRail } = partitionStationLines(lines);
    assert.deepEqual(
      workbench.map((l) => l.key),
      ['o-mix:0'],
    );
    assert.deepEqual(
      bottomRail.map((l) => l.key),
      ['o-mix:2', 'o-mix:1'],
    );
  });
});

describe('collectScreenPendingLineKeys', () => {
  it('includes new pending line keys on the same order (加菜)', () => {
    const baseItem = {
      id: 'm1',
      name: 'Nigiri',
      qty: 1,
      price: 2,
      emoji: '🍣',
      item_status: 'pending' as const,
      print_station_ids: ['st1'],
    };
    const oneLine: Order[] = [
      {
        id: 'o1',
        restaurant_id: 'r1',
        table_id: 't1',
        display_name: '1',
        session_id: 's1',
        status: 'pending',
        items: [baseItem],
        total_amount: 2,
        created_at: '2026-08-10T12:00:00.000Z',
      },
    ];
    const twoLines: Order[] = [
      {
        ...oneLine[0]!,
        items: [
          baseItem,
          {
            ...baseItem,
            id: 'm2',
            name: 'Sashimi',
          },
        ],
        total_amount: 4,
      },
    ];
    const first = collectScreenPendingLineKeys({
      orders: oneLine,
      stationIds: ['st1'],
      lang: 'en',
    });
    const second = collectScreenPendingLineKeys({
      orders: twoLines,
      stationIds: ['st1'],
      lang: 'en',
    });
    assert.equal(first.size, 1);
    assert.ok(first.has('o1:0'));
    assert.equal(second.size, 2);
    assert.ok(second.has('o1:0'));
    assert.ok(second.has('o1:1'));
    let grew = false;
    second.forEach((key) => {
      if (!grew && !first.has(key)) grew = true;
    });
    assert.equal(grew, true);
  });
});

describe('prep tray', () => {
  const NOW = Date.parse('2026-08-10T12:30:00.000Z');
  const a = stubLine({ key: 'a', tableId: 't1', tableDisplay: '90', menuItemId: 'm1', qty: 4 });
  const b = stubLine({ key: 'b', tableId: 't2', tableDisplay: '91', menuItemId: 'm1', qty: 2 });
  const c = stubLine({ key: 'c', tableId: 't2', tableDisplay: '91', menuItemId: 'm2', qty: 1 });
  const lines = [a, b, c];
  const state = (sel: string[], skip: string[] = []) => ({
    selected: new Set(sel),
    skipped: new Set(skip),
  });

  it('groups by dish, only tray rows, skipped chips stay but do not count', () => {
    const cards = buildPrepTrayCards(lines, state(['a', 'c'], ['b']), NOW);
    assert.equal(cards.length, 2);
    const m1 = cards.find((x) => x.menuItemId === 'm1')!;
    assert.equal(m1.chips.length, 2);
    assert.equal(m1.selectedCount, 1);
    assert.equal(m1.selectedQty, 4);
    assert.equal(m1.note, '');
    assert.deepEqual(summarizePrepTray(cards), { dishCount: 2, portions: 5, tableCount: 2 });
    assert.equal(buildPrepTrayCards(lines, state([]), NOW).length, 0);
  });

  it('card table count is distinct selected tables, not selected lines', () => {
    const d = stubLine({ key: 'd', tableId: 't2', tableDisplay: '91', menuItemId: 'm1', qty: 1 });
    const [m1] = buildPrepTrayCards([a, b, d], state(['a', 'b', 'd']), NOW);
    assert.equal(m1!.selectedCount, 3);
    assert.equal(m1!.selectedTableCount, 2);
  });

  it('splits same dish when notes differ (incl. noted vs blank)', () => {
    const noted = stubLine({
      key: 'n1',
      tableId: 't1',
      tableDisplay: 'A-01',
      menuItemId: 'm902',
      qty: 3,
      name: '902 Café Cheio',
      note: '三分糖',
    });
    const blank = stubLine({
      key: 'n2',
      tableId: 't1',
      tableDisplay: 'A-01',
      menuItemId: 'm902',
      qty: 1,
      name: '902 Café Cheio',
    });
    const otherNote = stubLine({
      key: 'n3',
      tableId: 't2',
      tableDisplay: 'A-02',
      menuItemId: 'm902',
      qty: 2,
      name: '902 Café Cheio',
      note: ' 三分糖 ',
    });
    const cards = buildPrepTrayCards(
      [noted, blank, otherNote],
      state(['n1', 'n2', 'n3']),
      NOW,
    );
    assert.equal(cards.length, 2);
    const withNote = cards.find((x) => x.note === '三分糖')!;
    const noNote = cards.find((x) => x.note === '')!;
    assert.equal(withNote.selectedQty, 5);
    assert.equal(withNote.chips.length, 2);
    assert.equal(noNote.selectedQty, 1);
    assert.equal(noNote.chips.length, 1);
    assert.notEqual(withNote.cardKey, noNote.cardKey);
  });

  it('chip tap toggles selected <-> skipped; left re-check wins via selected', () => {
    const t1 = toggleTrayChip('a', state(['a']));
    assert.deepEqual([...t1.selected], []);
    assert.deepEqual([...t1.skipped], ['a']);
    const t2 = toggleTrayChip('a', t1);
    assert.deepEqual([...t2.selected], ['a']);
    assert.deepEqual([...t2.skipped], []);
    const both = buildPrepTrayCards(lines, state(['a'], ['a']), NOW);
    assert.equal(both[0].chips[0].selected, true);
  });

  it('card select-all / clear / remove', () => {
    const cleared = setTrayKeysSelected(['a', 'b'], false, state(['a', 'b']));
    assert.equal(cleared.selected.size, 0);
    assert.equal(cleared.skipped.size, 2);
    const all = setTrayKeysSelected(['a', 'b'], true, cleared);
    assert.equal(all.selected.size, 2);
    assert.equal(all.skipped.size, 0);
    const removed = removeTrayKeys(['a'], state(['a'], ['b']));
    assert.equal(removed.selected.size, 0);
    assert.deepEqual([...removed.skipped], ['b']);
  });

  it('chips sort by wait desc', () => {
    const old = { ...b, orderedAtMs: Date.parse('2026-08-10T12:00:00.000Z') };
    const fresh = { ...a, orderedAtMs: Date.parse('2026-08-10T12:25:00.000Z') };
    const [card] = buildPrepTrayCards([fresh, old], state(['a', 'b']), NOW);
    assert.deepEqual(card.chips.map((x) => x.key), ['b', 'a']);
    assert.equal(card.longestWaitMin, 30);
  });
});

describe('shared prep tray routing', () => {
  const a1 = { ...stubLine({ key: 'o1:0', tableId: 't1', tableDisplay: 'A1', menuItemId: 'm1', qty: 1 }) };
  const a2 = { ...stubLine({ key: 'o1:1', tableId: 't1', tableDisplay: 'A1', menuItemId: 'm2', qty: 2 }) };
  const b1 = { ...stubLine({ key: 'o1:2', tableId: 't1', tableDisplay: 'A1', menuItemId: 'm3', qty: 1 }) };
  const linesByStation = new Map([
    ['sA', [a1, a2]],
    ['sB', [b1]],
    ['sC', []],
  ]);

  it('splits selected prep lines per station in screen order, dropping empty stations', () => {
    const batches = collectStationPrepBatches(['sB', 'sA', 'sC'], linesByStation, {
      sA: { selected: new Set(['o1:1']), skipped: new Set(['o1:0']) },
      sB: { selected: new Set(['o1:2']), skipped: new Set() },
    });
    assert.deepEqual(
      batches.map((b) => [b.stationId, b.lines.map((l) => l.key)]),
      [
        ['sB', ['o1:2']],
        ['sA', ['o1:1']],
      ],
    );
  });

  it('ignores non-prep-eligible selections (ready-rail print picks)', () => {
    const printOnly = { ...a1, prepEligible: false, printEligible: true };
    const batches = collectStationPrepBatches(['sA'], new Map([['sA', [printOnly]]]), {
      sA: { selected: new Set(['o1:0']), skipped: new Set() },
    });
    assert.deepEqual(batches, []);
  });

  it('routes keys to their owning station and drops unknown keys', () => {
    const grouped = groupLineKeysByStation(['o1:2', 'o1:0', 'gone:9', 'o1:1'], linesByStation);
    assert.deepEqual(Object.fromEntries(grouped), { sB: ['o1:2'], sA: ['o1:0', 'o1:1'] });
  });
});
