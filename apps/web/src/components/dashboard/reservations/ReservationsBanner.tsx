'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { useDashboardQueueBadges } from '@/components/dashboard/DashboardQueueBadgesProvider';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { shouldPrefetchDashboardNav } from '@/lib/dashboard-paths';
import { dashboardStorePage } from '@/lib/dashboard-store-routes';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getReservationMessages } from '@/lib/i18n/reservation-messages';

const ARRIVAL_HIGHLIGHT_MS = 4000;

/**
 * «有 N 条新预订待确认» bar on every page of the store layout (floor board included);
 * hidden on the 「预订」 page itself. Flashes when a new request arrives.
 */
export function ReservationsBanner() {
  const {
    reservationsEnabled: enabled,
    reservationsNewCount: newCount,
    reservationsArrivalSeq: arrivalSeq,
  } = useDashboardQueueBadges();
  const { href: storeHref } = useDashboardStore();
  const pathname = usePathname();
  const { lang } = useLanguage();
  const t = getReservationMessages(lang).staff;
  const [highlight, setHighlight] = useState(false);

  useEffect(() => {
    if (arrivalSeq === 0) return;
    setHighlight(true);
    const timer = setTimeout(() => setHighlight(false), ARRIVAL_HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [arrivalSeq]);

  if (!enabled || newCount <= 0) return null;
  if (dashboardStorePage(pathname) === '/reservations') return null;

  const href = storeHref('/reservations');
  return (
    <div
      role="status"
      aria-live="polite"
      className={`mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm transition-all duration-300 ${
        highlight
          ? 'border-amber-500 bg-amber-500/25 ring-2 ring-amber-500/50'
          : 'border-amber-500/40 bg-amber-500/10'
      } text-amber-950`}
    >
      <p className="font-medium">{fillTemplate(t.bannerText, { count: newCount })}</p>
      <Link
        href={href}
        prefetch={shouldPrefetchDashboardNav(href)}
        className="shrink-0 rounded-md bg-amber-600 px-3 py-1.5 font-medium text-white hover:bg-amber-700"
      >
        {t.bannerAction}
      </Link>
    </div>
  );
}
