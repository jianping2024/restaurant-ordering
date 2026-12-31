import { NextResponse } from 'next/server';
import { AUDIT_EVENT, loadStaffAuditActor, scheduleRecordAudit } from '@/lib/audit';
import { staffAuthFromRequest } from '@/lib/staff-api-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { parseTableIdParam, tableIdsEqual } from '@/lib/restaurant-tables';
import { tableInActiveCheckout, sessionBillingResponse } from '@/lib/waiter-session-guard';
import { fetchWaiterTablePageModel } from '@/lib/staff-board';
import type { PermissionKey } from '@/lib/permissions/registry';

export const runtime = 'nodejs';

export async function POST(
  req: Request,
  { params }: { params: { slug: string } },
) {
  const slug = params.slug;
  if (!slug) {
    return NextResponse.json({ error: 'missing_slug' }, { status: 400 });
  }

  let body: { action?: unknown; from_table_id?: unknown; to_table_id?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  const action = body.action;
  const fromTableId = parseTableIdParam(body.from_table_id);
  const toTableId = parseTableIdParam(body.to_table_id);

  if (action !== 'transfer' && action !== 'merge') {
    return NextResponse.json({ error: 'invalid_action' }, { status: 400 });
  }
  if (!fromTableId || !toTableId || tableIdsEqual(fromTableId, toTableId)) {
    return NextResponse.json({ error: 'invalid_tables' }, { status: 400 });
  }

  const permission: PermissionKey =
    action === 'transfer' ? 'tables.transfer' : 'tables.merge';
  const ctx = await staffAuthFromRequest(req, slug, permission);
  if (!ctx) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return NextResponse.json({ error: 'server_misconfigured' }, { status: 503 });
  }

  if (action === 'merge') {
    const [fromCheckout, toCheckout] = await Promise.all([
      tableInActiveCheckout(admin, ctx.restaurant_id, fromTableId),
      tableInActiveCheckout(admin, ctx.restaurant_id, toTableId),
    ]);
    if (fromCheckout || toCheckout) {
      return sessionBillingResponse();
    }
  } else if (await tableInActiveCheckout(admin, ctx.restaurant_id, fromTableId)) {
    // billing session OR an active checkout request (individual checkout never enters billing).
    return sessionBillingResponse();
  }

  const { data: rpcResult, error } =
    action === 'transfer'
      ? await admin.rpc('transfer_table_session', {
          p_restaurant_id: ctx.restaurant_id,
          p_from_table_id: fromTableId,
          p_to_table_id: toTableId,
          p_operator_user_id: ctx.user_id,
        })
      : await admin.rpc('merge_table_sessions', {
          p_restaurant_id: ctx.restaurant_id,
          p_source_table_id: fromTableId,
          p_target_table_id: toTableId,
          p_operator_user_id: ctx.user_id,
        });

  if (error) {
    // One table, one buffet: merge refuses two different packages (incl. one side without).
    if (action === 'merge' && /buffet_mismatch|multiple buffet types/.test(error.message)) {
      return NextResponse.json({ error: 'buffet_mismatch' }, { status: 409 });
    }
    if (action === 'merge' && /merge_after_payment/.test(error.message)) {
      return NextResponse.json({ error: 'merge_after_payment' }, { status: 409 });
    }
    return NextResponse.json(
      { error: 'rpc_failed', message: error.message },
      { status: 400 },
    );
  }

  const sessionId = typeof rpcResult === 'string' ? rpcResult : String(rpcResult ?? '');
  const { data: nameRows } = await admin
    .from('restaurant_tables')
    .select('id, display_name')
    .eq('restaurant_id', ctx.restaurant_id)
    .in('id', [fromTableId, toTableId]);
  const nameById = new Map(
    (nameRows || []).map((row) => [
      row.id as string,
      (typeof row.display_name === 'string' && row.display_name.trim()) || '—',
    ]),
  );
  const actor = await loadStaffAuditActor(admin, {
    restaurantId: ctx.restaurant_id,
    userId: ctx.user_id,
    role: ctx.role,
    fallbackEmail: ctx.user_email,
  });
  if (sessionId && action === 'transfer') {
    scheduleRecordAudit(admin, AUDIT_EVENT.TABLE_TRANSFERRED, {
      restaurantId: ctx.restaurant_id,
      actor,
      context: {
        sessionId,
        fromTableName: nameById.get(fromTableId) || '—',
        toTableName: nameById.get(toTableId) || '—',
      },
    });
  } else if (sessionId && action === 'merge') {
    scheduleRecordAudit(admin, AUDIT_EVENT.TABLE_MERGED, {
      restaurantId: ctx.restaurant_id,
      actor,
      context: {
        sessionId,
        sourceTableName: nameById.get(fromTableId) || '—',
        targetTableName: nameById.get(toTableId) || '—',
      },
    });
  }

  const model = await fetchWaiterTablePageModel(admin, ctx.restaurant_id, toTableId);
  if (!model?.detail.table) {
    return NextResponse.json({ error: 'target_table_not_found' }, { status: 404 });
  }

  return NextResponse.json({ ok: true, session_id: rpcResult, model });
}
