import { isIsoDate } from '@/lib/chain/chain-date-range';
import { asRecord } from '@/lib/customers/member-rules';
import { parseTableIdParam as parseUuid } from '@/lib/restaurant-tables';

/** Coupon wire shapes + pure rules (client-safe). Limits are enforced in SQL `check_coupon_reward`. */

/** Only the languages that were typed. */
export type LocalizedText = { pt?: string; en?: string; zh?: string };

export type CouponReward =
  | {
      reward_type: 'cash';
      amount: number;
      reward_payload: { min_spend_eur?: number };
    }
  | {
      reward_type: 'menu_item';
      amount: null;
      /** `name_snapshot` is written by the database when the reward is saved or issued. */
      reward_payload: {
        menu_item_id: string;
        qty: number;
        name_snapshot?: LocalizedText;
      };
    }
  | {
      reward_type: 'buffet_headcount';
      amount: null;
      reward_payload: { side: 'adult' | 'child'; count: number };
    };
export type CouponRewardType = CouponReward['reward_type'];

export type CouponState = 'usable' | 'redeemed' | 'expired' | 'voided';
/** `expiring` = still usable, last day within a week. */
export const COUPON_FILTERS = ['usable', 'expiring', 'redeemed', 'expired', 'voided'] as const;
export type CouponFilter = (typeof COUPON_FILTERS)[number];

/** What the guest sees of an own coupon. */
export type GuestCoupon = CouponReward & {
  id: string;
  campaign_name: LocalizedText | null;
  /** The dish it was for no longer exists. */
  dish_missing: boolean;
  /** Last usable day, inclusive. */
  valid_until: string;
  state: CouponState;
};
export type CouponSource = 'manual' | 'theme' | 'loyalty_redeem';
export type CouponListItem = GuestCoupon & {
  source?: CouponSource;
  customer_id: string;
  customer_name: string | null;
  void_reason: string | null;
  created_at: string;
  redeemed_at: string | null;
  /** What it took off the bill it was used on. */
  redeemed_amount_total: number | null;
};
/** `redeemed_total` = what all matching used coupons took off bills. */
export type CouponListResult = { items: CouponListItem[]; total: number; redeemed_total: number };

/** How many coupons of each kind one table may use; 0 = none. Checked only when selecting. */
export type CouponTableLimits = {
  max_cash_coupons_per_table: number;
  max_menu_item_coupons_per_table: number;
  max_buffet_headcount_coupons_per_table: number;
};
/** What a member can choose from at checkout. */
export type MemberCoupons = {
  items: GuestCoupon[];
  limits: CouponTableLimits;
  /** Coupons selected on a bill that is not paid yet: a coupon is on one table at a time. */
  on_bill_ids: string[];
};

export type CouponCampaignDraft = CouponReward & {
  name: LocalizedText;
  starts_on: string | null;
  ends_on: string | null;
  valid_days: number;
};
export type CouponCampaignInput = CouponCampaignDraft & { id: string };
export type CouponCampaign = CouponCampaignInput & { enabled: boolean };

export type CouponRecipient = {
  id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
};
export type CouponDish = {
  id: string;
  item_code: string;
  name_pt: string;
  name_en: string | null;
  name_zh: string | null;
};

/** Unused coupons and running campaigns for dishes about to be deleted. */
export type DishCouponUsage = { coupons: number; campaigns: number };

export type CouponSettings = CouponTableLimits & {
  auth_email_daily_limit: number;
  manual_coupon_max_amount_eur: number;
  manual_coupon_max_item_qty: number;
  manual_coupon_max_headcount: number;
  manual_points_max_delta: number;
};
/** A store without a settings row; same values as the column defaults. */
export const DEFAULT_COUPON_SETTINGS: CouponSettings = {
  auth_email_daily_limit: 20,
  manual_coupon_max_amount_eur: 100,
  manual_coupon_max_item_qty: 1,
  manual_coupon_max_headcount: 1,
  max_cash_coupons_per_table: 1,
  max_menu_item_coupons_per_table: 1,
  max_buffet_headcount_coupons_per_table: 1,
  manual_points_max_delta: 100,
};

/** One coupon is over the store limit, and who asks may not change the settings. */
export type OverCouponLimit = { status: 'over_coupon_limit'; limit: number };
export type IssueCouponsResult =
  OverCouponLimit | IssueCouponsPreview | { status: 'done'; count: number };
