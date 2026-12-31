import type { AuthorizedRestaurantId } from '@/lib/permissions/authorized-restaurant-id';
import imageCompression from 'browser-image-compression';
import {
  extensionForImageMime,
  MENU_IMAGE_ACCEPT,
  MENU_IMAGE_MAX_BYTES,
  resolveMenuImageDisplayUrl,
} from '@/lib/menu-image';
import type { Buffet, BuffetPriceRule, BuffetTimeSlot } from '@/types';
import type { MenuResolvedCalendarKind } from '@/lib/menu-time-slot';
import { pickTrilingualName, type TrilingualName } from '@/lib/i18n/pick-trilingual-name';

export const GUEST_WELCOME_LANGS = ['pt', 'en', 'zh'] as const;
export type GuestWelcomeLang = (typeof GUEST_WELCOME_LANGS)[number];

export type GuestWelcomeMode = 'template' | 'poster';
export type GuestWelcomeSlotIcon = 'sun' | 'moon' | 'fireworks';
export type GuestWelcomeColumnCalendar = 'weekday' | 'weekend' | 'holiday' | 'weekend_holiday';

export type GuestWelcomeI18nText = Record<GuestWelcomeLang, string>;
export type GuestWelcomePosterUrls = Record<GuestWelcomeLang, string | null>;

export type GuestWelcomeConfig = {
  enabled: boolean;
  mode: GuestWelcomeMode;
  poster_urls: GuestWelcomePosterUrls;
  title: GuestWelcomeI18nText;
  subtitle: GuestWelcomeI18nText;
  intro: GuestWelcomeI18nText;
  hidden_buffet_ids: string[];
  child_rule: GuestWelcomeI18nText;
  child_free: GuestWelcomeI18nText;
  show_legend: boolean;
  legend_title: GuestWelcomeI18nText;
  legend_body: GuestWelcomeI18nText;
  footnote: GuestWelcomeI18nText;
  cta: GuestWelcomeI18nText;
  updated_at: string | null;
};

export type GuestWelcomeBuffetPricingColumn = {
  key: string;
  slotId: string;
  slotName: string;
  slotNames?: TrilingualName;
  calendar: GuestWelcomeColumnCalendar;
  startTime: string;
  endTime: string;
  isAllDay: boolean;
  icon: GuestWelcomeSlotIcon;
  adultPrice: number | null;
  childPrice: number | null;
  isNow: boolean;
};

export type GuestWelcomeBuffetCard = {
  id: string;
  name: string;
  names?: TrilingualName;
  columns: GuestWelcomeBuffetPricingColumn[];
  hasChildPricing: boolean;
};

export const GUEST_WELCOME_POSTER_ACCEPT = MENU_IMAGE_ACCEPT;
export const GUEST_WELCOME_POSTER_MAX_BYTES = MENU_IMAGE_MAX_BYTES;
const POSTER_TARGET_MB = 0.92;
const POSTER_MAX_DIMENSION = 1800;

const TEXT_MAX = 240;
const SHORT_TEXT_MAX = 80;

