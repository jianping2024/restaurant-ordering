import {
  COUPON_VALID_DAYS_MAX,
  parseCouponReward,
  type CouponReward,
  type LocalizedText,
} from '@/lib/coupons/coupon-rules';
import { asRecord } from '@/lib/customers/member-rules';
import { parseTableIdParam as parseUuid } from '@/lib/restaurant-tables';

/** Loyalty Phase 4 wire shapes + pure validators (client-safe). */

export type LoyaltyEarnMode = 'per_visit' | 'per_amount';

export type LoyaltyRules = {
  enabled: boolean;
  earn_mode: LoyaltyEarnMode;
  points_per_unit: number;
  amount_unit_eur: number;
  min_spend_eur: number;
};

export const DEFAULT_LOYALTY_RULES: LoyaltyRules = {
  enabled: false,
  earn_mode: 'per_amount',
  points_per_unit: 1,
  amount_unit_eur: 1,
  min_spend_eur: 0,
};

export type LoyaltyRewardTier = CouponReward & {
  id: string;
  name: LocalizedText;
  threshold_points: number;
  valid_days: number;
  enabled: boolean;
  sort_order: number;
  dish_missing?: boolean;
};

export type LoyaltyLedgerReason =
  | 'earn_dine_in'
  | 'earn_takeaway'
  | 'wrong_member_reversal'
  | 'wrong_member_credit'
  | 'tier_redeem'
  | 'tier_refund'
  | 'manual_adjust';

export type LoyaltyLedgerEntry = {
  id: string;
  delta: number;
  reason: LoyaltyLedgerReason;
  source_type: string | null;
  source_id: string | null;
  origin_id: string | null;
  note: string | null;
  created_at: string;
};

export type CustomerLoyaltySummary = {
  balance: number;
  earn_count_30d: number;
  ledger: LoyaltyLedgerEntry[];
};

export type MemberLoyaltyView = {
  enabled: boolean;
  balance: number;
  rules: LoyaltyRules;
  tiers: LoyaltyRewardTier[];
  ledger: LoyaltyLedgerEntry[];
};

export type LoyaltyAdminConfig = {
  rules: LoyaltyRules;
  tiers: LoyaltyRewardTier[];
};

export const LOYALTY_POINTS_MAX = 1_000_000;
export const LOYALTY_AMOUNT_MAX = 100_000;
export const LOYALTY_TIER_NAME_MAX_LENGTH = 60;
export const LOYALTY_NOTE_MAX_LENGTH = 200;

function positiveInt(raw: unknown, max: number): number | null {
  return typeof raw === 'number' && Number.isInteger(raw) && raw > 0 && raw <= max ? raw : null;
}

function money(raw: unknown, { allowZero, max }: { allowZero: boolean; max: number }): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw > max) return null;
  if (allowZero ? raw < 0 : raw <= 0) return null;
  return Number(raw.toFixed(2)) === raw ? raw : null;
}

function parseTierName(raw: unknown): LocalizedText | null {
  const b = asRecord(raw);
  const out: LocalizedText = {};
  for (const locale of ['pt', 'en', 'zh'] as const) {
    const val = typeof b[locale] === 'string' ? (b[locale] as string).trim() : '';
    if (val.length > LOYALTY_TIER_NAME_MAX_LENGTH) return null;
    if (val) out[locale] = val;
  }
  return Object.keys(out).length > 0 ? out : null;
}

export function parseLoyaltyRules(raw: unknown): LoyaltyRules | null {
  const b = asRecord(raw);
  if (typeof b.enabled !== 'boolean') return null;
  if (b.earn_mode !== 'per_visit' && b.earn_mode !== 'per_amount') return null;
  const pointsPerUnit = positiveInt(b.points_per_unit, 100_000);
  const amountUnitEur = money(b.amount_unit_eur, { allowZero: false, max: LOYALTY_AMOUNT_MAX });
  const minSpendEur = money(b.min_spend_eur, { allowZero: true, max: LOYALTY_AMOUNT_MAX });
  if (pointsPerUnit === null || amountUnitEur === null || minSpendEur === null) return null;
  return {
    enabled: b.enabled,
    earn_mode: b.earn_mode,
    points_per_unit: pointsPerUnit,
    amount_unit_eur: amountUnitEur,
    min_spend_eur: minSpendEur,
  };
}

export function parseLoyaltyTierInput(
  raw: unknown,
):
  | {
      ok: true;
      input: {
        id: string | null;
        name: LocalizedText;
        threshold_points: number;
        reward: CouponReward;
        valid_days: number;
        sort_order: number;
      };
    }
  | { ok: false; error: string } {
  const b = asRecord(raw);
  const id = b.id === null || b.id === undefined || b.id === '' ? null : parseUuid(b.id);
  if (b.id !== null && b.id !== undefined && b.id !== '' && !id) {
    return { ok: false, error: 'invalid_tier' };
  }
  const name = parseTierName(b.name);
  if (!name) return { ok: false, error: 'invalid_tier_name' };
  const thresholdPoints = positiveInt(b.threshold_points, LOYALTY_POINTS_MAX);
  const validDays = positiveInt(b.valid_days, COUPON_VALID_DAYS_MAX);
  const reward = parseCouponReward(b);
  const sortOrder =
    typeof b.sort_order === 'number' && Number.isInteger(b.sort_order) ? b.sort_order : 0;
  if (thresholdPoints === null || validDays === null || !reward) {
    return { ok: false, error: 'invalid_tier' };
  }
  return {
    ok: true,
    input: { id, name, threshold_points: thresholdPoints, reward, valid_days: validDays, sort_order: sortOrder },
  };
}

export function parseManualPointsAdjust(
  raw: unknown,
): { ok: true; delta: number; note: string; requestId: string } | { ok: false; error: string } {
  const b = asRecord(raw);
  const requestId = parseUuid(b.request_id);
  const delta = b.delta;
  const note = typeof b.note === 'string' ? b.note.trim() : '';
  if (
    !requestId ||
    typeof delta !== 'number' ||
    !Number.isInteger(delta) ||
    delta === 0 ||
    Math.abs(delta) > 100_000
  ) {
    return { ok: false, error: 'invalid_adjust' };
  }
  if (!note || note.length > LOYALTY_NOTE_MAX_LENGTH) {
    return { ok: false, error: 'note_required' };
  }
  return { ok: true, delta, note, requestId };
}

export function parseRedeemTierInput(
  raw: unknown,
): { ok: true; tierId: string; requestId: string } | { ok: false; error: string } {
  const b = asRecord(raw);
  const tierId = parseUuid(b.tier_id);
  const requestId = parseUuid(b.request_id);
  if (!tierId || !requestId) return { ok: false, error: 'invalid_request' };
  return { ok: true, tierId, requestId };
}

export function parseCorrectPaymentMemberInput(
  raw: unknown,
): { ok: true; newCustomerId: string; requestId: string } | { ok: false; error: string } {
  const b = asRecord(raw);
  const newCustomerId = parseUuid(b.new_customer_id);
  const requestId = parseUuid(b.request_id);
  if (!newCustomerId || !requestId) return { ok: false, error: 'invalid_request' };
  return { ok: true, newCustomerId, requestId };
}
