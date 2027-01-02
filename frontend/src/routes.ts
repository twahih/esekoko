import type { ActiveRoute } from './types';

const PENDING_ROUTE_STORAGE_KEY = 'esekoko_pending_return_route';

const LEGAL_PAGES = new Set(['terms', 'rules', 'privacy', 'responsible-play']);
const AUTH_MODES = new Set(['signin', 'signup', 'reset', 'signout']);
const SOCIAL_TABS = new Set(['feed', 'chats', 'profile', 'leaderboard']);

export interface ParsedPublicRoute {
  route: ActiveRoute;
  category?: string;
}

export function isProtectedPublicRoute(route: ActiveRoute): boolean {
  return route.view !== 'auth' && route.view !== 'legal' && route.view !== 'help';
}

export function parsePublicRoute(pathname: string, search = ''): ParsedPublicRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const parts = clean.split('/').filter(Boolean);

  if (clean === '/') {
    const cat = params.get('cat')?.trim();
    if (cat === 'Watchlist') {
      return { route: { view: 'watchlist' } };
    }
    return {
      route: { view: 'home' },
      ...(cat ? { category: cat } : {}),
    };
  }

  const head = parts[0];
  const second = parts[1] ? decodeURIComponent(parts[1]) : undefined;

  if (head === 'watchlist') {
    return { route: { view: 'watchlist' } };
  }

  if (head === 'news' || head === 'today') {
    const rawTab = params.get('tab');
    const tab =
      rawTab === 'latest' || rawTab === 'following' || rawTab === 'for_you'
        ? rawTab
        : 'for_you';
    const cat = params.get('cat')?.trim();
    return {
      route: { view: 'today', tab },
      ...(cat ? { category: cat } : {}),
    };
  }

  if (head === 'story' && second) {
    return { route: { view: 'story', storyId: second } };
  }

  if (head === 'watch') {
    const itemId = params.get('item')?.trim() || undefined;
    const videoId = params.get('v')?.trim() || undefined;
    const rawT = params.get('t');
    const parsedT = rawT ? Number(rawT) : NaN;
    const startSeconds = Number.isFinite(parsedT) && parsedT >= 0 ? Math.floor(parsedT) : undefined;
    return {
      route: {
        view: 'watch',
        ...(itemId ? { itemId } : {}),
        ...(videoId ? { videoId } : {}),
        ...(startSeconds !== undefined ? { startSeconds } : {}),
      },
    };
  }

  if (head === 'following') {
    return { route: { view: 'following' } };
  }

  if (head === 'markets') {
    return { route: { view: 'browse' } };
  }

  if (head === 'market' && second) {
    return { route: { view: 'market', marketId: second } };
  }

  if (head === 'event' && second) {
    const marketId = params.get('market')?.trim() || undefined;
    return { route: { view: 'event', eventId: second, marketId } };
  }

  if (head === 'portfolio') {
    return { route: { view: 'portfolio' } };
  }

  if (head === 'wallet') {
    return { route: { view: 'wallet' } };
  }

  if (head === 'account') {
    return { route: { view: 'account' } };
  }

  if (head === 'suggestions') {
    const tabParam = params.get('tab');
    const tab = tabParam === 'submit' ? 'submit' : 'explore';
    const suggestionId = params.get('id')?.trim() || undefined;
    return { route: { view: 'suggestions', tab, suggestionId } };
  }

  if (head === 'social') {
    const rawTab = params.get('tab') ?? 'feed';
    const tab = (SOCIAL_TABS.has(rawTab) ? rawTab : 'feed') as
      | 'feed'
      | 'chats'
      | 'profile'
      | 'leaderboard';
    const profileUserId = params.get('user')?.trim() || undefined;
    const profileHandle = params.get('handle')?.trim() || undefined;
    return {
      route: {
        view: 'social',
        tab,
        ...(profileUserId ? { profileUserId } : {}),
        ...(profileHandle ? { profileHandle } : {}),
      },
    };
  }

  if (head === 'help') {
    return { route: { view: 'help' } };
  }

  if (head === 'legal') {
    const page = (second && LEGAL_PAGES.has(second) ? second : 'terms') as
      | 'terms'
      | 'rules'
      | 'privacy'
      | 'responsible-play';
    return { route: { view: 'legal', page } };
  }

  if (head === 'auth') {
    const mode = (second && AUTH_MODES.has(second) ? second : 'signin') as
      | 'signin'
      | 'signup'
      | 'reset'
      | 'signout';
    return { route: { view: 'auth', mode } };
  }

  return { route: { view: 'home' } };
}