export function defaultGuestWelcomeConfig(): GuestWelcomeConfig {
  return {
    enabled: false,
    mode: 'template',
    poster_urls: { pt: null, en: null, zh: null },
    title: {
      pt: 'BUFFET LIVRE',
      en: 'ALL YOU CAN EAT',
      zh: '自助套餐',
    },
    subtitle: {
      pt: 'All You Can Eat',
      en: 'Welcome',
      zh: 'All You Can Eat',
    },
    intro: {
      pt: 'Consulte os nossos menus e preços por horário antes de pedir.',
      en: 'Check our buffet packages and prices by time slot before ordering.',
      zh: '点餐前请先查看各套餐在不同时段的收费标准。',
    },
    hidden_buffet_ids: [],
    child_rule: {
      pt: 'Até 1,35 metros',
      en: 'Up to 1.35m height',
      zh: '身高 1.35m 以下',
    },
    child_free: {
      pt: 'Menores de 3 anos GRÁTIS',
      en: 'Under 3 years FREE',
      zh: '3 岁以下免费',
    },
    show_legend: true,
    legend_title: {
      pt: 'ÍCONES DE SUPLEMENTOS',
      en: 'SUPPLEMENT ICONS',
      zh: '加价与时段限定说明',
    },
    legend_body: {
      pt: 'Estes ícones indicam que estes pratos só estão disponíveis em determinados horários e que alguns requerem suplemento.',
      en: 'These icons indicate that these dishes are only available at certain times and some require a supplement.',
      zh: '以下图标表示该菜品仅在特定时段供应，部分菜品需额外加收费用。',
    },
    footnote: {
      pt: 'Bebidas e sobremesas não incluídas salvo indicação · IVA incluído à taxa legal em vigor.',
      en: 'Drinks & desserts not included unless noted · VAT included.',
      zh: '酒水与甜品默认不含在内 · 所有价格均已含法定增值税（IVA）。',
    },
    cta: {
      pt: 'Começar a Pedir',
      en: 'Start Ordering',
      zh: '开始点餐',
    },
    updated_at: null,
  };
}

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function cleanStr(v: unknown, maxLen: number): string {
  if (typeof v !== 'string') return '';
  return v.trim().slice(0, maxLen);
}

function normalizeI18nText(
  raw: unknown,
  fallback: GuestWelcomeI18nText,
  maxLen: number,
  useFallbackWhenMissing: boolean,
): GuestWelcomeI18nText {
  const rec = asRecord(raw);
  const pick = (lang: GuestWelcomeLang) => {
    if (typeof rec[lang] === 'string') return cleanStr(rec[lang], maxLen);
    return useFallbackWhenMissing ? fallback[lang] : '';
  };
  return {
    pt: pick('pt'),
    en: pick('en'),
    zh: pick('zh'),
  };
}

function normalizePosterUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
}

function normalizeUuidArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

export function isGuestWelcomeLang(v: unknown): v is GuestWelcomeLang {
  return v === 'pt' || v === 'en' || v === 'zh';
}

export function normalizeGuestWelcomeConfig(raw: unknown): GuestWelcomeConfig {
  const defaults = defaultGuestWelcomeConfig();
  const rec = asRecord(raw);
  const hasAnyKeys = Object.keys(rec).length > 0;
  const posterRec = asRecord(rec.poster_urls);

  return {
    enabled: typeof rec.enabled === 'boolean' ? rec.enabled : defaults.enabled,
    mode: rec.mode === 'poster' || rec.mode === 'template' ? rec.mode : defaults.mode,
    poster_urls: {
      pt: normalizePosterUrl(posterRec.pt),
      en: normalizePosterUrl(posterRec.en),
      zh: normalizePosterUrl(posterRec.zh),
    },
    title: normalizeI18nText(rec.title, defaults.title, SHORT_TEXT_MAX, !hasAnyKeys),
    subtitle: normalizeI18nText(rec.subtitle, defaults.subtitle, SHORT_TEXT_MAX, !hasAnyKeys),
    intro: normalizeI18nText(rec.intro, defaults.intro, TEXT_MAX, !hasAnyKeys),
    hidden_buffet_ids: normalizeUuidArray(rec.hidden_buffet_ids),
    child_rule: normalizeI18nText(rec.child_rule, defaults.child_rule, SHORT_TEXT_MAX, !hasAnyKeys),
    child_free: normalizeI18nText(rec.child_free, defaults.child_free, SHORT_TEXT_MAX, !hasAnyKeys),
    show_legend: typeof rec.show_legend === 'boolean' ? rec.show_legend : defaults.show_legend,
    legend_title: normalizeI18nText(
      rec.legend_title,
      defaults.legend_title,
      SHORT_TEXT_MAX,
      !hasAnyKeys,
    ),
    legend_body: normalizeI18nText(rec.legend_body, defaults.legend_body, TEXT_MAX, !hasAnyKeys),
    footnote: normalizeI18nText(rec.footnote, defaults.footnote, TEXT_MAX, !hasAnyKeys),
    cta: normalizeI18nText(rec.cta, defaults.cta, SHORT_TEXT_MAX, true),
    updated_at: typeof rec.updated_at === 'string' && rec.updated_at.trim() ? rec.updated_at.trim() : null,
  };
}

