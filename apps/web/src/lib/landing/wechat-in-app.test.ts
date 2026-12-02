import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isWeChatInAppBrowser } from './wechat-in-app';

describe('isWeChatInAppBrowser', () => {
  it('detects WeChat and WeCom MicroMessenger UA', () => {
    assert.equal(
      isWeChatInAppBrowser(
        'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile/15E148 MicroMessenger/8.0.44',
      ),
      true,
    );
    assert.equal(
      isWeChatInAppBrowser(
        'Mozilla/5.0 (Linux; Android 13) Chrome/107.0.0.0 Mobile Safari/537.36 MicroMessenger/8.0.40 wxwork',
      ),
      true,
    );
  });

  it('returns false for Safari / Chrome and empty UA', () => {
    assert.equal(
      isWeChatInAppBrowser(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 Version/17.1 Mobile/15E148 Safari/604.1',
      ),
      false,
    );
    assert.equal(isWeChatInAppBrowser(''), false);
  });
});
