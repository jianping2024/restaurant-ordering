/**
 * Sole phone country dial-code catalog and E.164 compose/split helpers.
 * Offline-safe (emoji flags + ISO code, zero external CDN requests).
 */

export type PhoneCountryOption = {
  code: string;
  dial: string;
  flag: string;
  label: string;
  /** Extra lowercase keywords (zh/pt/en) for instant search. */
  search: string;
};

export const DEFAULT_PHONE_DIAL = '351';

export const PHONE_COUNTRY_OPTIONS: readonly PhoneCountryOption[] = [
  { code: 'PT', dial: '351', flag: '🇵🇹', label: 'Portugal', search: 'pt 351 portugal 葡萄牙' },
  { code: 'ES', dial: '34', flag: '🇪🇸', label: 'España', search: 'es 34 spain espanha espana 西班牙' },
  { code: 'FR', dial: '33', flag: '🇫🇷', label: 'France', search: 'fr 33 france franca 法国' },
  { code: 'GB', dial: '44', flag: '🇬🇧', label: 'United Kingdom', search: 'gb uk 44 britain reino unido 英国' },
  { code: 'DE', dial: '49', flag: '🇩🇪', label: 'Deutschland', search: 'de 49 germany alemanha 德国' },
  { code: 'IT', dial: '39', flag: '🇮🇹', label: 'Italia', search: 'it 39 italy italia 意大利' },
  { code: 'NL', dial: '31', flag: '🇳🇱', label: 'Nederland', search: 'nl 31 netherlands holanda 荷兰' },
  { code: 'BE', dial: '32', flag: '🇧🇪', label: 'Belgique', search: 'be 32 belgium belgica 比利时' },
  { code: 'CH', dial: '41', flag: '🇨🇭', label: 'Schweiz', search: 'ch 41 switzerland suica 瑞士' },
  { code: 'AT', dial: '43', flag: '🇦🇹', label: 'Österreich', search: 'at 43 austria 奥地利' },
  { code: 'LU', dial: '352', flag: '🇱🇺', label: 'Luxembourg', search: 'lu 352 luxemburgo 卢森堡' },
  { code: 'IE', dial: '353', flag: '🇮🇪', label: 'Ireland', search: 'ie 353 irlanda 爱尔兰' },
  { code: 'PL', dial: '48', flag: '🇵🇱', label: 'Polska', search: 'pl 48 poland polonia 波兰' },
  { code: 'SE', dial: '46', flag: '🇸🇪', label: 'Sverige', search: 'se 46 sweden suecia 瑞典' },
  { code: 'NO', dial: '47', flag: '🇳🇴', label: 'Norge', search: 'no 47 norway noruega 挪威' },
  { code: 'DK', dial: '45', flag: '🇩🇰', label: 'Danmark', search: 'dk 45 denmark dinamarca 丹麦' },
  { code: 'BR', dial: '55', flag: '🇧🇷', label: 'Brasil', search: 'br 55 brazil brasil 巴西' },
  { code: 'US', dial: '1', flag: '🇺🇸', label: 'United States', search: 'us usa 1 america eua 美国' },
  { code: 'CA', dial: '1', flag: '🇨🇦', label: 'Canada', search: 'ca 1 canada 加拿大' },
  { code: 'CN', dial: '86', flag: '🇨🇳', label: '中国', search: 'cn 86 china 中国 大陆' },
  { code: 'HK', dial: '852', flag: '🇭🇰', label: '香港', search: 'hk 852 hong kong 香港' },
  { code: 'MO', dial: '853', flag: '🇲🇴', label: '澳門', search: 'mo 853 macau macao 澳门 澳門' },
  { code: 'TW', dial: '886', flag: '🇹🇼', label: '台灣', search: 'tw 886 taiwan 台湾 台灣' },
  { code: 'JP', dial: '81', flag: '🇯🇵', label: '日本', search: 'jp 81 japan japao 日本' },
  { code: 'KR', dial: '82', flag: '🇰🇷', label: '대한민국', search: 'kr 82 korea coreia 韩国' },
  { code: 'SG', dial: '65', flag: '🇸🇬', label: 'Singapore', search: 'sg 65 singapura 新加坡' },
  { code: 'AU', dial: '61', flag: '🇦🇺', label: 'Australia', search: 'au 61 australia 澳大利亚' },
];

const DIALS_LONGEST_FIRST = Array.from(
  new Set(PHONE_COUNTRY_OPTIONS.map((o) => o.dial)),
).sort((a, b) => b.length - a.length);

export function findPhoneCountryByDial(dial: string): PhoneCountryOption | null {
  const clean = dial.replace(/\D/g, '');
  if (!clean) return null;
  return PHONE_COUNTRY_OPTIONS.find((o) => o.dial === clean) ?? null;
}

export function filterPhoneCountries(query: string): readonly PhoneCountryOption[] {
  const q = query.trim().toLowerCase().replace(/^\+/, '');
  if (!q) return PHONE_COUNTRY_OPTIONS;
  return PHONE_COUNTRY_OPTIONS.filter(
    (o) => o.search.includes(q) || o.label.toLowerCase().includes(q) || o.dial.startsWith(q),
  );
}

/**
 * Sole phone composer (dial code + typed number → E.164):
 * - A number typed with `+` / `00` wins over the dial code.
 * - Drops national trunk `0` (except Italy `39`, where leading 0 is part of landlines).
 */
/**
 * Validate composed E.164 phone number.
 * Portugal (+351) national numbers must be exactly 9 digits.
 */
export function isValidE164Phone(raw: string): boolean {
  const trimmed = raw.trim();
  if (!/^\+[1-9][0-9]{7,14}$/.test(trimmed)) return false;
  if (trimmed.startsWith('+351')) return /^\+351[0-9]{9}$/.test(trimmed);
  return true;
}

export function composeE164Phone(dial: string, typed: string): string {
  const t = typed.trim();
  const digits = t.replace(/\D/g, '');
  if (!digits) return '';
  if (t.startsWith('+')) return `+${digits}`;
  if (t.startsWith('00')) return `+${digits.slice(2)}`;
  const dialDigits = dial.replace(/\D/g, '') || DEFAULT_PHONE_DIAL;
  return `+${dialDigits}${dialDigits === '39' ? digits : digits.replace(/^0+/, '')}`;
}

/** Split an existing phone string (`+351 912 345 678`, `null`, etc.) into `{ dial, national }`. */
export function splitE164Phone(
  raw: string | null | undefined,
  defaultDial = DEFAULT_PHONE_DIAL,
): { dial: string; national: string } {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return { dial: defaultDial, national: '' };

  if (trimmed.startsWith('+') || trimmed.startsWith('00')) {
    const rest = trimmed.startsWith('+') ? trimmed.slice(1) : trimmed.slice(2);
    const digits = rest.replace(/\D/g, '');
    const matched = DIALS_LONGEST_FIRST.find((d) => digits.startsWith(d));
    if (matched) {
      return { dial: matched, national: digits.slice(matched.length) };
    }
    if (digits.length > 3) {
      return { dial: digits.slice(0, 3), national: digits.slice(3) };
    }
    return { dial: digits || defaultDial, national: '' };
  }

  return { dial: defaultDial, national: trimmed };
}