export function pickGuestWelcomeText(
  text: GuestWelcomeI18nText,
  lang: GuestWelcomeLang,
): string {
  return (
    text[lang]?.trim() ||
    text.pt?.trim() ||
    text.en?.trim() ||
    text.zh?.trim() ||
    ''
  );
}

/** Build a TrilingualName using optional name_pt/name_en/name_zh columns with base `name` fallback. */
export function buildTrilingualDisplayName(row: {
  name: string;
  name_pt?: string | null;
  name_en?: string | null;
  name_zh?: string | null;
}): TrilingualName {
  return {
    namePt: row.name_pt?.trim() || row.name.trim(),
    nameEn: row.name_en?.trim() || null,
    nameZh: row.name_zh?.trim() || null,
  };
}

/** Resolve localized display label for a buffet card or pricing column. */
export function resolveGuestWelcomeDisplayName(
  fallbackName: string,
  names: TrilingualName | undefined,
  lang: GuestWelcomeLang,
): string {
  if (!names) return fallbackName;
  return pickTrilingualName(names, lang) || fallbackName;
}

export function resolveGuestWelcomePosterUrl(
  config: Pick<GuestWelcomeConfig, 'poster_urls'>,
  lang: GuestWelcomeLang,
): string | null {
  const candidates = [
    config.poster_urls[lang],
    config.poster_urls.pt,
    config.poster_urls.en,
    config.poster_urls.zh,
  ];
  for (const ref of candidates) {
    const resolved = resolveMenuImageDisplayUrl(ref);
    if (resolved) return resolved;
  }
  return null;
}

export function guestWelcomePosterObjectPath(
  restaurantId: AuthorizedRestaurantId,
  lang: GuestWelcomeLang,
  mime: string,
  objectKey: string,
): string {
  const key = objectKey.trim();
  if (!key) throw new Error('welcome_poster_object_key_empty');
  return `${restaurantId}/welcome/poster-${lang}-${key}.${extensionForImageMime(mime)}`;
}

/** Client preprocess before welcome poster upload (keeps crisp vertical posters under 1MB). */
export async function compressGuestWelcomePosterFile(file: File): Promise<File> {
  if (file.size > GUEST_WELCOME_POSTER_MAX_BYTES * 10) {
    throw new Error('image_too_large');
  }
  const compressed = await imageCompression(file, {
    maxSizeMB: POSTER_TARGET_MB,
    maxWidthOrHeight: POSTER_MAX_DIMENSION,
    useWebWorker: true,
    fileType: file.type === 'image/png' ? 'image/png' : 'image/jpeg',
  });
  if (compressed.size > GUEST_WELCOME_POSTER_MAX_BYTES) {
    throw new Error('image_too_large');
  }
  return compressed;
}

function formatHm(dbTime: string): string {
  const parts = dbTime.split(':');
  return parts.length >= 2 ? `${parts[0].padStart(2, '0')}:${parts[1].padStart(2, '0')}` : dbTime;
}

function inferSlotIcon(
  calendar: GuestWelcomeColumnCalendar,
  startTimeHm: string,
): GuestWelcomeSlotIcon {
  if (calendar !== 'weekday') return 'fireworks';
  const hour = Number(startTimeHm.split(':')[0] || 0);
  return hour < 16 ? 'sun' : 'moon';
}

function ruleMatchesDate(rule: BuffetPriceRule, todayDate: string): boolean {
  if (!rule.is_active) return false;
  if (rule.valid_from && rule.valid_from > todayDate) return false;
  if (rule.valid_to && rule.valid_to < todayDate) return false;
  return true;
}

