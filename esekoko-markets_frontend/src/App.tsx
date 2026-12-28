import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'framer-motion';
import {
  Bell,
  Briefcase,
  ChevronRight,
  Menu,
  MessageSquarePlus,
  Moon,
  Search,
  Sun,
  TrendingUp,
  Wallet as WalletIcon,
  X,
} from 'lucide-react';
import {
  cancelUserOrder,
  createInitialState,
  depositPlayFunds,
  getAvailableCash,
  getBestAsk,
  loadState,
  markAllNotificationsRead,
  registerAccount,
  saveState,
  signInAccount,
  signOutAccount,
  switchDemoAccount,
  withdrawPlayFunds,
} from './engine';
import { ExchangeServicesProvider } from './api/ExchangeServicesContext';
import { applyBackendAccountSnapshot } from './api/syncBackendState';
import type { BackendMeResponse } from './api/contracts';
import {
  CATEGORY_LABELS,
  formatMoney,
  translate,
  type Locale,
} from './i18n';
import { LEAGUE_MARKETS } from './sports/leaguesData';
import { NBA_GAMES } from './sports/nbaMockData';
import type {
  ActiveRoute,
  AlertDirection,
  AppNotification,
  ExchangeState,
  Market,
  OrderResult,
  PriceAlert,
  Side,
} from './types';
import {
  createPriceAlert,
  evaluatePriceAlerts,
  getBrowserPushStatus,
  loadPriceAlerts,
  requestBrowserPushPermission,
  savePriceAlerts,
  sendBrowserPushNotification,
  type BrowserPushStatus,
} from './priceAlerts';
import { AccountDrawer } from './components/AccountDrawer';
import { AccountView } from './components/AccountView';
import { AdminOpsView } from './components/AdminOpsView';
import { AdminSuggestionsView } from './components/AdminSuggestionsView';
import { AuthModal } from './components/AuthModal';
import { AuthView, type AuthPageMode } from './components/AuthView';
import { useExchangeIntegration } from './hooks/useExchangeIntegration';
import { BetTicket } from './components/BetTicket';
import { DepositModal } from './components/DepositModal';
import { HomeView } from './components/HomeView';
import { LegalView, type LegalPageKey } from './components/LegalView';
import type { DiscoveryViewMode } from './components/MarketCard';
import { MarketDetailView } from './components/MarketDetailView';
import { NotificationsDrawer } from './components/NotificationsDrawer';
import { PortfolioView } from './components/PortfolioView';
import { PriceAlertModal } from './components/PriceAlertModal';
import { SuggestionsView } from './components/SuggestionsView';
import { WalletView } from './components/WalletView';

const LOCALE_STORAGE_KEY = 'esekoko_locale';
const THEME_STORAGE_KEY = 'esekoko_theme';
const VIEWMODE_STORAGE_KEY = 'esekoko_view_mode';
const WATCHLIST_STORAGE_KEY = 'esekoko_watchlist';
const CATEGORIES = ['All', 'Economy', 'Sports', 'Weather & farming', 'Finance', 'Companies'] as const;

