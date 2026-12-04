import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  guideStepsForCustomerGeoPlatform,
  messageForCustomerGeoFailure,
} from './customer-geo-menu-access';
import { detectCustomerGeoPlatform } from './customer-geo-platform';

describe('messageForCustomerGeoFailure', () => {
  it('uses the locked too-far guest line in zh', () => {
    assert.equal(messageForCustomerGeoFailure('zh', 'too_far'), '请到店后再点餐');
  });

  it('maps each geo failure to a distinct guest line', () => {
    assert.match(messageForCustomerGeoFailure('zh', 'permission_denied'), /定位/);
    assert.match(messageForCustomerGeoFailure('zh', 'not_supported'), /不支持定位/);
    assert.match(messageForCustomerGeoFailure('zh', 'check_failed'), /重试/);
  });
});

describe('customer-geo-platform', () => {
  it('detects ios_safari, ios_other, android_chrome, wechat, and other', () => {
    assert.equal(
      detectCustomerGeoPlatform(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
      ),
      'ios_safari',
    );
    assert.equal(
      detectCustomerGeoPlatform(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/125.0.0.0 Mobile/15E148 Safari/604.1',
      ),
      'ios_other',
    );
    assert.equal(
      detectCustomerGeoPlatform(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36',
      ),
      'android_chrome',
    );
    assert.equal(
      detectCustomerGeoPlatform(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) Mobile/15E148 MicroMessenger/8.0.49',
      ),
      'wechat',
    );
    assert.equal(detectCustomerGeoPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X)'), 'other');
  });

  it('returns numbered steps for each platform in zh', () => {
    assert.equal(guideStepsForCustomerGeoPlatform('zh', 'ios_safari').length, 3);
    assert.equal(guideStepsForCustomerGeoPlatform('zh', 'android_chrome').length, 3);
    assert.equal(guideStepsForCustomerGeoPlatform('zh', 'wechat').length, 2);
  });
});
