import type { Order, OrderItem, OrderItemStatus } from '@/types';
import { isMenuCatalogItem } from '@/lib/order-items';
import {
  isKitchenBoardOpenStatus,
  normalizeOrderItemStatus,
} from '@/lib/order-status';
import { formatOnScreenMenuItemLabel, resolveMenuItemLocalizedName } from '@/lib/menu-item-display';
import { resolveMenuItemCode } from '@/lib/menu-item-code';
import type { UILanguage } from '@/lib/i18n';
import { DASHBOARD_DISPLAY_TZ } from '@/lib/format-dashboard-date';
import { orderItemMatchesPrintStation } from '@/lib/print-station-resolve';
import { getZonedCalendarParts } from '@/lib/zoned-time';

export type KitchenBoardLine = {
  key: string;
  orderId: string;
  itemIndex: number;
  order: Order;
  item: OrderItem;
  tableId: string;
  tableDisplay: string;
  menuItemId: string;
  /** Catalog/on-ticket item code snapshot (may be empty). */
  itemCode: string | null;
  /** Display name with optional code prefix — sole kitchen row title for the dish. */
  displayName: string;
  /**
   * Stored kitchen status for board membership (pending → workbench; cooking/ready → rail).
   * Display-only cooking→ready uses `effectiveItemStatus` at render with the screen clock —
   * do not rebuild this line model every clock tick.
   */
  effectiveStatus: OrderItemStatus;
  /** Workbench: first prep only (pending). */
  prepEligible: boolean;
  /** Bottom rail: reprint only (cooking or stored ready). */
  printEligible: boolean;
  /** Ordered-at epoch ms (item.added_at || order.created_at). */
  orderedAtMs: number;
  /** Recorded prepped-at epoch ms (item.started_at || item.ready_at); null when unrecorded. */
  preppedAtMs: number | null;
};

/** Workbench only: pending (not yet prepped). */
function isKitchenWorkbenchStatus(status: OrderItemStatus): boolean {
  return status === 'pending';
}

/**
 * Sole pending-line identity set for this screen's stations (workbench `prepEligible`).
 * Used for new-work chime — same order加菜 must appear as new keys.
 */
export function collectScreenPendingLineKeys(input: {
  orders: Order[];
  stationIds: string[];
  lang: UILanguage;
}): Set<string> {
  const keys = new Set<string>();
  for (const printStationId of input.stationIds) {
    for (const line of collectStationBoardLines({
      orders: input.orders,
      printStationId,
      lang: input.lang,
    })) {
      if (line.prepEligible) keys.add(line.key);
    }
  }
  return keys;
}

/** Bottom rail: prepped (cooking) + display-ready. */
function isKitchenBottomRailStatus(status: OrderItemStatus): boolean {
  return status === 'cooking' || status === 'ready';
}

export function lineSelectionKey(orderId: string, itemIndex: number): string {
  return `${orderId}:${itemIndex}`;
}

export function lineNoteKey(item: OrderItem): string {
  return (item.note || '').trim();
}

/** Sole prep-tray card identity: same dish + same trimmed note stack; different notes split. */
export function prepTrayCardKey(menuItemId: string, note: string): string {
  return `${menuItemId}\0${note}`;
}

