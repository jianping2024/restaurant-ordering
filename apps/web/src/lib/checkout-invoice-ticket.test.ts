import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildByItemAllocationsFromPersons,
  buildSplitPersonsFromAllocations,
  calcByItemSplitResults,
  stampCollectTicketFrozenAmounts,
  type ByItemConsumerShare,
  type ByItemLineAllocation,
} from './bill-split-by-item';
import {
  buildByItemLineSpecs,
  buildByItemSplitOrderLines,
  byItemSplitLineFromOrderLine,
} from './bill-split-by-item-lines';
import type { BillSyncPaymentLine, BillSyncPaymentMethod } from './bill-sync-payload';
import { sumBillableSessionTotal } from './billable-session-lines';
import {
  buildCheckoutInvoiceTicket,
  buildConsultaBill,
  buildOnlineTakeawayInvoiceTicket,
  fillInvoiceTicketLines,
  type CheckoutInvoiceTicket,
  type CheckoutTicketSplit,
} from './checkout-invoice-ticket';
import type { SessionCollectedPayment } from './checkout-session-payments';
import type { BillCoupon } from './coupons/bill-coupons';
import type { CouponReward } from './coupons/coupon-rules';
import { checkoutPayableAmount } from './checkout-split-math';
import { buildSplitSettlementRows } from './checkout-split-settlement';
import { buildTakeawayChargeItem } from './checkout-takeaway';
import { allocateEvenAmounts, eurosToCents } from './money-allocation';
import type { OrderLineVatRates } from './order-line-vat';
import {
  addRationals,
  normalizeRational,
  rationalFromNumber,
  sumRationals,
} from './rational-qty';
import { splitPartyKey, toWireSplitResult } from './split-party-id';
import type { Order, OrderItem, SplitResult } from '@/types';

const BUFFET_ID = 'f5c81888-7b78-40da-ba60-519e185e48d6';
const VAT_CLASSES = [6, 13, 23];

const vatRates: OrderLineVatRates = {
  byMenuId: Object.fromEntries(
    Array.from({ length: 12 }, (_, i) => [`dish-${i}`, VAT_CLASSES[i % 3]!]),
  ),
  byBuffetId: { [BUFFET_ID]: 13 },
  takeaway: 23,
};

