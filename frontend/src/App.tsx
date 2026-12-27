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
import {
  CATEGORY_LABELS,
  formatMoney,
  translate,
  type Locale,
} from './i18n';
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
import { AuthPages, type AuthPageKind } from './components/AuthPages';
import { useExchangeIntegration } from './hooks/useExchangeIntegration';
import { BetTicket } from './components/BetTicket';
import { DepositModal } from './components/DepositModal';
import { HomeView } from './components/HomeView';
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
const CATEGORIES = ['All', 'Economy', 'Sports', 'Weather & farming', 'Tech & business'] as const;

export default function App() {
  const [state, setState] = useState<ExchangeState>(() => loadState());
  const [locale, setLocale] = useState<Locale>(() => {
    const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved === 'rw' || saved === 'en' || saved === 'fr') return saved;
    return 'rw'; // Kinyarwanda default per BRAND.md
  });
  const [isDark, setIsDark] = useState<boolean>(() => {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
    return false; // Default crisp white matching reference.png
  });

  const [route, setRoute] = useState<ActiveRoute>(() =>
    window.location.pathname === '/admin'
      ? { view: 'admin-ops' }
      : { view: 'home' });
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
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

  const [authModal, setAuthModal] = useState<'signin' | 'signup' | 'admin' | null>(null);
  const authPath = () => {
    const path = window.location.pathname;
    if (path === '/login') return 'login';
    if (path === '/signup' || path === '/register') return 'signup';
    if (path === '/logout') return 'logout';
    if (path === '/admin/login') return 'admin-login';
    return null;
  };
  const [authPage, setAuthPage] = useState<AuthPageKind | null>(() => authPath());

  const navigatePage = (path: string) => {
    window.history.pushState({}, '', path);
    if (path === '/admin') {
      setRoute({ view: 'admin-ops' });
      setAuthPage(null);
    } else {
      setAuthPage(authPath());
    }
    setAuthModal(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    const onPopState = () => {
      if (window.location.pathname === '/admin') {
        setRoute({ view: 'admin-ops' });
        setAuthPage(null);
      } else {
        setAuthPage(authPath());
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
  const [depositOpen, setDepositOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [priceAlerts, setPriceAlerts] = useState<PriceAlert[]>(() => loadPriceAlerts());
  const [alertModalMarket, setAlertModalMarket] = useState<Market | null>(null);
  const [pushStatus, setPushStatus] = useState<BrowserPushStatus>(() => getBrowserPushStatus());
  const stateRef = useRef<ExchangeState>(state);
  const { services } = useExchangeIntegration(stateRef, setState);

  const syncBackendState = async () => {
    if (services.core.kind !== 'backend') return;
    const [markets, events, me] = await Promise.all([
      services.core.listMarkets(),
      services.core.listEvents(),
      services.core.getMe(),
    ]);
    setState((prev) => ({
      ...prev,
      markets: markets.ok && markets.data ? markets.data : prev.markets,
      events: events.ok && events.data ? events.data : prev.events,
      user: me.ok && me.data
        ? {
            ...prev.user,
            id: String(me.data.id),
            name: me.data.name,
            phone: me.data.phone,
            isAdmin: Boolean(me.data.is_admin),
            balance: me.data.balance,
            dailyDepositLimit: me.data.deposit_limit,
            onBreak: me.data.excluded_until > Date.now() / 1000,
            signedIn: true,
          }
        : {
            ...prev.user,
            signedIn: false,
            isAdmin: false,
          },
    }));
  };

  useEffect(() => {
    if (services.core.kind !== 'backend') return;
    void syncBackendState().catch((error) => {
      console.error('Backend initial sync failed', error);
    });
  }, [services.core.kind]);

  useEffect(() => {
    const path = window.location.pathname;
    if (state.user.signedIn) {
      if (path === '/login' || path === '/signup') {
        navigatePage('/');
      }
      return;
    }
    if (path === '/logout') return;
    if (path === '/admin/login') {
      if (authPage !== 'admin-login') setAuthPage('admin-login');
      return;
    }
    if (path === '/login' || path === '/signup') {
      setAuthPage(path === '/signup' ? 'signup' : 'login');
      return;
    }
    navigatePage('/login');
  }, [state.user.signedIn]);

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

  const handleSignIn = async (phone: string, password: string) => {
    if (services.core.kind === 'backend') {
      const result = await services.core.login({ phone, password });
      if (!result.ok) return { ok: false, error: result.error };
      await syncBackendState();
      return { ok: true };
    }
    return signInAccount(state, phone, password);
  };

  const handleSignUp = async (name: string, phone: string, password: string) => {
    if (services.core.kind === 'backend') {
      const result = await services.core.register({ name, phone, password, adult: true });
      if (!result.ok) return { ok: false, error: result.error };
      await syncBackendState();
      return { ok: true };
    }
    return registerAccount(state, name, phone, password);
  };

  const handleSignOut = async () => {
    setDrawerOpen(false);
    setNotifOpen(false);
    setAuthModal(null);
    if (services.core.kind === 'backend') {
      const result = await services.core.logout();
      if (!result.ok) {
        setState((prev) => ({
          ...prev,
          user: { ...prev.user, signedIn: false, isAdmin: false },
        }));
        showToast(result.error ?? translate(locale, 'auth.signedOut'));
      } else {
        setState((prev) => ({
          ...prev,
          user: { ...prev.user, signedIn: false, isAdmin: false },
        }));
      }
    } else {
      setState((prev) => signOutAccount(prev));
    }
    showToast(translate(locale, 'auth.signedOut'));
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

  const activeMarket =
    route.view === 'market'
      ? state.markets.find((m) => m.id === route.marketId)
      : route.view === 'event'
        ? state.markets.find((m) => m.id === route.marketId) ??
          state.markets.find((m) => m.eventId === route.eventId)
        : undefined;

  const activeEvent =
    route.view === 'event' ? state.events.find((e) => e.id === route.eventId) : undefined;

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

  if (authPage) {
    return (
      <MotionConfig reducedMotion="user">
        <AuthPages
          kind={authPage}
          locale={locale}
          isDark={isDark}
          signedIn={state.user.signedIn}
          isAdmin={state.user.isAdmin}
          onNavigate={navigatePage}
          onSignIn={handleSignIn}
          onSignUp={handleSignUp}
          onAdminSignIn={async (phone, password, totpCode) => {
            if (services.core.kind === 'backend') {
              const result = await services.core.adminLogin({ phone, password, totpCode });
              if (!result.ok) return { ok: false, error: result.error };
              await syncBackendState();
              navigatePage('/admin');
              return { ok: true };
            }
            const result = signInAccount(state, phone, password);
            if (!result.ok) return { ok: false, error: result.error };
            setState(switchDemoAccount(result.state, 'admin_reviewer'));
            navigatePage('/admin');
            return { ok: true };
          }}
          onSignOut={handleSignOut}
        />
      </MotionConfig>
    );
  }

  if (!state.user.signedIn) {
    return (
      <MotionConfig reducedMotion="user">
        <AuthPages
          kind="login"
          locale={locale}
          isDark={isDark}
          signedIn={false}
          isAdmin={false}
          onNavigate={navigatePage}
          onSignIn={handleSignIn}
          onSignUp={handleSignUp}
          onAdminSignIn={async (phone, password, totpCode) => {
            if (services.core.kind === 'backend') {
              const result = await services.core.adminLogin({ phone, password, totpCode });
              if (!result.ok) return { ok: false, error: result.error };
              await syncBackendState();
              navigatePage('/admin');
              return { ok: true };
            }
            const result = signInAccount(state, phone, password);
            if (!result.ok) return { ok: false, error: result.error };
            setState(switchDemoAccount(result.state, 'admin_reviewer'));
            navigatePage('/admin');
            return { ok: true };
          }}
          onSignOut={handleSignOut}
        />
      </MotionConfig>
    );
  }

  if (authPage) {
    return (
      <MotionConfig reducedMotion="user">
        <AuthPages
          kind={authPage}
          locale={locale}
          isDark={isDark}
          signedIn={state.user.signedIn}
          isAdmin={state.user.isAdmin}
          onNavigate={navigatePage}
          onSignIn={handleSignIn}
          onSignUp={handleSignUp}
          onAdminSignIn={async (phone, password, totpCode) => {
            if (services.core.kind === 'backend') {
              const result = await services.core.adminLogin({ phone, password, totpCode });
              if (!result.ok) return { ok: false, error: result.error };
              await syncBackendState();
              return { ok: true };
            }
            const result = signInAccount(state, phone, password);
            if (!result.ok) return { ok: false, error: result.error };
            setState(switchDemoAccount(result.state, 'admin_reviewer'));
            return { ok: true };
          }}
          onSignOut={handleSignOut}
        />
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--text)] transition-colors duration-150">
        {/* TOP BAR — Desktop & Mobile */}
        <header className="sticky top-0 z-40 border-b border-[var(--line)] bg-[var(--bg)]/95 backdrop-blur-md">
          <div className="mx-auto flex h-14 max-w-[1280px] items-center justify-between gap-3 px-4 lg:h-[64px] lg:gap-6 lg:px-6">
            {/* Left: Mobile Menu button + Official Esekoko SVG lockup + Desktop Nav */}
            <div className="flex shrink-0 items-center gap-2.5 md:gap-6">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                aria-label="Open account menu"
                className="flex h-9 w-9 items-center justify-center rounded-[8px] text-[var(--text)] transition-colors hover:bg-[var(--field)] md:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setRoute({ view: 'home' });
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

              <nav className="hidden items-center gap-5 md:flex">
                <button
                  type="button"
                  onClick={() => setRoute({ view: 'home' })}
                  className={`whitespace-nowrap text-sm font-bold transition-colors ${
                    route.view === 'home' || route.view === 'market' || route.view === 'event'
                      ? 'text-[var(--text)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {translate(locale, 'nav.markets')}
                </button>
                <button
                  type="button"
                  onClick={() => setRoute({ view: 'suggestions', tab: 'explore' })}
                  className={`whitespace-nowrap text-sm font-bold transition-colors ${
                    route.view === 'suggestions'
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
                    route.view === 'portfolio'
                      ? 'text-[var(--text)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {translate(locale, 'nav.portfolio')}
                </button>
                {state.user.isAdmin && (
                  <button
                    type="button"
                    onClick={() => setRoute({ view: 'admin-suggestions' })}
                    className={`whitespace-nowrap text-sm font-bold transition-colors ${
                      route.view === 'admin-suggestions'
                        ? 'text-[var(--primary)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {translate(locale, 'nav.admin')}
                  </button>
                )}
              </nav>
            </div>

            {/* Center: Wide Search Bar (Desktop) */}
            <div className="hidden min-w-0 max-w-[460px] flex-1 md:block">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    if (route.view !== 'home') setRoute({ view: 'home' });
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

            {/* Right: Language switcher, Theme toggle, Balance & Account */}
            <div className="flex shrink-0 items-center gap-1.5 lg:gap-3">
              {/* Mobile primary CTA: Deposit / Balance or Sign in (matching Kalshi IMG_1483) */}
              <div className="flex items-center gap-2 md:hidden">
                {state.user.signedIn ? (
                  <>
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
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => navigatePage('/login')}
                    className="h-8 whitespace-nowrap rounded-full border border-[var(--primary)]/50 bg-[var(--primary)]/10 px-3 text-xs font-extrabold text-[var(--primary)] transition-colors hover:bg-[var(--primary)]/20"
                  >
                    {translate(locale, 'nav.signIn')}
                  </button>
                )}
              </div>

              {/* Language selector (desktop header; also in mobile AccountDrawer) */}
              <button
                type="button"
                onClick={cycleLocale}
                title="Language: RW / EN / FR"
                className="hidden h-9 min-w-[38px] items-center justify-center rounded-[8px] px-2 text-xs font-bold uppercase text-[var(--text)] transition-colors hover:bg-[var(--field)] md:flex"
              >
                {locale.toUpperCase()}
              </button>

              {/* Theme switch (desktop header; also in mobile AccountDrawer) */}
              <button
                type="button"
                onClick={() => setIsDark((d) => !d)}
                aria-label={
                  isDark ? translate(locale, 'nav.themeLight') : translate(locale, 'nav.themeDark')
                }
                className="hidden h-9 w-9 items-center justify-center rounded-[8px] text-[var(--muted)] transition-colors hover:bg-[var(--field)] hover:text-[var(--text)] md:flex"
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
              <div className="hidden items-center gap-2 md:flex">
                {state.user.signedIn ? (
                  <>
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
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => navigatePage('/login')}
                      className="h-9 whitespace-nowrap rounded-[8px] px-3 text-sm font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)]"
                    >
                      {translate(locale, 'nav.signIn')}
                    </button>
                    <button
                      type="button"
                      onClick={() => navigatePage('/signup')}
                      className="h-9 whitespace-nowrap rounded-[8px] bg-[var(--primary)] px-4 text-sm font-bold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)]"
                    >
                      {translate(locale, 'nav.signUp')}
                    </button>
                  </>
                )}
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
            </div>
          </div>

          {/* Category Tabs row (Home only) */}
          {route.view === 'home' && (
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
            {/* HOME / DISCOVERY & CATEGORY EXPLORER */}
            {route.view === 'home' && (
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
                  onOpenAuth={() => navigatePage('/login')}
                  onNotify={showToast}
                />
              </div>
            )}

            {/* EVENT / MARKET DETAIL VIEW */}
            {(route.view === 'market' || route.view === 'event') && activeMarket && (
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
                    navigatePage('/login');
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

            {/* PORTFOLIO VIEW */}
            {route.view === 'portfolio' && (
              <PortfolioView
                key="portfolio"
                state={state}
                locale={locale}
                onOpenMarket={handleOpenMarket}
                onCancelOrder={(orderId) => {
                  setState((prev) => cancelUserOrder(prev, orderId));
                  showToast(translate(locale, 'portfolio.orderCancelled'));
                }}
                onCashout={(market, side) =>
                  setTicketState({ market, side, mode: 'cashout' })
                }
                onBrowseMarkets={() => setRoute({ view: 'home' })}
              />
            )}

            {/* SUGGEST A MARKET PUBLIC VIEW */}
            {route.view === 'suggestions' && (
              <SuggestionsView
                key={`suggestions-${route.tab ?? 'explore'}-${route.suggestionId ?? ''}`}
                state={state}
                locale={locale}
                initialTab={route.tab}
                focusSuggestionId={route.suggestionId}
                onStateChange={setState}
                onNotify={showToast}
                onRequireAuth={() => navigatePage('/login')}
                onOpenMarket={handleOpenMarket}
              />
            )}

            {/* ADMIN MARKET SUGGESTIONS DASHBOARD */}
            {route.view === 'admin-suggestions' && (
              <AdminSuggestionsView
                key="admin-suggestions"
                state={state}
                locale={locale}
                onStateChange={setState}
                onNotify={showToast}
                onOpenMarket={handleOpenMarket}
                onSwitchToAdmin={() => {
                  setState((prev) => switchDemoAccount(prev, 'admin_reviewer'));
                  showToast(translate(locale, 'auth.switchedToAdmin'));
                }}
              />
            )}

            {/* ADMIN EXCHANGE OPERATIONS (KYC, Lifecycle, 2-Admin Determinations, Disputes, Liquidity Bot) */}
            {route.view === 'admin-ops' && (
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
              />
            )}

            {/* WALLET VIEW */}
            {route.view === 'wallet' && (
              <WalletView
                key="wallet"
                state={state}
                locale={locale}
                onDeposit={(amount, method, accountHint) => {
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
                onWithdraw={(amount, method, accountHint) => {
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
                onResetDemo={() => {
                  const fresh = createInitialState();
                  setState(fresh);
                  showToast(translate(locale, 'wallet.resetDone'));
                }}
              />
            )}
            {/* ACCOUNT & SECURITY VIEW (matching Kalshi web screenshot 2) */}
            {route.view === 'account' && (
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
                onOpenAuth={(mode) => navigatePage(mode === 'signup' ? '/signup' : '/login')}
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
                  navigatePage('/logout');
                }}
                onNotify={showToast}
              />
            )}
          </AnimatePresence>
        </main>

        {/* MULTI-COLUMN FOOTER (desktop, Kalshi-inspired & strictly wired) */}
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
                  <li>{translate(locale, 'footer.rulesNote')}</li>
                  <li>{translate(locale, 'wallet.feeNote')}</li>
                  <li>{translate(locale, 'wallet.collateralNote')}</li>
                </ul>
              </div>
            </div>
            <div className="mt-8 flex items-center justify-between border-t border-[var(--line)] pt-5 text-[11px] text-[var(--muted)]">
              <span>Esekoko · {translate(locale, 'banner.play')}</span>
              <span>{translate(locale, 'market.rulesAuthNote')}</span>
            </div>
          </div>
        </footer>

        {/* MOBILE FIXED BOTTOM NAVIGATION (compact h-16, 4 destinations) */}
        <nav
          aria-label="Primary"
          className="fixed bottom-0 left-0 right-0 z-40 grid h-16 grid-cols-4 border-t border-[var(--line)] bg-[var(--surface)]/95 backdrop-blur-md pb-safe md:hidden"
        >
          <button
            type="button"
            onClick={() => setRoute({ view: 'home' })}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors ${
              route.view === 'home' || route.view === 'market' || route.view === 'event'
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
              route.view === 'suggestions' ? 'text-[var(--primary)]' : 'text-[var(--muted)]'
            }`}
          >
            <MessageSquarePlus className="h-5 w-5" />
            <span className="max-w-[76px] truncate">{translate(locale, 'nav.suggest')}</span>
          </button>
          <button
            type="button"
            onClick={() => setRoute({ view: 'portfolio' })}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors ${
              route.view === 'portfolio' ? 'text-[var(--primary)]' : 'text-[var(--muted)]'
            }`}
          >
            <Briefcase className="h-5 w-5" />
            <span>{translate(locale, 'nav.portfolio')}</span>
          </button>
          <button
            type="button"
            onClick={() => setRoute({ view: 'wallet' })}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors ${
              route.view === 'wallet' ? 'text-[var(--primary)]' : 'text-[var(--muted)]'
            }`}
          >
            <WalletIcon className="h-5 w-5" />
            <span>{translate(locale, 'nav.wallet')}</span>
          </button>
        </nav>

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
                } else {
                  setRoute({ view });
                }
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onOpenDeposit={() => setDepositOpen(true)}
              onOpenNotifications={() => setNotifOpen(true)}
              onOpenAuth={(mode) => navigatePage(mode === 'signup' ? '/signup' : '/login')}
              onToggleViewMode={() =>
                setViewMode((m) => (m === 'prediction' ? 'trader' : 'prediction'))
              }
              onSignOut={() => {
                navigatePage('/logout');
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
              onDeposit={(amount, method, accountHint) => {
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
              onWithdraw={(amount, method, accountHint) => {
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
              onSignIn={async (phone, password) => {
                const res = await handleSignIn(phone, password);
                if (res.ok) showToast(translate(locale, 'auth.signedInAs'));
                return res;
              }}
              onSignUp={async (name, phone, password) => {
                const res = await handleSignUp(name, phone, password);
                if (res.ok) showToast(translate(locale, 'auth.signedInAs'));
                return res;
              }}
              onAdminSignIn={async (phone, password, totpCode) => {
                if (services.core.kind === 'backend') {
                  const result = await services.core.adminLogin({ phone, password, totpCode });
                  if (!result.ok) return { ok: false, error: result.error };
                  await syncBackendState();
                  showToast(translate(locale, 'auth.signedInAs'));
                  return { ok: true };
                }
                const result = signInAccount(state, phone, password);
                if (!result.ok) return { ok: false, error: result.error };
                setState(switchDemoAccount(result.state, 'admin_reviewer'));
                showToast(translate(locale, 'auth.signedInAs'));
                return { ok: true };
              }}
              onSignOut={() => {
                navigatePage('/logout');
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
  );
}
