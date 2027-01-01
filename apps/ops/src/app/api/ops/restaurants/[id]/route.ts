import { NextResponse } from 'next/server';
import {
  isProMembershipUnexpired,
  normalizeCountryCode,
  parseBuffetServiceMode,
  type PrintLocale,
} from '@mesa/shared';
import { requirePlatformAdminRole } from '@/lib/platform-auth';
import { loadCustomerProgramEnabled } from '@/lib/customer-program';
import { writePlatformAudit } from '@/lib/platform-audit';
import { replaceRestaurantProFeatureGrants } from '@mesa/shared';
import { purgeRestaurantForOps } from '@/lib/purge-restaurant';

type RouteContext = { params: Promise<{ id: string }> };

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PRINT_LOCALES = new Set<PrintLocale>(['zh', 'en', 'pt']);
const PLANS = new Set(['basic', 'pro']);

export async function PATCH(req: Request, context: RouteContext) {
  const { ctx, error, admin } = await requirePlatformAdminRole('admin');
  if (error || !ctx || !admin) return error!;

  const { id } = await context.params;

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  if (body.extendProDays !== undefined || body.proValidUntilDate !== undefined) {
    return NextResponse.json(
      {
        error: 'pro_valid_until_use_calendar_routes',
        message:
          'Pro 到期请用 POST …/pro-valid-until（日历截止日）或 …/pro-extend（+1d/+1m/+1y）。',
      },
      { status: 400 },
    );
  }

  const { data: existing, error: fetchError } = await admin
    .from('restaurants')
    .select(
      'id, name, slug, plan, pro_valid_until, owner_id, owner_email, address, phone, print_locale, country_code, buffet_service_mode, deployment_mode',
    )
    .eq('id', id)
    .maybeSingle();

  if (fetchError) {
    return NextResponse.json({ error: 'fetch_failed', detail: fetchError.message }, { status: 500 });
  }
  if (!existing) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }

  const updates: Record<string, unknown> = {};
  const metadata: Record<string, unknown> = {};

  if (typeof body.name === 'string') {
    const name = body.name.trim();
    if (!name) {
      return NextResponse.json({ error: 'name_required' }, { status: 400 });
    }
    if (name !== existing.name) {
      updates.name = name;
      metadata.name = { from: existing.name, to: name };
    }
  }

  if (body.address === null || typeof body.address === 'string') {
    const address = typeof body.address === 'string' ? body.address.trim() || null : null;
    if (address !== existing.address) {
      updates.address = address;
      metadata.address = { from: existing.address, to: address };
    }
  }

  if (body.phone === null || typeof body.phone === 'string') {
    const phone = typeof body.phone === 'string' ? body.phone.trim() || null : null;
    if (phone !== existing.phone) {
      updates.phone = phone;
      metadata.phone = { from: existing.phone, to: phone };
    }
  }

  let updatedAuthEmailPrev: string | null = null;
  if (typeof body.ownerEmail === 'string') {
    const nextEmail = body.ownerEmail.trim().toLowerCase();
    if (!nextEmail || !EMAIL_RE.test(nextEmail)) {
      return NextResponse.json(
        { error: 'invalid_owner_email', message: '请输入有效的店主邮箱' },
        { status: 400 },
      );
    }
    const prevEmail = (existing.owner_email || '').trim().toLowerCase();
    if (nextEmail !== prevEmail) {
      if (existing.owner_id) {
        const { data: prevAuthUser } = await admin.auth.admin.getUserById(existing.owner_id);
        const { error: authEmailError } = await admin.auth.admin.updateUserById(
          existing.owner_id,
          { email: nextEmail, email_confirm: true },
        );
        if (authEmailError) {
          const isDuplicate = /already|exists|registered|duplicate/i.test(authEmailError.message);
          return NextResponse.json(
            {
              error: isDuplicate ? 'email_taken' : 'owner_email_update_failed',
              message: isDuplicate ? '该邮箱已被其他账号占用' : authEmailError.message,
              detail: authEmailError.message,
            },
            { status: isDuplicate ? 409 : 400 },
          );
        }
        updatedAuthEmailPrev = prevAuthUser?.user?.email ?? existing.owner_email ?? null;
      }
      updates.owner_email = nextEmail;
      metadata.ownerEmail = { from: existing.owner_email, to: nextEmail };
    }
  }

  if (typeof body.printLocale === 'string') {
    const printLocale = body.printLocale as PrintLocale;
    if (!PRINT_LOCALES.has(printLocale)) {
      return NextResponse.json({ error: 'invalid_print_locale' }, { status: 400 });
    }
    if (printLocale !== existing.print_locale) {
      updates.print_locale = printLocale;
      metadata.printLocale = { from: existing.print_locale, to: printLocale };
    }
  }

  if (typeof body.countryCode === 'string') {
    const countryCode = normalizeCountryCode(body.countryCode);
    if (!countryCode) {
      return NextResponse.json({ error: 'invalid_country_code' }, { status: 400 });
    }
    if (countryCode !== existing.country_code) {
      updates.country_code = countryCode;
      metadata.countryCode = { from: existing.country_code, to: countryCode };
    }
  }

  if (body.buffetServiceMode !== undefined) {
    const buffetServiceMode = parseBuffetServiceMode(body.buffetServiceMode);
    if (!buffetServiceMode) {
      return NextResponse.json({ error: 'invalid_buffet_service_mode' }, { status: 400 });
    }
    if (buffetServiceMode !== existing.buffet_service_mode) {
      updates.buffet_service_mode = buffetServiceMode;
      metadata.buffetServiceMode = {
        from: existing.buffet_service_mode,
        to: buffetServiceMode,
      };
    }
  }

  if (typeof body.plan === 'string') {
    if (!PLANS.has(body.plan)) {
      return NextResponse.json({ error: 'invalid_plan' }, { status: 400 });
    }
    if (
      body.plan === 'basic' &&
      isProMembershipUnexpired({
        plan: existing.plan,
        proValidUntil: existing.pro_valid_until,
      })
    ) {
      if (body.confirmDowngradeFromActivePro !== true) {
        return NextResponse.json(
          {
            error: 'confirm_downgrade_from_active_pro_required',
            message:
              '这家店 Pro 还没到期。改成 basic 后店里会立刻用不了 Pro 功能。请确认后再保存。',
          },
          { status: 409 },
        );
      }
      metadata.confirmDowngradeFromActivePro = true;
    }
    if (body.plan !== existing.plan) {
      updates.plan = body.plan;
      metadata.plan = { from: existing.plan, to: body.plan };
    }
  }

  if (body.customerProgramEnabled !== undefined) {
    if (typeof body.customerProgramEnabled !== 'boolean') {
      return NextResponse.json({ error: 'invalid_customer_program_enabled' }, { status: 400 });
    }
    const current = await loadCustomerProgramEnabled(admin, id);
    if (current === null) {
      return NextResponse.json({ error: 'customer_program_unavailable' }, { status: 500 });
    }
    if (body.customerProgramEnabled !== current) {
      updates.customer_program_enabled = body.customerProgramEnabled;
      metadata.customerProgramEnabled = { from: current, to: body.customerProgramEnabled };
    }
  }

  const nextPlan =
    typeof updates.plan === 'string' ? (updates.plan as string) : existing.plan;
  const wantsGrants = Array.isArray(body.featureKeys);
  if (wantsGrants && nextPlan !== 'pro') {
    return NextResponse.json(
      {
        error: 'plan_not_pro',
        message: '当前套餐是 basic，不能改 Pro 功能包。',
      },
      { status: 409 },
    );
  }

  // Store product toggles (kitchen_serve_to_table / bill_receipt_print) — owner-only via
  // PATCH /api/restaurant/features. Ops must not write restaurants.feature_flags.
  if (body.featureFlags !== undefined) {
    return NextResponse.json(
      {
        error: 'feature_flags_owner_only',
        message: '店级功能开关仅店主在「功能管理」可改；Ops 不可写 feature_flags。',
      },
      { status: 400 },
    );
  }

  if (typeof body.slug === 'string') {
    const slug = body.slug.trim().toLowerCase();
    if (!SLUG_RE.test(slug)) {
      return NextResponse.json({ error: 'invalid_slug' }, { status: 400 });
    }
    if (slug !== existing.slug) {
      if (body.confirmSlugChange !== true) {
        return NextResponse.json(
          {
            error: 'slug_change_requires_confirmation',
            message: '更改 slug 会使现有二维码失效，请确认后再提交。',
          },
          { status: 409 },
        );
      }

      const { data: conflict } = await admin
        .from('restaurants')
        .select('id')
        .eq('slug', slug)
        .neq('id', id)
        .maybeSingle();

      if (conflict) {
        return NextResponse.json({ error: 'slug_taken' }, { status: 409 });
      }

      updates.slug = slug;
      metadata.slug = { from: existing.slug, to: slug };
    }
  }

  if (Object.keys(updates).length === 0 && !wantsGrants) {
    return NextResponse.json({ ok: true, unchanged: true });
  }

  if (Object.keys(updates).length > 0) {
    const { error: updateError } = await admin.from('restaurants').update(updates).eq('id', id);

    if (updateError) {
      if (existing.owner_id && updatedAuthEmailPrev) {
        await admin.auth.admin
          .updateUserById(existing.owner_id, {
            email: updatedAuthEmailPrev,
            email_confirm: true,
          })
          .catch(() => undefined);
      }
      return NextResponse.json({ error: 'update_failed', detail: updateError.message }, { status: 500 });
    }

    await writePlatformAudit(admin, {
      actorUserId: ctx.userId,
      action: 'restaurant.update',
      targetType: 'restaurant',
      targetId: existing.id,
      restaurantId: existing.id,
      metadata,
    });
  }

  let featureKeys: string[] | undefined;
  if (wantsGrants) {
    const replaced = await replaceRestaurantProFeatureGrants(admin, id, body.featureKeys);
    if (!replaced.ok) {
      return NextResponse.json(
        { error: replaced.error, detail: replaced.detail },
        { status: replaced.status },
      );
    }
    featureKeys = replaced.featureKeys;
    await writePlatformAudit(admin, {
      actorUserId: ctx.userId,
      action: 'restaurant.pro_grants_set',
      targetType: 'restaurant',
      targetId: existing.id,
      restaurantId: existing.id,
      metadata: { featureKeys: replaced.featureKeys },
    });
  }

  return NextResponse.json({
    ok: true,
    ...(typeof updates.owner_email === 'string' ? { ownerEmail: updates.owner_email } : {}),
    ...(featureKeys ? { featureKeys } : {}),
  });
}

export async function DELETE(req: Request, context: RouteContext) {
  const { ctx, error, admin } = await requirePlatformAdminRole('admin');
  if (error || !ctx || !admin) return error!;

  const { id } = await context.params;

  let body: { confirmSlug?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  const result = await purgeRestaurantForOps({
    admin,
    restaurantId: id,
    confirmSlug: typeof body.confirmSlug === 'string' ? body.confirmSlug : '',
    actorUserId: ctx.userId,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.error,
        detail: result.detail,
        message: result.message,
      },
      { status: result.status },
    );
  }

  return NextResponse.json({
    ok: true,
    restaurantId: result.restaurantId,
    slug: result.slug,
    authUsersDeleted: result.authUsersDeleted,
    authUsersFailed: result.authUsersFailed,
  });
}
