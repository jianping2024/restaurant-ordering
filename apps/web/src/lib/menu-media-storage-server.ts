
import type { SupabaseClient } from '@supabase/supabase-js';
import { isLocalHttpMenuImageOrigin } from '@mesa/shared';
import { createMenuMediaStorage, type MenuMediaStorage } from '@mesa/shared/menu-media-storage';
import { getPublishedSupabaseUrl, isSupabaseBrowserSameOrigin } from '@/lib/supabase/url';

/**
 * Sole app constructor for menu media storage (dish photos / list thumbs / dish videos /
 * storefront images). Provider comes from env `MENU_MEDIA_STORAGE` (see `@mesa/shared`
 * `menu-media-storage`). Supabase refs: Mode B same-origin + local HTTP Storage →
 * root-relative; cloud Supabase → https absolute. R2 refs: `R2_PUBLIC_BASE_URL/<key>`.
 */
export function menuMediaStorage(admin: SupabaseClient): MenuMediaStorage {
  const publishedOrigin = getPublishedSupabaseUrl();
  return createMenuMediaStorage({
    admin,
    supabasePublicRef: {
      sameOrigin: isSupabaseBrowserSameOrigin() || isLocalHttpMenuImageOrigin(publishedOrigin),
      publishedOrigin,
    },
  });
}
