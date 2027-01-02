import { EMAIL_MAX_LENGTH, isValidEmail } from '@/lib/form-validation';
import { composeE164Phone, DEFAULT_PHONE_DIAL, isValidE164Phone } from '@/lib/phone-input';
import type { ReservationGuestLocale } from '@/lib/reservations/reservation-rules';

/** Membership wire shapes + pure rules (client-safe). */

/** Version of the privacy text shown at sign-up; raise it when that text changes. */
export const MEMBER_PRIVACY_VERSION = '2027-01';
export const MEMBER_NAME_MAX_LENGTH = 80;
export const MEMBER_OTP_LENGTH = 6;


export type MemberCard = {
  name: string;
  email: string;
  phone: string | null;
  /** Verified numbers are changed by staff only. */
  phone_verified: boolean;
  /** Set once by the member; later changes by staff only. */
  birthday: string | null;
  marketing_opt_in: boolean;
  member_code: string;
  /** QR content. */
  pass_token: string;
  /** Whether Apple Wallet (.pkpass) signing is configured on this deployment / Central Ops. */
  apple_wallet_available?: boolean;
};

/** What this browser is recognised as. */
export type MemberState =
  | { state: 'anonymous' }
  | { state: 'disabled' }
  | { state: 'member'; member: MemberCard };

/** What the e-mail link will do once the guest presses 确认. */
export type MemberLinkPreview = {
  email: string;
  kind: 'join' | 'find' | 'email_change';
  /** `join` only: the name typed on the form, still editable. */
  name: string | null;
};

export type MemberJoinInput = { name: string | null; marketingOptIn: boolean; locale: ReservationGuestLocale };
export type MemberProfileInput = {
  name: string;
  phone: string | null;
  birthday: string | null;
  marketingOptIn: boolean;
};

/** How staff recognised the guest: a shown card may spend benefits later, a phone number may not. */
export type MemberIdentifyMethod = 'card' | 'code' | 'phone';
export type IdentifiedCustomer = {
  id: string;
  name: string | null;
  enrollment_status: 'guest' | 'member';
  status: 'active' | 'disabled';
  method: MemberIdentifyMethod;
};

export type PhoneCheck =
  | { status: 'done' }
  | { status: 'notes_too_long'; guest: { id: string; name: string | null } }
  | {
      status: 'ready';
      /** Guest file with this number: will be merged into the member. */
      guest: { id: string; name: string | null } | null;
      /** Another member holding this number: will lose it. */
      holder: { id: string; name: string | null; open_records: number } | null;
    };

export function asRecord(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}

export function parseMemberEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  return email.length <= EMAIL_MAX_LENGTH && isValidEmail(email) ? email : null;
}

export function parseMemberOtp(raw: unknown): string | null {
  const code = typeof raw === 'string' ? raw.replace(/\s/g, '') : '';
  return /^[0-9]{6}$/.test(code) ? code : null;
}

export function parseMemberLinkToken(raw: unknown): string | null {
  return typeof raw === 'string' && /^[A-Za-z0-9_-]{43}$/.test(raw) ? raw : null;
}

export function parseMemberName(raw: unknown): string | null {
  const name = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  return name && name.length <= MEMBER_NAME_MAX_LENGTH ? name : null;
}

export function parseMemberLocale(raw: unknown): ReservationGuestLocale {
  return raw === 'en' || raw === 'zh' ? raw : 'pt';
}

export function parseMemberJoin(raw: unknown): MemberJoinInput {
  const b = asRecord(raw);
  return {
    name: parseMemberName(b.name),
    marketingOptIn: b.marketing_opt_in === true,
    locale: parseMemberLocale(b.locale),
  };
}

/** A real past calendar day, or null. */
export function parseBirthday(raw: unknown, today: string): string | null {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const date = new Date(`${raw}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== raw) return null;
  return raw >= '1900-01-01' && raw < today ? raw : null;
}

export function parseMemberProfile(
  raw: unknown,
  today: string,
): { ok: true; input: MemberProfileInput } | { ok: false; field: 'name' | 'phone' | 'birthday' } {
  const b = asRecord(raw);
  const name = parseMemberName(b.name);
  if (!name) return { ok: false, field: 'name' };
  const phone = typeof b.phone === 'string' ? b.phone.trim() : '';
  if (phone && !isValidE164Phone(phone)) return { ok: false, field: 'phone' };
  const birthday = b.birthday ? parseBirthday(b.birthday, today) : null;
  if (b.birthday && !birthday) return { ok: false, field: 'birthday' };
  return {
    ok: true,
    input: {
      name,
      phone: phone || null,
      birthday,
      marketingOptIn: b.marketing_opt_in === true,
    },
  };
}

/** One box for the scanner, the 6-character code and the phone number: the length tells them apart. */
export function parseIdentifyInput(
  raw: unknown,
): { method: MemberIdentifyMethod; value: string } | null {
  if (typeof raw !== 'string' || raw.length > 64) return null;
  const compact = raw.replace(/\s/g, '').toUpperCase();
  if (/^[0-9A-F]{32}$/.test(compact)) return { method: 'card', value: compact };
  if (/^[A-HJ-NP-Z2-9]{6}$/.test(compact)) return { method: 'code', value: compact };
  const phone = composeE164Phone(DEFAULT_PHONE_DIAL, raw);
  return isValidE164Phone(phone) ? { method: 'phone', value: phone } : null;
}
