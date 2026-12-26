import { createBrowserClient } from '@supabase/ssr';
import { getSupabaseAnonKey } from '@/lib/supabase/anon-key';
import { getSupabaseAuthCookieOptions, getSupabaseUrl } from '@/lib/supabase/url';

/** Browser Supabase client (client components). */
export function createClient() {
  return createBrowserClient(
    getSupabaseUrl(),
    getSupabaseAnonKey(),
    {
      cookieOptions: getSupabaseAuthCookieOptions(),
    },
  );
}