export function buildPublicPath(route: ActiveRoute, selectedCategory?: string): string {
  switch (route.view) {
    case 'home': {
      if (selectedCategory && selectedCategory !== 'All' && selectedCategory !== 'Watchlist') {
        return `/?cat=${encodeURIComponent(selectedCategory)}`;
      }
      return '/';
    }
    case 'today': {
      const qs = new URLSearchParams();
      if (route.tab && route.tab !== 'for_you') qs.set('tab', route.tab);
      if (selectedCategory && selectedCategory !== 'All' && selectedCategory !== 'Watchlist') {
        qs.set('cat', selectedCategory);
      }
      const query = qs.toString();
      return `/news${query ? `?${query}` : ''}`;
    }
    case 'story':
      return `/story/${encodeURIComponent(route.storyId)}`;
    case 'watch': {
      const qs = new URLSearchParams();
      if (route.itemId) qs.set('item', route.itemId);
      if (route.videoId) qs.set('v', route.videoId);
      if (route.startSeconds !== undefined && route.startSeconds > 0) {
        qs.set('t', String(Math.floor(route.startSeconds)));
      }
      const query = qs.toString();
      return `/watch${query ? `?${query}` : ''}`;
    }
    case 'following':
      return '/following';
    case 'browse':
      return '/markets';
    case 'market':
      return `/market/${encodeURIComponent(route.marketId)}`;
    case 'event': {
      const qs = new URLSearchParams();
      if (route.marketId) qs.set('market', route.marketId);
      const query = qs.toString();
      return `/event/${encodeURIComponent(route.eventId)}${query ? `?${query}` : ''}`;
    }
    case 'portfolio':
      return '/portfolio';
    case 'wallet':
      return '/wallet';
    case 'watchlist':
      return '/watchlist';
    case 'account':
      return '/account';
    case 'suggestions': {
      const qs = new URLSearchParams();
      if (route.tab && route.tab !== 'explore') qs.set('tab', route.tab);
      if (route.suggestionId) qs.set('id', route.suggestionId);
      const query = qs.toString();
      return `/suggestions${query ? `?${query}` : ''}`;
    }
    case 'social': {
      const qs = new URLSearchParams();
      if (route.tab && route.tab !== 'feed') qs.set('tab', route.tab);
      if (route.profileUserId) qs.set('user', route.profileUserId);
      if (route.profileHandle) qs.set('handle', route.profileHandle);
      const query = qs.toString();
      return `/social${query ? `?${query}` : ''}`;
    }
    case 'help':
      return '/help';
    case 'legal':
      return `/legal/${route.page}`;
    case 'auth':
      return `/auth/${route.mode}`;
  }
}

export function savePendingPublicReturnPath(path: string | null): void {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    if (path && !path.startsWith('/auth')) {
      window.sessionStorage.setItem(PENDING_ROUTE_STORAGE_KEY, path);
    } else {
      window.sessionStorage.removeItem(PENDING_ROUTE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors
  }
}

export function loadPendingPublicReturnPath(): string | null {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    const saved = window.sessionStorage.getItem(PENDING_ROUTE_STORAGE_KEY);
    if (!saved || !saved.startsWith('/') || saved.startsWith('/control') || saved.startsWith('/auth')) {
      return null;
    }
    return saved;
  } catch {
    return null;
  }
}
