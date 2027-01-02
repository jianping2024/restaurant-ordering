import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  campaignPhase,
  parseCampaignInput,
  parseCouponReward,
  parseCouponSettings,
  parseIssueInput,
} from '@/lib/coupons/coupon-rules';
import { campaignFromTheme, COUPON_THEMES } from '@/lib/coupons/coupon-themes';
import { couponRewardLabel, couponText } from '@/lib/i18n/coupon-messages';

const ID = '11111111-1111-4111-8111-111111111111';
const cash = { reward_type: 'cash', amount: 5, reward_payload: {} };

describe('parseCouponReward', () => {
  it('accepts the three kinds and drops anything else the browser sends', () => {
    assert.deepEqual(parseCouponReward({ ...cash, reward_payload: { min_spend_eur: 20, x: 1 } }), {
      reward_type: 'cash',
      amount: 5,
      reward_payload: { min_spend_eur: 20 },
    });
    assert.deepEqual(
      parseCouponReward({
        reward_type: 'menu_item',
        amount: 9,
        reward_payload: { menu_item_id: ID, qty: 1, name_snapshot: { pt: 'x' } },
      }),
      { reward_type: 'menu_item', amount: null, reward_payload: { menu_item_id: ID, qty: 1 } },
    );
    assert.ok(
      parseCouponReward({ reward_type: 'buffet_headcount', reward_payload: { side: 'child', count: 2 } }),
    );
  });

  it('rejects zero, negative, fractions of a cent, text numbers and unknown kinds', () => {
    for (const amount of [0, -1, 5.001, '5', NaN, 10_000]) {
      assert.equal(parseCouponReward({ ...cash, amount }), null, String(amount));
    }
    assert.ok(parseCouponReward({ ...cash, amount: 19.99 }));
    assert.equal(parseCouponReward({ ...cash, reward_payload: { min_spend_eur: 0 } }), null);
    assert.equal(
      parseCouponReward({ reward_type: 'menu_item', reward_payload: { menu_item_id: ID, qty: 1.5 } }),
      null,
    );
    assert.equal(parseCouponReward({ reward_type: 'points' }), null);
  });
});

describe('request bodies', () => {
  const manual = {
    request_id: ID,
    execute: true,
    customer_ids: [ID],
    total_limit: null,
    valid_days: 30,
    ...cash,
  };

  it('issue: manual, campaign, all members', () => {
    assert.ok(parseIssueInput(manual).ok);
    assert.deepEqual(parseIssueInput({ ...manual, customer_ids: null, campaign_id: ID }), {
      ok: true,
      input: { requestId: ID, execute: true, customerIds: null, totalLimit: null, campaignId: ID },
    });
  });

  it('issue: a missing recipient list never means everybody', () => {
    for (const body of [{ ...manual, customer_ids: undefined }, { ...manual, customer_ids: [] }, { ...manual, customer_ids: ['x'] }]) {
      assert.deepEqual(parseIssueInput(body), { ok: false, error: 'invalid_recipients' });
    }
    assert.deepEqual(parseIssueInput({ ...manual, total_limit: undefined }), { ok: false, error: 'invalid_total_limit' });
  });

  it('campaign: one name is enough, dates in order', () => {
    const body = { id: ID, name: { pt: ' Natal ', en: '' }, valid_days: 30, ...cash };
    const parsed = parseCampaignInput(body);
    assert.ok(parsed.ok);
    assert.deepEqual(parsed.input.name, { pt: 'Natal' });
    assert.deepEqual(parseCampaignInput({ ...body, name: {} }), {
      ok: false,
      error: 'invalid_campaign_name',
    });
    assert.deepEqual(
      parseCampaignInput({ ...body, starts_on: '2027-02-02', ends_on: '2027-02-01' }),
      { ok: false, error: 'invalid_campaign_dates' },
    );
    assert.deepEqual(parseCampaignInput({ ...body, starts_on: '2027-02-30' }), {
      ok: false,
      error: 'invalid_campaign_dates',
    });
  });

  it('settings: per-coupon limits above zero, per-table limits from zero', () => {
    const settings = {
      auth_email_daily_limit: 20,
      manual_coupon_max_amount_eur: 100,
      manual_coupon_max_item_qty: 1,
      manual_coupon_max_headcount: 1,
      manual_points_max_delta: 100,
    };
    const tableLimits = {
      max_cash_coupons_per_table: 0,
      max_menu_item_coupons_per_table: 2,
      max_buffet_headcount_coupons_per_table: 99,
    };
    assert.deepEqual(parseCouponSettings({ ...settings, ...tableLimits }), { ...settings, ...tableLimits });
    for (const bad of [undefined, -1, 1.5, 100, '1']) {
      assert.equal(parseCouponSettings({ ...settings, ...tableLimits, max_cash_coupons_per_table: bad }), null);
    }
    for (const key of Object.keys(settings)) {
      assert.equal(parseCouponSettings({ ...settings, ...tableLimits, [key]: 0 }), null, key);
    }
  });
});

describe('campaigns', () => {
  it('phase by store day, both ends inclusive', () => {
    const c = { enabled: true, starts_on: '2027-02-10', ends_on: '2027-02-14' };
    assert.equal(campaignPhase(c, '2027-02-09'), 'upcoming');
    assert.equal(campaignPhase(c, '2027-02-10'), 'running');
    assert.equal(campaignPhase(c, '2027-02-14'), 'running');
    assert.equal(campaignPhase(c, '2027-02-15'), 'ended');
    assert.equal(campaignPhase({ ...c, enabled: false }, '2027-02-12'), 'stopped');
  });

  it('every template makes a valid campaign; passed feasts move to next year', () => {
    for (const theme of COUPON_THEMES) {
      const draft = campaignFromTheme(theme, '2027-06-30');
      assert.ok(parseCampaignInput({ id: ID, ...draft }).ok, theme.key);
      if (draft.ends_on) assert.ok(draft.ends_on >= '2027-06-30', theme.key);
    }
  });
});

describe('wording', () => {
  it('names the reward in the reader’s language, or the nearest one', () => {
    const dish = {
      reward_type: 'menu_item',
      amount: null,
      reward_payload: { menu_item_id: ID, qty: 1, name_snapshot: { pt: 'Cola', zh: '可乐' } },
    } as const;
    assert.equal(couponRewardLabel('zh', dish), '免费 可乐 × 1');
    assert.equal(couponRewardLabel('en', dish), 'Free Cola × 1');
    assert.equal(
      couponRewardLabel('zh', { reward_type: 'cash', amount: 5, reward_payload: { min_spend_eur: 30 } }),
      '€5.00 现金券（满 €30.00 可用）',
    );
    assert.equal(couponText('pt', { zh: '新年' }), '新年');
  });
});
