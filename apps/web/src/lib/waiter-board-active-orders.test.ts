import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  activeSessionOrderScope,
  activeSessionOrdersOrFilter,
  chunkForPostgrestIn,
  loadOrdersForActiveWaiterBoardSessions,
  POSTGREST_IN_CHUNK_SIZE,
} from '@/lib/waiter-board-active-orders';

test('activeSessionOrderScope returns null when no active sessions', () => {
  assert.equal(activeSessionOrderScope([]), null);
});

test('activeSessionOrderScope collects session and table ids', () => {
  const scope = activeSessionOrderScope([
    {
      id: 'sess-1',
      table_id: 'table-a',
      opened_at: '2026-01-01T12:00:00Z',
      status: 'open',
    },
    {
      id: 'sess-2',
      table_id: 'table-b',
      opened_at: '2026-01-01T12:05:00Z',
      status: 'billing',
    },
  ]);
  assert.deepEqual(scope, {
    activeSessionIds: ['sess-1', 'sess-2'],
    activeTableIds: ['table-a', 'table-b'],
  });
});

test('activeSessionOrdersOrFilter includes session and orphan table clauses', () => {
  const filter = activeSessionOrdersOrFilter({
    activeSessionIds: ['sess-1'],
    activeTableIds: ['table-a'],
  });
  assert.match(filter, /session_id\.in\.\(sess-1\)/);
  assert.match(filter, /table_id\.in\.\(table-a\)/);
  assert.match(filter, /session_id\.is\.null/);
});

test('chunkForPostgrestIn splits arrays into bounded chunks', () => {
  assert.deepEqual(chunkForPostgrestIn([]), []);
  assert.deepEqual(chunkForPostgrestIn([1, 2, 3], 2), [[1, 2], [3]]);
  assert.deepEqual(chunkForPostgrestIn([1, 2, 3, 4], 2), [[1, 2], [3, 4]]);
  assert.equal(POSTGREST_IN_CHUNK_SIZE, 50);
});

test('loadOrdersForActiveWaiterBoardSessions chunks 120 open sessions, dedupes, and sorts desc', async () => {
  const sessions = Array.from({ length: 120 }, (_, i) => ({
    id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    table_id: `10000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    opened_at: '2026-12-31T18:00:00Z',
    status: 'open' as const,
  }));

  const orFilters: string[] = [];
  const fakeAdmin = {
    from() {
      let chunkIdx = 0;
      const builder = {
        select() { return builder; },
        eq() { return builder; },
        in() { return builder; },
        order() { return builder; },
        or(expr: string) {
          chunkIdx = orFilters.length;
          orFilters.push(expr);
          return Promise.resolve({
            data: [
              // Duplicate orphan row returned across chunks should be deduped.
              {
                id: 'ord-orphan',
                session_id: null,
                table_id: sessions[0].table_id,
                status: 'pending',
                updated_at: '2026-12-31T19:00:00Z',
              },
              {
                id: `ord-chunk-${chunkIdx}`,
                session_id: sessions[chunkIdx * 50].id,
                table_id: sessions[chunkIdx * 50].table_id,
                status: 'pending',
                updated_at: `2026-12-31T19:0${chunkIdx + 1}:00Z`,
              },
            ],
            error: null,
          });
        },
      };
      return builder;
    },
  } as unknown as SupabaseClient;

  const orders = await loadOrdersForActiveWaiterBoardSessions(fakeAdmin, 'rest-1', sessions);

  assert.equal(orFilters.length, 3);
  for (const expr of orFilters) {
    assert.ok(encodeURIComponent(expr).length < 4500, `chunk filter too long: ${encodeURIComponent(expr).length}`);
  }
  assert.deepEqual(
    orders.map((o) => o.id),
    ['ord-chunk-2', 'ord-chunk-1', 'ord-chunk-0', 'ord-orphan'],
  );
});
