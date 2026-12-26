import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildMiddlewareMatcher,
  isInvalidRefreshTokenError,
  pathnameBypassSourceToMatcherAlt,
  shouldBypassMiddlewareSession,
} from '@/lib/supabase/middleware-session-policy';
import { PWA_GUEST_TABLE_MANIFEST_PATH } from '@/lib/pwa/guest-table-pwa-manifest';
import { PWA_SHELL_SW_PATH } from '@/lib/pwa/shell-sw';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

describe('shouldBypassMiddlewareSession', () => {
  it('bypasses print-agent, cron, health, downloads, and PWA shell SW', () => {
    assert.equal(shouldBypassMiddlewareSession('/api/print-agent/pending-jobs'), true);
    assert.equal(shouldBypassMiddlewareSession('/api/cron/nightly-close-sessions'), true);
    assert.equal(shouldBypassMiddlewareSession('/api/health'), true);
    assert.equal(shouldBypassMiddlewareSession('/api/downloads/print-agent/foo'), true);
    assert.equal(shouldBypassMiddlewareSession('/api/partner/chain-links'), true);
    assert.equal(shouldBypassMiddlewareSession('/T/K7X9M2P4'), true);
    assert.equal(shouldBypassMiddlewareSession(PWA_SHELL_SW_PATH), true);
    assert.equal(shouldBypassMiddlewareSession(PWA_GUEST_TABLE_MANIFEST_PATH), true);
  });

  it('bypasses restaurant customer and staff APIs that auth in-route', () => {
    assert.equal(
      shouldBypassMiddlewareSession('/api/restaurants/r1/customer/session'),
      true,
    );
    assert.equal(
      shouldBypassMiddlewareSession('/api/restaurants/r1/staff/waiter/board'),
      true,
    );
    assert.equal(
      shouldBypassMiddlewareSession('/api/restaurants/r1/staff/kitchen/board'),
      true,
    );
    // Checkout / orders still refresh session in middleware (not under customer|staff).
    assert.equal(
      shouldBypassMiddlewareSession('/api/restaurants/r1/checkout/requests'),
      false,
    );
    assert.equal(
      shouldBypassMiddlewareSession('/api/restaurants/r1/orders/append'),
      false,
    );
  });

  it('keeps dashboard and auth on the session path', () => {
    assert.equal(shouldBypassMiddlewareSession('/dashboard/waiter'), false);
    assert.equal(shouldBypassMiddlewareSession('/auth/login'), false);
  });
});

describe('buildMiddlewareMatcher', () => {
  it('excludes only static asset paths so APIs stay in matcher for build header stamp', () => {
    const [matcher] = buildMiddlewareMatcher();
    assert.match(matcher, /_next\/static/);
    assert.match(matcher, /_next\/image/);
    assert.match(matcher, /favicon\\.ico/);
    assert.match(matcher, /manifest\\.webmanifest/);
    // Session-bypass APIs must NOT be matcher-excluded (header piggyback).
    assert.doesNotMatch(matcher, /api\/print-agent/);
    assert.doesNotMatch(matcher, /api\/health/);
    assert.doesNotMatch(matcher, /api\/restaurants\/\[\^\/\]\+\/\(\?:customer\|staff\)/);
  });

  it('matches the static literal matcher in src/middleware.ts (no CallExpression)', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const codeOnly = readFileSync(resolve(here, '../../middleware.ts'), 'utf8')
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('//'))
      .join('\n');
    assert.doesNotMatch(codeOnly, /buildMiddlewareMatcher\s*\(/);
    const literalMatch = codeOnly.match(/matcher:\s*\[\s*'([^']+)'\s*,?\s*\]/);
    assert.ok(literalMatch, 'src/middleware.ts must declare a static single-quoted matcher literal');
    const unescaped = literalMatch[1].replace(/\\\\/g, '\\');
    assert.deepEqual([unescaped], buildMiddlewareMatcher());
  });
});

describe('pathnameBypassSourceToMatcherAlt', () => {
  it('strips leading slash anchor for matcher capture group', () => {
    assert.equal(
      pathnameBypassSourceToMatcherAlt(
        '^/api/restaurants/[^/]+/(?:customer|staff)(?:/|$)',
      ),
      'api/restaurants/[^/]+/(?:customer|staff)(?:/.*)?',
    );
  });
});

describe('isInvalidRefreshTokenError', () => {
  it('detects refresh_token_not_found and message variants', () => {
    assert.equal(isInvalidRefreshTokenError({ code: 'refresh_token_not_found' }), true);
    assert.equal(
      isInvalidRefreshTokenError({ message: 'Invalid Refresh Token: Refresh Token Not Found' }),
      true,
    );
    assert.equal(isInvalidRefreshTokenError({ code: 'other', message: 'nope' }), false);
  });
});