function parseEpochMs(raw: string | undefined | null): number {
  if (!raw) return 0;
  const ms = new Date(raw).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function lineOrderedAtMs(order: Order, item: OrderItem): number {
  return parseEpochMs(item.added_at || order.created_at);
}

function linePreppedAtMs(item: OrderItem): number | null {
  return parseEpochMs(item.started_at) || parseEpochMs(item.ready_at) || null;
}

/**
 * Sole wall-clock formatter for kitchen prep times (`Europe/Lisbon`, 24h `HH:mm`;
 * prepends `MM/DD` when prepped on an earlier Lisbon day). Null when unrecorded.
 */
export function formatKitchenPrepTime(
  preppedAtMs: number | null,
  nowMs: number,
): string | null {
  if (preppedAtMs == null || !Number.isFinite(preppedAtMs) || preppedAtMs <= 0) {
    return null;
  }
  const prepped = getZonedCalendarParts(new Date(preppedAtMs), DASHBOARD_DISPLAY_TZ);
  const hhmm = `${String(prepped.hour).padStart(2, '0')}:${String(prepped.minute).padStart(2, '0')}`;
  const today = getZonedCalendarParts(new Date(nowMs), DASHBOARD_DISPLAY_TZ);
  if (prepped.dateKey === today.dateKey) return hhmm;
  const [, month = '', day = ''] = prepped.dateKey.split('-');
  return month && day ? `${month}/${day} ${hhmm}` : hhmm;
}

/** Sole «urgent wait» threshold (minutes) for row + group-header wait tint. */
export const KITCHEN_WAIT_HOT_MINUTES = 15;

export function isKitchenWaitHot(waitMin: number): boolean {
  return waitMin >= KITCHEN_WAIT_HOT_MINUTES;
}

/** Whole minutes waited since ordered-at (floor, min 0). */
export function lineWaitMinutes(orderedAtMs: number, nowMs: number): number {
  if (!orderedAtMs) return 0;
  return Math.max(0, Math.floor((nowMs - orderedAtMs) / 60_000));
}

/**
 * Lines for one station pane: open stored statuses, dish stations include this pane.
 * Clock-based cooking→ready is applied at render — not here — so the screen clock does not
 * rebuild the whole board line model.
 */
export function collectStationBoardLines(input: {
  orders: Order[];
  printStationId: string;
  lang: UILanguage;
}): KitchenBoardLine[] {
  const lines: KitchenBoardLine[] = [];
  for (const order of input.orders) {
    const items = order.items || [];
    for (let itemIndex = 0; itemIndex < items.length; itemIndex += 1) {
      const item = items[itemIndex];
      if (!item || !isMenuCatalogItem(item)) continue;
      if (!orderItemMatchesPrintStation(item, input.printStationId)) continue;
      const effectiveStatus = normalizeOrderItemStatus(item, order.status);
      if (!isKitchenBoardOpenStatus(effectiveStatus)) continue;
      const prepEligible = effectiveStatus === 'pending';
      const printEligible =
        effectiveStatus === 'cooking' || effectiveStatus === 'ready';
      const name = resolveMenuItemLocalizedName(item, input.lang) || item.id;
      const itemCode = resolveMenuItemCode(item);
      lines.push({
        key: lineSelectionKey(order.id, itemIndex),
        orderId: order.id,
        itemIndex,
        order,
        item,
        tableId: order.table_id,
        tableDisplay: (order.display_name || '').trim() || order.table_id.slice(0, 8),
        menuItemId: item.id,
        itemCode,
        displayName: formatOnScreenMenuItemLabel(name, itemCode),
        effectiveStatus,
        prepEligible,
        printEligible,
        orderedAtMs: lineOrderedAtMs(order, item),
        preppedAtMs: linePreppedAtMs(item),
      });
    }
  }
  lines.sort((a, b) => a.orderedAtMs - b.orderedAtMs);
  return lines;
}

/**
 * Split board lines into workbench (ordered-at asc) vs bottom rail (prepped-at desc) —
 * one line belongs to exactly one.
 */
export function partitionStationLines(lines: KitchenBoardLine[]): {
  workbench: KitchenBoardLine[];
  bottomRail: KitchenBoardLine[];
} {
  const workbench: KitchenBoardLine[] = [];
  const bottomRail: KitchenBoardLine[] = [];
  for (const line of lines) {
    if (isKitchenBottomRailStatus(line.effectiveStatus)) bottomRail.push(line);
    else if (isKitchenWorkbenchStatus(line.effectiveStatus)) workbench.push(line);
  }
  bottomRail.sort(
    (a, b) =>
      (b.preppedAtMs ?? b.orderedAtMs) - (a.preppedAtMs ?? a.orderedAtMs) ||
      b.orderedAtMs - a.orderedAtMs ||
      a.orderId.localeCompare(b.orderId) ||
      a.itemIndex - b.itemIndex,
  );
  return { workbench, bottomRail };
}

export function sumLineQty(lines: readonly KitchenBoardLine[]): number {
  return lines.reduce((sum, l) => sum + (Number(l.item.qty) || 0), 0);
}

/** Sole group-header summary (by-table «N 道», by-dish «N 桌»; qty = portions, not line count). */
export type KitchenGroupSummary = {
  dishCount: number;
  tableCount: number;
  qty: number;
  longestWaitMin: number;
  latestPreppedAtMs: number | null;
};

export function summarizeKitchenGroup(
  lines: readonly KitchenBoardLine[],
  nowMs: number,
): KitchenGroupSummary {
  const dishes = new Set<string>();
  const tables = new Set<string>();
  let longestWaitMin = 0;
  let latestPreppedAtMs: number | null = null;
  for (const line of lines) {
    dishes.add(line.menuItemId);
    tables.add(line.tableId);
    longestWaitMin = Math.max(longestWaitMin, lineWaitMinutes(line.orderedAtMs, nowMs));
    if (line.preppedAtMs != null) {
      latestPreppedAtMs =
        latestPreppedAtMs == null
          ? line.preppedAtMs
          : Math.max(latestPreppedAtMs, line.preppedAtMs);
    }
  }
  return {
    dishCount: dishes.size,
    tableCount: tables.size,
    qty: sumLineQty([...lines]),
    longestWaitMin,
    latestPreppedAtMs,
  };
}

export type DishAggregate = {
  menuItemId: string;
  name: string;
  /** Order lines for by-dish L2 list + group select / prep (no L1 table-summary fields). */
  lines: KitchenBoardLine[];
};

/** Group workbench lines by dish; lines feed L2 + `summarizeKitchenGroup` for the L1 header. */
export function aggregateLinesByDish(lines: KitchenBoardLine[]): DishAggregate[] {
  const byId = new Map<string, DishAggregate>();
  for (const line of lines) {
    let agg = byId.get(line.menuItemId);
    if (!agg) {
      agg = {
        menuItemId: line.menuItemId,
        name: line.displayName,
        lines: [],
      };
      byId.set(line.menuItemId, agg);
    }
    agg.lines.push(line);
  }
  return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name));
}

