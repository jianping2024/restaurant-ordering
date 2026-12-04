import type { CustomerGeoOrderFailure } from '@/lib/customer-geo-order';
import type { CustomerGeoPlatform } from '@/lib/customer-geo-platform';
import { MENU_PAGE_MESSAGES } from '@/lib/i18n/menu-page-messages';
import type { Language } from '@/types';

/** Sole guest-facing line for a geo access / submit failure reason. */
export function messageForCustomerGeoFailure(
  lang: Language,
  reason: CustomerGeoOrderFailure,
): string {
  const t = MENU_PAGE_MESSAGES[lang];
  if (reason === 'too_far') return t.locationTooFar;
  if (reason === 'permission_denied') return t.locationPermissionDenied;
  if (reason === 'not_supported') return t.locationNotSupported;
  return t.locationCheckFailed;
}

/** Sole platform-specific step-by-step instructions when browser blocks location. */
export function guideStepsForCustomerGeoPlatform(
  lang: Language,
  platform: CustomerGeoPlatform,
): string[] {
  const t = MENU_PAGE_MESSAGES[lang];
  let raw = t.locationPromptGuideOther;
  if (platform === 'ios_safari') raw = t.locationPromptGuideIosSafari;
  else if (platform === 'ios_other') raw = t.locationPromptGuideIosOther;
  else if (platform === 'android_chrome') raw = t.locationPromptGuideAndroidChrome;
  else if (platform === 'wechat') raw = t.locationPromptGuideWechat;
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}
