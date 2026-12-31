import 'server-only';

import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { MenuMediaStorage } from '@mesa/shared/menu-media-storage';
import type { AuthorizedRestaurantId, PublicRestaurantId } from '@/lib/permissions/authorized-restaurant-id';
import { menuMediaStorage } from '@/lib/menu-media-storage-server';
import { calendarDateInTimezone, type RestaurantTimeZone } from '@/lib/zoned-time';
import {
  resolveMenuCalendarKind,
  resolveMenuTimeSlotId,
} from '@/lib/menu-time-slot';
import {
  buildGuestWelcomeBuffetCards,
  GUEST_WELCOME_POSTER_MAX_BYTES,
  guestWelcomePosterObjectPath,
  normalizeGuestWelcomeConfig,
  type GuestWelcomeBuffetCard,
  type GuestWelcomeConfig,
  type GuestWelcomeLang,
} from '@/lib/guest-welcome';
import type { Buffet, BuffetPriceRule, BuffetTimeSlot } from '@/types';

const ALLOWED_IMAGE_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

async function removeWelcomePosterObject(
  storage: MenuMediaStorage,
  publicUrl: string | null | undefined,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const key = storage.keyFromPublicRef(publicUrl);
  if (!key) return { ok: true };
  try {
    await storage.remove([key]);
    return { ok: true };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Loads live buffet pricing cards for the guest welcome template (SSR & settings live preview).
 * Prices always come directly from buffets + buffet_time_slots + buffet_price_rules.
 */
export async function loadGuestWelcomeBuffetCards(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId | PublicRestaurantId,
  timeZone: RestaurantTimeZone,
  config: Pick<GuestWelcomeConfig, 'hidden_buffet_ids'>,
  at: Date = new Date(),
): Promise<GuestWelcomeBuffetCard[]> {
  const [buffetsRes, slotsRes, rulesRes, calendarRes, restaurantRes] = await Promise.all([
    admin
      .from('buffets')
      .select('id, restaurant_id, name, name_pt, name_en, name_zh, is_active, description, vat_rate, min_guest_count, created_at, updated_at')
      .eq('restaurant_id', restaurantId)
      .eq('is_active', true)
      .order('name'),
    admin
      .from('buffet_time_slots')
      .select('id, restaurant_id, name, name_pt, name_en, name_zh, start_time, end_time, weekdays, sort_order, created_at')
      .eq('restaurant_id', restaurantId)
      .order('sort_order')
      .order('name'),
    admin
      .from('buffet_price_rules')
      .select(
        'id, restaurant_id, buffet_id, time_slot_id, calendar_kind, valid_from, valid_to, adult_price, child_price, adult_enabled, child_enabled, priority, is_active, note, created_at',
      )
      .eq('restaurant_id', restaurantId)
      .eq('is_active', true)
      .order('priority', { ascending: false }),
    admin
      .from('buffet_calendar_overrides')
      .select('on_date, kind')
      .eq('restaurant_id', restaurantId),
    admin
      .from('restaurants')
      .select('buffet_friday_weekend_from')
      .eq('id', restaurantId)
      .maybeSingle(),
  ]);

  const buffets = (buffetsRes.data ?? []) as Buffet[];
  const slots = (slotsRes.data ?? []) as BuffetTimeSlot[];
  const rules = (rulesRes.data ?? []) as BuffetPriceRule[];
  const overrides = (calendarRes.data ?? []) as Array<{
    on_date: string;
    kind: 'holiday' | 'special';
  }>;
  const fridayWeekendFrom =
    typeof restaurantRes.data?.buffet_friday_weekend_from === 'string'
      ? restaurantRes.data.buffet_friday_weekend_from
      : null;

  const todayDate = calendarDateInTimezone(at, timeZone);
  const currentSlotId = resolveMenuTimeSlotId(slots, at, timeZone);
  const currentCalendarKind = resolveMenuCalendarKind(
    at,
    timeZone,
    { fridayWeekendFrom, overrides },
  );

  return buildGuestWelcomeBuffetCards({
    buffets,
    slots,
    rules,
    config,
    todayDate,
    currentSlotId,
    currentCalendarKind,
  });
}

export type WelcomePosterMutationResult =
  | { lang: GuestWelcomeLang; url: string | null; config: GuestWelcomeConfig }
  | { error: string; message?: string; status: number };

/** Sole write path for guest_welcome_config.poster_urls[lang] via menu-images storage adapter. */
export async function setRestaurantWelcomePoster(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  lang: GuestWelcomeLang,
  file: File | null,
  stripImage: boolean,
): Promise<WelcomePosterMutationResult> {
  const { data: existing, error: loadErr } = await admin
    .from('restaurants')
    .select('guest_welcome_config')
    .eq('id', restaurantId)
    .maybeSingle();

  if (loadErr || !existing) {
    return { error: 'query_failed', message: loadErr?.message, status: 500 };
  }

  const currentConfig = normalizeGuestWelcomeConfig(existing.guest_welcome_config);
  const previousUrl = currentConfig.poster_urls[lang];
  const storage = menuMediaStorage(admin);

  let nextUrl: string | null | undefined;
  let uploadedPath: string | null = null;

  if (stripImage && !file) {
    nextUrl = null;
  } else if (file) {
    if (!ALLOWED_IMAGE_MIME.has(file.type) || file.size > GUEST_WELCOME_POSTER_MAX_BYTES) {
      return { error: 'invalid_image', status: 400 };
    }
    const path = guestWelcomePosterObjectPath(restaurantId, lang, file.type, randomUUID());
    try {
      await storage.put(path, new Uint8Array(await file.arrayBuffer()), file.type);
    } catch (error) {
      return {
        error: 'upload_failed',
        message: error instanceof Error ? error.message : String(error),
        status: 500,
      };
    }
    uploadedPath = path;
    nextUrl = storage.publicRef(path);
  }

  if (nextUrl === undefined) {
    return { lang, url: previousUrl, config: currentConfig };
  }

  const nextConfig: GuestWelcomeConfig = {
    ...currentConfig,
    poster_urls: {
      ...currentConfig.poster_urls,
      [lang]: nextUrl,
    },
    updated_at: new Date().toISOString(),
  };

  const { error: updateErr } = await admin
    .from('restaurants')
    .update({ guest_welcome_config: nextConfig })
    .eq('id', restaurantId);

  if (updateErr) {
    if (uploadedPath) {
      await storage.remove([uploadedPath]).catch(() => undefined);
    }
    return { error: 'update_failed', message: updateErr.message, status: 500 };
  }

  if (previousUrl && previousUrl !== nextUrl) {
    const removed = await removeWelcomePosterObject(storage, previousUrl);
    if (!removed.ok) {
      await admin
        .from('restaurants')
        .update({ guest_welcome_config: currentConfig })
        .eq('id', restaurantId);
      if (uploadedPath) {
        await storage.remove([uploadedPath]).catch(() => undefined);
      }
      return { error: 'cleanup_failed', message: removed.message, status: 500 };
    }
  }

  return { lang, url: nextUrl, config: nextConfig };
}
