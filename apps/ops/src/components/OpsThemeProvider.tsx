'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react';
import {
  DEFAULT_OPS_THEME,
  OPS_THEME_STORAGE_KEY,
  applyOpsDocumentTheme,
  parseOpsThemeMode,
  persistOpsTheme,
  readStoredOpsTheme,
  type OpsThemeMode,
} from '@/lib/theme';

interface OpsThemeContextValue {
  theme: OpsThemeMode;
  setTheme: (next: OpsThemeMode) => void;
  toggleTheme: () => void;
}

const OpsThemeContext = createContext<OpsThemeContextValue>({
  theme: DEFAULT_OPS_THEME,
  setTheme: () => {},
  toggleTheme: () => {},
});

export function OpsThemeProvider({ children }: { children: React.ReactNode }) {
  // Matches server HTML on first paint; inline script + useLayoutEffect sync before paint.
  const [theme, setThemeState] = useState<OpsThemeMode>(DEFAULT_OPS_THEME);

  const setTheme = useCallback((next: OpsThemeMode) => {
    setThemeState(next);
    persistOpsTheme(next);
    applyOpsDocumentTheme(next);
  }, []);

  useLayoutEffect(() => {
    const initial =
      readStoredOpsTheme() ??
      parseOpsThemeMode(document.documentElement.getAttribute('data-theme')) ??
      DEFAULT_OPS_THEME;
    setThemeState(initial);
    applyOpsDocumentTheme(initial);
  }, []);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== OPS_THEME_STORAGE_KEY) return;
      const next = parseOpsThemeMode(event.newValue) ?? DEFAULT_OPS_THEME;
      setThemeState(next);
      applyOpsDocumentTheme(next);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const value = useMemo(
    () => ({
      theme,
      setTheme,
      toggleTheme: () => setTheme(theme === 'dark' ? 'light' : 'dark'),
    }),
    [theme, setTheme],
  );

  return <OpsThemeContext.Provider value={value}>{children}</OpsThemeContext.Provider>;
}

export function useOpsThemeMode() {
  return useContext(OpsThemeContext);
}