const DISPLAY_CALENDAR_KINDS = ['weekday', 'weekend', 'holiday'] as const;
type DisplayCalendarKind = (typeof DISPLAY_CALENDAR_KINDS)[number];

/**
 * Sole live buffet pricing projection for the guest welcome template.
 * Always reads from buffets + buffet_time_slots + buffet_price_rules (zero duplicate prices).
 * Each column carries BOTH adultPrice and childPrice (when enabled).
 */
export function buildGuestWelcomeBuffetCards(params: {
  buffets: readonly Buffet[];
  slots: readonly BuffetTimeSlot[];
  rules: readonly BuffetPriceRule[];
  config: Pick<GuestWelcomeConfig, 'hidden_buffet_ids'>;
  todayDate: string;
  currentSlotId: string | null;
  currentCalendarKind: MenuResolvedCalendarKind;
}): GuestWelcomeBuffetCard[] {
  const { buffets, slots, rules, config, todayDate, currentSlotId, currentCalendarKind } = params;
  const hiddenSet = new Set(config.hidden_buffet_ids);

  const visibleBuffets = buffets
    .filter((b) => b.is_active && !hiddenSet.has(b.id))
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name));

  const sortedSlots = slots
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));

  // Best active rule per (buffet_id, time_slot_id, calendar_kind)
  const bestRule = new Map<string, BuffetPriceRule>();
  for (const rule of rules) {
    if (
      rule.calendar_kind !== 'weekday' &&
      rule.calendar_kind !== 'weekend' &&
      rule.calendar_kind !== 'holiday'
    ) {
      continue;
    }
    if (!ruleMatchesDate(rule, todayDate)) continue;
    const key = `${rule.buffet_id}:${rule.time_slot_id}:${rule.calendar_kind}`;
    const existing = bestRule.get(key);
    if (
      !existing ||
      rule.priority > existing.priority ||
      (rule.priority === existing.priority && rule.valid_from > existing.valid_from)
    ) {
      bestRule.set(key, rule);
    }
  }

  const cards: GuestWelcomeBuffetCard[] = [];

  for (const buffet of visibleBuffets) {
    const rawCols: Array<{
      slot: BuffetTimeSlot;
      calendar: DisplayCalendarKind;
      adultPrice: number | null;
      childPrice: number | null;
    }> = [];

    for (const cal of DISPLAY_CALENDAR_KINDS) {
      for (const slot of sortedSlots) {
        const rule = bestRule.get(`${buffet.id}:${slot.id}:${cal}`);
        if (!rule) continue;
        const adultPrice = rule.adult_enabled ? Number(rule.adult_price) : null;
        const childPrice = rule.child_enabled ? Number(rule.child_price) : null;
        if (adultPrice == null && childPrice == null) continue;
        rawCols.push({ slot, calendar: cal, adultPrice, childPrice });
      }
    }

    // Merge identical weekend + holiday rules on the same slot into one clean `weekend_holiday` column.
    const merged: GuestWelcomeBuffetPricingColumn[] = [];
    const consumedHolidaySlots = new Set<string>();

    for (const entry of rawCols) {
      if (entry.calendar === 'holiday' && consumedHolidaySlots.has(entry.slot.id)) {
        continue;
      }

      let calendar: GuestWelcomeColumnCalendar = entry.calendar;
      if (entry.calendar === 'weekend') {
        const holidayMatch = rawCols.find(
          (other) =>
            other.calendar === 'holiday' &&
            other.slot.id === entry.slot.id &&
            other.adultPrice === entry.adultPrice &&
            other.childPrice === entry.childPrice,
        );
        if (holidayMatch) {
          calendar = 'weekend_holiday';
          consumedHolidaySlots.add(entry.slot.id);
        }
      }

      const startTime = formatHm(entry.slot.start_time);
      const endTime = formatHm(entry.slot.end_time);
      const isNow =
        currentSlotId === entry.slot.id &&
        ((calendar === 'weekend_holiday' &&
          (currentCalendarKind === 'weekend' || currentCalendarKind === 'holiday')) ||
          calendar === currentCalendarKind);

      merged.push({
        key: `${entry.slot.id}:${calendar}`,
        slotId: entry.slot.id,
        slotName: entry.slot.name,
        slotNames: buildTrilingualDisplayName(entry.slot),
        calendar,
        startTime,
        endTime,
        isAllDay: false,
        icon: inferSlotIcon(calendar, startTime),
        adultPrice: entry.adultPrice,
        childPrice: entry.childPrice,
        isNow,
      });
    }

    // Collapse multiple slots under the same non-weekday calendar when all have identical adult+child prices (e.g. Weekend/Holiday all-day flat rate).
    const finalCols: GuestWelcomeBuffetPricingColumn[] = [];
    const collapsedCalendars = new Set<GuestWelcomeColumnCalendar>();

    for (const col of merged) {
      if (col.calendar === 'weekday') {
        finalCols.push(col);
        continue;
      }
      if (collapsedCalendars.has(col.calendar)) continue;

      const sameCalendar = merged.filter((c) => c.calendar === col.calendar);
      const allSamePrice =
        sameCalendar.length > 1 &&
        sameCalendar.every(
          (c) => c.adultPrice === col.adultPrice && c.childPrice === col.childPrice,
        );

      if (allSamePrice) {
        collapsedCalendars.add(col.calendar);
        finalCols.push({
          ...col,
          key: `allday:${col.calendar}`,
          isAllDay: true,
          isNow: sameCalendar.some((c) => c.isNow),
        });
      } else {
        finalCols.push(col);
      }
    }

    if (finalCols.length === 0) continue;

    cards.push({
      id: buffet.id,
      name: buffet.name,
      names: buildTrilingualDisplayName(buffet),
      columns: finalCols,
      hasChildPricing: finalCols.some((c) => c.childPrice != null),
    });
  }

  return cards;
}

