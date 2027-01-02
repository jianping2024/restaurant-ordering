import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  parseCorrectPaymentMemberInput,
  parseLoyaltyRules,
  parseLoyaltyTierInput,
  parseManualPointsAdjust,
  parseRedeemTierInput,
} from '@/lib/loyalty/loyalty-rules';

const UUID = '11111111-1111-4111-8111-111111111111';
const UUID2 = '22222222-2222-4222-8222-222222222222';

describe('loyalty rules validators', () => {
  it('parses valid per_amount and per_visit rules', () => {
    assert.deepEqual(
      parseLoyaltyRules({
        enabled: true,
        earn_mode: 'per_amount',
        points_per_unit: 10,
        amount_unit_eur: 5,
        min_spend_eur: 0,
      }),
      {
        enabled: true,
        earn_mode: 'per_amount',
        points_per_unit: 10,
        amount_unit_eur: 5,
        min_spend_eur: 0,
      },
    );
    assert.equal(
      parseLoyaltyRules({
        enabled: true,
        earn_mode: 'per_visit',
        points_per_unit: 1.5,
        amount_unit_eur: 1,
        min_spend_eur: 0,
      }),
      null,
    );
    assert.equal(
      parseLoyaltyRules({
        enabled: true,
        earn_mode: 'per_visit',
        points_per_unit: 1,
        amount_unit_eur: 0,
        min_spend_eur: 0,
      }),
      null,
    );
  });

  it('parses tier input reusing coupon reward rules', () => {
    const res = parseLoyaltyTierInput({
      name: { zh: '5欧券' },
      threshold_points: 100,
      valid_days: 30,
      reward_type: 'cash',
      amount: 5,
      reward_payload: {},
      sort_order: 1,
    });
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.input.id, null);
      assert.equal(res.input.threshold_points, 100);
      assert.equal(res.input.reward.reward_type, 'cash');
    }
    const bad = parseLoyaltyTierInput({
      name: {},
      threshold_points: 100,
      valid_days: 30,
      reward_type: 'cash',
      amount: 5,
      reward_payload: {},
    });
    assert.equal(bad.ok, false);
  });

  it('parses manual adjust requiring non-zero int and note', () => {
    assert.equal(
      parseManualPointsAdjust({ delta: 0, note: 'test', request_id: UUID }).ok,
      false,
    );
    assert.equal(
      parseManualPointsAdjust({ delta: 10, note: '   ', request_id: UUID }).ok,
      false,
    );
    assert.equal(
      parseManualPointsAdjust({ delta: 1.5, note: 'test', request_id: UUID }).ok,
      false,
    );
    const ok = parseManualPointsAdjust({ delta: -5, note: 'correction', request_id: UUID });
    assert.equal(ok.ok, true);
  });

  it('parses redeem and wrong-member correction inputs', () => {
    assert.equal(parseRedeemTierInput({ tier_id: UUID, request_id: UUID2 }).ok, true);
    assert.equal(parseRedeemTierInput({ tier_id: 'bad', request_id: UUID2 }).ok, false);
    assert.equal(
      parseCorrectPaymentMemberInput({ new_customer_id: UUID, request_id: UUID2 }).ok,
      true,
    );
  });
});