/** The reward as it will be issued, and to how many. */
export type IssueCouponsPreview = CouponReward & {
  status: 'ready' | 'over_total_limit' | 'no_recipients';
  count: number;
  /** Already had a coupon of this campaign. */
  skipped: number;
  /** € for cash coupons, number of coupons for the others. */
  total: number;
  valid_until: string;
};
export type SaveCampaignResult = OverCouponLimit | { status: 'done' };

export type IssueCouponsInput = {
  /** New for every preview; the confirmed one issues exactly once. */
  requestId: string;
  execute: boolean;
  /** `null` = every active member. */
  customerIds: string[] | null;
  totalLimit: number | null;
} & ({ campaignId: string } | { campaignId: null; reward: CouponReward; validDays: number });

export const COUPON_VALID_DAYS_MAX = 730;
export const COUPON_QTY_MAX = 99;
export const COUPON_AMOUNT_MAX = 9999.99;
export const COUPON_RECIPIENTS_MAX = 200;
export const COUPONS_PER_TABLE_MAX = 99;
export const CAMPAIGN_NAME_MAX_LENGTH = 60;
export const COUPON_VOID_REASON_MAX_LENGTH = 200;
const TOTAL_LIMIT_MAX = 9_999_999;
const AUTH_EMAIL_DAILY_LIMIT_MAX = 10_000;
const MANUAL_POINTS_MAX_DELTA_CAP = 100_000;

function positiveInt(raw: unknown, max: number): number | null {
  return typeof raw === 'number' && Number.isInteger(raw) && raw > 0 && raw <= max ? raw : null;
}

/** Whole cents, > 0. */
function positiveMoney(raw: unknown, max: number): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0 || raw > max) return null;
  return Number(raw.toFixed(2)) === raw ? raw : null;
}

export function parseCouponReward(raw: unknown): CouponReward | null {
  const b = asRecord(raw);
  const payload = asRecord(b.reward_payload);
  if (b.reward_type === 'cash') {
    const amount = positiveMoney(b.amount, COUPON_AMOUNT_MAX);
    if (amount === null) return null;
    if (payload.min_spend_eur === undefined) {
      return { reward_type: 'cash', amount, reward_payload: {} };
    }
    const minSpend = positiveMoney(payload.min_spend_eur, COUPON_AMOUNT_MAX);
    return minSpend === null
      ? null
      : {
          reward_type: 'cash',
          amount,
          reward_payload: { min_spend_eur: minSpend },
        };
  }
  if (b.reward_type === 'menu_item') {
    const qty = positiveInt(payload.qty, COUPON_QTY_MAX);
    const dishId = parseUuid(payload.menu_item_id);
    if (qty === null || !dishId) return null;
    return {
      reward_type: 'menu_item',
      amount: null,
      reward_payload: { menu_item_id: dishId, qty },
    };
  }
  if (b.reward_type === 'buffet_headcount') {
    const count = positiveInt(payload.count, COUPON_QTY_MAX);
    const { side } = payload;
    if (count === null || (side !== 'adult' && side !== 'child')) return null;
    return {
      reward_type: 'buffet_headcount',
      amount: null,
      reward_payload: { side, count },
    };
  }
  return null;
}

/** Typed names only, trimmed; at least one language. */
function parseCampaignName(raw: unknown): LocalizedText | null {
  const b = asRecord(raw);
  const names: LocalizedText = {};
  for (const locale of ['pt', 'en', 'zh'] as const) {
    const value = typeof b[locale] === 'string' ? (b[locale] as string).trim() : '';
    if (value.length > CAMPAIGN_NAME_MAX_LENGTH) return null;
    if (value) names[locale] = value;
  }
  return Object.keys(names).length > 0 ? names : null;
}

function optionalDate(raw: unknown): string | null | undefined {
  if (raw === null || raw === undefined || raw === '') return null;
  return typeof raw === 'string' && isIsoDate(raw) ? raw : undefined;
}

export function parseCampaignInput(
  raw: unknown,
): { ok: true; input: CouponCampaignInput } | { ok: false; error: string } {
  const b = asRecord(raw);
  const name = parseCampaignName(b.name);
  if (!name) return { ok: false, error: 'invalid_campaign_name' };
  const startsOn = optionalDate(b.starts_on);
  const endsOn = optionalDate(b.ends_on);
  if (startsOn === undefined || endsOn === undefined || (startsOn && endsOn && startsOn > endsOn)) {
    return { ok: false, error: 'invalid_campaign_dates' };
  }
  const reward = parseCouponReward(b);
  const validDays = positiveInt(b.valid_days, COUPON_VALID_DAYS_MAX);
  const id = parseUuid(b.id);
  if (!reward || validDays === null || !id) return { ok: false, error: 'invalid_reward' };
  return {
    ok: true,
    input: {
      id,
      name,
      starts_on: startsOn,
      ends_on: endsOn,
      valid_days: validDays,
      ...reward,
    },
  };
}