export function groupLinesByTable(lines: KitchenBoardLine[]): Array<{
  tableId: string;
  tableDisplay: string;
  lines: KitchenBoardLine[];
}> {
  const byTable = new Map<string, { tableId: string; tableDisplay: string; lines: KitchenBoardLine[] }>();
  for (const line of lines) {
    let g = byTable.get(line.tableId);
    if (!g) {
      g = { tableId: line.tableId, tableDisplay: line.tableDisplay, lines: [] };
      byTable.set(line.tableId, g);
    }
    g.lines.push(line);
  }
  return Array.from(byTable.values());
}

/** Workbench = prep lines; ready-rail = print lines. One mode per group surface. */
export type KitchenGroupSelectMode = 'prep' | 'print';

/** Group header badge + tri-state: order lines only (never qty / table count). */
export type GroupSelectionFrac = {
  selected: number;
  total: number;
  state: 'none' | 'partial' | 'all';
};

function lineSelectableForGroup(
  line: KitchenBoardLine,
  mode: KitchenGroupSelectMode,
): boolean {
  return mode === 'print' ? line.printEligible : line.prepEligible;
}

/**
 * Sole group selection tally for by-table / by-dish / ready-rail table headers.
 * `total` = lines matching `mode`; `selected` = those also in `selectedKeys`.
 */
