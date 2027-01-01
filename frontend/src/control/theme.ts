import { useCallback, useEffect, useState } from 'react';

export type ControlTheme = 'light' | 'dark';

export const CONTROL_THEME_STORAGE_KEY = 'esokoko-control-theme';

export function getInitialControlTheme(): ControlTheme {
  if (typeof document !== 'undefined' && document.documentElement.classList.contains('dark')) {
    return 'dark';
  }
  try {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(CONTROL_THEME_STORAGE_KEY) : null;
    if (saved === 'dark' || saved === 'light') {
      return saved;
    }
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
  } catch {
    // Ignore storage access restrictions.
  }
  return 'light';
}

export function applyControlTheme(theme: ControlTheme): void {
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', theme === 'dark' ? '#08140F' : '#F5F7F6');
    }
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CONTROL_THEME_STORAGE_KEY, theme);
    }
  } catch {
    // Ignore storage access restrictions.
  }
}

export function useControlTheme() {
  const [theme, setThemeState] = useState<ControlTheme>(() => getInitialControlTheme());

  useEffect(() => {
    applyControlTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    function onStorage(e: StorageEvent) {
      if (e.key === CONTROL_THEME_STORAGE_KEY && (e.newValue === 'light' || e.newValue === 'dark')) {
        setThemeState(e.newValue);
      }
    }
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const setTheme = useCallback((next: ControlTheme) => {
    setThemeState(next);
    applyControlTheme(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: ControlTheme = prev === 'dark' ? 'light' : 'dark';
      applyControlTheme(next);
      return next;
    });
  }, []);

  return { theme, setTheme, toggleTheme };
}
