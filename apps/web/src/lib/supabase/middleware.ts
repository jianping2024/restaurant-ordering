import { NextResponse, type NextRequest } from 'next/server';
import { dashboardCapabilityMiddlewareRedirectPath } from '@/lib/dashboard-feature-registry';
import { resolvePostLoginRedirect } from '@/lib/auth/post-login-redirect';
import { createAdminClient } from '@/lib/supabase/admin';
import { DASHBOARD_ENTRY_PATH, parseStoreScopedPath } from '@/lib/dashboard-store-routes';
import {
  loadOwnerRestaurantForUser,
  loadRestaurantRefBySlug,
  resolvePrincipalForRestaurantWith,
} from '@/lib/staff-gate-db';
import {
  isInvalidRefreshTokenError,
  shouldBypassMiddlewareSession,
} from '@/lib/supabase/middleware-session-policy';
import { signOutThisDevice } from '@/lib/supabase/sign-out';
import {
  LAST_RESTAURANT_COOKIE,
  LAST_RESTAURANT_COOKIE_OPTIONS,
  formatLastRestaurantCookie,
  parseLastRestaurantCookie,
} from '@/lib/last-restaurant-cookie';
import { getSupabaseAnonKey } from '@/lib/supabase/anon-key';
import { getSupabaseAuthCookieOptions, getSupabaseUrl } from '@/lib/supabase/url';
import { createServerClient } from '@supabase/ssr';
import { applyWebAppBuildVersionHeader } from '@mesa/shared/web-app-build';

/** Every middleware exit stamps the sole build header (piggyback freshness). */
function finish(response: NextResponse): NextResponse {
  applyWebAppBuildVersionHeader(response.headers);
  return response;
}

export async function updateSession(request: NextRequest) {
  const pathname = request.nextUrl.pathname;

  // Skip Edge getUser (auth lives in the route) — still stamp build version.
  if (shouldBypassMiddlewareSession(pathname)) {
    return finish(NextResponse.next({ request }));
  }

  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    getSupabaseUrl(),
    getSupabaseAnonKey(),
    {
      cookieOptions: getSupabaseAuthCookieOptions(),
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (isInvalidRefreshTokenError(userError)) {
    // Clear bad cookies once so Edge/Auth stop thrashing on every request.
    await signOutThisDevice(supabase);
  }

  const sessionUser = isInvalidRefreshTokenError(userError) ? null : user;

  if (!sessionUser && pathname.startsWith('/dashboard')) {
    const url = request.nextUrl.clone();
    url.pathname = '/auth/login';
    return finish(NextResponse.redirect(url));
  }

  // Store-scoped pages: the store is the URL slug (never user_metadata). Dashboard pages get
  // the capability gate (unknown slug / no access → store-less entry); workbench + kitchen
  // pages gate themselves. All three record «上次所在店» here — the cookie's sole writer.
  const storePath = sessionUser ? parseStoreScopedPath(pathname) : null;
  if (sessionUser && storePath) {
    let admin;
    try {
      admin = createAdminClient();
    } catch {
      return finish(supabaseResponse);
    }

    const restaurant = await loadRestaurantRefBySlug(admin, storePath.slug);
    const access = restaurant
      ? await resolvePrincipalForRestaurantWith(admin, {
          userId: sessionUser.id,
          restaurantId: restaurant.id,
          owned: await loadOwnerRestaurantForUser(admin, {
            userId: sessionUser.id,
            email: sessionUser.email,
            userMetadata: sessionUser.user_metadata as Record<string, unknown>,
          }),
        })
      : null;
    const redirectPath =
      storePath.dashboardPage === null
        ? null
        : access
          ? dashboardCapabilityMiddlewareRedirectPath(
              access.capabilities,
              storePath.dashboardPage,
              access.restaurant.slug,
            )
          : DASHBOARD_ENTRY_PATH;
    let response = supabaseResponse;
    if (redirectPath) {
      const url = request.nextUrl.clone();
      url.pathname = redirectPath;
      response = NextResponse.redirect(url);
    }
    if (access) {
      // «上次所在店» (plan §6.3): UX default only, rewritten only when it changes.
      const value = formatLastRestaurantCookie(sessionUser.id, access.restaurant.id);
      if (request.cookies.get(LAST_RESTAURANT_COOKIE)?.value !== value) {
        response.cookies.set(LAST_RESTAURANT_COOKIE, value, LAST_RESTAURANT_COOKIE_OPTIONS);
      }
    }
    return finish(response);
  }

  // Logged-in users accessing login pages → redirect to their workspace
  // Aligns with mainstream SaaS behavior (GitHub, Slack, etc.)
  // Reuses resolvePostLoginRedirect to handle must_change_password correctly
  const storeLoginSlug = pathname.match(/^\/([^/]+)\/staff\/login$/)?.[1] ?? null;
  if (sessionUser && (pathname === '/auth/login' || storeLoginSlug)) {
    try {
      const redirect = await resolvePostLoginRedirect(
        supabase,
        sessionUser.id,
        sessionUser.user_metadata as Record<string, unknown>,
        {
          email: sessionUser.email,
          lastRestaurantId: parseLastRestaurantCookie(
            request.cookies.get(LAST_RESTAURANT_COOKIE)?.value,
            sessionUser.id,
          ),
          preferredSlug: storeLoginSlug ? decodeURIComponent(storeLoginSlug) : null,
        },
      );

      if (redirect.kind === 'staff_error') {
        // Staff error → allow them to see login page (will handle via page logic)
        return finish(supabaseResponse);
      }

      if (redirect.kind === 'staff' && redirect.mustChangePassword) {
        const url = request.nextUrl.clone();
        url.pathname = '/auth/staff/change-password';
        return finish(NextResponse.redirect(url));
      }

      // Owner / onboarding / staff all carry the landing path from resolvePostLoginRedirect.
      const url = request.nextUrl.clone();
      url.pathname = redirect.path;
      return finish(NextResponse.redirect(url));
    } catch {
      // On error, allow access to login page
      return finish(supabaseResponse);
    }
  }

  return finish(supabaseResponse);
}
