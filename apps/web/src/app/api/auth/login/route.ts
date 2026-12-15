import { NextResponse } from 'next/server';
import { resolvePostLoginRedirect } from '@/lib/auth/post-login-redirect';
import {
  isStaffAuthEmail,
  resolveAuthIdentifier,
  staffLoginNameFromAuthEmail,
} from '@/lib/auth/resolve-auth-identifier';
import { buildChainOwnerAuthEmail, setStaffMustChangePassword } from '@mesa/shared';
import { resolveStaffLoginTarget } from '@/lib/permissions/restaurant-access';
import {
  authLoginRateLimitCheck,
  authLoginRecordFailure,
  authLoginRecordSuccess,
} from '@/lib/auth/login-rate-limit';
import { isDependencyFailure } from '@/lib/dependency-unavailable';
import { dependencyUnavailableJsonResponse } from '@/lib/dependency-unavailable-response';
import { clientIpFromRequest } from '@/lib/request-client-ip';
import { createRouteHandlerSupabaseAuth } from '@/lib/supabase/route-handler-auth';
import { signOutThisDevice } from '@/lib/supabase/sign-out';
import { createAdminClient } from '@/lib/supabase/admin';
import { staffLoginRequiresPasswordChange } from '@/lib/auth/account-password-policy';
import {
  ensurePremBuiltinAdminUser,
  loadClaimedOnPremRestaurant,
} from '@/lib/auth/prem-builtin-admin';
import { cookies } from 'next/headers';
import { LAST_RESTAURANT_COOKIE, parseLastRestaurantCookie } from '@/lib/last-restaurant-cookie';

export const runtime = 'nodejs';

