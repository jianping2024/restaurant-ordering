export type CustomerGeoPlatform =
  | 'ios_safari'
  | 'ios_other'
  | 'android_chrome'
  | 'wechat'
  | 'other';

/** Detect guest mobile browser family to show concise platform-specific location steps. */
export function detectCustomerGeoPlatform(userAgent?: string): CustomerGeoPlatform {
  const ua =
    userAgent ??
    (typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string'
      ? navigator.userAgent
      : '');
  if (!ua) return 'other';

  if (/MicroMessenger/i.test(ua)) {
    return 'wechat';
  }

  if (/iPhone|iPad|iPod/i.test(ua)) {
    const isThirdPartyIosBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(ua);
    return isThirdPartyIosBrowser ? 'ios_other' : 'ios_safari';
  }

  if (/Android/i.test(ua) && /Chrome/i.test(ua) && !/SamsungBrowser|EdgA|OPR/i.test(ua)) {
    return 'android_chrome';
  }

  return 'other';
}