export default function App() {
  const [state, setState] = useState<ExchangeState>(() => loadState());
  const [locale, setLocale] = useState<Locale>(() => {
    const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved === 'rw' || saved === 'en' || saved === 'fr') return saved;
    return 'en';
  });
  const [isDark, setIsDark] = useState<boolean>(() => {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
    return true;
  });

  const [route, setRoute] = useState<ActiveRoute>(() =>
    state.user.signedIn ? { view: 'home' } : { view: 'auth', mode: 'signin' }
  );
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [liveFocusSeq, setLiveFocusSeq] = useState<number>(0);
  const [viewMode, setViewMode] = useState<DiscoveryViewMode>(() => {
    const saved = localStorage.getItem(VIEWMODE_STORAGE_KEY);
    return saved === 'trader' ? 'trader' : 'prediction';
  });
  const [watchlist, setWatchlist] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(WATCHLIST_STORAGE_KEY);
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  // Quick-trade sheet (mobile bottom sheet / desktop modal from Home)
  const [ticketState, setTicketState] = useState<{
    market: Market;
    side: Side;
    mode: 'buy' | 'cashout';
  } | null>(null);

  const [authModal, setAuthModal] = useState<'signin' | 'signup' | null>(null);
  const [depositOpen, setDepositOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [priceAlerts, setPriceAlerts] = useState<PriceAlert[]>(() => loadPriceAlerts());
  const [alertModalMarket, setAlertModalMarket] = useState<Market | null>(null);
  const [pushStatus, setPushStatus] = useState<BrowserPushStatus>(() => getBrowserPushStatus());
  const [backendPayments, setBackendPayments] = useState<BackendMeResponse['payments']>([]);
  const stateRef = useRef<ExchangeState>(state);
  const { services, lastEvent } = useExchangeIntegration(stateRef, setState);

  const refreshBackendMarkets = async () => {
    if (services.core.kind !== 'backend') return;
    const [mkRes, evRes] = await Promise.all([
      services.core.listMarkets(),
      services.core.listEvents(),
    ]);
    setState((prev) => ({
      ...prev,
      markets: mkRes.ok && mkRes.data && mkRes.data.length > 0 ? mkRes.data : prev.markets,
      events: evRes.ok && evRes.data ? evRes.data : prev.events,
    }));
  };

  // Hydrate markets, events, and any existing cookie session from FastAPI when VITE_API_MODE=backend
  useEffect(() => {
    if (services.core.kind !== 'backend') return;
    let cancelled = false;
    void (async () => {
      const [mkRes, evRes, meRes, notifRes] = await Promise.all([
        services.core.listMarkets(),
        services.core.listEvents(),
        services.core.getMe(),
        services.notifications.listNotifications(),
      ]);
      if (cancelled) return;
      if (meRes.ok && meRes.data) {
        setBackendPayments(meRes.data.payments ?? []);
      }
      setState((prev) => {
        let next: ExchangeState = {
          ...prev,
          markets: mkRes.ok && mkRes.data && mkRes.data.length > 0 ? mkRes.data : prev.markets,
          events: evRes.ok && evRes.data ? evRes.data : prev.events,
        };
        if (meRes.ok && meRes.data) {
          next = applyBackendAccountSnapshot(
            next,
            meRes.data,
            notifRes.ok ? notifRes.data : undefined
          );
        }
        return next;
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [services]);

  // Apply live backend price/status updates from SSE/WS/polling stream
  useEffect(() => {
    if (services.core.kind !== 'backend' || !lastEvent) return;
    if (lastEvent.type !== 'market.price_changed' || !lastEvent.entity_id) return;
    const payload = lastEvent.data as {
      lastYesPrice?: number;
      status?: Market['status'];
      volume?: number;
    };
    setState((prev) => {
      let changed = false;
      const nextMarkets = prev.markets.map((m) => {
        if (m.id !== lastEvent.entity_id) return m;
        const nextPrice =
          typeof payload.lastYesPrice === 'number' ? payload.lastYesPrice : m.lastYesPrice;
        const nextStatus = payload.status ?? m.status;
        const nextVol = typeof payload.volume === 'number' ? payload.volume : m.volumeContracts;
        if (
          nextPrice === m.lastYesPrice &&
          nextStatus === m.status &&
          nextVol === m.volumeContracts
        ) {
          return m;
        }
        changed = true;
        return {
          ...m,
          lastYesPrice: nextPrice,
          status: nextStatus,
          volumeContracts: nextVol,
        };
      });
      return changed ? { ...prev, markets: nextMarkets } : prev;
    });
  }, [services, lastEvent]);

  // Keep latest state ref for delayed async modal callbacks & persist exchange state
  useEffect(() => {
    stateRef.current = state;
    saveState(state);
  }, [state]);

  // Persist locale and update <html lang>
  useEffect(() => {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    document.documentElement.lang = locale;
  }, [locale]);

  // Sync dark mode class on <html>
  useEffect(() => {
    localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
    if (isDark) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDark]);

  const showToast = (msg: string) => {
    setToast(msg);
  };

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(id);
  }, [toast]);

  // Enforce strict unauthenticated barrier & clear protected overlays when signed out
  useEffect(() => {
    if (state.user.signedIn) return;
    setTicketState(null);
    setDepositOpen(false);
    setNotifOpen(false);
    setAlertModalMarket(null);
    setDrawerOpen(false);
    setAuthModal(null);
    setRoute((curr) =>
      curr.view === 'auth' || curr.view === 'legal'
        ? curr
        : { view: 'auth', mode: 'signin' }
    );
  }, [state.user.signedIn]);

  // Close topmost modal/drawer with Escape key
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (alertModalMarket) setAlertModalMarket(null);
      else if (depositOpen) setDepositOpen(false);
      else if (authModal) setAuthModal(null);
      else if (ticketState) setTicketState(null);
      else if (notifOpen) setNotifOpen(false);
      else if (drawerOpen) setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [alertModalMarket, depositOpen, authModal, ticketState, notifOpen, drawerOpen]);

  // Persist price alerts
  useEffect(() => {
    savePriceAlerts(priceAlerts);
  }, [priceAlerts]);

  // Evaluate active price alerts whenever market prices or active user change
  useEffect(() => {
    if (!state.user.signedIn) return;
    const { updatedAlerts, triggered } = evaluatePriceAlerts(
      priceAlerts,
      state.markets,
      state.user.id
    );
    if (triggered.length === 0) return;

    setPriceAlerts(updatedAlerts);

    const now = Date.now();
    const newNotifications: AppNotification[] = triggered.map(
      ({ alert, currentProbability }, idx) => {
        const sideLabel =
          alert.side === 'yes'
            ? translate(locale, 'answer.yes')
            : translate(locale, 'answer.no');
        const op = alert.direction === 'above' ? '≥' : '≤';
        const marketObj = state.markets.find((m) => m.id === alert.marketId);
        const marketTitle = marketObj ? marketObj.title[locale] : alert.marketTitle;
        const title = translate(locale, 'alerts.triggeredTitle', {
          side: sideLabel,
          op,
          target: alert.targetProbability,
        });
        const body = translate(locale, 'alerts.triggeredBody', {
          market: marketTitle,
          current: currentProbability,
          side: sideLabel,
        });

        if (alert.pushEnabled) {
          sendBrowserPushNotification(title, body, () => {
            const targetMarket = stateRef.current.markets.find((m) => m.id === alert.marketId);
            if (targetMarket) {
              handleOpenMarket(targetMarket);
            }
          });
        }

        return {
          id: `notif_alert_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
          userId: alert.userId,
          marketId: alert.marketId,
          title,
          body,
          read: false,
          createdAt: now,
        };
      }
    );

    setState((prev) => ({
      ...prev,
      notifications: [...newNotifications, ...prev.notifications],
    }));

    const first = newNotifications[0];
    if (first) {
      showToast(
        newNotifications.length > 1
          ? `${first.title} (+${newNotifications.length - 1})`
          : first.title
      );
    }
  }, [priceAlerts, state.markets, state.user.id, state.user.signedIn, locale]);

  // Persist viewMode & watchlist
  useEffect(() => {
    localStorage.setItem(VIEWMODE_STORAGE_KEY, viewMode);
  }, [viewMode]);

  useEffect(() => {
    try {
      localStorage.setItem(WATCHLIST_STORAGE_KEY, JSON.stringify(watchlist));
    } catch {
      // ignore storage errors
    }
  }, [watchlist]);

  const toggleWatch = (marketId: string) => {
    setWatchlist((prev) =>
      prev.includes(marketId) ? prev.filter((id) => id !== marketId) : [...prev, marketId]
    );
  };

  const availableCash = useMemo(() => getAvailableCash(state), [state]);

  const handleTradeResult = (result: OrderResult, side: Side, isCashout = false) => {
    if (!result.ok) {
      showToast(translate(locale, (result.error ?? 'state.error') as never));
      return;
    }
    setState(result.state);
    const sideLabel =
      side === 'yes' ? translate(locale, 'answer.yes') : translate(locale, 'answer.no');
    if (isCashout) {
      showToast(
        translate(locale, 'trade.cashOutSuccess', {
          qty: result.filled,
          side: sideLabel,
          amount: formatMoney(result.nettedAmount - result.totalSpent - result.totalFees, locale),
        })
      );
      return;
    }
    const parts: string[] = [];
    if (result.filled > 0) {
      parts.push(
        translate(locale, 'trade.filledNotice', {
          qty: result.filled,
          side: sideLabel,
        })
      );
    }
    if (result.resting > 0) {
      parts.push(translate(locale, 'trade.restingNotice', { qty: result.resting }));
    }
    if (result.nettedAmount > 0) {
      parts.push(
        translate(locale, 'trade.nettedNotice', {
          amount: formatMoney(result.nettedAmount, locale),
        })
      );
    }
    showToast(parts.join(' '));
  };

  const handleOpenMarket = (market: Market) => {
    if (market.eventId) {
      setRoute({ view: 'event', eventId: market.eventId, marketId: market.id });
    } else {
      setRoute({ view: 'market', marketId: market.id });
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const cycleLocale = () => {
    const next: Locale = locale === 'rw' ? 'en' : locale === 'en' ? 'fr' : 'rw';
    setLocale(next);
  };

  const effectiveRoute: ActiveRoute =
    !state.user.signedIn && route.view !== 'legal'
      ? { view: 'auth', mode: route.view === 'auth' ? route.mode : 'signin' }
      : route;

  const activeMarket =
    state.user.signedIn && effectiveRoute.view === 'market'
      ? state.markets.find((m) => m.id === effectiveRoute.marketId)
      : state.user.signedIn && effectiveRoute.view === 'event'
        ? state.markets.find((m) => m.id === effectiveRoute.marketId) ??
          state.markets.find((m) => m.eventId === effectiveRoute.eventId)
        : undefined;

  const activeEvent =
    state.user.signedIn && effectiveRoute.view === 'event'
      ? state.events.find((e) => e.id === effectiveRoute.eventId)
      : undefined;

  const logoSrc = isDark ? '/logo/lockup-dark.svg' : '/logo/lockup-light.svg';
  const userNotifications = useMemo(
    () => state.notifications.filter((n) => n.userId === state.user.id),
    [state.notifications, state.user.id]
  );
  const unreadNotifCount = userNotifications.filter((n) => !n.read).length;

  const userPriceAlerts = useMemo(
    () => priceAlerts.filter((a) => a.userId === state.user.id),
    [priceAlerts, state.user.id]
  );

  const liveEventCount = useMemo(() => {
    const liveNba = NBA_GAMES.filter((g) => g.status === 'live').length;
    const liveLeagues = LEAGUE_MARKETS.filter((m) =>
      m.subtitle.toUpperCase().startsWith('LIVE')
    ).length;
    return liveNba + liveLeagues;
  }, []);

  const handleOpenLiveFeed = () => {
    setSearchQuery('');
    setSelectedCategory('Sports');
    setLiveFocusSeq((n) => n + 1);
    setRoute({ view: 'home' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleRequestPush = async (): Promise<BrowserPushStatus> => {
    const status = await requestBrowserPushPermission();
    setPushStatus(status);
    if (status === 'granted') {
      showToast(translate(locale, 'alerts.pushGrantedToast'));
    } else if (status === 'denied') {
      showToast(translate(locale, 'alerts.pushDeniedToast'));
    }
    return status;
  };

  const handleCreateAlert = (params: {
    market: Market;
    side: Side;
    direction: AlertDirection;
    targetProbability: number;
    pushEnabled: boolean;
  }) => {
    const created = createPriceAlert({
      userId: state.user.id,
      market: params.market,
      marketTitle: params.market.title[locale],
      side: params.side,
      direction: params.direction,
      targetProbability: params.targetProbability,
      pushEnabled: params.pushEnabled,
    });
    setPriceAlerts((prev) => [created, ...prev]);
    const sideLabel =
      params.side === 'yes'
        ? translate(locale, 'answer.yes')
        : translate(locale, 'answer.no');
    const op = params.direction === 'above' ? '≥' : '≤';
    showToast(
      translate(locale, 'alerts.createdToast', {
        side: sideLabel,
        op,
        target: created.targetProbability,
      })
    );
  };

  const handleToggleAlert = (alertId: string) => {
    const existing = priceAlerts.find((a) => a.id === alertId);
    if (!existing) return;
    const nextStatus: 'active' | 'paused' = existing.status === 'active' ? 'paused' : 'active';
    setPriceAlerts((prev) =>
      prev.map((a) => (a.id === alertId ? { ...a, status: nextStatus } : a))
    );
    showToast(
      translate(locale, nextStatus === 'active' ? 'alerts.resumedToast' : 'alerts.pausedToast')
    );
  };

  const handleRearmAlert = (alertId: string) => {
    setPriceAlerts((prev) =>
      prev.map((a) =>
        a.id === alertId ? { ...a, status: 'active', triggeredAt: undefined } : a
      )
    );
    showToast(translate(locale, 'alerts.rearmedToast'));
  };

  const handleDeleteAlert = (alertId: string) => {
    setPriceAlerts((prev) => prev.filter((a) => a.id !== alertId));
    showToast(translate(locale, 'alerts.deletedToast'));
  };

  const handleOpenMarketById = (marketId: string) => {
    const found = state.markets.find((m) => m.id === marketId);
    if (found) handleOpenMarket(found);
  };

  const syncBackendSessionUser = async () => {
    const [me, notifRes] = await Promise.all([
      services.core.getMe(),
      services.notifications.listNotifications(),
    ]);
    if (me.ok && me.data) {
      setBackendPayments(me.data.payments ?? []);
      const nextNotifs = notifRes.ok ? notifRes.data : undefined;
      setState((prev) => applyBackendAccountSnapshot(prev, me.data!, nextNotifs));
      return me.data.name;
    }
    return null;
  };

  const performSignIn = async (
    phone: string,
    password: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (services.core.kind === 'backend') {
      const res = await services.core.login({ phone, password });
      if (!res.ok) return { ok: false, error: res.error };
      const name = await syncBackendSessionUser();
      showToast(`${translate(locale, 'auth.signedInAs')} ${name ?? phone}`);
      return { ok: true };
    }
    const res = signInAccount(stateRef.current, phone, password);
    if (res.ok) {
      setState(res.state);
      showToast(`${translate(locale, 'auth.signedInAs')} ${res.state.user.name}`);
    }
    return { ok: res.ok, error: res.error };
  };

  const performSignUp = async (
    name: string,
    phone: string,
    password: string,
    adult = true
  ): Promise<{ ok: boolean; error?: string }> => {
    if (services.core.kind === 'backend') {
      const res = await services.core.register({ name, phone, password, adult });
      if (!res.ok) return { ok: false, error: res.error };
      const syncedName = await syncBackendSessionUser();
      showToast(`${translate(locale, 'auth.signedInAs')} ${syncedName ?? name}`);
      return { ok: true };
    }
    const res = registerAccount(stateRef.current, name, phone, password);
    if (res.ok) {
      setState(res.state);
      showToast(`${translate(locale, 'auth.signedInAs')} ${res.state.user.name}`);
    }
    return { ok: res.ok, error: res.error };
  };

  const performAdminSignIn = async (
    phone: string,
    password: string,
    totpCode?: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const res = await services.core.adminLogin({ phone, password, totpCode });
    if (!res.ok) return { ok: false, error: res.error };
    if (services.core.kind === 'backend') {
      const adminMe = await services.core.getAdminMe();
      if (adminMe.ok && adminMe.data) {
        const d = adminMe.data;
        setState((prev) => ({
          ...prev,
          user: {
            ...prev.user,
            id: String(d.id),
            name: d.name,
            phone: d.phone,
            isAdmin: true,
            signedIn: true,
          },
        }));
      }
    }
    showToast(translate(locale, 'auth.switchedToAdmin'));
    return { ok: true };
  };

  const performSignOut = async (navigateToSignOutPage = false) => {
    if (services.core.kind === 'backend') {
      await services.core.logout();
    }
    setState((prev) => signOutAccount(prev));
    showToast(translate(locale, 'auth.signedOut'));
    if (navigateToSignOutPage) {
      setRoute({ view: 'auth', mode: 'signout' });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <ExchangeServicesProvider
      value={{
        services,
        refreshAccount: syncBackendSessionUser,
        refreshMarkets: refreshBackendMarkets,
        notify: showToast,
      }}
    >
    <MotionConfig reducedMotion="user">
      <div className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--text)] transition-colors duration-150">
        {/* TOP BAR — Desktop & Mobile */}
        <header className="sticky top-0 z-40 border-b border-[var(--line)] bg-[var(--bg)]/95 backdrop-blur-md">
          <div className="mx-auto flex h-14 max-w-[1280px] items-center justify-between gap-3 px-4 lg:h-[64px] lg:gap-6 lg:px-6">
            {/* Left: Mobile Menu button + Official Esekoko SVG lockup + Desktop Nav (Authenticated only) */}
            <div className="flex shrink-0 items-center gap-2.5 md:gap-6">
              {state.user.signedIn && (
                <button
                  type="button"
                  onClick={() => setDrawerOpen(true)}
                  aria-label="Open account menu"
                  className="flex h-9 w-9 items-center justify-center rounded-[8px] text-[var(--text)] transition-colors hover:bg-[var(--field)] md:hidden"
                >
                  <Menu className="h-5 w-5" />
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setRoute(state.user.signedIn ? { view: 'home' } : { view: 'auth', mode: 'signin' });
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                aria-label="Esekoko"
                className="flex shrink-0 items-center py-1"
              >
                <img
                  src={logoSrc}
                  alt="Esekoko"
                  className="h-[22px] w-auto lg:h-[26px]"
                />
              </button>

              {state.user.signedIn && (
                <nav className="hidden items-center gap-5 md:flex">
                  <button
                    type="button"
                    onClick={() => setRoute({ view: 'home' })}
                    className={`whitespace-nowrap text-sm font-bold transition-colors ${
                      effectiveRoute.view === 'home' || effectiveRoute.view === 'market' || effectiveRoute.view === 'event'
                        ? 'text-[var(--text)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {translate(locale, 'nav.markets')}
                  </button>
                  {liveEventCount > 0 && (
                    <button
                      type="button"
                      onClick={handleOpenLiveFeed}
                      className={`inline-flex items-center gap-1.5 whitespace-nowrap text-sm font-extrabold uppercase tracking-[0.03em] transition-colors ${
                        effectiveRoute.view === 'home' && selectedCategory === 'Sports'
                          ? 'text-[var(--text)]'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      <span className="relative flex h-2 w-2 shrink-0">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#EF4444] opacity-75" />
                        <span className="relative inline-flex h-2 w-2 rounded-full bg-[#EF4444]" />
                      </span>
                      <span>LIVE</span>
                      <span className="tabular-nums text-[#EF4444]">{liveEventCount}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setRoute({ view: 'suggestions', tab: 'explore' })}
                    className={`whitespace-nowrap text-sm font-bold transition-colors ${
                      effectiveRoute.view === 'suggestions'
                        ? 'text-[var(--text)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {translate(locale, 'nav.suggest')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRoute({ view: 'portfolio' })}
                    className={`whitespace-nowrap text-sm font-bold transition-colors ${
                      effectiveRoute.view === 'portfolio'
                        ? 'text-[var(--text)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {translate(locale, 'nav.portfolio')}
                  </button>
                  {state.user.isAdmin && (
                    <button
                      type="button"
                      onClick={() => setRoute({ view: 'admin-ops' })}
                      className={`whitespace-nowrap text-sm font-bold transition-colors ${
                        effectiveRoute.view === 'admin-suggestions' ||
                        effectiveRoute.view === 'admin-ops'
                          ? 'text-[var(--primary)]'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {translate(locale, 'nav.admin')}
                    </button>
                  )}
                </nav>
              )}
            </div>

            {/* Center: Wide Search Bar (Authenticated Desktop only) */}
            {state.user.signedIn && (
              <div className="hidden min-w-0 max-w-[460px] flex-1 md:block">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      if (effectiveRoute.view !== 'home') setRoute({ view: 'home' });
                    }}
                    placeholder={translate(locale, 'search')}
                    className="h-10 w-full rounded-[8px] bg-[var(--field)] pl-10 pr-8 text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label={translate(locale, 'home.clearSearch')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--text)]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Right: Language switcher, Theme toggle, Balance & Account */}
            <div className="flex shrink-0 items-center gap-1.5 lg:gap-3">
              {/* Mobile primary CTA: Deposit / Balance when signed in */}
              {state.user.signedIn && (
                <div className="flex items-center gap-2 md:hidden">
                  <button
                    type="button"
                    onClick={() => setRoute({ view: 'wallet' })}
                    className="hidden whitespace-nowrap px-1.5 text-xs font-extrabold tabular-nums tracking-[-0.01em] text-[var(--text)] sm:inline-flex"
                  >
                    {formatMoney(availableCash, locale)}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDepositOpen(true)}
                    className="h-8 whitespace-nowrap rounded-full border border-[var(--primary)]/50 bg-[var(--primary)]/10 px-3 text-[11px] font-extrabold text-[var(--primary)] transition-colors hover:bg-[var(--primary)]/20"
                  >
                    {translate(locale, 'kalshi.addFunds')}
                  </button>
                </div>
              )}

              {/* Language selector (always visible when signed out; desktop header when signed in) */}
              <button
                type="button"
                onClick={cycleLocale}
                title="Language: RW / EN / FR"
                className={`${
                  state.user.signedIn ? 'hidden md:flex' : 'flex'
                } h-9 min-w-[38px] items-center justify-center rounded-[8px] px-2 text-xs font-bold uppercase text-[var(--text)] transition-colors hover:bg-[var(--field)]`}
              >
                {locale.toUpperCase()}
              </button>

              {/* Theme switch (always visible when signed out; desktop header when signed in) */}
              <button
                type="button"
                onClick={() => setIsDark((d) => !d)}
                aria-label={
                  isDark ? translate(locale, 'nav.themeLight') : translate(locale, 'nav.themeDark')
                }
                className={`${
                  state.user.signedIn ? 'hidden md:flex' : 'flex'
                } h-9 w-9 items-center justify-center rounded-[8px] text-[var(--muted)] transition-colors hover:bg-[var(--field)] hover:text-[var(--text)]`}
              >
                {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>

              {/* Notifications button */}
              {state.user.signedIn && (
                <button
                  type="button"
                  onClick={() => setNotifOpen(true)}
                  aria-label={translate(locale, 'nav.notifications')}
                  className="relative flex h-9 w-9 items-center justify-center rounded-[8px] text-[var(--muted)] transition-colors hover:bg-[var(--field)] hover:text-[var(--text)]"
                >
                  <Bell className="h-4 w-4" />
                  {unreadNotifCount > 0 && (
                    <span className="absolute right-1 top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--primary)] px-1 text-[10px] font-bold text-[var(--on-primary)]">
                      {unreadNotifCount}
                    </span>
                  )}
                </button>
              )}

              {/* Desktop Balance & Account Menu trigger */}
              {state.user.signedIn ? (
                <>
                  <div className="hidden items-center gap-2 md:flex">
                    <button
                      type="button"
                      onClick={() => setRoute({ view: 'wallet' })}
                      className="h-9 whitespace-nowrap rounded-[8px] px-3 text-sm font-bold tabular-nums text-[var(--text)] transition-colors hover:bg-[var(--field)]"
                    >
                      {formatMoney(availableCash, locale)}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDepositOpen(true)}
                      className="h-9 whitespace-nowrap rounded-[8px] bg-[var(--primary)] px-3.5 text-xs font-extrabold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)]"
                    >
                      {translate(locale, 'kalshi.addFunds')}
                    </button>
                  </div>

                  {/* Kalshi-style Account Drawer Menu Button (desktop right side) */}
                  <button
                    type="button"
                    onClick={() => setDrawerOpen(true)}
                    aria-label="Open account menu"
                    className="hidden h-9 w-9 items-center justify-center rounded-[8px] text-[var(--text)] transition-colors hover:bg-[var(--field)] md:flex"
                  >
                    <Menu className="h-5 w-5" />
                  </button>
                </>
              ) : (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setRoute({ view: 'auth', mode: 'signin' })}
                    className="h-9 whitespace-nowrap rounded-[8px] px-3 text-xs font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)] sm:text-sm"
                  >
                    {translate(locale, 'nav.signIn')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRoute({ view: 'auth', mode: 'signup' })}
                    className="h-9 whitespace-nowrap rounded-[8px] bg-[var(--primary)] px-3.5 text-xs font-bold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)] sm:px-4 sm:text-sm"
                  >
                    {translate(locale, 'nav.signUp')}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Category Tabs row (Authenticated Home only) */}
          {state.user.signedIn && effectiveRoute.view === 'home' && (
            <div className="border-t border-[var(--line)]/60">
              <div className="no-scrollbar mx-auto flex max-w-[1280px] items-center gap-6 overflow-x-auto px-4 lg:px-6">
                {CATEGORIES.map((cat) => {
                  const active = selectedCategory === cat;
                  const label =
                    cat === 'All'
                      ? translate(locale, 'nav.trending')
                      : translate(locale, CATEGORY_LABELS[cat]);
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      className={`relative shrink-0 whitespace-nowrap py-3 text-sm font-bold transition-colors ${
                        active
                          ? 'text-[var(--text)]'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {label}
                      {active && (
                        <motion.span
                          layoutId="categoryUnderline"
                          transition={{ type: 'spring', stiffness: 450, damping: 36 }}
                          className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--text)]"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </header>

        {/* MAIN CONTENT */}
        <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 pt-5 lg:px-6 lg:pt-7">
          <AnimatePresence mode="wait">
            {/* HOME / DISCOVERY & CATEGORY EXPLORER (Authenticated only) */}
            {state.user.signedIn && effectiveRoute.view === 'home' && (
              <div key="home-wrapper">
                {/* Mobile search bar */}
                <div className="relative mb-4 md:hidden">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={translate(locale, 'search')}
                    className="h-10 w-full rounded-[8px] bg-[var(--field)] pl-9 pr-8 text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label={translate(locale, 'home.clearSearch')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <HomeView
                  state={state}
                  locale={locale}
                  selectedCategory={selectedCategory}
                  searchQuery={searchQuery}
                  viewMode={viewMode}
                  watchlist={watchlist}
                  liveFocusSeq={liveFocusSeq}
                  onSelectCategory={(cat) => {
                    setSelectedCategory(cat);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  onClearSearch={() => setSearchQuery('')}
                  onSetViewMode={setViewMode}
                  onToggleWatch={toggleWatch}
                  onOpenMarket={handleOpenMarket}
                  onQuickTrade={(market, side) => setTicketState({ market, side, mode: 'buy' })}
                  onTrade={handleTradeResult}
                  onGoToWallet={() => {
                    setRoute({ view: 'wallet' });
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  onOpenDeposit={() => setDepositOpen(true)}
                  onGoToSuggestions={() => {
                    setRoute({ view: 'suggestions', tab: 'explore' });
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  onOpenAuth={() => setAuthModal('signin')}
                  onNotify={showToast}
                />
              </div>
            )}

            {/* EVENT / MARKET DETAIL VIEW (Authenticated only) */}
            {state.user.signedIn && (effectiveRoute.view === 'market' || effectiveRoute.view === 'event') && activeMarket && (
              <MarketDetailView
                key={`detail-${activeMarket.id}`}
                state={state}
                services={services}
                market={activeMarket}
                event={activeEvent}
                locale={locale}
                isWatched={watchlist.includes(activeMarket.id)}
                activeAlertCount={
                  userPriceAlerts.filter(
                    (a) => a.marketId === activeMarket.id && a.status === 'active'
                  ).length
                }
                onToggleWatch={toggleWatch}
                onOpenAlertModal={(market) => {
                  if (!state.user.signedIn) {
                    setAuthModal('signin');
                    return;
                  }
                  setAlertModalMarket(market);
                }}
                onShare={() => {
                  try {
                    navigator.clipboard?.writeText(window.location.href);
                  } catch {
                    // ignore clipboard restrictions
                  }
                  showToast(translate(locale, 'kalshi.copiedLink'));
                }}
                onSelectMarket={(marketId) => {
                  if (activeEvent) {
                    setRoute({ view: 'event', eventId: activeEvent.id, marketId });
                  } else {
                    setRoute({ view: 'market', marketId });
                  }
                }}
                onOpenRelatedMarket={handleOpenMarket}
                onBack={() => setRoute({ view: 'home' })}
                onTrade={handleTradeResult}
                onOpenMobileTicket={(market, side, mode = 'buy') =>
                  setTicketState({ market, side, mode })
                }
                onNotify={showToast}
              />
            )}

            {/* PORTFOLIO VIEW (Authenticated only) */}
            {state.user.signedIn && effectiveRoute.view === 'portfolio' && (
              <PortfolioView
                key="portfolio"
                state={state}
                locale={locale}
                onOpenMarket={handleOpenMarket}
                onCancelOrder={(orderId) => {
                  if (services.core.kind === 'backend') {
                    void services.core.cancelOrder(orderId).then(async (res) => {
                      if (!res.ok) {
                        showToast(res.error ?? translate(locale, 'state.error'));
                        return;
                      }
                      await syncBackendSessionUser();
                      showToast(translate(locale, 'portfolio.orderCancelled'));
                    });
                    return;
                  }
                  setState((prev) => cancelUserOrder(prev, orderId));
                  showToast(translate(locale, 'portfolio.orderCancelled'));
                }}
                onCashout={(market, side) =>
                  setTicketState({ market, side, mode: 'cashout' })
                }
                onBrowseMarkets={() => setRoute({ view: 'home' })}
              />
            )}

            {/* SUGGEST A MARKET VIEW (Authenticated only) */}
            {state.user.signedIn && effectiveRoute.view === 'suggestions' && (
              <SuggestionsView
                key={`suggestions-${effectiveRoute.tab ?? 'explore'}-${effectiveRoute.suggestionId ?? ''}`}
                state={state}
                locale={locale}
                initialTab={effectiveRoute.tab}
                focusSuggestionId={effectiveRoute.suggestionId}
                onStateChange={setState}
                onNotify={showToast}
                onRequireAuth={() => setAuthModal('signin')}
                onOpenMarket={handleOpenMarket}
              />
            )}

            {/* ADMIN MARKET SUGGESTIONS DASHBOARD (Authenticated Admin only) */}
            {state.user.signedIn && effectiveRoute.view === 'admin-suggestions' && (
              <AdminSuggestionsView
                key="admin-suggestions"
                state={state}
                locale={locale}
                onStateChange={setState}
                onNotify={showToast}
                onOpenMarket={handleOpenMarket}
                onOpenOpsAdmin={() => setRoute({ view: 'admin-ops' })}
                onSwitchToAdmin={() => {
                  setState((prev) => switchDemoAccount(prev, 'admin_reviewer'));
                  showToast(translate(locale, 'auth.switchedToAdmin'));
                }}
              />
            )}

            {/* ADMIN EXCHANGE OPERATIONS (Authenticated Admin only) */}
            {state.user.signedIn && effectiveRoute.view === 'admin-ops' && (
              <AdminOpsView
                key="admin-ops"
                state={state}
                services={services}
                locale={locale}
                onNotify={showToast}
                onOpenSuggestionsAdmin={() => setRoute({ view: 'admin-suggestions' })}
                onSwitchToAdmin={() => {
                  setState((prev) => switchDemoAccount(prev, 'admin_reviewer'));
                  showToast(translate(locale, 'auth.switchedToAdmin'));
                }}
                onOpenAdminAuth={() => {
                  setRoute({ view: 'auth', mode: 'admin-login' });
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              />
            )}

            {/* FULL-PAGE AUTHENTICATION, RECOVERY, ADMIN LOGIN & SIGN-OUT */}
            {effectiveRoute.view === 'auth' && (
              <AuthView
                key={`auth-${effectiveRoute.mode}`}
                mode={effectiveRoute.mode}
                state={state}
                services={services}
                locale={locale}
                isDark={isDark}
                onChangeMode={(mode: AuthPageMode) => setRoute({ view: 'auth', mode })}
                onSignIn={performSignIn}
                onSignUp={performSignUp}
                onAdminSignIn={performAdminSignIn}
                onSignOut={() => performSignOut(false)}
                onQuickSwitchAccount={(accountId) => {
                  setState((prev) => {
                    const next = switchDemoAccount(prev, accountId);
                    showToast(`${translate(locale, 'auth.signedInAs')} ${next.user.name}`);
                    return next;
                  });
                }}
                onBackToMarkets={() => setRoute({ view: 'home' })}
                onGoToPortfolio={() => setRoute({ view: 'portfolio' })}
                onGoToAdminOps={() => setRoute({ view: 'admin-ops' })}
                onOpenLegal={(page) => {
                  setRoute({ view: 'legal', page });
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              />
            )}

            {/* LEGAL & MARKET RULES PAGES */}
            {effectiveRoute.view === 'legal' && (
              <LegalView
                key={`legal-${effectiveRoute.page}`}
                page={effectiveRoute.page}
                locale={locale}
                signedIn={state.user.signedIn}
                onSelectPage={(page: LegalPageKey) => setRoute({ view: 'legal', page })}
                onBack={() =>
                  setRoute(
                    state.user.signedIn
                      ? { view: 'home' }
                      : { view: 'auth', mode: 'signin' }
                  )
                }
              />
            )}

            {/* WALLET VIEW (Authenticated only) */}
            {state.user.signedIn && effectiveRoute.view === 'wallet' && (
              <WalletView
                key="wallet"
                state={state}
                locale={locale}
                isBackendMode={services.core.kind === 'backend'}
                payments={backendPayments}
                onRefreshPayment={async (paymentId) => {
                  const res = await services.core.refreshPayment(paymentId);
                  if (!res.ok) {
                    showToast(res.error ?? translate(locale, 'state.error'));
                    return;
                  }
                  await syncBackendSessionUser();
                  showToast(`Payment #${paymentId} status: ${res.data?.status ?? 'updated'}`);
                }}
                onDeposit={async (amount, method, accountHint) => {
                  if (services.core.kind === 'backend') {
                    const res = await services.core.deposit({ amount, method, accountHint });
                    if (!res.ok) {
                      showToast(res.error ?? translate(locale, 'state.error'));
                      return;
                    }
                    await syncBackendSessionUser();
                    showToast(
                      res.data?.status === 'pending'
                        ? `Deposit pending (${formatMoney(amount, locale)})`
                        : translate(locale, 'wallet.depositSuccess', {
                            amount: formatMoney(amount, locale),
                          })
                    );
                    return;
                  }
                  setState((prev) => {
                    const res = depositPlayFunds(prev, amount, method, accountHint);
                    if (!res.ok) {
                      showToast(
                        translate(locale, (res.error ?? 'state.error') as never, {
                          remaining: formatMoney(res.remaining ?? 0, locale),
                        })
                      );
                      return prev;
                    }
                    showToast(
                      translate(locale, 'wallet.depositSuccess', {
                        amount: formatMoney(amount, locale),
                      })
                    );
                    return res.state;
                  });
                }}
                onWithdraw={async (amount, method, accountHint) => {
                  if (services.core.kind === 'backend') {
                    const res = await services.core.withdraw({ amount, method, accountHint });
                    if (!res.ok) {
                      showToast(res.error ?? translate(locale, 'state.error'));
                      return;
                    }
                    await syncBackendSessionUser();
                    showToast(
                      res.data?.status === 'pending'
                        ? `Withdrawal pending (${formatMoney(amount, locale)})`
                        : translate(locale, 'wallet.withdrawSuccess', {
                            amount: formatMoney(amount, locale),
                          })
                    );
                    return;
                  }
                  setState((prev) => {
                    const res = withdrawPlayFunds(prev, amount, method, accountHint);
                    if (!res.ok) {
                      showToast(translate(locale, (res.error ?? 'state.error') as never));
                      return prev;
                    }
                    showToast(
                      translate(locale, 'wallet.withdrawSuccess', {
                        amount: formatMoney(amount, locale),
                      })
                    );
                    return res.state;
                  });
                }}
                onUpdateLimit={async (newLimit) => {
                  if (services.core.kind === 'backend') {
                    const res = await services.core.setDepositLimit(newLimit);
                    if (!res.ok) {
                      showToast(res.error ?? translate(locale, 'state.error'));
                      return;
                    }
                    await syncBackendSessionUser();
                    showToast(translate(locale, 'limits.saved'));
                    return;
                  }
                  setState((prev) => ({
                    ...prev,
                    user: { ...prev.user, dailyDepositLimit: newLimit },
                  }));
                  showToast(translate(locale, 'limits.saved'));
                }}
                onToggleBreak={async () => {
                  if (services.core.kind === 'backend') {
                    if (stateRef.current.user.onBreak) {
                      showToast(translate(locale, 'limits.breakActive'));
                      return;
                    }
                    const res = await services.core.selfExclude(1);
                    if (!res.ok) {
                      showToast(res.error ?? translate(locale, 'state.error'));
                      return;
                    }
                    await syncBackendSessionUser();
                    showToast(translate(locale, 'limits.breakActive'));
                    return;
                  }
                  setState((prev) => ({
                    ...prev,
                    user: { ...prev.user, onBreak: !prev.user.onBreak },
                  }));
                }}
                onResetDemo={() => {
                  if (services.core.kind === 'backend') {
                    showToast('Demo reset is disabled while connected to the live backend.');
                    return;
                  }
                  const fresh = createInitialState();
                  setState(fresh);
                  showToast(translate(locale, 'wallet.resetDone'));
                }}
              />
            )}
            {/* ACCOUNT & SECURITY VIEW (Authenticated only) */}
            {state.user.signedIn && effectiveRoute.view === 'account' && (
              <AccountView
                key="account"
                state={state}
                services={services}
                locale={locale}
                isDark={isDark}
                viewMode={viewMode}
                unreadNotifCount={unreadNotifCount}
                onNavigate={(view) => {
                  if (view === 'watchlist') {
                    setSelectedCategory('Watchlist');
                    setRoute({ view: 'home' });
                  } else if (view === 'suggestions') {
                    setRoute({ view: 'suggestions', tab: 'explore' });
                  } else {
                    setRoute({ view });
                  }
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onOpenNotifications={() => setNotifOpen(true)}
                onOpenAuth={(mode) => setAuthModal(mode)}
                onSwitchAccount={(accountId) => {
                  setState((prev) => {
                    const next = switchDemoAccount(prev, accountId);
                    showToast(`${translate(locale, 'auth.signedInAs')} ${next.user.name}`);
                    return next;
                  });
                }}
                onUpdateLimit={(newLimit) => {
                  setState((prev) => ({
                    ...prev,
                    user: { ...prev.user, dailyDepositLimit: newLimit },
                  }));
                  showToast(translate(locale, 'limits.saved'));
                }}
                onToggleBreak={() => {
                  setState((prev) => ({
                    ...prev,
                    user: { ...prev.user, onBreak: !prev.user.onBreak },
                  }));
                }}
                onToggleViewMode={() =>
                  setViewMode((m) => (m === 'prediction' ? 'trader' : 'prediction'))
                }
                onCycleLocale={cycleLocale}
                onToggleTheme={() => setIsDark((d) => !d)}
                onResetDemo={() => {
                  const fresh = createInitialState();
                  setState(fresh);
                  showToast(translate(locale, 'wallet.resetDone'));
                }}
                onSignOut={() => {
                  void performSignOut(true);
                }}
                onNotify={showToast}
              />
            )}
          </AnimatePresence>
        </main>

        {/* MULTI-COLUMN FOOTER (Authenticated shows full exchange links; Signed-out shows minimal legal links only) */}
        {state.user.signedIn ? (
          <footer className="hidden border-t border-[var(--line)] bg-[var(--surface-subtle)] md:block">
            <div className="mx-auto max-w-[1280px] px-6 py-10">
              <div className="grid grid-cols-4 gap-8">
                <div>
                  <img src={logoSrc} alt="Esekoko" className="h-[22px] w-auto" />
                  <p className="mt-3 max-w-[240px] text-xs leading-relaxed text-[var(--muted)]">
                    {translate(locale, 'banner.play')}. {translate(locale, 'footer.adult')}.
                  </p>
                </div>
                <div>
                  <div className="text-xs font-extrabold uppercase tracking-[0.04em] text-[var(--text)]">
                    {translate(locale, 'nav.markets')}
                  </div>
                  <ul className="mt-3 space-y-2 text-xs text-[var(--muted)]">
                    {CATEGORIES.map((cat) => (
                      <li key={cat}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCategory(cat);
                            setRoute({ view: 'home' });
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                          className="hover:text-[var(--text)]"
                        >
                          {cat === 'All'
                            ? translate(locale, 'nav.trending')
                            : translate(locale, CATEGORY_LABELS[cat])}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <div className="text-xs font-extrabold uppercase tracking-[0.04em] text-[var(--text)]">
                    {translate(locale, 'nav.portfolio')}
                  </div>
                  <ul className="mt-3 space-y-2 text-xs text-[var(--muted)]">
                    <li>
                      <button
                        type="button"
                        onClick={() => {
                          setRoute({ view: 'portfolio' });
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="hover:text-[var(--text)]"
                      >
                        {translate(locale, 'kalshi.portfolioActivity')}
                      </button>
                    </li>
                    <li>
                      <button
                        type="button"
                        onClick={() => {
                          setRoute({ view: 'wallet' });
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="hover:text-[var(--text)]"
                      >
                        {translate(locale, 'kalshi.transfersLimits')}
                      </button>
                    </li>
                    <li>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCategory('Watchlist');
                          setRoute({ view: 'home' });
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="hover:text-[var(--text)]"
                      >
                        {translate(locale, 'kalshi.watchlist')}
                      </button>
                    </li>
                    <li>
                      <button
                        type="button"
                        onClick={() => {
                          setRoute({ view: 'suggestions', tab: 'explore' });
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="hover:text-[var(--text)]"
                      >
                        {translate(locale, 'nav.suggest')}
                      </button>
                    </li>
                  </ul>
                </div>
                <div>
                  <div className="text-xs font-extrabold uppercase tracking-[0.04em] text-[var(--text)]">
                    {translate(locale, 'market.rules')}
                  </div>
                  <ul className="mt-3 space-y-2 text-xs leading-relaxed text-[var(--muted)]">
                    {(
                      [
                        ['terms', 'legal.termsTitle'],
                        ['rules', 'legal.rulesTitle'],
                        ['privacy', 'legal.privacyTitle'],
                        ['responsible-play', 'legal.responsibleTitle'],
                      ] as const
                    ).map(([page, labelKey]) => (
                      <li key={page}>
                        <button
                          type="button"
                          onClick={() => {
                            setRoute({ view: 'legal', page });
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                          className="hover:text-[var(--text)]"
                        >
                          {translate(locale, labelKey)}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
              <div className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-5 text-[11px] text-[var(--muted)]">
                <span>
                  Esekoko · {translate(locale, 'banner.play')} · {translate(locale, 'footer.rulesNote')}
                </span>
                <span>{translate(locale, 'market.rulesAuthNote')}</span>
              </div>
            </div>
          </footer>
        ) : (
          <footer className="border-t border-[var(--line)] bg-[var(--surface-subtle)]">
            <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-3 px-4 py-5 text-[11px] text-[var(--muted)] lg:px-6">
              <span>
                Esekoko · {translate(locale, 'banner.play')} · {translate(locale, 'footer.adult')}
              </span>
              <div className="flex flex-wrap items-center gap-4">
                {(
                  [
                    ['terms', 'legal.termsTitle'],
                    ['rules', 'legal.rulesTitle'],
                    ['privacy', 'legal.privacyTitle'],
                    ['responsible-play', 'legal.responsibleTitle'],
                  ] as const
                ).map(([page, labelKey]) => (
                  <button
                    key={page}
                    type="button"
                    onClick={() => {
                      setRoute({ view: 'legal', page });
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="hover:text-[var(--text)]"
                  >
                    {translate(locale, labelKey)}
                  </button>
                ))}
              </div>
            </div>
          </footer>
        )}

        {/* MOBILE FIXED BOTTOM NAVIGATION (Authenticated only) */}
        {state.user.signedIn && (
          <nav
            aria-label="Primary"
            className="fixed bottom-0 left-0 right-0 z-40 grid h-16 grid-cols-4 border-t border-[var(--line)] bg-[var(--surface)]/95 backdrop-blur-md pb-safe md:hidden"
          >
            <button
              type="button"
              onClick={() => setRoute({ view: 'home' })}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors ${
                effectiveRoute.view === 'home' || effectiveRoute.view === 'market' || effectiveRoute.view === 'event'
                  ? 'text-[var(--primary)]'
                  : 'text-[var(--muted)]'
              }`}
            >
              <TrendingUp className="h-5 w-5" />
              <span>{translate(locale, 'nav.markets')}</span>
            </button>
            <button
              type="button"
              onClick={() => setRoute({ view: 'suggestions', tab: 'explore' })}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors ${
                effectiveRoute.view === 'suggestions' ? 'text-[var(--primary)]' : 'text-[var(--muted)]'
              }`}
            >
              <MessageSquarePlus className="h-5 w-5" />
              <span className="max-w-[76px] truncate">{translate(locale, 'nav.suggest')}</span>
            </button>
            <button
              type="button"
              onClick={() => setRoute({ view: 'portfolio' })}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors ${
                effectiveRoute.view === 'portfolio' ? 'text-[var(--primary)]' : 'text-[var(--muted)]'
              }`}
            >
              <Briefcase className="h-5 w-5" />
              <span>{translate(locale, 'nav.portfolio')}</span>
            </button>
            <button
              type="button"
              onClick={() => setRoute({ view: 'wallet' })}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors ${
                effectiveRoute.view === 'wallet' ? 'text-[var(--primary)]' : 'text-[var(--muted)]'
              }`}
            >
              <WalletIcon className="h-5 w-5" />
              <span>{translate(locale, 'nav.wallet')}</span>
            </button>
          </nav>
        )}

        {/* BET TICKET SHEET (Bottom sheet on mobile, crisp modal on desktop) */}
        <AnimatePresence>
          {ticketState && (
            <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
                onClick={() => setTicketState(null)}
                className="fixed inset-0 bg-[#08140F]/50 backdrop-blur-[2px]"
              />
              <motion.div
                initial={{ y: '100%', opacity: 0.8 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: '100%', opacity: 0.8 }}
                transition={{ type: 'spring', stiffness: 380, damping: 36 }}
                className="relative z-10 w-full overflow-hidden rounded-t-[20px] bg-[var(--surface)] shadow-2xl sm:max-w-[400px] sm:rounded-[16px] sm:border sm:border-[var(--line)]"
              >
                <div className="hidden items-center justify-between border-b border-[var(--line)] px-5 py-3.5 sm:flex">
                  <button
                    type="button"
                    onClick={() => {
                      handleOpenMarket(ticketState.market);
                      setTicketState(null);
                    }}
                    className="flex min-w-0 items-center gap-1 text-left text-xs font-bold text-[var(--muted)] hover:text-[var(--text)]"
                  >
                    <span className="truncate">
                      {ticketState.market.shortLabel
                        ? ticketState.market.shortLabel[locale]
                        : ticketState.market.source}
                    </span>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setTicketState(null)}
                    aria-label={translate(locale, 'trade.cancel')}
                    className="flex h-8 w-8 items-center justify-center rounded-[6px] text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <BetTicket
                  state={state}
                  market={ticketState.market}
                  locale={locale}
                  initialSide={ticketState.side}
                  initialMode={ticketState.mode}
                  isSheet
                  onTrade={handleTradeResult}
                  onClose={() => setTicketState(null)}
                />
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* ACCOUNT MENU DRAWER (Kalshi-style slide-over / mobile sheet) */}
        <AnimatePresence>
          {drawerOpen && (
            <AccountDrawer
              state={state}
              availableCash={availableCash}
              unreadNotifCount={unreadNotifCount}
              viewMode={viewMode}
              locale={locale}
              isDark={isDark}
              onClose={() => setDrawerOpen(false)}
              onNavigate={(view) => {
                if (view === 'watchlist') {
                  setSelectedCategory('Watchlist');
                  setRoute({ view: 'home' });
                } else if (view === 'suggestions') {
                  setRoute({ view: 'suggestions', tab: 'explore' });
                } else if (view === 'legal') {
                  setRoute({ view: 'legal', page: 'rules' });
                } else {
                  setRoute({ view });
                }
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onOpenDeposit={() => setDepositOpen(true)}
              onOpenNotifications={() => setNotifOpen(true)}
              onOpenAuth={(mode) => setAuthModal(mode)}
              onToggleViewMode={() =>
                setViewMode((m) => (m === 'prediction' ? 'trader' : 'prediction'))
              }
              onSignOut={() => {
                void performSignOut(true);
              }}
              onCycleLocale={cycleLocale}
              onToggleTheme={() => setIsDark((d) => !d)}
            />
          )}
        </AnimatePresence>

        {/* DEPOSIT MODAL (Kalshi-style payment rail picker) */}
        <AnimatePresence>
          {depositOpen && (
            <DepositModal
              state={state}
              availableCash={availableCash}
              locale={locale}
              onClose={() => setDepositOpen(false)}
              onDeposit={async (amount, method, accountHint) => {
                if (services.core.kind === 'backend') {
                  const res = await services.core.deposit({ amount, method, accountHint });
                  if (!res.ok) {
                    showToast(res.error ?? translate(locale, 'state.error'));
                    return false;
                  }
                  await syncBackendSessionUser();
                  showToast(
                    res.data?.status === 'pending'
                      ? `Deposit pending (${formatMoney(amount, locale)})`
                      : translate(locale, 'wallet.depositSuccess', {
                          amount: formatMoney(amount, locale),
                        })
                  );
                  return true;
                }
                const res = depositPlayFunds(stateRef.current, amount, method, accountHint);
                if (!res.ok) {
                  showToast(
                    translate(locale, (res.error ?? 'state.error') as never, {
                      remaining: formatMoney(res.remaining ?? 0, locale),
                    })
                  );
                  return false;
                }
                stateRef.current = res.state;
                setState(res.state);
                showToast(
                  translate(locale, 'wallet.depositSuccess', {
                    amount: formatMoney(amount, locale),
                  })
                );
                return true;
              }}
              onWithdraw={async (amount, method, accountHint) => {
                if (services.core.kind === 'backend') {
                  const res = await services.core.withdraw({ amount, method, accountHint });
                  if (!res.ok) {
                    showToast(res.error ?? translate(locale, 'state.error'));
                    return false;
                  }
                  await syncBackendSessionUser();
                  showToast(
                    res.data?.status === 'pending'
                      ? `Withdrawal pending (${formatMoney(amount, locale)})`
                      : translate(locale, 'wallet.withdrawSuccess', {
                          amount: formatMoney(amount, locale),
                        })
                  );
                  return true;
                }
                const res = withdrawPlayFunds(stateRef.current, amount, method, accountHint);
                if (!res.ok) {
                  showToast(translate(locale, (res.error ?? 'state.error') as never));
                  return false;
                }
                stateRef.current = res.state;
                setState(res.state);
                showToast(
                  translate(locale, 'wallet.withdrawSuccess', {
                    amount: formatMoney(amount, locale),
                  })
                );
                return true;
              }}
              onOpenFullWallet={() => {
                setRoute({ view: 'wallet' });
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          )}
        </AnimatePresence>

        {/* NOTIFICATIONS DRAWER */}
        <AnimatePresence>
          {notifOpen && (
            <NotificationsDrawer
              notifications={userNotifications}
              alerts={userPriceAlerts}
              markets={state.markets}
              pushStatus={pushStatus}
              locale={locale}
              onClose={() => setNotifOpen(false)}
              onMarkAllRead={() => setState((prev) => markAllNotificationsRead(prev))}
              onOpenSuggestion={(suggestionId) =>
                setRoute({ view: 'suggestions', tab: 'explore', suggestionId })
              }
              onOpenMarket={handleOpenMarketById}
              onRequestPush={() => {
                void handleRequestPush();
              }}
              onToggleAlert={handleToggleAlert}
              onRearmAlert={handleRearmAlert}
              onDeleteAlert={handleDeleteAlert}
            />
          )}
        </AnimatePresence>

        {/* PRICE ALERT MODAL */}
        <AnimatePresence>
          {alertModalMarket && (
            <PriceAlertModal
              market={alertModalMarket}
              locale={locale}
              existingAlerts={userPriceAlerts}
              pushStatus={pushStatus}
              onRequestPush={handleRequestPush}
              onCreateAlert={handleCreateAlert}
              onToggleAlert={handleToggleAlert}
              onRearmAlert={handleRearmAlert}
              onDeleteAlert={handleDeleteAlert}
              onClose={() => setAlertModalMarket(null)}
            />
          )}
        </AnimatePresence>

        {/* AUTH MODAL */}
        <AnimatePresence>
          {authModal && (
            <AuthModal
              mode={authModal}
              state={state}
              locale={locale}
              isDark={isDark}
              onClose={() => setAuthModal(null)}
              onSwitchMode={(m) => setAuthModal(m)}
              onOpenFullPage={(mode) => {
                setRoute({ view: 'auth', mode });
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onSignIn={(phone, password) => {
                const res = signInAccount(state, phone, password);
                if (res.ok) {
                  setState(res.state);
                  showToast(`${translate(locale, 'auth.signedInAs')} ${res.state.user.name}`);
                }
                return res;
              }}
              onSignUp={(name, phone, password) => {
                const res = registerAccount(state, name, phone, password);
                if (res.ok) {
                  setState(res.state);
                  showToast(`${translate(locale, 'auth.signedInAs')} ${res.state.user.name}`);
                }
                return res;
              }}
              onSignOut={() => {
                void performSignOut(true);
              }}
              onQuickSwitchAccount={(accountId) => {
                setState((prev) => {
                  const next = switchDemoAccount(prev, accountId);
                  showToast(`${translate(locale, 'auth.signedInAs')} ${next.user.name}`);
                  return next;
                });
              }}
            />
          )}
        </AnimatePresence>

        {/* TOAST FEEDBACK */}
        <AnimatePresence>
          {toast && (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              role="status"
              className="fixed bottom-20 left-1/2 z-50 max-w-[90vw] -translate-x-1/2 rounded-[10px] border border-[var(--line)] bg-[var(--ink)] px-4 py-2.5 text-center text-xs font-bold text-white shadow-lg dark:bg-[var(--text)] dark:text-[var(--ink)] md:bottom-6"
            >
              {toast}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
    </ExchangeServicesProvider>
  );
}
