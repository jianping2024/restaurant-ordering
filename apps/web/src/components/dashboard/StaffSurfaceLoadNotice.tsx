'use client';

import { Button } from '@/components/ui/Button';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { isDependencyFailure } from '@/lib/dependency-unavailable';
import { getMessages } from '@/lib/i18n/messages';
import type { StaffBoardLoadFailureReason } from '@/lib/staff-board-fetch-failure';

type Props = {
  reason: StaffBoardLoadFailureReason;
  /**
   * - `banner`: stale-while-revalidate strip above existing board/detail data
   * - `card`: cold-load failure card inside a surface
   * - `page`: route-level `error.tsx` fallback
   */
  variant: 'banner' | 'card' | 'page';
  onRetry?: () => void;
  className?: string;
};

/**
 * Sole staff-facing load/network failure notice.
 * Reused by waiter board, waiter table detail, dashboard `error.tsx`, and kitchen `error.tsx`.
 */
export function StaffSurfaceLoadNotice({
  reason,
  variant,
  onRetry,
  className = '',
}: Props) {
  const { lang } = useLanguage();
  const t = getMessages(lang).staffLoadNotice;
  const isNetwork = reason === 'network';

  if (variant === 'banner') {
    const alertClass = isNetwork ? 'mesa-alert-warning' : 'mesa-alert-danger';
    return (
      <div
        role="alert"
        className={`${alertClass} flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-sm ${className}`.trim()}
      >
        <span>{isNetwork ? t.networkStaleBanner : t.failedStaleBanner}</span>
        {onRetry ? (
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            {t.retry}
          </Button>
        ) : null}
      </div>
    );
  }

  const title = isNetwork ? t.networkTitle : t.failedTitle;
  const body = isNetwork ? t.networkBody : t.failedBody;

  if (variant === 'page') {
    return (
      <div className="min-h-[60vh] flex items-center justify-center p-6">
        <div
          role="alert"
          className={`w-full max-w-md rounded-2xl border border-brand-border bg-brand-card p-6 text-center ${className}`.trim()}
        >
          <h2 className="font-heading text-xl text-brand-text mb-2">{title}</h2>
          <p className="text-sm text-brand-text-muted mb-5">{body}</p>
          {onRetry ? (
            <Button type="button" variant="gold" onClick={onRetry}>
              {t.retry}
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div
      role="alert"
      className={`rounded-2xl border border-brand-border bg-brand-card p-6 ${className}`.trim()}
    >
      <h3 className="font-heading text-lg text-brand-text mb-1.5">{title}</h3>
      <p className="text-sm text-brand-text-muted">{body}</p>
      {onRetry ? (
        <Button type="button" variant="gold" className="mt-4" onClick={onRetry}>
          {t.retry}
        </Button>
      ) : null}
    </div>
  );
}

type RouteErrorProps = {
  error: Error & { digest?: string };
  reset: () => void;
};

/** Route-level `error.tsx` adapter for dashboard and kitchen. */
export function StaffRouteErrorPage({ error, reset }: RouteErrorProps) {
  const reason: StaffBoardLoadFailureReason = isDependencyFailure(error) ? 'network' : 'failed';
  return <StaffSurfaceLoadNotice reason={reason} variant="page" onRetry={reset} />;
}
