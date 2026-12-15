import { NextResponse } from 'next/server';
import { requirePlatformAdminRole } from '@/lib/platform-auth';
import { writePlatformAudit } from '@/lib/platform-audit';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeUuidList(value: unknown): string[] | null {
  if (value === undefined) return null;
  if (!Array.isArray(value)) return null;
  return Array.from(
    new Set(
      value.filter((v): v is string => typeof v === 'string' && UUID_RE.test(v.trim())).map((v) => v.trim()),
    ),
  );
}

export async function PATCH(
  req: Request,
  context: { params: { userId: string } },
) {
  const { ctx, error, admin } = await requirePlatformAdminRole('admin');
  if (error || !ctx || !admin) return error!;

  const userId = (context.params.userId || '').trim();
  if (!UUID_RE.test(userId)) {
    return NextResponse.json({ error: 'invalid_user_id' }, { status: 400 });
  }

  let body: {
    displayName?: string;
    disabled?: boolean;
    restaurantIds?: unknown;
    newPassword?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  const { data: existing, error: fetchError } = await admin
    .from('chain_owner_accounts')
    .select('id, user_id, display_name, disabled_at')
    .eq('user_id', userId)
    .maybeSingle();

  if (fetchError) {
    return NextResponse.json({ error: 'lookup_failed', detail: fetchError.message }, { status: 500 });
  }
  if (!existing) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }

  // 1) Optional password reset
  if (typeof body.newPassword === 'string' && body.newPassword.length > 0) {
    if (body.newPassword.length < 8) {
      return NextResponse.json({ error: 'password_too_short' }, { status: 400 });
    }
    const { error: pwError } = await admin.auth.admin.updateUserById(userId, {
      password: body.newPassword,
    });
    if (pwError) {
      return NextResponse.json({ error: 'password_reset_failed', detail: pwError.message }, { status: 400 });
    }
  }

  // 2) Update account profile / status
  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (typeof body.displayName === 'string' && body.displayName.trim()) {
    updates.display_name = body.displayName.trim();
  }
  if (typeof body.disabled === 'boolean') {
    updates.disabled_at = body.disabled ? new Date().toISOString() : null;
  }

  const { error: updateError } = await admin
    .from('chain_owner_accounts')
    .update(updates)
    .eq('user_id', userId);

  if (updateError) {
    return NextResponse.json({ error: 'update_failed', detail: updateError.message }, { status: 500 });
  }

  // 3) Declaratively sync bound restaurantIds (diff add / remove)
  const nextRestaurantIds = normalizeUuidList(body.restaurantIds);
  let addedIds: string[] = [];
  let removedIds: string[] = [];

  if (nextRestaurantIds !== null) {
    const { data: currentRows, error: currentError } = await admin
      .from('chain_owner_restaurants')
      .select('restaurant_id')
      .eq('owner_user_id', userId);

    if (currentError) {
      return NextResponse.json(
        { error: 'bindings_read_failed', detail: currentError.message },
        { status: 500 },
      );
    }

    const currentSet = new Set((currentRows ?? []).map((r) => r.restaurant_id));
    const nextSet = new Set(nextRestaurantIds);

    addedIds = nextRestaurantIds.filter((id) => !currentSet.has(id));
    removedIds = Array.from(currentSet).filter((id) => !nextSet.has(id));

    if (addedIds.length > 0) {
      const { error: addError } = await admin.from('chain_owner_restaurants').insert(
        addedIds.map((restaurantId) => ({
          owner_user_id: userId,
          restaurant_id: restaurantId,
          created_by: ctx.userId,
        })),
      );
      if (addError) {
        return NextResponse.json(
          { error: 'bindings_add_failed', detail: addError.message },
          { status: 500 },
        );
      }
    }

    if (removedIds.length > 0) {
      const { error: delError } = await admin
        .from('chain_owner_restaurants')
        .delete()
        .eq('owner_user_id', userId)
        .in('restaurant_id', removedIds);
      if (delError) {
        return NextResponse.json(
          { error: 'bindings_remove_failed', detail: delError.message },
          { status: 500 },
        );
      }
    }
  }

  await writePlatformAudit(admin, {
    actorUserId: ctx.userId,
    action: 'chain_owner.update',
    targetType: 'chain_owner_account',
    targetId: existing.id,
    metadata: {
      userId,
      disabled: typeof body.disabled === 'boolean' ? body.disabled : undefined,
      passwordReset: typeof body.newPassword === 'string' && body.newPassword.length > 0,
      addedIds,
      removedIds,
    },
  });

  return NextResponse.json({
    ok: true,
    userId,
    addedIds,
    removedIds,
  });
}
