/**
 * Sole middleware session-bypass policy.
 * Matcher negative-lookahead and updateSession early-return both use this module —
 * do not add a second skip list in middleware.ts.
 *
 * Restaurant customer + staff APIs authenticate in the route handler (session /
 * staffSessionForSlug). Skipping Edge getUser here removes a duplicate Auth RTT;
 * cookie refresh still runs on /dashboard and other non-bypassed navigations.
 */

import { PWA_GUEST_TABLE_MANIFEST_PATH } from '@/lib/pwa/guest-table-pwa-manifest';
import { PWA_SHELL_SW_PATH } from '@/lib/pwa/shell-sw';
import { TABLE_QR_SHORT_PATH_PREFIX } from '@/lib/table-short-code';

const SESSION_BYPASS_PREFIXES = [
  '/api/print-agent',
  '/api/cron',
  '/api/health',
  '/api/downloads',
  /** Server-to-server APIs — bearer secret checked in the route. */
  '/api/partner',
  /** Table QR short-link redirect — path sole source: TABLE_QR_SHORT_PATH_PREFIX. */
  TABLE_QR_SHORT_PATH_PREFIX,
  /** PWA shell SW script — path sole source: PWA_SHELL_SW_PATH. */
  PWA_SHELL_SW_PATH,
  /** Per-table guest install manifest — path sole source: PWA_GUEST_TABLE_MANIFEST_PATH. */
  PWA_GUEST_TABLE_MANIFEST_PATH,
] as const;

/**
 * Full-pathname regex sources (leading `/`).
 * Matcher alts are derived via {@link pathnameBypassSourceToMatcherAlt} — one list only.
 *
 * One pattern for tenant restaurant APIs that own auth in the handler
 * (`customer` | `staff`). Do not split into parallel customer-only / staff-only lists.
 */
const SESSION_BYPASS_PATHNAME_REGEX_SOURCES = [
  '^/api/restaurants/[^/]+/(?:customer|staff|apple-wallet)(?:/|$)',
] as const;

const SESSION_BYPASS_PATHNAME_REGEXES = SESSION_BYPASS_PATHNAME_REGEX_SOURCES.map(
  (source) => new RegExp(source),
);

/** Turn a pathname regex source into a Next.js matcher negative-lookahead alternative. */
export function pathnameBypassSourceToMatcherAlt(source: string): string {
  return source.replace(/^\^?\//, '').replace(/\(\?:\/\|\$\)$/, '(?:/.*)?');
}

export function shouldBypassMiddlewareSession(pathname: string): boolean {
  for (const prefix of SESSION_BYPASS_PREFIXES) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) return true;
  }
  return SESSION_BYPASS_PATHNAME_REGEXES.some((re) => re.test(pathname));
}

/**
 * Next.js `config.matcher` entries.
 *
 * Session bypass ({@link shouldBypassMiddlewareSession}) still skips Edge getUser,
 * but those paths **stay in the matcher** so middleware can stamp
 * `x-mesa-web-version` on the response (client build piggyback — no polling).
 * Only static assets / public image extensions are excluded from the matcher.
 */
export function buildMiddlewareMatcher(): string[] {
  const negative = [
    '_next/static',
    '_next/image',
    'favicon\\.ico',
    'manifest\\.webmanifest',
    '.*\\.(?:svg|png|jpg|jpeg|gif|webp|woff|woff2)$',
  ].join('|');
  return [`/((?!${negative}).*)`];
}

export function isInvalidRefreshTokenError(
  error: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!error) return false;
  if (error.code === 'refresh_token_not_found') return true;
  const msg = (error.message ?? '').toLowerCase();
  return msg.includes('refresh token') && (msg.includes('not found') || msg.includes('invalid'));
}
