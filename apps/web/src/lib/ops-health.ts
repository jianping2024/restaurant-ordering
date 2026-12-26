import { createAdminClient } from '@/lib/supabase/admin';
import { getSupabaseAnonKey } from '@/lib/supabase/anon-key';
import { getSupabaseUrl } from '@/lib/supabase/url';
import { getWebAppBuildInfo } from '@/lib/web-app-build';

/** Ops probe statuses — only these two exist under `/api/health/*`. */
export type OpsHealthStatus = 'live' | 'ready';

/** Liveness — includes build version from getWebAppBuildInfo only. */
export type OpsHealthLiveBody = {
  ok: true;
  status: 'live';
  version: string;
};

export type OpsHealthReadyOkBody = {
  ok: true;
  status: 'ready';
};

export type OpsHealthFailBody = {
  ok: false;
  status: 'ready';
  error: string;
};

/** Process is up and can answer HTTP. No dependency checks. */
export function liveHealthBody(): OpsHealthLiveBody {
  return { ok: true, status: 'live', version: getWebAppBuildInfo().version };
}

/**
 * Ready to serve product traffic: the database answers, and the gateway accepts the anon key that
 * every login goes through (the service role alone does not prove that).
 * Lightweight read only — not a business read-model refresh.
 * Build version is only on live (one machine-readable surface).
 */
export async function checkReadyHealth(): Promise<
  { httpStatus: 200; body: OpsHealthReadyOkBody } | { httpStatus: 503; body: OpsHealthFailBody }
> {
  try {
    const admin = createAdminClient();
    const { error } = await admin.from('restaurants').select('id').limit(1);
    if (error) {
      return {
        httpStatus: 503,
        body: { ok: false, status: 'ready', error: error.message || 'supabase_query_failed' },
      };
    }
    const auth = await fetch(`${getSupabaseUrl()}/auth/v1/health`, {
      headers: { apikey: getSupabaseAnonKey() },
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });
    if (!auth.ok) {
      return {
        httpStatus: 503,
        body: { ok: false, status: 'ready', error: `login_gateway_${auth.status}` },
      };
    }
    return { httpStatus: 200, body: { ok: true, status: 'ready' } };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'supabase_unreachable';
    return {
      httpStatus: 503,
      body: { ok: false, status: 'ready', error: message },
    };
  }
}
