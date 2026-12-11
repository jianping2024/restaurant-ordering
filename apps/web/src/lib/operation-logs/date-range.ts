import {
  addCalendarDays,
  calendarDateInTimezone,
  zonedDayStartUtcIso,
} from '@/lib/zoned-time';
import { resolveOperationLogRetentionDays } from '@/lib/operation-logs/retention-days';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export type ParsedOperationLogsDay =
  | {
      ok: true;
      date: string;
      startUtc: string;
      endExclusiveUtc: string;
    }
  | { ok: false; code: 'invalid_date_range' };

/** Default list day: restaurant-zone today. */
export function defaultOperationLogsDay(timeZone: string, now: Date = new Date()): string {
  return calendarDateInTimezone(now, timeZone);
}

/** UTC cutoff for rows older than the retained window (exclusive). */
export function operationLogRetentionCutoffUtcIso(
  timeZone: string,
  now: Date = new Date(),
  retentionDaysInput?: unknown,
): string {
  const retentionDays = resolveOperationLogRetentionDays(retentionDaysInput);
  const today = calendarDateInTimezone(now, timeZone);
  const earliestKept = addCalendarDays(today, -(retentionDays - 1));
  return zonedDayStartUtcIso(earliestKept, timeZone);
}

/** Sole operation-logs list day parser: one restaurant-zone calendar day → UTC half-open window. */
export function parseOperationLogsDay(input: {
  date?: string;
  timeZone: string;
  now?: Date;
  retentionDays?: unknown;
}): ParsedOperationLogsDay {
  const retentionDays = resolveOperationLogRetentionDays(input.retentionDays);
  const now = input.now ?? new Date();
  const today = calendarDateInTimezone(now, input.timeZone);
  const date = input.date?.trim() || today;

  if (!DATE_RE.test(date)) {
    return { ok: false, code: 'invalid_date_range' };
  }
  if (date > today) {
    return { ok: false, code: 'invalid_date_range' };
  }

  const earliestAllowed = addCalendarDays(today, -(retentionDays - 1));
  if (date < earliestAllowed) {
    return { ok: false, code: 'invalid_date_range' };
  }

  const startUtc = zonedDayStartUtcIso(date, input.timeZone);
  const endExclusiveUtc = zonedDayStartUtcIso(addCalendarDays(date, 1), input.timeZone);
  return { ok: true, date, startUtc, endExclusiveUtc };
}
