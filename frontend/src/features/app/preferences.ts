import type { DiscoveryViewMode } from '../../components/MarketCard';
import type { Locale } from '../../i18n';

export const LOCALE_STORAGE_KEY = 'esekoko_locale';
export const THEME_STORAGE_KEY = 'esekoko_theme';
export const VIEWMODE_STORAGE_KEY = 'esekoko_view_mode';
export const WATCHLIST_STORAGE_KEY = 'esekoko_watchlist';

export const APP_CATEGORIES = [
  'All',
  'Economy',
  'Sports',
  'Culture',
  'Weather & farming',
  'Finance',
  'Companies',
  'Tech & business',
] as const;

export function readInitialLocale(): Locale {
  try {
    const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved === 'rw' || saved === 'en' || saved === 'fr') return saved;
  } catch {
    // Ignore storage access errors in restricted iframe contexts
  }
  return 'en';
}

export function readInitialIsDark(): boolean {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
  } catch {
    // Ignore storage access errors in restricted iframe contexts
  }
  return true;
}

export function readInitialViewMode(): DiscoveryViewMode {
  try {
    const saved = localStorage.getItem(VIEWMODE_STORAGE_KEY);
    return saved === 'trader' ? 'trader' : 'prediction';
  } catch {
    return 'prediction';
  }
}