function readAccount(body: Record<string, unknown>): string {
  if (typeof body.account === 'string') return body.account;
  if (typeof body.email === 'string') return body.email;
  return '';
}

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  const accountRaw = readAccount(body);
  const password = typeof body.password === 'string' ? body.password : '';
  if (!accountRaw.trim() || !password) {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }

  const resolved = resolveAuthIdentifier(accountRaw);
  if (!resolved) {
    return NextResponse.json({ error: 'invalid_credentials' }, { status: 401 });
  }

  const { email } = resolved;
  const ip = clientIpFromRequest(req);
  const rl = authLoginRateLimitCheck(email, ip);
  if (!rl.ok) {
    return NextResponse.json(
      { error: 'rate_limited', retry_after_sec: rl.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } },
    );
  }

  if (resolved.kind === 'prem_builtin_admin') {
    try {
      const admin = createAdminClient();
      const ensured = await ensurePremBuiltinAdminUser(admin);
      if (!ensured.ok) {
        return NextResponse.json({ error: ensured.error }, { status: 500 });
      }
      const claimed = await loadClaimedOnPremRestaurant(admin);
      if (!claimed) {
        authLoginRecordFailure(email, ip);
        return NextResponse.json({ error: 'prem_admin_inactive' }, { status: 403 });
      }
    } catch (e) {
      if (isDependencyFailure(e)) {
        return dependencyUnavailableJsonResponse();
      }
      const message = e instanceof Error ? e.message : 'prem_admin_ensure_failed';
      return NextResponse.json({ error: 'prem_admin_ensure_failed', message }, { status: 500 });
    }
  }

  let authEmail = resolved.email;
  let isChainOwnerUsername = false;

  if (resolved.kind === 'staff' && resolved.loginName) {
    try {
      const admin = createAdminClient();
      const { data: chainOwner } = await admin
        .from('chain_owner_accounts')
        .select('login_name, disabled_at')
        .ilike('login_name', resolved.loginName)
        .maybeSingle();

      if (chainOwner?.login_name) {
        if (chainOwner.disabled_at) {
          authLoginRecordFailure(email, ip);
          return NextResponse.json({ error: 'disabled' }, { status: 403 });
        }
        authEmail = buildChainOwnerAuthEmail(chainOwner.login_name);
        isChainOwnerUsername = true;
      }
    } catch (e) {
      if (isDependencyFailure(e)) {
        return dependencyUnavailableJsonResponse();
      }
    }
  }

  if (!isChainOwnerUsername && isStaffAuthEmail(authEmail)) {
    const loginName =
      resolved.loginName ?? staffLoginNameFromAuthEmail(authEmail);
    if (loginName) {
      try {
        const preflight = await resolveStaffLoginTarget(loginName);
        if (!preflight.ok) {
          authLoginRecordFailure(email, ip);
          const status = preflight.code === 'restaurant_suspended' ? 403 : 401;
          if (preflight.code === 'restaurant_suspended') {
            return NextResponse.json(
              {
                error: preflight.code,
                suspension_reason: preflight.suspension_reason,
              },
              { status },
            );
          }
          return NextResponse.json({ error: preflight.code }, { status });
        }
      } catch (e) {
        if (isDependencyFailure(e)) {
          return dependencyUnavailableJsonResponse();
        }
        const message = e instanceof Error ? e.message : 'redirect_failed';
        return NextResponse.json({ error: 'redirect_failed', message }, { status: 500 });
      }
    }
  }

  const cookieStore = await cookies();
  const { supabase, attachCookies } = createRouteHandlerSupabaseAuth(cookieStore);
  const { data, error } = await supabase.auth.signInWithPassword({ email: authEmail, password });

  if (error || !data.user) {
    if (error && isDependencyFailure(error)) {
      return dependencyUnavailableJsonResponse();
    }
    authLoginRecordFailure(email, ip);
    return NextResponse.json({ error: 'invalid_credentials' }, { status: 401 });
  }

  try {
    const redirect = await resolvePostLoginRedirect(
      supabase,
      data.user.id,
      data.user.user_metadata as Record<string, unknown>,
      {
        email: data.user.email ?? email,
        lastRestaurantId: parseLastRestaurantCookie(
          cookieStore.get(LAST_RESTAURANT_COOKIE)?.value,
          data.user.id,
        ),
        preferredSlug: typeof body.store_slug === 'string' ? body.store_slug : null,
      },
    );

    if (redirect.kind === 'staff_error') {
      await signOutThisDevice(supabase);
      authLoginRecordFailure(email, ip);
      const response = NextResponse.json({ error: redirect.code }, { status: 403 });
      attachCookies(response);
      return response;
    }

    authLoginRecordSuccess(email, ip);

    if (redirect.kind === 'staff') {
      const loginName =
        resolved.loginName ?? staffLoginNameFromAuthEmail(email);
      const mustChangePassword = staffLoginRequiresPasswordChange({
        mustChangePasswordFlag: redirect.mustChangePassword,
        password,
        loginName,
      });
      if (mustChangePassword && !redirect.mustChangePassword) {
        try {
          const admin = createAdminClient();
          await setStaffMustChangePassword(admin, data.user.id, true);
          // Legacy mirror (rollback compatibility §5.4); never read.
          await admin.auth.admin.updateUserById(data.user.id, {
            user_metadata: {
              ...(data.user.user_metadata as Record<string, unknown>),
              must_change_password: true,
            },
          });
        } catch {
          // Still send them to change-password; the page gate re-reads the flag.
        }
      }
      const response = NextResponse.json({
        ok: true,
        kind: 'staff',
        path: mustChangePassword ? '/auth/staff/change-password' : redirect.path,
        must_change_password: mustChangePassword,
        slug: redirect.slug,
        roleLabel: redirect.roleLabel,
      });
      attachCookies(response);
      return response;
    }

    const response = NextResponse.json({
      ok: true,
      kind: redirect.kind,
      path: redirect.path,
    });
    attachCookies(response);
    return response;
  } catch (e) {
    await signOutThisDevice(supabase);
    if (isDependencyFailure(e)) {
      const response = dependencyUnavailableJsonResponse();
      attachCookies(response);
      return response;
    }
    const message = e instanceof Error ? e.message : 'redirect_failed';
    const response = NextResponse.json({ error: 'redirect_failed', message }, { status: 500 });
    attachCookies(response);
    return response;
  }
}
