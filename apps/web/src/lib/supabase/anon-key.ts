declare global {
  interface Window {
    __MESA_SUPABASE_ANON_KEY__?: string;
  }
}

/**
 * Sole reader of the Supabase anon key.
 *
 * Every store has its own key while one prebuilt image serves them all, so the key must never be
 * fixed at build time: the server reads its own environment (the Docker build leaves the variable
 * unset, so Next does not inline it), and the browser reads what the root layout put on the page.
 */
export function getSupabaseAnonKey(): string {
  const key =
    typeof window === 'undefined'
      ? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
      : window.__MESA_SUPABASE_ANON_KEY__;
  if (!key) throw new Error('NEXT_PUBLIC_SUPABASE_ANON_KEY is not set');
  return key;
}

/** Inline script for the root layout; must run before any browser client is created. */
export function buildSupabaseAnonKeyScript(): string {
  const literal = JSON.stringify(getSupabaseAnonKey()).replace(/</g, '\\u003c');
  return `window.__MESA_SUPABASE_ANON_KEY__=${literal};`;
}
