import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AUDIT_EVENT } from '@/lib/audit/types';
import { decrementOrderItemWithAudit } from '@/lib/order-item-void/decrement-order-item.service';
import type { OrderItem } from '@/types';

const baseItem = (overrides: Partial<OrderItem> = {}): OrderItem => ({
  id: 'item-1',
  name: 'Cola',
  name_pt: 'Cola',
  qty: 2,
  price: 2.5,
  emoji: '🥤',
  item_status: 'pending',
  ...overrides,
});

type AbnormalRowCapture = Record<string, unknown>;

type MockAdmin = SupabaseClient & {
  auditEvents: string[];
  abnormalInserts: number;
  abnormalRows: AbnormalRowCapture[];
};

function mockAdmin(sessionOrders: Array<{ id: string; items: OrderItem[]; status: string }> = []): MockAdmin {
  const state = {
    auditEvents: [] as string[],
    abnormalInserts: 0,
    abnormalRows: [] as AbnormalRowCapture[],
  };
  const admin = {
    get auditEvents() {
      return state.auditEvents;
    },
    get abnormalInserts() {
      return state.abnormalInserts;
    },
    get abnormalRows() {
      return state.abnormalRows;
    },
    from(table: string) {
      if (table === 'orders') {
        return {
          select() {
            const chain = {
              eq() {
                return chain;
              },
              then(resolve: (value: { data: typeof sessionOrders; error: null }) => void) {
                resolve({ data: sessionOrders, error: null });
              },
            };
            return chain;
          },
          update(payload: Record<string, unknown>) {
            return {
              eq() {
                return this;
              },
              select() {
                return {
                  async maybeSingle() {
                    return {
                      data: {
                        id: 'order-1',
                        session_id: 'sess-1',
                        table_id: 'table-1',
                        display_name: 'A2',
                        items: payload.items,
                        status: payload.status,
                        total_amount: payload.total_amount,
                      },
                      error: null,
                    };
                  },
                };
              },
            };
          },
        };
      }
      if (table === 'operation_logs') {
        return {
          insert(row: { action_type: string }) {
            state.auditEvents.push(row.action_type);
            return {
              select() {
                return {
                  async maybeSingle() {
                    return { data: { id: 'log-1' }, error: null };
                  },
                };
              },
            };
          },
        };
      }
      if (table === 'bill_splits') {
        // Individual-claim guard: a session with no plan yet claims nothing.
        const chain = {
          select: () => chain,
          eq: () => chain,
          in: () => chain,
          order: () => chain,
          limit: () => chain,
          async maybeSingle() {
            return { data: null, error: null };
          },
        };
        return chain;
      }
      if (table === 'abnormal_operations') {
        return {
          insert(row: AbnormalRowCapture) {
            state.abnormalInserts += 1;
            state.abnormalRows.push(row);
            return {
              select() {
                return {
                  async maybeSingle() {
                    return { data: { id: 'abn-1' }, error: null };
                  },
                };
              },
            };
          },
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
  };
  return admin as unknown as MockAdmin;
}

async function flushAudit(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
}

describe('decrementOrderItemWithAudit', () => {
  const actor = {
    kind: 'frontdesk' as const,
    userId: 'user-1',
    displayName: 'Frontdesk',
  };

  it('rejects when menu decrement is not allowed', async () => {
    const admin = mockAdmin();

    const result = await decrementOrderItemWithAudit({
      admin,
      restaurantId: 'rest-1',
      actor,
      orderId: 'order-1',
      existing: {
        items: [baseItem()],
        updated_at: '2026-01-01T00:00:00.000Z',
        status: 'pending',
      },
      itemIndex: 0,
      menuDecrementAllowed: false,
    });

    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.code, 'menu_decrement_not_allowed');
    await flushAudit();
    assert.equal(admin.auditEvents.length, 0);
  });

  it('writes ITEM_QTY_DECREMENTED and ITEM_DELETED abnormal row for charged dish qty decrement', async () => {
    const admin = mockAdmin();

    const result = await decrementOrderItemWithAudit({
      admin,
      restaurantId: 'rest-1',
      actor,
      orderId: 'order-1',
      existing: {
        items: [baseItem()],
        updated_at: '2026-01-01T00:00:00.000Z',
        session_id: 'sess-1',
        table_id: 'table-1',
        display_name: 'A2',
        status: 'pending',
      },
      itemIndex: 0,
      menuDecrementAllowed: true,
    });

    assert.equal(result.ok, true);
    assert.equal(result.ok && result.outcome, 'decremented');
    assert.deepEqual(admin.auditEvents, [AUDIT_EVENT.ITEM_QTY_DECREMENTED]);
    assert.equal(admin.abnormalInserts, 1);
    assert.equal(admin.abnormalRows[0]?.type, 'ITEM_DELETED');
    assert.equal(admin.abnormalRows[0]?.risk_level, 'LOW');
    assert.equal(admin.abnormalRows[0]?.amount_impact, 2.5);
    assert.equal(admin.abnormalRows[0]?.reason, 'qty_adjustment');
  });

  it('writes abnormal row with MEDIUM risk when voiding a cooking charged dish without reason', async () => {
    const admin = mockAdmin();

    const result = await decrementOrderItemWithAudit({
      admin,
      restaurantId: 'rest-1',
      actor,
      orderId: 'order-1',
      existing: {
        items: [baseItem({ qty: 1, item_status: 'cooking' })],
        updated_at: '2026-01-01T00:00:00.000Z',
        status: 'cooking',
      },
      itemIndex: 0,
      menuDecrementAllowed: true,
    });

    assert.equal(result.ok, true);
    assert.equal(result.ok && result.outcome, 'voided');
    assert.deepEqual(admin.auditEvents, [AUDIT_EVENT.ITEM_QTY_DECREMENTED]);
    assert.equal(admin.abnormalInserts, 1);
    assert.equal(admin.abnormalRows[0]?.type, 'ITEM_DELETED');
    assert.equal(admin.abnormalRows[0]?.risk_level, 'MEDIUM');
    assert.equal(admin.abnormalRows[0]?.reason, 'qty_adjustment');
  });

  it('skips abnormal row for free (€0) buffet-included dish', async () => {
    const admin = mockAdmin();

    const result = await decrementOrderItemWithAudit({
      admin,
      restaurantId: 'rest-1',
      actor,
      orderId: 'order-1',
      existing: {
        items: [baseItem({ price: 0, qty: 2 })],
        updated_at: '2026-01-01T00:00:00.000Z',
        status: 'pending',
      },
      itemIndex: 0,
      menuDecrementAllowed: true,
    });

    assert.equal(result.ok, true);
    await flushAudit();
    assert.deepEqual(admin.auditEvents, [AUDIT_EVENT.ITEM_QTY_DECREMENTED]);
    assert.equal(admin.abnormalInserts, 0);
  });

  it('skips abnormal row for takeaway and packaging charge lines', async () => {
    for (const kind of ['takeaway', 'packaging'] as const) {
      const admin = mockAdmin();
      const result = await decrementOrderItemWithAudit({
        admin,
        restaurantId: 'rest-1',
        actor,
        orderId: 'order-1',
        existing: {
          items: [baseItem({ kind, price: 3, qty: 1 })],
          updated_at: '2026-01-01T00:00:00.000Z',
          status: 'pending',
        },
        itemIndex: 0,
        menuDecrementAllowed: true,
      });

      assert.equal(result.ok, true);
      await flushAudit();
      assert.deepEqual(admin.auditEvents, [AUDIT_EVENT.ITEM_QTY_DECREMENTED]);
      assert.equal(admin.abnormalInserts, 0);
    }
  });

  it('writes abnormal row for sushi limited dish only when over free allowance', async () => {
    const buffetBase: OrderItem = {
      id: 'buffet-1',
      kind: 'buffet_base',
      buffet_id: 'b-1',
      name: 'Buffet',
      qty: 1,
      price: 20,
      adult_count: 1,
      child_count: 0,
      item_status: 'done',
    };
    const overageDish = baseItem({
      id: 'salmon-1',
      price: 0,
      qty: 2,
      per_person_qty_limit: 1,
      over_limit_unit_price: 4.5,
    });
    const overageAdmin = mockAdmin([
      { id: 'order-1', status: 'pending', items: [buffetBase, overageDish] },
    ]);

    const overageRes = await decrementOrderItemWithAudit({
      admin: overageAdmin,
      restaurantId: 'rest-1',
      actor,
      orderId: 'order-1',
      existing: {
        items: [buffetBase, overageDish],
        updated_at: '2026-01-01T00:00:00.000Z',
        session_id: 'sess-1',
        status: 'pending',
      },
      itemIndex: 1,
      menuDecrementAllowed: true,
    });

    assert.equal(overageRes.ok, true);
    assert.equal(overageAdmin.abnormalInserts, 1);
    assert.equal(overageAdmin.abnormalRows[0]?.amount_impact, 4.5);

    const withinLimitDish = baseItem({
      id: 'salmon-1',
      price: 0,
      qty: 1,
      per_person_qty_limit: 1,
      over_limit_unit_price: 4.5,
    });
    const freeAdmin = mockAdmin([
      { id: 'order-1', status: 'pending', items: [buffetBase, withinLimitDish] },
    ]);

    const freeRes = await decrementOrderItemWithAudit({
      admin: freeAdmin,
      restaurantId: 'rest-1',
      actor,
      orderId: 'order-1',
      existing: {
        items: [buffetBase, withinLimitDish],
        updated_at: '2026-01-01T00:00:00.000Z',
        session_id: 'sess-1',
        status: 'pending',
      },
      itemIndex: 1,
      menuDecrementAllowed: true,
    });

    assert.equal(freeRes.ok, true);
    await flushAudit();
    assert.equal(freeAdmin.abnormalInserts, 0);
  });
});
