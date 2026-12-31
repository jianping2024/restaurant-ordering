import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  activeSessionOrderScope,
  activeSessionOrdersOrFilter,
  chunkForPostgrestIn,
  fetchInPostgrestChunks,
  loadOrdersForActiveKitchenBoard,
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

test('loadOrdersForActiveWaiterBoardSessions skips RPC when no active sessions', async () => {
  let called = false;
  const fakeAdmin = {
    rpc() {
      called = true;
      return Promise.resolve({ data: [], error: null });
    },
  } as unknown as SupabaseClient;

  const orders = await loadOrdersForActiveWaiterBoardSessions(fakeAdmin, 'rest-1', []);
  assert.deepEqual(orders, []);
  assert.equal(called, false);
});

test('loadOrdersForActiveWaiterBoardSessions calls load_active_board_orders RPC and filters active sessions', async () => {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const fakeAdmin = {
    rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args });
      return Promise.resolve({
        data: [
          { id: 'ord-active', session_id: 'sess-1', table_id: 't1', status: 'pending' },
          { id: 'ord-orphan', session_id: null, table_id: 't1', status: 'done' },
          { id: 'ord-stale', session_id: 'sess-closed', table_id: 't2', status: 'pending' },
        ],
        error: null,
      });
    },
  } as unknown as SupabaseClient;

  const orders = await loadOrdersForActiveWaiterBoardSessions(fakeAdmin, 'rest-1', [
    { id: 'sess-1', table_id: 't1', opened_at: '2026-12-31T18:00:00Z', status: 'open' },
  ]);

  assert.deepEqual(calls, [
    {
      fn: 'load_active_board_orders',
      args: { p_restaurant_id: 'rest-1', p_include_orphans: true },
    },
  ]);
  assert.deepEqual(
    orders.map((o) => o.id),
    ['ord-active', 'ord-orphan'],
  );
});

test('loadOrdersForActiveKitchenBoard calls load_active_board_orders RPC without orphans', async () => {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const fakeAdmin = {
    rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args });
      return Promise.resolve({
        data: [{ id: 'ord-1', session_id: 'sess-1', table_id: 't1', status: 'cooking' }],
        error: null,
      });
    },
  } as unknown as SupabaseClient;

  const orders = await loadOrdersForActiveKitchenBoard(fakeAdmin, 'rest-1');
  assert.deepEqual(calls, [
    {
      fn: 'load_active_board_orders',
      args: { p_restaurant_id: 'rest-1', p_include_orphans: false },
    },
  ]);
  assert.equal(orders.length, 1);
});

test('fetchInPostgrestChunks skips empty, dedupes, chunks, merges, and propagates error', async () => {
  const emptyRes = await fetchInPostgrestChunks([], async () => {
    throw new Error('should not run');
  });
  assert.deepEqual(emptyRes, { data: [], error: null });

  const ids = Array.from({ length: 120 }, (_, i) => `id-${i}`);
  ids.push('id-0', '');
  const chunkSizes: number[] = [];
  const mergedRes = await fetchInPostgrestChunks(ids, async (chunk) => {
    chunkSizes.push(chunk.length);
    return { data: chunk.map((id) => ({ id })), error: null };
  });
  assert.deepEqual(chunkSizes, [50, 50, 20]);
  assert.equal(mergedRes.error, null);
  assert.equal(mergedRes.data.length, 120);

  const errRes = await fetchInPostgrestChunks(ids, async (chunk) =>
    chunk[0] === 'id-50'
      ? { data: null, error: { message: 'chunk_failed' } }
      : { data: [{ id: chunk[0] }], error: null },
  );
  assert.deepEqual(errRes, { data: [], error: { message: 'chunk_failed' } });
});
