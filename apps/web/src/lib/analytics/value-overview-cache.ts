import 'server-only';
import type { AuthorizedRestaurantId } from '@/lib/permissions/authorized-restaurant-id';

import { unstable_cache } from 'next/cache';
import {
  getValueOverview,
  type GetValueOverviewResult,
} from '@/lib/analytics/analytics.service';
import {
  ANALYTICS_DAILY_SCHEMA_VERSION,
  type AnalyticsRange,
  type ValueOverviewResponse,
} from '@/lib/analytics/analytics.types';
import {
  VALUE_OVERVIEW_REVALIDATE_SECONDS,
  valueOverviewCacheKeyParts,
  valueOverviewCacheTag,
} from '@/lib/analytics/value-overview-cache-policy';
import { createAdminClient } from '@/lib/supabase/admin';

export {
  VALUE_OVERVIEW_REVALIDATE_SECONDS,
  valueOverviewBusinessDay,
  valueOverviewCacheTag,
} from '@/lib/analytics/value-overview-cache-policy';

type OverviewQueryCode = 'query_limit_exceeded' | 'query_failed';

function overviewQueryCode(err: unknown): OverviewQueryCode | null {
  if (!err || typeof err !== 'object') return null;
  const code = (err as { overviewQueryCode?: unknown }).overviewQueryCode;
  if (code === 'query_limit_exceeded' || code === 'query_failed') return code;
  return null;
}

function throwOverviewQueryError(code: OverviewQueryCode, message?: string): never {
  const err = new Error(message || code) as Error & { overviewQueryCode: OverviewQueryCode };
  err.overviewQueryCode = code;
  throw err;
}

/**
 * Computes a successful ValueOverview only.
 * Failures throw so `unstable_cache` does not store error payloads.
 */
async function loadValueOverviewUncached(
  restaurantId: AuthorizedRestaurantId,
  range: AnalyticsRange,
  timeZone: string,
): Promise<ValueOverviewResponse> {
  const admin = createAdminClient();
  const result = await getValueOverview(admin, restaurantId, range, timeZone);
  if (!result.ok) {
    throwOverviewQueryError(result.code, result.message);
  }
  return result.data;
}

function readCachedValueOverview(
  restaurantId: AuthorizedRestaurantId,
  range: AnalyticsRange,
  timeZone: string,
  businessDay: string,
): Promise<ValueOverviewResponse> {
  return unstable_cache(
    loadValueOverviewUncached,
    ['value-overview', String(ANALYTICS_DAILY_SCHEMA_VERSION), restaurantId, range, timeZone, businessDay],
    {
      revalidate: VALUE_OVERVIEW_REVALIDATE_SECONDS,
      tags: [valueOverviewCacheTag(restaurantId)],
    },
  )(restaurantId, range, timeZone);
}

/**
 * Owner-facing ValueOverview supply used by RSC + API.
 * One DTO shape; aggregation stays in `getValueOverview`; this layer only memoizes successes
 * and cools down repeated `query_limit_exceeded` hits on a warm Fluid instance.
 */
const overviewFailureCooldownUntil = new Map<string, number>();
const OVERVIEW_FAILURE_COOLDOWN_MS = 60_000;

function overviewFailureKey(restaurantId: AuthorizedRestaurantId, range: AnalyticsRange, businessDay: string) {
  return `${restaurantId}:${range}:${businessDay}`;
}

export async function getCachedValueOverview(
  restaurantId: AuthorizedRestaurantId,
  range: AnalyticsRange,
  timeZone: string,
  options?: { bypassCache?: boolean; now?: Date },
): Promise<GetValueOverviewResult> {
  const now = options?.now ?? new Date();

  if (options?.bypassCache) {
    overviewFailureCooldownUntil.delete(
      overviewFailureKey(
        restaurantId,
        range,
        valueOverviewCacheKeyParts(restaurantId, range, timeZone, now).businessDay,
      ),
    );
    const admin = createAdminClient();
    return getValueOverview(admin, restaurantId, range, timeZone, now);
  }

  const { businessDay } = valueOverviewCacheKeyParts(restaurantId, range, timeZone, now);
  const failKey = overviewFailureKey(restaurantId, range, businessDay);
  const coolUntil = overviewFailureCooldownUntil.get(failKey);
  if (coolUntil != null && Date.now() < coolUntil) {
    return { ok: false, code: 'query_limit_exceeded' };
  }

  try {
    const data = await readCachedValueOverview(restaurantId, range, timeZone, businessDay);
    overviewFailureCooldownUntil.delete(failKey);
    return { ok: true, data };
  } catch (err) {
    const code = overviewQueryCode(err);
    if (code === 'query_limit_exceeded') {
      overviewFailureCooldownUntil.set(failKey, Date.now() + OVERVIEW_FAILURE_COOLDOWN_MS);
    }
    if (code) {
      return {
        ok: false,
        code,
        message: err instanceof Error ? err.message : undefined,
      };
    }
    return {
      ok: false,
      code: 'query_failed',
      message: err instanceof Error ? err.message : undefined,
    };
  }
}