function partyId(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function dish(n: number, qty: number, price: number): OrderItem {
  return {
    id: `dish-${n}`,
    name: `Dish ${n}`,
    name_pt: `Prato ${n}`,
    qty,
    price,
    emoji: '',
    item_code: String(n + 1).padStart(3, '0'),
  };
}

function buffet(adults: number, children: number, adultPrice: number, childPrice: number): OrderItem {
  return {
    id: `buffet:${BUFFET_ID}`,
    kind: 'buffet_base',
    buffet_id: BUFFET_ID,
    name: 'Buffet',
    name_pt: 'Buffet livre',
    qty: 1,
    price: (eurosToCents(adultPrice) * adults + eurosToCents(childPrice) * children) / 100,
    emoji: '',
    adult_count: adults,
    child_count: children,
    adult_unit_price: adultPrice,
    child_unit_price: childPrice,
    item_status: 'done',
  };
}

function takeaway(amount: number, qty: number): OrderItem {
  return buildTakeawayChargeItem({
    lineId: partyId(900),
    amount,
    qty,
    batchId: partyId(901),
    addedAt: '2026-12-25T12:30:00.000Z',
  });
}

function ordersOf(...rounds: OrderItem[][]): Order[] {
  return rounds.map((items, i) => ({
    id: partyId(800 + i),
    restaurant_id: 'rest-1',
    table_id: 'table-1',
    display_name: 'A-01',
    session_id: 'sess-1',
    status: 'done',
    total_amount: 0,
    created_at: `2026-12-25T12:0${i}:00.000Z`,
    updated_at: `2026-12-25T12:0${i}:00.000Z`,
    items,
  }));
}

function share(
  person: number,
  num: number,
  den = 1,
  extra: Partial<ByItemConsumerShare> = {},
): ByItemConsumerShare {
  return { name: `Guest ${person}`, partyId: partyId(person), qty: { num, den }, ...extra };
}

/** Bill rows exactly as checkout persists them. */
function wholeSplit(orders: Order[], rate = 0): CheckoutTicketSplit {
  const total = sumBillableSessionTotal(orders);
  return {
    split_mode: 'whole_table',
    persons: [{ name: '__whole_table__' }],
    result: [{ name: '__whole_table__', amount: total, party_id: partyId(1) }],
    total_amount: total,
    discount_rate: rate,
  };
}

function evenSplit(orders: Order[], names: string[], rate = 0): CheckoutTicketSplit {
  const total = sumBillableSessionTotal(orders);
  const amounts = allocateEvenAmounts(total, names);
  return {
    split_mode: 'even',
    persons: names.map((name, i) => ({ name, party_id: partyId(i + 1) })),
    result: names.map((name, i) => ({ name, amount: amounts[i]!, party_id: partyId(i + 1) })),
    total_amount: total,
    discount_rate: rate,
  };
}

function byItemSplit(
  orders: Order[],
  allocations: ByItemLineAllocation,
  rate = 0,
  roster: SplitResult[] = [],
): CheckoutTicketSplit {
  const rows = calcByItemSplitResults({
    lines: buildByItemSplitOrderLines(orders).map((line) => byItemSplitLineFromOrderLine(line, 'x')),
    allocations,
    personOrder: roster.map((row) => row.name),
    personPartyIds: roster.map((row) => row.party_id),
  });
  return {
    split_mode: 'by_item',
    persons: buildSplitPersonsFromAllocations(allocations),
    result: rows.map((row) => toWireSplitResult(row)),
    total_amount: sumBillableSessionTotal(orders),
    discount_rate: rate,
  };
}

function payment(party: string, ticket: CheckoutInvoiceTicket): SessionCollectedPayment {
  return {
    id: party,
    party_id: party,
    person_index: null,
    person_name: '',
    amount: Number(ticket.gross_total),
    gross_amount: Number(ticket.gross_before_discount), coupon_amount: 0,
    created_at: '',
    payment_method: 'CASH',
  };
}

/** What checkout asks this seat to pay now. Same function the collect screens use. */
function dueFor(
  split: CheckoutTicketSplit,
  parties: string[],
  payments: SessionCollectedPayment[] = [],
): number {
  const rows = buildSplitSettlementRows(
    split.result,
    payments,
    split.discount_rate ?? 0,
    split.total_amount,
  );
  const cents = rows
    .filter((row) => parties.includes(split.result[row.index]!.party_id!))
    .reduce((sum, row) => sum + eurosToCents(row.outstandingAmount), 0);
  return cents / 100;
}

function tender(
  amount: number,
  method: BillSyncPaymentMethod = 'CASH',
): { paymentMethod: BillSyncPaymentMethod; paymentLines: BillSyncPaymentLine[] } {
  if (method !== 'MIXED') {
    return { paymentMethod: method, paymentLines: [{ method, amount: amount.toFixed(2) }] };
  }
  const card = Math.floor(eurosToCents(amount) / 2) / 100;
  return {
    paymentMethod: 'MIXED',
    paymentLines: [
      { method: 'MULTIBANCO', amount: card.toFixed(2) },
      { method: 'CASH', amount: (amount - card).toFixed(2) },
    ],
  };
}

function build(
  split: CheckoutTicketSplit,
  orders: Order[],
  parties: string[],
  options: {
    due?: number;
    prior?: CheckoutInvoiceTicket[];
    payments?: SessionCollectedPayment[];
    method?: BillSyncPaymentMethod;
  } = {},
) {
  const due = options.due ?? dueFor(split, parties, options.payments);
  return buildCheckoutInvoiceTicket({
    split,
    orders,
    partyIds: parties,
    collectedPayments: options.payments ?? [],
    priorTickets: options.prior,
    collectedAmount: due,
    ...tender(due, options.method),
    itemCodeByMenuId: {},
    vatRates,
  });
}

function mustBuild(...args: Parameters<typeof build>): CheckoutInvoiceTicket {
  const built = build(...args);
  assert.ok(built.ok, built.ok ? '' : built.error);
  return built.ticket;
}

const cents = (value: string) => eurosToCents(Number(value));
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** Plan §3 equations, checked independently of the builder. Returns the worst qty × price gap. */
function assertBalanced(ticket: CheckoutInvoiceTicket, due: number): number {
  let worstGap = 0;
  assert.ok(ticket.lines.length > 0);
  for (const line of ticket.lines) {
    const [before, discount, gross] = [
      cents(line.line_before_discount),
      cents(line.discount_amount),
      cents(line.line_gross),
    ];
    assert.equal(before - discount, gross);
    assert.ok(before > 0 && discount >= 0 && gross >= 0);
    assert.ok(Number(line.qty) > 0);
    worstGap = Math.max(
      worstGap,
      Math.abs(Number(line.qty) * Number(line.unit_price_gross) * 100 - before),
    );
  }
  assert.equal(new Set(ticket.lines.map((l) => l.line_key)).size, ticket.lines.length);
  assert.equal(sum(ticket.lines.map((l) => cents(l.line_gross))), eurosToCents(due));
  assert.equal(cents(ticket.gross_total), eurosToCents(due));
  assert.equal(sum(ticket.payment_lines.map((l) => cents(l.amount))), eurosToCents(due));
  assert.equal(
    sum(ticket.lines.map((l) => cents(l.line_before_discount))),
    cents(ticket.gross_before_discount),
  );
  assert.equal(
    sum(ticket.lines.map((l) => cents(l.discount_amount))),
    cents(ticket.discount_total),
  );
  return worstGap;
}

describe('buildCheckoutInvoiceTicket fixed cases', () => {
  it('whole table 10% off: menu price stays, discount is its own amount', () => {
    const orders = ordersOf([dish(0, 1, 50)]);
    const ticket = mustBuild(wholeSplit(orders, 10), orders, [partyId(1)]);
    assert.deepEqual(ticket, {
      party_id: null,
      lines: [
        {
          line_key: 'dish-0::50',
          item_code: '001',
          name: 'Prato 0',
          vat_rate: '6.00',
          qty: '1',
          unit_price_gross: '50.00',
          line_before_discount: '50.00',
          discount_amount: '5.00',
          line_gross: '45.00',
        },
      ],
      gross_before_discount: '50.00',
      discount_total: '5.00',
      gross_total: '45.00',
      payment_method: 'CASH',
      payment_lines: [{ method: 'CASH', amount: '45.00' }],
      coupons: [],
    });
  });

  it('€10 shared by three, even and by item: 3.34 / 3.33 / 3.33 at the €10 menu price', () => {
    const orders = ordersOf([dish(0, 1, 10)]);
    const allocations = { 'dish-0::10': [1, 2, 3].map((n) => share(n, 1, 3)) };
    for (const split of [
      evenSplit(orders, ['Guest 1', 'Guest 2', 'Guest 3']),
      byItemSplit(orders, allocations),
    ]) {
      const tickets = [1, 2, 3].map((n) => mustBuild(split, orders, [partyId(n)]));
      assert.deepEqual(tickets.map((t) => t.gross_total), ['3.34', '3.33', '3.33']);
      for (const ticket of tickets) {
        assert.equal(ticket.lines[0]!.qty, '0.3333');
        assert.equal(ticket.lines[0]!.unit_price_gross, '10.00');
      }
    }
  });

  it('even: several seats collected together give one line per dish', () => {
    const orders = ordersOf([dish(0, 1, 10), dish(1, 2, 3.35)]);
    const split = evenSplit(orders, ['Guest 1', 'Guest 2', 'Guest 3']);
    const batch = mustBuild(split, orders, [partyId(2), partyId(3)]);
    assert.equal(batch.party_id, null);
    assert.deepEqual(batch.lines.map((l) => l.qty), ['0.6667', '1.3333']);
    assertBalanced(batch, dueFor(split, [partyId(2), partyId(3)]));

    const everyone = mustBuild(split, orders, [1, 2, 3].map(partyId));
    assert.deepEqual(everyone.lines.map((l) => l.line_gross), ['10.00', '6.70']);
  });

  it('two guests with the same name are told apart by party_id', () => {
    const orders = ordersOf([dish(0, 1, 10), dish(1, 1, 7)]);
    const split = byItemSplit(orders, {
      'dish-0::10': [share(1, 1, 1, { name: 'Ana' })],
      'dish-1::7': [share(2, 1, 1, { name: 'Ana' })],
    });
    assert.equal(mustBuild(split, orders, [partyId(1)]).gross_total, '10.00');
    const second = mustBuild(split, orders, [partyId(2)]);
    assert.equal(second.gross_total, '7.00');
    assert.deepEqual(second.lines.map((l) => l.line_key), ['dish-1::7']);
  });

  it('unclaimed portions are charged to nobody', () => {
    const orders = ordersOf([dish(0, 1, 10), dish(1, 1, 7)]);
    const split = byItemSplit(orders, { 'dish-0::10': [share(1, 1, 3)] });
    const ticket = mustBuild(split, orders, [partyId(1)]);
    assert.equal(ticket.gross_total, '3.33');
    assert.equal(ticket.lines.length, 1);
  });

  it('discount while portions are unclaimed: only the claimed dishes are charged', () => {
    const orders = ordersOf([dish(0, 1, 30), dish(1, 1, 70)]);
    const split = byItemSplit(orders, { 'dish-0::30': [share(1, 1)] }, 10);
    const ticket = mustBuild(split, orders, [partyId(1)]);
    assert.deepEqual([ticket.discount_total, ticket.gross_total], ['3.00', '27.00']);
  });

  it('buffet: adult and child are separate lines, for the table and for one payer', () => {
    const orders = ordersOf([buffet(2, 1, 14.95, 9.5), takeaway(0.5, 3)]);
    const whole = mustBuild(wholeSplit(orders), orders, [partyId(1)]);
    assert.deepEqual(
      whole.lines.map((l) => [l.item_code, l.qty, l.unit_price_gross, l.line_gross, l.vat_rate]),
      [
        ['BFF5C81888A', '2', '14.95', '29.90', '13.00'],
        ['BFF5C81888C', '1', '9.50', '9.50', '13.00'],
        ['TAKEAWAY', '3', '0.50', '1.50', '23.00'],
      ],
    );
    const split = byItemSplit(orders, {
      [`buffet:${BUFFET_ID}`]: [
        share(1, 1, 1, { guestType: 'adult' }),
        share(1, 1, 1, { guestType: 'child' }),
        share(2, 1, 1, { guestType: 'adult' }),
      ],
    });
    assert.deepEqual(
      mustBuild(split, orders, [partyId(1)]).lines.map((l) => [l.item_code, l.line_gross]),
      [
        ['BFF5C81888A', '14.95'],
        ['BFF5C81888C', '9.50'],
      ],
    );
  });

  it('sushi over the free limit: only the charged portions, at the over-limit price', () => {
    const orders = ordersOf([
      buffet(1, 0, 14.95, 9.5),
      {
        ...dish(0, 4, 0),
        per_person_qty_limit: 2,
        over_limit_unit_price: 4.5,
        added_at: '2026-12-25T12:10:00.000Z',
      },
    ]);
    const line = mustBuild(wholeSplit(orders), orders, [partyId(1)]).lines[1]!;
    assert.deepEqual([line.qty, line.unit_price_gross, line.line_gross], ['2', '4.50', '9.00']);
  });

  it('paid, ordered more, paid again: the second ticket has only the new dishes', () => {
    const before = ordersOf([dish(0, 1, 10), dish(1, 1, 4)]);
    const first = mustBuild(wholeSplit(before, 10), before, [partyId(1)]);
    const after = ordersOf([dish(0, 1, 10), dish(1, 1, 4)], [dish(1, 2, 4), dish(2, 1, 1.85)]);
    const split = wholeSplit(after, 10);
    const payments = [payment(partyId(1), first)];
    const second = mustBuild(split, after, [partyId(1)], { prior: [first], payments });
    assert.deepEqual(
      second.lines.map((l) => [l.line_key, l.qty, l.line_before_discount]),
      [
        ['dish-1::4', '2', '8.00'],
        ['dish-2::1.85', '1', '1.85'],
      ],
    );
    assertBalanced(second, dueFor(split, [partyId(1)], payments));
  });

  it('missing item code or VAT rate does not block collection', () => {
    const orders = ordersOf([{ ...dish(0, 1, 10), id: 'unknown', item_code: undefined }]);
    const line = mustBuild(wholeSplit(orders), orders, [partyId(1)]).lines[0]!;
    assert.equal(line.item_code, null);
    assert.equal(line.vat_rate, null);
  });

  it('code and VAT rate added to the menu later fill the ticket; nothing else changes', () => {
    const orders = ordersOf([
      { ...dish(0, 1, 10), id: 'unknown', item_code: undefined },
      dish(1, 2, 4),
      buffet(1, 1, 15, 8),
    ]);
    const collected = mustBuild(wholeSplit(orders, 10), orders, [partyId(1)]).lines;
    const filled = fillInvoiceTicketLines(collected, orders, {
      itemCodeByMenuId: { unknown: '777' },
      vatRates: { ...vatRates, byMenuId: { unknown: 23 } },
    });
    assert.deepEqual(
      filled,
      collected.map((line) =>
        line.item_code ? line : { ...line, item_code: '777', vat_rate: '23.00' },
      ),
    );
  });

  it('mixed tender', () => {
    const orders = ordersOf([dish(0, 1, 10.01)]);
    const ticket = mustBuild(wholeSplit(orders), orders, [partyId(1)], { method: 'MIXED' });
    assert.deepEqual(ticket.payment_lines.map((l) => l.amount), ['5.00', '5.01']);
  });
});

describe('buildCheckoutInvoiceTicket refuses amounts that do not add up', () => {
  const orders = ordersOf([dish(0, 1, 10)]);
  const party = [partyId(1)];

  function errorOf(...args: Parameters<typeof build>): string | null {
    const built = build(...args);
    return built.ok ? null : built.error;
  }

  it('names the reason', () => {
    const split = wholeSplit(orders);
    assert.equal(errorOf(split, orders, []), 'seat_not_found');
    assert.equal(errorOf(split, orders, [partyId(9)]), 'seat_not_found');
    assert.equal(errorOf(split, orders, [...party, ...party]), 'seat_not_found');
    assert.equal(errorOf(split, orders, party, { due: 9.99 }), 'collected_amount_mismatch');
    assert.equal(errorOf(wholeSplit(orders, 100), orders, party), 'nothing_due');
    assert.equal(errorOf(split, ordersOf([dish(0, 2, 10)]), party), 'bill_total_mismatch');
    assert.equal(
      errorOf({ ...split, result: [{ ...split.result[0]!, amount: 9 }] }, orders, party),
      'seat_total_mismatch',
    );
    const wrongBuffet = ordersOf([{ ...buffet(2, 0, 10, 5), price: 19 }]);
    assert.equal(errorOf(wholeSplit(wrongBuffet), wrongBuffet, party), 'buffet_price_mismatch');
  });

  it('payment lines must equal the amount', () => {
    const built = buildCheckoutInvoiceTicket({
      split: wholeSplit(orders),
      orders,
      partyIds: party,
      collectedPayments: [],
      collectedAmount: 10,
      paymentMethod: 'CASH',
      paymentLines: [{ method: 'CASH', amount: '9.99' }],
      itemCodeByMenuId: {},
      vatRates,
    });
    assert.deepEqual(built, { ok: false, error: 'payment_lines_mismatch' });
  });

  it('a dish already on an earlier ticket was removed', () => {
    const both = ordersOf([dish(0, 1, 10), dish(1, 1, 4)]);
    const first = mustBuild(wholeSplit(both), both, party);
    const swapped = ordersOf([dish(0, 1, 10), dish(2, 1, 9)]);
    assert.equal(
      errorOf(wholeSplit(swapped), swapped, party, {
        prior: [first],
        payments: [payment(partyId(1), first)],
      }),
      'prior_tickets_mismatch',
    );
  });
});

describe('buildCheckoutInvoiceTicket and shared dishes', () => {
  it('two guests with one name: the last cent follows party_id, whatever the claim order', () => {
    const orders = ordersOf([buffet(2, 0, 19.95, 10), dish(0, 1, 10)]);
    const ana = { name: 'Ana' };
    const split = byItemSplit(orders, {
      [`buffet:${BUFFET_ID}`]: [1, 2].map((n) => share(n, 1, 1, { ...ana, guestType: 'adult' })),
      'dish-0::10': [share(2, 1, 3, ana), share(1, 1, 3, ana), share(3, 1, 3)],
    });
    split.persons.reverse();
    assert.deepEqual(
      [1, 2, 3].map((n) => mustBuild(split, orders, [partyId(n)]).lines.map((l) => l.line_gross)),
      [['19.95', '3.34'], ['19.95', '3.33'], ['3.33']],
    );
  });

  it('beside a paid half, a whole portion costs twice a half', () => {
    const orders = ordersOf([dish(0, 2, 12)]);
    const split = byItemSplit(orders, {
      'dish-0::12': [share(1, 1, 2, { frozenAmount: 6 }), share(2, 1), share(3, 1, 2)],
    });
    assert.deepEqual(
      [2, 3].map((n) => mustBuild(split, orders, [partyId(n)]).gross_total),
      ['12.00', '6.00'],
    );
  });

  it('a share stored at the wrong price is refused', () => {
    const orders = ordersOf([dish(0, 2, 12)]);
    const split = byItemSplit(orders, {
      'dish-0::12': [share(1, 1, 1, { frozenAmount: 9 }), share(2, 1)],
    });
    assert.deepEqual(build(split, orders, [partyId(1)]), {
      ok: false,
      error: 'line_price_mismatch',
    });
  });
});

/** Repeatable generator (mulberry32): a failing seed can be re-run as is. */
function randomFrom(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  return { int, chance: (p: number) => next() < p, pick: <T>(list: T[]) => list[int(0, list.length - 1)]! };
}
type Random = ReturnType<typeof randomFrom>;

function randomDishes(random: Random, count: number, firstDish = 0): OrderItem[] {
  return Array.from({ length: count }, (_, i) =>
    // One dish always keeps one price, as on a real menu.
    dish(firstDish + i, random.int(1, 4), random.int(50, 4500) / 100),
  );
}

function randomBill(random: Random): OrderItem[] {
  const items = randomDishes(random, random.int(1, 6));
  if (random.chance(0.4)) {
    items.unshift(
      buffet(random.int(1, 4), random.int(0, 3), random.int(900, 2500) / 100, random.int(400, 1200) / 100),
    );
  }
  if (random.chance(0.3)) items.push(takeaway(random.int(10, 150) / 100, random.int(1, 5)));
  return items;
}

/** Hand every portion not in `paid` to one of 6 guests; `skip` leaves some portions unclaimed. */
function claimRest(
  random: Random,
  orders: Order[],
  paid: ByItemLineAllocation,
  options: { skip?: number; sameName?: boolean } = {},
): ByItemLineAllocation {
  const allocations: ByItemLineAllocation = {};
  const people = Array.from({ length: random.int(1, 6) }, (_, i) => i + 1);
  const extra = options.sameName ? { name: 'Ana' } : {};
  for (const spec of buildByItemLineSpecs(buildByItemSplitOrderLines(orders))) {
    const kept = paid[spec.key] ?? [];
    const rows: ByItemConsumerShare[] = [];
    const add = (num: number, den: number, guestType?: 'adult' | 'child') => {
      if (random.chance(options.skip ?? 0)) return;
      const person = random.pick(people);
      const same = rows.find(
        (row) => row.partyId === partyId(person) && row.guestType === guestType,
      );
      if (same) same.qty = addRationals(same.qty, { num, den });
      else rows.push(share(person, num, den, { ...extra, ...(guestType ? { guestType } : {}) }));
    };
    if (spec.mode === 'buffet') {
      for (const guestType of ['adult', 'child'] as const) {
        const heads = guestType === 'adult' ? spec.adults : spec.children;
        const taken = sum(kept.filter((r) => r.guestType === guestType).map((r) => r.qty.num));
        for (let i = taken; i < heads; i += 1) add(1, 1, guestType);
      }
    } else {
      const taken = sumRationals(kept.map((row) => row.qty));
      const left = addRationals(rationalFromNumber(spec.lineQty), {
        num: -taken.num,
        den: taken.den,
      });
      const parts = random.pick([1, 1, 2, 3, 4, 5]);
      for (let i = 0; i < parts; i += 1) {
        if (left.num > 0) add(left.num, left.den * parts);
      }
    }
    const all = [...kept, ...rows.map((row) => ({ ...row, qty: normalizeRational(row.qty) }))];
    if (all.length > 0) allocations[spec.key] = all;
  }
  return allocations;
}

const RATES = [0, 0, 5, 7.5, 10, 15, 33, 50, 99];
const METHODS: BillSyncPaymentMethod[] = ['CASH', 'MULTIBANCO', 'MIXED'];

function assertTicket(
  random: Random,
  split: CheckoutTicketSplit,
  orders: Order[],
  parties: string[],
  label: string,
  prior: { tickets: CheckoutInvoiceTicket[]; payments: SessionCollectedPayment[] } = {
    tickets: [],
    payments: [],
  },
): { ticket: CheckoutInvoiceTicket; gap: number } | null {
  const due = dueFor(split, parties, prior.payments);
  if (due === 0) return null;
  const method = eurosToCents(due) > 1 ? random.pick(METHODS) : 'CASH';
  const built = build(split, orders, parties, {
    due,
    prior: prior.tickets,
    payments: prior.payments,
    method,
  });
  assert.ok(built.ok, `${label}: ${built.ok ? '' : built.error}`);
  return { ticket: built.ticket, gap: assertBalanced(built.ticket, due) };
}

describe('buildCheckoutInvoiceTicket random bills', () => {
  const BILLS = 1500;
  const discounted = (split: CheckoutTicketSplit) =>
    eurosToCents(checkoutPayableAmount(split, split.discount_rate ?? 0));

  function run(label: string, bill: (random: Random, seed: number) => number | void) {
    it(label, () => {
      for (let seed = 1; seed <= BILLS; seed += 1) bill(randomFrom(seed), seed);
    });
  }

  run('whole table, then more dishes, then paid again', (random, seed) => {
    const first = randomBill(random);
    const rate = random.pick(RATES);
    const orders = ordersOf(first);
    const paid = assertTicket(random, wholeSplit(orders, rate), orders, [partyId(1)], `#${seed}`);
    if (!paid) return;
    assert.ok(paid.gap < 0.001);

    const more = ordersOf(first, [
      ...first.filter((item) => item.id.startsWith('dish-') && random.chance(0.4)),
      ...randomDishes(random, random.int(1, 3), 6),
    ]);
    assertTicket(random, wholeSplit(more, rate), more, [partyId(1)], `#${seed} again`, {
      tickets: [paid.ticket],
      payments: [payment(partyId(1), paid.ticket)],
    });
  });

  run('even: one by one, and several seats at once', (random, seed) => {
    const orders = ordersOf(randomBill(random));
    const people = random.int(1, 10);
    const sameName = random.chance(0.3);
    const names = Array.from({ length: people }, (_, i) => (sameName ? 'Ana' : `Guest ${i + 1}`));
    const split = evenSplit(orders, names, random.pick(RATES));
    const seats = names.map((_, i) => partyId(i + 1));
    const alone = random.int(0, people);
    const payments: SessionCollectedPayment[] = [];
    for (const seat of seats.slice(0, alone)) {
      const paid = assertTicket(random, split, orders, [seat], `#${seed}`, { tickets: [], payments });
      if (paid) payments.push(payment(seat, paid.ticket));
    }
    const rest = seats.slice(alone);
    if (rest.length > 0) {
      const due = dueFor(split, rest, payments);
      const paid = assertTicket(random, split, orders, rest, `#${seed} rest`, { tickets: [], payments });
      assert.equal(paid ? cents(paid.ticket.gross_total) : 0, eurosToCents(due));
      if (paid) payments.push(payment(rest[0]!, paid.ticket));
    }
    const collected = sum(payments.map((p) => eurosToCents(p.amount)));
    assert.equal(collected, discounted(split));
  });

  run('by item: pay in any order, claim late, order more, until everything is paid', (random, seed) => {
    const rate = random.pick(RATES);
    const rounds = [randomBill(random)];
    const payments: SessionCollectedPayment[] = [];
    const tickets = new Map<string, CheckoutInvoiceTicket[]>();
    let moreRounds = random.int(0, 2);
    let orders = ordersOf(...rounds);
    let split = byItemSplit(
      orders,
      claimRest(random, orders, {}, { skip: 0.3, sameName: random.chance(0.3) }),
      rate,
    );
    const dues = () => split.result.map((row) => dueFor(split, [row.party_id!], payments));

    for (let step = 0; step < 60; step += 1) {
      const before = dues();
      const open = before.flatMap((due, index) => (due > 0 ? [index] : []));
      if (open.length > 0 && !random.chance(0.15)) {
        const index = random.pick(open);
        const payer = split.result[index]!;
        const paid = assertTicket(random, split, orders, [payer.party_id!], `#${seed}.${step}`, {
          tickets: tickets.get(payer.party_id!) ?? [],
          payments,
        })!;
        payments.push(payment(payer.party_id!, paid.ticket));
        tickets.set(payer.party_id!, [...(tickets.get(payer.party_id!) ?? []), paid.ticket]);
        const specs = buildByItemLineSpecs(buildByItemSplitOrderLines(orders));
        split = {
          ...split,
          persons: buildSplitPersonsFromAllocations(
            stampCollectTicketFrozenAmounts(
              specs,
              buildByItemAllocationsFromPersons(split.persons, specs),
              splitPartyKey(payer.party_id, payer.name),
            ),
          ),
        };
        // Paying changes nobody else, and never leaves the payer owing.
        assert.deepEqual(
          dues(),
          before.map((due, i) => (i === index ? 0 : due)),
          `#${seed}.${step}`,
        );
        continue;
      }
      if (moreRounds > 0) {
        moreRounds -= 1;
        rounds.push([
          ...rounds[0]!.filter((item) => item.id.startsWith('dish-') && random.chance(0.4)),
          ...randomDishes(random, random.int(1, 2), 6 + 2 * moreRounds),
        ]);
      }
      const settled = new Set(
        split.result.filter((_, i) => before[i] === 0).map((row) => row.party_id),
      );
      const claimedBefore = new Map(split.result.map((row) => [row.party_id, row.amount]));
      orders = ordersOf(...rounds);
      const specs = buildByItemLineSpecs(buildByItemSplitOrderLines(orders));
      const paidShares = Object.fromEntries(
        Object.entries(buildByItemAllocationsFromPersons(split.persons, specs)).map(
          ([key, rows]) => [key, rows.filter((row) => row.frozenAmount != null)],
        ),
      );
      split = byItemSplit(
        orders,
        claimRest(random, orders, paidShares, { skip: moreRounds > 0 ? 0.3 : 0 }),
        rate,
        split.result,
      );
      const after = dues();
      split.result.forEach((row, i) => {
        if (settled.has(row.party_id) && row.amount === claimedBefore.get(row.party_id)) {
          assert.equal(after[i], 0, `#${seed}.${step}: a settled guest owes again`);
        }
      });
      if (moreRounds === 0 && after.every((due) => due === 0)) break;
    }
    assert.equal(sum(payments.map((p) => eurosToCents(p.amount))), discounted(split), `#${seed}`);
  });
});

describe('buildConsultaBill', () => {
  const orders = ordersOf(
    [buffet(2, 1, 15.9, 8.95), dish(1, 3, 3.33)],
    [dish(2, 1, 7.77), takeaway(0.5, 2)],
  );
  const catalog = { itemCodeByMenuId: {}, vatRates };

  for (const discountRate of [0, 10, 33.33]) {
    it(`${discountRate}% off: the pre-bill says exactly what the whole-table invoice will say`, () => {
      const total = sumBillableSessionTotal(orders);
      const split: CheckoutTicketSplit = {
        split_mode: 'whole_table', persons: [], total_amount: total, discount_rate: discountRate,
        result: [{ name: 'Total', amount: total, party_id: partyId(1) }],
      };
      const due = checkoutPayableAmount(split as never, discountRate);
      const paid = buildCheckoutInvoiceTicket({
        split, orders, partyIds: [partyId(1)], collectedPayments: [], collectedAmount: due,
        paymentMethod: 'CASH', paymentLines: [{ method: 'CASH', amount: due.toFixed(2) }], ...catalog,
      });
      const before = buildConsultaBill({ orders, discountRate, coupons: [], ...catalog });
      assert.ok(paid.ok && before.ok);
      const { lines, gross_before_discount, discount_total, gross_total } = paid.ticket;
      assert.deepEqual(before.bill, { lines, gross_before_discount, discount_total, gross_total });
    });
  }

  it('buffet price that does not add up is refused, not printed', () => {
    const wrong = ordersOf([{ ...buffet(2, 1, 15.9, 8.95), price: 1 }]);
    const out = buildConsultaBill({ orders: wrong, discountRate: 0, coupons: [], ...catalog });
    assert.equal(out.ok ? null : out.error, 'buffet_price_mismatch');
  });
});

describe('coupons on the ticket', () => {
  // 2 adults × 15.90 + 1 child × 8.95 + 3 × 3.33 (dish-1) + 7.77 (dish-2) = 58.51
  const orders = ordersOf([buffet(2, 1, 15.9, 8.95), dish(1, 3, 3.33)], [dish(2, 1, 7.77)]);
  const catalog = { itemCodeByMenuId: {}, vatRates };
  const coupon = (n: number, reward: CouponReward, discount_eur: number) =>
    ({ ...reward, coupon_id: partyId(700 + n), customer_id: null, customer_name: null, discount_eur }) as BillCoupon;
  const freeDish = coupon(1, { reward_type: 'menu_item', amount: null, reward_payload: { menu_item_id: 'dish-1', qty: 2 } }, 6.66);
  const freeAdult = coupon(2, { reward_type: 'buffet_headcount', amount: null, reward_payload: { side: 'adult', count: 1 } }, 15.9);
  const cash = coupon(3, { reward_type: 'cash', amount: 5, reward_payload: { min_spend_eur: 50 } }, 5);
  const collect = (coupons: BillCoupon[], amount: number, rate = 0) =>
    buildCheckoutInvoiceTicket({
      split: { ...wholeSplit(orders, rate), coupons }, orders, partyIds: [partyId(1)], collectedPayments: [],
      collectedAmount: amount, paymentMethod: 'CASH', paymentLines: [{ method: 'CASH', amount: amount.toFixed(2) }], ...catalog,
    });

  it('dish and headcount coupons stay on their own line, cash is spread over the rest', () => {
    // 58.51 − 6.66 − 15.90 − 5.00 = 30.95
    const out = collect([cash, freeDish, freeAdult], 30.95);
    assert.ok(out.ok);
    const { ticket } = out;
    assert.deepEqual([ticket.gross_before_discount, ticket.discount_total, ticket.gross_total], ['58.51', '27.56', '30.95']);
    assert.deepEqual(ticket.coupons, [
      { coupon_id: cash.coupon_id, amount: 5 },
      { coupon_id: freeDish.coupon_id, amount: 6.66 },
      { coupon_id: freeAdult.coupon_id, amount: 15.9 },
    ]);
    // left after the two: 15.90 / 8.95 / 3.33 / 7.77 (35.95); 5 € by price = 2.21 / 1.25 / 0.46 / 1.08
    assert.deepEqual(ticket.lines.map((line) => line.discount_amount), ['18.11', '1.25', '7.12', '1.08']);
    assert.equal(ticket.lines[0]!.unit_price_gross, '15.90');
  });

  it('the signed pre-bill says exactly what the invoice will say', () => {
    const paid = collect([freeDish, cash], 46.85);
    const before = buildConsultaBill({ orders, discountRate: 0, coupons: [freeDish, cash], ...catalog });
    assert.ok(paid.ok && before.ok);
    const { lines, gross_before_discount, discount_total, gross_total } = paid.ticket;
    assert.deepEqual(before.bill, { lines, gross_before_discount, discount_total, gross_total });
  });

  it('a coupon the bill no longer satisfies: nothing is collected, the pre-bill ignores it', () => {
    const tooBig = coupon(4, { reward_type: 'cash', amount: 5, reward_payload: { min_spend_eur: 60 } }, 0);
    const out = collect([tooBig], 58.51);
    assert.equal(out.ok ? null : out.error, 'coupon_not_satisfied');
    const before = buildConsultaBill({ orders, discountRate: 0, coupons: [tooBig], ...catalog });
    assert.equal(before.ok && before.bill.gross_total, '58.51');
  });

  it('collecting the price without the coupon is refused', () => {
    const out = collect([cash], 58.51);
    assert.equal(out.ok ? null : out.error, 'collected_amount_mismatch');
  });
});

describe('online takeaway invoice tickets', () => {
  const baseOrder = {
    id: '00000000-0000-0000-0000-0000000000aa',
    items_snapshot: [
      {
        menuItemId: 'dish-a',
        name: 'Frango',
        namePt: 'Frango Grelhado',
        nameEn: 'Grilled Chicken',
        nameZh: '烤鸡',
        qty: 2,
        unitPriceEur: 12.5,
        vatRate: 13,
      },
      {
        menuItemId: 'dish-b',
        name: 'Agua',
        namePt: 'Água',
        nameEn: 'Water',
        nameZh: '水',
        qty: 1,
        unitPriceEur: 2,
        vatRate: 13,
      },
    ],
    packaging_fee_eur: 1.5,
    total_eur: 28.5,
    created_at: '2027-01-02T12:00:00.000Z',
  };

  it('builds dish and TAKEAWAY packaging fee lines from catalog, ignoring snapshot vatRate', () => {
    const out = buildOnlineTakeawayInvoiceTicket({
      order: baseOrder,
      paymentMethod: 'MIXED',
      paymentLines: [
        { method: 'MULTIBANCO', amount: '20.00' },
        { method: 'CASH', amount: '8.50' },
      ],
      itemCodeByMenuId: { 'dish-a': 'P01' },
      vatRates: {
        byMenuId: { 'dish-a': 13 },
        byBuffetId: {},
        takeaway: 23,
      },
    });
    assert.ok(out.ok);
    assert.equal(out.ticket.gross_before_discount, '28.50');
    assert.equal(out.ticket.discount_total, '0.00');
    assert.equal(out.ticket.gross_total, '28.50');
    assert.deepEqual(
      out.ticket.lines.map((l) => [l.item_code, l.name, l.qty, l.vat_rate, l.line_gross]),
      [
        ['P01', 'Frango Grelhado', '2', '13.00', '25.00'],
        [null, 'Água', '1', null, '2.00'],
        ['TAKEAWAY', 'TAKE AWAY (PAGA À PARTE).', '1', '23.00', '1.50'],
      ],
    );
  });

  it('rejects total mismatch and payment lines mismatch', () => {
    const mismatch = buildOnlineTakeawayInvoiceTicket({
      order: { ...baseOrder, total_eur: 29 },
      paymentMethod: 'CASH',
      paymentLines: [{ method: 'CASH', amount: '29.00' }],
      itemCodeByMenuId: {},
      vatRates: { byMenuId: {}, byBuffetId: {}, takeaway: 23 },
    });
    assert.equal(mismatch.ok ? null : mismatch.error, 'bill_total_mismatch');

    const badTender = buildOnlineTakeawayInvoiceTicket({
      order: baseOrder,
      paymentMethod: 'CASH',
      paymentLines: [{ method: 'CASH', amount: '28.00' }],
      itemCodeByMenuId: {},
      vatRates: { byMenuId: {}, byBuffetId: {}, takeaway: 23 },
    });
    assert.equal(badTender.ok ? null : badTender.error, 'payment_lines_mismatch');
  });

  it('applies menu_item coupon strictly to the dish line with 0 discount on packaging', () => {
    const out = buildOnlineTakeawayInvoiceTicket({
      order: {
        ...baseOrder,
        coupon: {
          reward_type: 'menu_item',
          amount: null,
          reward_payload: { menu_item_id: 'dish-b', qty: 1 },
        },
        coupon_amount: 2,
        total_eur: 26.5,
      },
      paymentMethod: 'CASH',
      paymentLines: [{ method: 'CASH', amount: '26.50' }],
      itemCodeByMenuId: { 'dish-a': 'P01', 'dish-b': 'B01' },
      vatRates: { byMenuId: { 'dish-a': 13, 'dish-b': 23 }, byBuffetId: {}, takeaway: 23 },
    });
    assert.ok(out.ok);
    assert.equal(out.ticket.gross_before_discount, '28.50');
    assert.equal(out.ticket.discount_total, '2.00');
    assert.equal(out.ticket.gross_total, '26.50');
    assert.deepEqual(
      out.ticket.lines.map((l) => [l.item_code, l.discount_amount, l.line_gross]),
      [
        ['P01', '0.00', '25.00'],
        ['B01', '2.00', '0.00'],
        ['TAKEAWAY', '0.00', '1.50'],
      ],
    );
  });

  it('spreads cash coupon over food lines only and leaves packaging fee undiscounted', () => {
    const out = buildOnlineTakeawayInvoiceTicket({
      order: {
        ...baseOrder,
        coupon: {
          reward_type: 'cash',
          amount: 5.4,
          reward_payload: {},
        },
        coupon_amount: 5.4,
        total_eur: 23.1,
      },
      paymentMethod: 'CASH',
      paymentLines: [{ method: 'CASH', amount: '23.10' }],
      itemCodeByMenuId: { 'dish-a': 'P01', 'dish-b': 'B01' },
      vatRates: { byMenuId: { 'dish-a': 13, 'dish-b': 23 }, byBuffetId: {}, takeaway: 23 },
    });
    assert.ok(out.ok);
    assert.equal(out.ticket.gross_before_discount, '28.50');
    assert.equal(out.ticket.discount_total, '5.40');
    assert.equal(out.ticket.gross_total, '23.10');
    assert.deepEqual(
      out.ticket.lines.map((l) => [l.item_code, l.discount_amount, l.line_gross]),
      [
        ['P01', '5.00', '20.00'],
        ['B01', '0.40', '1.60'],
        ['TAKEAWAY', '0.00', '1.50'],
      ],
    );
  });

  it('rejects buffet_headcount coupon and cash coupon that would rely on packaging fee', () => {
    const buffet = buildOnlineTakeawayInvoiceTicket({
      order: {
        ...baseOrder,
        coupon: {
          reward_type: 'buffet_headcount',
          amount: null,
          reward_payload: { side: 'adult', count: 1 },
        },
        coupon_amount: 10,
        total_eur: 18.5,
      },
      paymentMethod: 'CASH',
      paymentLines: [{ method: 'CASH', amount: '18.50' }],
      itemCodeByMenuId: {},
      vatRates: { byMenuId: {}, byBuffetId: {}, takeaway: 23 },
    });
    assert.equal(buffet.ok ? null : buffet.error, 'coupon_not_satisfied');

    const paddedByPackaging = buildOnlineTakeawayInvoiceTicket({
      order: {
        ...baseOrder,
        coupon: {
          reward_type: 'cash',
          amount: 27,
          reward_payload: {},
        },
        coupon_amount: 27,
        total_eur: 1.5,
      },
      paymentMethod: 'CASH',
      paymentLines: [{ method: 'CASH', amount: '1.50' }],
      itemCodeByMenuId: {},
      vatRates: { byMenuId: {}, byBuffetId: {}, takeaway: 23 },
    });
    assert.equal(paddedByPackaging.ok ? null : paddedByPackaging.error, 'coupon_not_satisfied');
  });
});