export function parseIssueInput(
  raw: unknown,
): { ok: true; input: IssueCouponsInput } | { ok: false; error: string } {
  const b = asRecord(raw);
  const requestId = parseUuid(b.request_id);
  if (!requestId) return { ok: false, error: 'invalid_reward' };
  let customerIds: string[] | null = null;
  if (b.customer_ids !== null) {
    const ids = Array.isArray(b.customer_ids) ? b.customer_ids.map(parseUuid) : [];
    if (ids.length === 0 || ids.length > COUPON_RECIPIENTS_MAX || ids.includes(null)) {
      return { ok: false, error: 'invalid_recipients' };
    }
    customerIds = ids as string[];
  }
  const totalLimit = b.total_limit === null ? null : positiveMoney(b.total_limit, TOTAL_LIMIT_MAX);
  if (b.total_limit !== null && totalLimit === null)
    return { ok: false, error: 'invalid_total_limit' };
  const common = {
    requestId,
    execute: b.execute === true,
    customerIds,
    totalLimit,
  };
  if (b.campaign_id !== undefined) {
    const campaignId = parseUuid(b.campaign_id);
    return campaignId
      ? { ok: true, input: { ...common, campaignId } }
      : { ok: false, error: 'campaign_not_found' };
  }
  const reward = parseCouponReward(b);
  const validDays = positiveInt(b.valid_days, COUPON_VALID_DAYS_MAX);
  if (!reward || validDays === null) return { ok: false, error: 'invalid_reward' };
  return {
    ok: true,
    input: { ...common, campaignId: null, reward, validDays },
  };
}

function tableLimit(raw: unknown): number | null {
  return raw === 0 ? 0 : positiveInt(raw, COUPONS_PER_TABLE_MAX);
}

/** Coupon ids of a checkout request: unique uuids, null = malformed. */
export function parseCouponIds(raw: unknown): string[] | null {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > 3 * COUPONS_PER_TABLE_MAX) return null;
  const ids = raw.map(parseUuid);
  return ids.includes(null) ? null : Array.from(new Set(ids as string[]));
}

export function parseCouponSettings(raw: unknown): CouponSettings | null {
  const b = asRecord(raw);
  const emails = positiveInt(b.auth_email_daily_limit, AUTH_EMAIL_DAILY_LIMIT_MAX);
  const amount = positiveMoney(b.manual_coupon_max_amount_eur, COUPON_AMOUNT_MAX);
  const qty = positiveInt(b.manual_coupon_max_item_qty, COUPON_QTY_MAX);
  const headcount = positiveInt(b.manual_coupon_max_headcount, COUPON_QTY_MAX);
  const limits = {
    max_cash_coupons_per_table: tableLimit(b.max_cash_coupons_per_table),
    max_menu_item_coupons_per_table: tableLimit(b.max_menu_item_coupons_per_table),
    max_buffet_headcount_coupons_per_table: tableLimit(b.max_buffet_headcount_coupons_per_table),
  };
  if (emails === null || amount === null || qty === null || headcount === null) return null;
  if (Object.values(limits).includes(null)) return null;
  const maxPointsDelta =
    b.manual_points_max_delta === undefined
      ? DEFAULT_COUPON_SETTINGS.manual_points_max_delta
      : positiveInt(b.manual_points_max_delta, MANUAL_POINTS_MAX_DELTA_CAP);
  if (maxPointsDelta === null) return null;
  return {
    ...(limits as CouponTableLimits),
    auth_email_daily_limit: emails,
    manual_coupon_max_amount_eur: amount,
    manual_coupon_max_item_qty: qty,
    manual_coupon_max_headcount: headcount,
    manual_points_max_delta: maxPointsDelta,
  };
}

export function isCouponFilter(raw: unknown): raw is CouponFilter {
  return (COUPON_FILTERS as readonly unknown[]).includes(raw);
}

/** Whether a campaign can be issued on this store day (SQL `issue_coupons` decides for real). */
export function campaignPhase(
  campaign: Pick<CouponCampaign, 'enabled' | 'starts_on' | 'ends_on'>,
  today: string,
): 'stopped' | 'upcoming' | 'ended' | 'running' {
  if (!campaign.enabled) return 'stopped';
  if (campaign.starts_on && today < campaign.starts_on) return 'upcoming';
  if (campaign.ends_on && today > campaign.ends_on) return 'ended';
  return 'running';
}
