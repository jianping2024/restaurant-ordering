import type { OnlineTakeawayOrderStatus } from '@/lib/online-takeaway/online-takeaway-rules';
import type { ReservationStatus } from '@/lib/reservations/reservation-rules';

/** Customer program wire shapes + pure rules (client-safe). */

export type GuestInfoKind = 'reservation' | 'online_takeaway_order';

/**
 * 「清除客人信息」 button visibility. SQL `reservation_guest_info_clearable` /
 * `online_takeaway_guest_info_clearable` decide for real; keep these two in step.
 */
export function isReservationGuestInfoClearable(
  row: { status: ReservationStatus; reservation_date: string; guest_name: string | null },
  today: string,
): boolean {
  if (row.guest_name === null) return false;
  return row.status === 'declined' || row.reservation_date < today;
}

export function isTakeawayGuestInfoClearable(row: {
  status: OnlineTakeawayOrderStatus;
  guest_name: string | null;
}): boolean {
  return (
    row.guest_name !== null &&
    ['completed', 'declined', 'cancelled', 'refunded'].includes(row.status)
  );
}

export type CustomerProgramState = {
  enabled: boolean;
  /** Customer files that still hold personal data. */
  hasCustomerFiles: boolean;
};

export type CustomerListItem = {
  id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  /** Below: absent while the Ops switch is off (erase-only mode). */
  enrollment_status?: 'guest' | 'member';
  tags?: string[];
  created_at?: string;
  reservation_count?: number;
  takeaway_count?: number;
  earn_count_30d?: number;
  last_activity_at?: string | null;
};

export type CustomerListResult = { items: CustomerListItem[]; total: number };

export type CustomerDetail = {
  id: string;
  name: string | null;
  phone: string | null;
  phone_verified_at: string | null;
  /** Member with an unverified number that an old guest file also has: staff can verify and merge. */
  phone_has_guest_file: boolean;
  /** Verified member e-mail only; guest e-mails stay on the booking / order. */
  email: string | null;
  enrollment_status: 'guest' | 'member';
  status: 'active' | 'disabled' | 'anonymized';
  birthday: string | null;
  acquisition_source: string | null;
  tags: string[];
  preference_note: string | null;
  created_at: string;
  reservation_count: number;
  takeaway_count: number;
  reservations: {
    id: string;
    reservation_date: string;
    slot_time: string;
    party_size: number;
    status: ReservationStatus;
  }[];
  takeaways: {
    id: string;
    order_code: string;
    created_at: string;
    status: OnlineTakeawayOrderStatus;
    total_eur: number;
  }[];
};

export type AnonymizePreview =
  | { status: 'anonymized' }
  | {
      status: 'in_progress';
      reservations: { date: string; time: string }[];
      takeaways: string[];
      /** Tables with this customer's coupons selected and not paid yet. */
      tables: string[];
    }
  | {
      status: 'ready';
      /** Same phone, not linked to this customer — staff choose whether to clear them too. */
      unlinked: { kind: GuestInfoKind; id: string; name: string | null; label: string }[];
    };

export type ExpiredGuestInfoCounts = {
  reservations: number;
  takeaways: number;
  customers: number;
};

export const CUSTOMER_TAGS_MAX = 20;
export const CUSTOMER_TAG_MAX_LENGTH = 30;
export const CUSTOMER_NOTE_MAX_LENGTH = 500;
export const CUSTOMER_SEARCH_MAX_LENGTH = 100;

/** PATCH body → tags + note, or null when invalid. Blank and repeated tags are dropped. */
export function parseCustomerNotesBody(
  raw: unknown,
): { tags: string[]; preferenceNote: string | null } | null {
  const b = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  if (!Array.isArray(b.tags) || !b.tags.every((tag) => typeof tag === 'string')) return null;
  const tags = Array.from(new Set((b.tags as string[]).map((tag) => tag.trim()).filter(Boolean)));
  if (tags.length > CUSTOMER_TAGS_MAX || tags.some((tag) => tag.length > CUSTOMER_TAG_MAX_LENGTH)) {
    return null;
  }
  if (b.preference_note !== null && typeof b.preference_note !== 'string') return null;
  const preferenceNote = b.preference_note?.trim() || null;
  if (preferenceNote && preferenceNote.length > CUSTOMER_NOTE_MAX_LENGTH) return null;
  return { tags, preferenceNote };
}
