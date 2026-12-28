export type UILanguage = 'zh' | 'en' | 'pt' | 'es' | 'fr' | 'de';
export type PrintLocale = Extract<UILanguage, 'zh' | 'en' | 'pt'>;

export const UI_LANG_COOKIE = 'mesa-ui-lang';
/** @deprecated Migrated to {@link UI_LANG_COOKIE}; read once then removed. */
const LEGACY_UI_LANG_STORAGE_KEY = 'mesa-lang';
export const DEFAULT_UI_LANG: UILanguage = 'pt';

/**
 * Single catalog of UI languages. Labels are always native names (not translated
 * per current UI lang) so the picker stays one representation everywhere.
 * `pickerVisible: false` keeps messages/copy wired but hides the option in the switcher.
 */
export const UI_LANGUAGE_OPTIONS: readonly {
  id: UILanguage;
  /** Compact pill / flag-adjacent code. */
  shortLabel: string;
  /** Native endonym shown in pickers (Español, Français, …). */
  nativeName: string;
  flag: string;
  /** When false, language stays in catalog/messages but is hidden from the picker. */
  pickerVisible: boolean;
}[] = [
  { id: 'zh', shortLabel: '中', nativeName: '简体中文', flag: '🇨🇳', pickerVisible: true },
  { id: 'en', shortLabel: 'EN', nativeName: 'English', flag: '🇬🇧', pickerVisible: true },
  { id: 'pt', shortLabel: 'PT', nativeName: 'Português', flag: '🇵🇹', pickerVisible: true },
  { id: 'es', shortLabel: 'ES', nativeName: 'Español', flag: '🇪🇸', pickerVisible: false },
  { id: 'fr', shortLabel: 'FR', nativeName: 'Français', flag: '🇫🇷', pickerVisible: false },
  { id: 'de', shortLabel: 'DE', nativeName: 'Deutsch', flag: '🇩🇪', pickerVisible: false },
] as const;

export const SUPPORTED_UI_LANGS: UILanguage[] = UI_LANGUAGE_OPTIONS.map((o) => o.id);
export const SUPPORTED_PRINT_LOCALES: PrintLocale[] = ['pt', 'en', 'zh'];

/** Options shown in LanguageSwitcher — derived once from the catalog. */
export const UI_LANGUAGE_PICKER_OPTIONS = UI_LANGUAGE_OPTIONS.filter((o) => o.pickerVisible);

export const HTML_LANG_BY_UI: Record<UILanguage, string> = {
  zh: 'zh-Hans',
  en: 'en',
  pt: 'pt',
  es: 'es',
  fr: 'fr',
  de: 'de',
};

export function uiLanguageOption(id: UILanguage) {
  return UI_LANGUAGE_OPTIONS.find((o) => o.id === id) ?? UI_LANGUAGE_OPTIONS[2];
}

export function isUILanguage(value: string | null | undefined): value is UILanguage {
  return !!value && SUPPORTED_UI_LANGS.includes(value as UILanguage);
}

/** Read UI lang cookie in the browser — same source as getServerLanguage() on SSR. */
export function readUiLangCookie(): UILanguage | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(new RegExp(`(?:^|; )${UI_LANG_COOKIE}=([^;]*)`));
  if (!match) return null;
  try {
    const value = decodeURIComponent(match[1]);
    return isUILanguage(value) ? value : null;
  } catch {
    return isUILanguage(match[1]) ? match[1] : null;
  }
}

export function getClientLanguage(): UILanguage {
  if (typeof window === 'undefined') return DEFAULT_UI_LANG;
  const fromCookie = readUiLangCookie();
  if (fromCookie) return fromCookie;
  const saved = localStorage.getItem(UI_LANG_COOKIE);
  if (isUILanguage(saved)) return saved;
  const legacy = localStorage.getItem(LEGACY_UI_LANG_STORAGE_KEY);
  if (isUILanguage(legacy)) {
    setClientLanguage(legacy);
    return legacy;
  }
  return DEFAULT_UI_LANG;
}

export function setClientLanguage(lang: UILanguage) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(UI_LANG_COOKIE, lang);
  localStorage.removeItem(LEGACY_UI_LANG_STORAGE_KEY);
  document.cookie = `${UI_LANG_COOKIE}=${lang}; path=/; max-age=31536000; samesite=lax`;
}

export function isPrintLocale(value: string | null | undefined): value is PrintLocale {
  return !!value && SUPPORTED_PRINT_LOCALES.includes(value as PrintLocale);
}

/**
 * Pick the best visible UI language from an HTTP `Accept-Language` header.
 * Uses only `UI_LANGUAGE_PICKER_OPTIONS` so hidden catalog entries are never auto-selected.
 * Falls back to `DEFAULT_UI_LANG` (`pt`) when empty or unmatched.
 */
export function resolveUiLanguageFromAcceptLanguage(
  header: string | null | undefined,
): UILanguage {
  if (!header || !header.trim()) return DEFAULT_UI_LANG;

  const visibleIds = new Set(UI_LANGUAGE_PICKER_OPTIONS.map((o) => o.id));
  const candidates: { lang: string; q: number; order: number }[] = [];

  header.split(',').forEach((rawPart, order) => {
    const part = rawPart.trim();
    if (!part) return;
    const [tagPart, ...params] = part.split(';');
    const tag = (tagPart || '').trim().toLowerCase();
    if (!tag || tag === '*') return;

    let q = 1;
    for (const p of params) {
      const m = p.trim().match(/^q=([0-9.]+)$/i);
      if (m) {
        const parsed = Number(m[1]);
        if (Number.isFinite(parsed)) q = Math.min(1, Math.max(0, parsed));
      }
    }
    if (q <= 0) return;

    const primary = tag.split('-')[0];
    if (primary) {
      candidates.push({ lang: primary, q, order });
    }
  });

  candidates.sort((a, b) => b.q - a.q || a.order - b.order);
  for (const c of candidates) {
    if (visibleIds.has(c.lang as UILanguage)) {
      return c.lang as UILanguage;
    }
  }
  return DEFAULT_UI_LANG;
}

export function normalizePrintLocale(value: string | null | undefined): PrintLocale {
  return isPrintLocale(value) ? value : 'pt';
}

export function printLocaleOption(id: PrintLocale) {
  return uiLanguageOption(id);
}
