import { cookies, headers } from 'next/headers';
import {
  isUILanguage,
  resolveUiLanguageFromAcceptLanguage,
  type UILanguage,
  UI_LANG_COOKIE,
} from './i18n';

/**
 * 与 RootLayout 同步读取 cookie（用户手动选择优先），否则按请求头 `Accept-Language`
 * 匹配可见语言（zh / en / pt），兜底 `DEFAULT_UI_LANG`（pt），避免首屏闪烁与 hydration 不一致。
 */
export function getServerLanguage(): UILanguage {
  const value = cookies().get(UI_LANG_COOKIE)?.value;
  if (isUILanguage(value)) return value;
  return resolveUiLanguageFromAcceptLanguage(headers().get('accept-language'));
}