export function groupSelectionFrac(
  lines: readonly KitchenBoardLine[],
  selectedKeys: ReadonlySet<string>,
  mode: KitchenGroupSelectMode = 'prep',
): GroupSelectionFrac {
  let total = 0;
  let selected = 0;
  for (const line of lines) {
    if (!lineSelectableForGroup(line, mode)) continue;
    total += 1;
    if (selectedKeys.has(line.key)) selected += 1;
  }
  const state: GroupSelectionFrac['state'] =
    total === 0 || selected === 0 ? 'none' : selected >= total ? 'all' : 'partial';
  return { selected, total, state };
}

/** Sole group select-all toggle (`mode` = prep on workbench, print on ready rail). */
export function toggleGroupSelection(
  lines: readonly KitchenBoardLine[],
  prev: ReadonlySet<string>,
  mode: KitchenGroupSelectMode = 'prep',
): Set<string> {
  const next = new Set(prev);
  const { state } = groupSelectionFrac(lines, prev, mode);
  const clear = state === 'all';
  for (const line of lines) {
    if (!lineSelectableForGroup(line, mode)) continue;
    if (clear) next.delete(line.key);
    else next.add(line.key);
  }
  return next;
}

/**
 * Prep tray row state (workbench prepEligible lines only):
 * `selected` = in tray and will be prepped; `skipped` = in tray but tapped off (dashed chip);
 * neither = not in tray. `selected` wins if a key is in both, so a left-list re-check lights the chip.
 */
export type PrepTrayState = {
  selected: Set<string>;
  skipped: Set<string>;
};

export type PrepTrayChip = {
  key: string;
  tableId: string;
  tableDisplay: string;
  qty: number;
  waitMin: number;
  selected: boolean;
};

export type PrepTrayCard = {
  /** Stable React / expand key: menuItemId + note (see prepTrayCardKey). */
  cardKey: string;
  menuItemId: string;
  name: string;
  /** Trimmed line note; empty = no note. Same note stacks; different notes split cards. */
  note: string;
  /** First line of the dish — thumb / detail source. */
  seedLine: KitchenBoardLine;
  /** Longest wait first. */
  chips: PrepTrayChip[];
  selectedCount: number;
  /** Distinct tables among selected chips (never the chip count). */
  selectedTableCount: number;
  selectedQty: number;
  longestWaitMin: number;
};

/** Sole tray grouping: one card per dish + trimmed note; chips = tray lines sorted by wait desc. */
export function buildPrepTrayCards(
  lines: readonly KitchenBoardLine[],
  state: { selected: ReadonlySet<string>; skipped: ReadonlySet<string> },
  nowMs: number,
): PrepTrayCard[] {
  const byCard = new Map<string, PrepTrayCard>();
  for (const line of lines) {
    if (!line.prepEligible) continue;
    const selected = state.selected.has(line.key);
    if (!selected && !state.skipped.has(line.key)) continue;
    const note = lineNoteKey(line.item);
    const cardKey = prepTrayCardKey(line.menuItemId, note);
    let card = byCard.get(cardKey);
    if (!card) {
      card = {
        cardKey,
        menuItemId: line.menuItemId,
        name: line.displayName,
        note,
        seedLine: line,
        chips: [],
        selectedCount: 0,
        selectedTableCount: 0,
        selectedQty: 0,
        longestWaitMin: 0,
      };
      byCard.set(cardKey, card);
    }
    const qty = Number(line.item.qty) || 0;
    const waitMin = lineWaitMinutes(line.orderedAtMs, nowMs);
    card.chips.push({
      key: line.key,
      tableId: line.tableId,
      tableDisplay: line.tableDisplay,
      qty,
      waitMin,
      selected,
    });
    if (selected) {
      card.selectedCount += 1;
      card.selectedQty += qty;
    }
    card.longestWaitMin = Math.max(card.longestWaitMin, waitMin);
  }
  const cards = Array.from(byCard.values());
  for (const card of cards) {
    card.selectedTableCount = new Set(
      card.chips.filter((chip) => chip.selected).map((chip) => chip.tableId),
    ).size;
    card.chips.sort(
      (a, b) => b.waitMin - a.waitMin || a.tableDisplay.localeCompare(b.tableDisplay),
    );
  }
  return cards.sort(
    (a, b) =>
      b.longestWaitMin - a.longestWaitMin ||
      a.name.localeCompare(b.name) ||
      a.note.localeCompare(b.note),
  );
}