/** Reference-poster sample buffet card shown only in dashboard preview when store has no active buffets yet. */
export function sampleGuestWelcomeBuffetCards(lang: GuestWelcomeLang): GuestWelcomeBuffetCard[] {
  const names: Record<GuestWelcomeLang, { lunch: string; dinner: string; holiday: string }> = {
    pt: { lunch: 'ALMOÇO', dinner: 'JANTAR', holiday: 'FERIADO' },
    en: { lunch: 'LUNCH', dinner: 'DINNER', holiday: 'HOLIDAY' },
    zh: { lunch: '午餐', dinner: '晚餐', holiday: '周末/节假日' },
  };
  const n = names[lang];
  return [
    {
      id: 'sample-buffet-livre',
      name: 'BUFFET LIVRE',
      hasChildPricing: true,
      columns: [
        {
          key: 'sample-lunch',
          slotId: 'sample-lunch',
          slotName: n.lunch,
          calendar: 'weekday',
          startTime: '12:00',
          endTime: '15:00',
          isAllDay: false,
          icon: 'sun',
          adultPrice: 19.9,
          childPrice: 11.9,
          isNow: true,
        },
        {
          key: 'sample-dinner',
          slotId: 'sample-dinner',
          slotName: n.dinner,
          calendar: 'weekday',
          startTime: '19:00',
          endTime: '23:00',
          isAllDay: false,
          icon: 'moon',
          adultPrice: 24.9,
          childPrice: 15.9,
          isNow: false,
        },
        {
          key: 'sample-holiday',
          slotId: 'sample-holiday',
          slotName: n.holiday,
          calendar: 'weekend_holiday',
          startTime: '12:00',
          endTime: '23:00',
          isAllDay: true,
          icon: 'fireworks',
          adultPrice: 29.9,
          childPrice: 15.9,
          isNow: false,
        },
      ],
    },
  ];
}
