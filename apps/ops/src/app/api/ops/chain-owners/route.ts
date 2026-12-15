import { NextResponse } from 'next/server';
import {
  buildChainOwnerAuthEmail,
  loadStaffIdentityByLoginName,
  validateChainOwnerLoginName,
} from '@mesa/shared';
import { fetchUserEmailsMap } from '@/lib/ops-user-lookup';
import { requirePlatformAdminRole } from '@/lib/platform-auth';
import { writePlatformAudit } from '@/lib/platform-audit';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeUuidList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(
    new Set(
      value
        .filter((v): v is string => typeof v === 'string' && UUID_RE.test(v.trim()))
        .map((v) => v.trim()),
    ),
  );
}

export async function GET() {
  const { ctx, error, admin } = await requirePlatformAdminRole('admin');
  if (error || !ctx || !admin) return error!;

  const [ownersRes, bindingsRes, restaurantsRes] = await Promise.all([
    admin
      .from('chain_owner_accounts')
      .select('id, user_id, login_name, display_name, disabled_at, created_at, updated_at')
      .order('created_at', { ascending: true }),
    admin
      .from('chain_owner_restaurants')
      .select('owner_user_id, restaurant_id, created_at'),
    admin
      .from('restaurants')
      .select('id, name, slug, deployment_mode, suspended_at')
      .order('name', { ascending: true }),
  ]);

  if (ownersRes.error) {
    return NextResponse.json({ error: 'list_owners_failed', detail: ownersRes.error.message }, { status: 500 });
  }
  if (bindingsRes.error) {
    return NextResponse.json({ error: 'list_bindings_failed', detail: bindingsRes.error.message }, { status: 500 });
  }
  if (restaurantsRes.error) {
    return NextResponse.json(
      { error: 'list_restaurants_failed', detail: restaurantsRes.error.message },
      { status: 500 },
    );
  }

  const ownerRows = ownersRes.data ?? [];
  const emailMap = await fetchUserEmailsMap(
    admin,
    ownerRows.map((row) => row.user_id),
  );

  const bindingsByOwner = new Map<string, string[]>();
  for (const b of bindingsRes.data ?? []) {
    const list = bindingsByOwner.get(b.owner_user_id) ?? [];
    list.push(b.restaurant_id);
    bindingsByOwner.set(b.owner_user_id, list);
  }

  return NextResponse.json({
    owners: ownerRows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      loginName: row.login_name ?? null,
      email: emailMap.get(row.user_id) ?? null,
      displayName: row.display_name,
      disabledAt: row.disabled_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      restaurantIds: bindingsByOwner.get(row.user_id) ?? [],
    })),
    restaurants: (restaurantsRes.data ?? []).map((r) => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      deploymentMode: r.deployment_mode,
      suspendedAt: r.suspended_at,
    })),
  });
}

export async function POST(req: Request) {
  const { ctx, error, admin } = await requirePlatformAdminRole('admin');
  if (error || !ctx || !admin) return error!;

  let body: {
    loginName?: string;
    password?: string;
    displayName?: string;
    restaurantIds?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  const validated = validateChainOwnerLoginName(body.loginName || '');
  if (!validated.ok) {
    return NextResponse.json({ error: validated.error }, { status: 400 });
  }
  const { loginName } = validated;

  const password = body.password || '';
  const displayName = (body.displayName || '').trim();
  const restaurantIds = normalizeUuidList(body.restaurantIds);

  if (password.length < 8) {
    return NextResponse.json({ error: 'password_too_short' }, { status: 400 });
  }
  if (!displayName) {
    return NextResponse.json({ error: 'display_name_required' }, { status: 400 });
  }

  // Source-level uniqueness across BOTH chain owners and staff login_names (zero login ambiguity).
  const [existingOwnerRes, existingStaff] = await Promise.all([
    admin
      .from('chain_owner_accounts')
      .select('id')
      .ilike('login_name', loginName)
      .maybeSingle(),
    loadStaffIdentityByLoginName(admin, loginName),
  ]);

  if (existingOwnerRes.error) {
    return NextResponse.json(
      { error: 'lookup_failed', detail: existingOwnerRes.error.message },
      { status: 500 },
    );
  }
  if (existingOwnerRes.data || existingStaff) {
    return NextResponse.json({ error: 'login_name_taken' }, { status: 409 });
  }

  const authEmail = buildChainOwnerAuthEmail(loginName);
  const { data: userData, error: createError } = await admin.auth.admin.createUser({
    email: authEmail,
    password,
    email_confirm: true,
  });

  if (createError || !userData.user) {
    return NextResponse.json(
      { error: 'create_user_failed', detail: createError?.message },
      { status: 400 },
    );
  }

  const userId = userData.user.id;
  const { data: accountRow, error: insertAccountError } = await admin
    .from('chain_owner_accounts')
    .insert({
      user_id: userId,
      login_name: loginName,
      display_name: displayName,
      created_by: ctx.userId,
    })
    .select('id')
    .single();

  if (insertAccountError || !accountRow) {
    await admin.auth.admin.deleteUser(userId);
    return NextResponse.json(
      { error: 'account_insert_failed', detail: insertAccountError?.message },
      { status: 500 },
    );
  }

  if (restaurantIds.length > 0) {
    const { error: bindError } = await admin.from('chain_owner_restaurants').insert(
      restaurantIds.map((restaurantId) => ({
        owner_user_id: userId,
        restaurant_id: restaurantId,
        created_by: ctx.userId,
      })),
    );
    if (bindError) {
      await admin.auth.admin.deleteUser(userId);
      return NextResponse.json(
        { error: 'bind_restaurants_failed', detail: bindError.message },
        { status: 500 },
      );
    }
  }

  await writePlatformAudit(admin, {
    actorUserId: ctx.userId,
    action: 'chain_owner.create',
    targetType: 'chain_owner_account',
    targetId: accountRow.id,
    metadata: { loginName, displayName, restaurantIds },
  });

  return NextResponse.json({
    ok: true,
    id: accountRow.id,
    userId,
    loginName,
    displayName,
    restaurantIds,
  });
}
