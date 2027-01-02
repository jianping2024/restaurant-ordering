import { formatCalendarDayWithWeekday } from '@/lib/format-dashboard-date';
import type { UILanguage } from '@/lib/i18n';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { RESERVATION_WHATSAPP_TEXT } from '@/lib/i18n/reservation-messages';
import type { ReservationRow, ReservationStatus } from '@/lib/reservations/reservation-rules';
import { addCalendarDays } from '@/lib/zoned-time';

export type ReservationFilterTab = 'all' | 'unassigned' | ReservationStatus;

export const RESERVATION_STATUS_STYLE: Record<
  ReservationStatus,
  { badge: string; accent: string; dot: string; text: string }
> = {
  new: {
    badge: 'mesa-badge-warning',
    accent: 'border-l-[rgb(var(--color-status-warning-border))]',
    dot: 'bg-[rgb(var(--color-status-warning-border))]',
    text: 'mesa-text-warning',
  },
  confirmed: {
    badge: 'mesa-badge-success',
    accent: 'border-l-[rgb(var(--color-status-success-border))]',
    dot: 'bg-[rgb(var(--color-status-success-border))]',
    text: 'mesa-text-success',
  },
  declined: {
    badge: 'mesa-badge-danger',
    accent: 'border-l-[rgb(var(--color-status-danger-border))]',
    dot: 'bg-[rgb(var(--color-status-danger-border))]',
    text: 'mesa-text-danger',
  },
};

export interface ReservationFilterCounts {
  all: number;
  unassigned: number;
  new: number;
  confirmed: number;
  declined: number;
}

export function computeReservationFilterCounts(
  reservations: readonly ReservationRow[],
): ReservationFilterCounts {
  let newCount = 0;
  let confirmedCount = 0;
  let declinedCount = 0;
  let unassignedCount = 0;
  for (const row of reservations) {
    if (row.status === 'new') newCount += 1;
    else if (row.status === 'confirmed') {
      confirmedCount += 1;
      if (row.assigned_tables.length === 0) unassignedCount += 1;
    } else if (row.status === 'declined') {
      declinedCount += 1;
    }
  }
  return {
    all: reservations.length,
    unassigned: unassignedCount,
    new: newCount,
    confirmed: confirmedCount,
    declined: declinedCount,
  };
}

/**
 * Pins `new` requests newest-first on `all` and `new`, then appends matching
 * non-`new` rows grouped by `reservation_date` insertion order.
 */
export function selectInboxReservations(
  reservations: readonly ReservationRow[],
  filter: ReservationFilterTab,
): ReservationRow[] {
  const pinned =
    filter === 'all' || filter === 'new'
      ? reservations
          .filter((row) => row.status === 'new')
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
      : [];

  const byDate = new Map<string, ReservationRow[]>();
  for (const row of reservations) {
    if (row.status === 'new') continue;
    if (filter === 'unassigned') {
      if (row.status !== 'confirmed' || row.assigned_tables.length > 0) continue;
    } else if (filter !== 'all' && row.status !== filter) {
      continue;
    }
    const existing = byDate.get(row.reservation_date);
    if (existing) existing.push(row);
    else byDate.set(row.reservation_date, [row]);
  }

  return [...pinned, ...Array.from(byDate.values()).flat()];
}

export function formatReservationDayLabel(params: {
  ymd: string;
  today: string | null;
  lang: UILanguage;
  todayLabel: string;
  tomorrowLabel: string;
}): string {
  const { ymd, today, lang, todayLabel, tomorrowLabel } = params;
  const day = formatCalendarDayWithWeekday(lang, ymd);
  if (today && ymd === today) return `${todayLabel} · ${day}`;
  if (today && ymd === addCalendarDays(today, 1)) return `${tomorrowLabel} · ${day}`;
  return day;
}

export function buildReservationWhatsAppText(
  row: Pick<ReservationRow, 'guest_locale' | 'guest_name' | 'party_size' | 'reservation_date' | 'slot_time'>,
  restaurantName: string,
): string {
  return fillTemplate(RESERVATION_WHATSAPP_TEXT[row.guest_locale], {
    name: row.guest_name ?? '',
    store: restaurantName,
    party: row.party_size,
    date: formatCalendarDayWithWeekday(row.guest_locale, row.reservation_date),
    time: row.slot_time,
  });
}