/** Header tally: selected rows only (skipped chips do not count). */
export function summarizePrepTray(cards: readonly PrepTrayCard[]): {
  dishCount: number;
  portions: number;
  tableCount: number;
} {
  const tables = new Set<string>();
  let dishCount = 0;
  let portions = 0;
  for (const card of cards) {
    if (card.selectedCount === 0) continue;
    dishCount += 1;
    portions += card.selectedQty;
    for (const chip of card.chips) if (chip.selected) tables.add(chip.tableId);
  }
  return { dishCount, portions, tableCount: tables.size };
}

/** Tray chip tap: selected ⇄ skipped. Keys outside the tray are untouched. */
export function toggleTrayChip(key: string, prev: PrepTrayState): PrepTrayState {
  const selected = new Set(prev.selected);
  const skipped = new Set(prev.skipped);
  if (selected.has(key)) {
    selected.delete(key);
    skipped.add(key);
  } else if (skipped.has(key)) {
    skipped.delete(key);
    selected.add(key);
  }
  return { selected, skipped };
}

/** Card「全选/清空」: on → all selected; off → all skipped (stay in tray). */
export function setTrayKeysSelected(
  keys: readonly string[],
  on: boolean,
  prev: PrepTrayState,
): PrepTrayState {
  const selected = new Set(prev.selected);
  const skipped = new Set(prev.skipped);
  for (const key of keys) {
    if (on) {
      skipped.delete(key);
      selected.add(key);
    } else {
      selected.delete(key);
      skipped.add(key);
    }
  }
  return { selected, skipped };
}

/** Card ✕ / clear all: rows leave the tray entirely (back to「not in tray」). */
export function removeTrayKeys(keys: readonly string[], prev: PrepTrayState): PrepTrayState {
  const selected = new Set(prev.selected);
  const skipped = new Set(prev.skipped);
  for (const key of keys) {
    selected.delete(key);
    skipped.delete(key);
  }
  return { selected, skipped };
}

export const EMPTY_PREP_TRAY: PrepTrayState = { selected: new Set(), skipped: new Set() };

/**
 * Sole per-station prep split: selected prep-eligible lines of each station, in screen station
 * order (empty stations dropped). The prep API is one station per call — callers post these
 * one after another (same order can span stations; its `updated_at` guard forbids parallel posts).
 */
export function collectStationPrepBatches(
  stationIds: readonly string[],
  linesByStation: ReadonlyMap<string, readonly KitchenBoardLine[]>,
  trays: Readonly<Record<string, PrepTrayState>>,
): Array<{ stationId: string; lines: KitchenBoardLine[] }> {
  const batches: Array<{ stationId: string; lines: KitchenBoardLine[] }> = [];
  for (const stationId of stationIds) {
    const selected = (trays[stationId] ?? EMPTY_PREP_TRAY).selected;
    const lines = (linesByStation.get(stationId) ?? []).filter(
      (l) => l.prepEligible && selected.has(l.key),
    );
    if (lines.length > 0) batches.push({ stationId, lines });
  }
  return batches;
}

/** Line keys (`orderId:itemIndex`) grouped by owning station — a line belongs to one station only. */
export function groupLineKeysByStation(
  keys: readonly string[],
  linesByStation: ReadonlyMap<string, readonly KitchenBoardLine[]>,
): Map<string, string[]> {
  const stationByKey = new Map<string, string>();
  linesByStation.forEach((lines, stationId) => {
    for (const l of lines) stationByKey.set(l.key, stationId);
  });
  const out = new Map<string, string[]>();
  for (const key of keys) {
    const stationId = stationByKey.get(key);
    if (!stationId) continue;
    const list = out.get(stationId) ?? [];
    list.push(key);
    out.set(stationId, list);
  }
  return out;
}
