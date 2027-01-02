/** Ops console appearance preference — one storage key, one DOM attribute (`data-theme`). */

export type OpsThemeMode = 'dark' | 'light';

export const OPS_THEME_STORAGE_KEY = 'ops-theme';
export const DEFAULT_OPS_THEME: OpsThemeMode = 'dark';

export function parseOpsThemeMode(value: string | null | undefined): OpsThemeMode | null {
  return value === 'dark' || value === 'light' ? value : null;
}

/** Apply theme to the document. Safe only in the browser. */
export function applyOpsDocumentTheme(theme: OpsThemeMode): void {
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.style.colorScheme = theme;
}

export function readStoredOpsTheme(): OpsThemeMode | null {
  try {
    return parseOpsThemeMode(localStorage.getItem(OPS_THEME_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function persistOpsTheme(theme: OpsThemeMode): void {
  try {
    localStorage.setItem(OPS_THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage errors (private mode / quota).
  }
}

/** Inline bootstrap for `layout.tsx` — keeps first paint in sync with stored preference. */
export function buildOpsThemeInitScript(): string {
  return `(() => {
  const key = ${JSON.stringify(OPS_THEME_STORAGE_KEY)};
  const fallback = ${JSON.stringify(DEFAULT_OPS_THEME)};
  let theme = fallback;
  try {
    const saved = localStorage.getItem(key);
    if (saved === 'dark' || saved === 'light') theme = saved;
  } catch {}
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.style.colorScheme = theme;
})();`;
}
