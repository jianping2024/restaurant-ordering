import { NextResponse } from 'next/server';
import { analyticsValueOverviewRateLimitCheck } from '@/lib/analytics/analytics.rate-limit';
import { loadOwnerAnalyticsContext } from '@/lib/analytics/load-owner-analytics-context';
import { parseAnalyticsRange } from '@/lib/analytics/date-window';
import { getCachedValueOverview } from '@/lib/analytics/value-overview-cache';
import { jsonForLoaderError } from '@/lib/premium/page-gate';
import { requireStoreRestaurantId } from '@/lib/restaurant-api-store';

export const runtime = 'nodejs';

export async function GET(req: Request, { params }: { params: { slug: string } }) {
  const storeId = await requireStoreRestaurantId(params.slug);
  if (storeId instanceof NextResponse) return storeId;
  const ctx = await loadOwnerAnalyticsContext(storeId);
  if ('error' in ctx) {
    return jsonForLoaderError(ctx);
  }

  const rate = analyticsValueOverviewRateLimitCheck(ctx.userId, ctx.restaurantId);
  if (!rate.ok) {
    return NextResponse.json(
      { error: 'rate_limited', retry_after_sec: rate.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(rate.retryAfterSec) } },
    );
  }

  const url = new URL(req.url);
  const range = parseAnalyticsRange(url.searchParams.get('range'));
  if (!range) {
    return NextResponse.json({ error: 'invalid_range' }, { status: 400 });
  }

  const bypassCache = url.searchParams.get('refresh') === '1';
  const result = await getCachedValueOverview(ctx.restaurantId, range, ctx.timeZone, { bypassCache });
  if (!result.ok) {
    const status = result.code === 'query_limit_exceeded' ? 503 : 500;
    return NextResponse.json(
      {
        error: result.code,
        message:
          result.code === 'query_limit_exceeded'
            ? '增值分析数据加载失败，请稍后重试'
            : result.message,
      },
      { status },
    );
  }

  return NextResponse.json(result.data);
}
