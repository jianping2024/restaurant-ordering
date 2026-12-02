/**
 * WeChat (and WeCom) in-app browser: UA contains MicroMessenger.
 * That shell blocks opening WhatsApp / other apps from the page.
 */
export function isWeChatInAppBrowser(
  userAgent: string = typeof navigator !== 'undefined' ? navigator.userAgent : '',
): boolean {
  return /MicroMessenger/i.test(userAgent);
}
