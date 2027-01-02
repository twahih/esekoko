import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'framer-motion';
import {
  Bell,
  ChevronRight,
  Menu,
  Moon,
  Sun,
  X,
} from 'lucide-react';
import { MobileAppHeader } from './components/mobile/MobileAppHeader';
import { MobileBottomDock } from './components/mobile/MobileBottomDock';
import { SearchOverlaySheet } from './components/mobile/FloatingSearchPill';
import { DesktopMoreMenu, MobileMoreSheet, type MoreMenuCallbacks } from './components/MoreMenu';
import { MobileScrollChromeProvider } from './components/mobile/MobileScrollChrome';
import { recordMarketVisit } from './components/mobile/RecentVisitsRail';
import {
  cancelUserOrder,
  createEmptyBackendState,
  createInitialState,
  depositPlayFunds,
  getAvailableCash,
  getPosition,
  getReservedCash,
  loadState,
  markAllNotificationsRead,
  markNotificationsRead,
  otherSide,
  placeOrder,
  quoteCashout,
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
  getPaymentMethodLabel,
  getReceiptCopy,
  ToastViewport,
  useOptionalFeedback,
  type ConfirmDetailRow,
  type TransactionResultConfig,
} from './components/feedback';
import {
  CATEGORY_LABELS,
  formatMoney,
  translate,
  type Locale,
} from './i18n';
import {
  countLiveSportEvents,
  findNbaGameForMarket,
  isNbaGameMarket,
  isPublishedNbaGameMarket,
  mapBackendNbaGame,
} from './sports/nbaBackendBridge';
import { LEAGUE_MARKETS } from './sports/leaguesData';
import { NBA_GAMES } from './sports/nbaMockData';
import type { NbaComboLeg, NbaGame, NbaTicketSelection } from './sports/nbaTypes';
import type {
  ActiveRoute,
  AlertDirection,
  AppNotification,
  ExchangeState,
  Market,
  OrderResult,
  PaymentMethod,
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
import {
  getCurrentPushSubscription,
  isIosHomeScreenRequired,
  subscribeCurrentDevice,
  supportsWebPush,
  unsubscribeCurrentDevice,
} from './pushClient';
import { AccountDrawer } from './components/AccountDrawer';
import { AccountView } from './components/AccountView';
import { AuthModal } from './components/AuthModal';
import { AuthView, type AuthPageMode } from './components/AuthView';
import { useExchangeIntegration } from './hooks/useExchangeIntegration';
import { BetTicket } from './components/BetTicket';
import { BrowseMarketsView } from './components/BrowseMarketsView';
import { ComboBuilderModal } from './components/ComboBuilderModal';
import { DepositModal } from './components/DepositModal';
import { HomeView } from './components/HomeView';
import { HelpView } from './components/HelpView';
import { LegalView, type LegalPageKey } from './components/LegalView';
import type { DiscoveryViewMode } from './components/MarketCard';
import { MarketDetailView } from './components/MarketDetailView';
import { makeNbaGameSelection } from './components/nba/LiveNbaCard';
import { NbaGameDetailView } from './components/nba/NbaGameDetailView';
import { NbaTradeTicket } from './components/nba/NbaTradeTicket';
import { NotificationsDrawer } from './components/NotificationsDrawer';
import { PortfolioView, type PortfolioTab } from './components/PortfolioView';
import { PriceAlertModal } from './components/PriceAlertModal';
import { getOutcomeLabel } from './utils/marketWording';
import { getMarketPrices } from './utils/marketPricing';
import { WalletView } from './components/WalletView';
import { SocialHubView } from './components/social/SocialHubView';
import {
  RequestMarketModal,
  type RequestMarketModalView,
} from './components/social/RequestMarketModal';
import type { AttachablePositionOption, SocialHubTab } from './social/socialTypes';
import {
  buildPublicPath,
  isProtectedPublicRoute,
  loadPendingPublicReturnPath,
  parsePublicRoute,
  savePendingPublicReturnPath,
} from './routes';
import { CATEGORY_OPTIONS, getCategoryLabel } from './categoryConfig';
import { DesktopUnifiedSearch } from './discovery/DesktopUnifiedSearch';
import { EdgeSafeSwipe } from './discovery/EdgeSafeSwipe';
import { FollowingView } from './discovery/FollowingView';
import { getDiscoveryCopy } from './discovery/predictionMath';
import { StoryDetailView } from './discovery/StoryDetailView';
import { TodayView } from './discovery/TodayView';
import { WatchView } from './discovery/WatchView';

const LOCALE_STORAGE_KEY = 'esekoko_locale';
const THEME_STORAGE_KEY = 'esekoko_theme';
const VIEWMODE_STORAGE_KEY = 'esekoko_view_mode';
const WATCHLIST_STORAGE_KEY = 'esekoko_watchlist';
const CATEGORIES = [
  'All',
  'Economy',
  'Sports',
  'Culture',
  'Weather & farming',
  'Finance',
  'Companies',
  'Tech & business',
] as const;
const IS_BACKEND_BUILD = import.meta.env.VITE_API_MODE === 'backend';

export default function App() {
  const [state, setState] = useState<ExchangeState>(() =>
    IS_BACKEND_BUILD ? createEmptyBackendState() : loadState()
  );
  const [locale, setLocale] = useState<Locale>(() => {
    try {
      const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
      if (saved === 'rw' || saved === 'en' || saved === 'fr') return saved;
    } catch {
      // Ignore storage access errors in restricted iframe contexts
    }
    return 'en';
  });
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
    } catch {
      // Ignore storage access errors in restricted iframe contexts
    }
    return true;
  });

  const [authChecking, setAuthChecking] = useState<boolean>(() => IS_BACKEND_BUILD);
  const isPopStateRef = useRef(false);
  const [selectedCategory, setSelectedCategory] = useState<string>(() => {
    if (typeof window === 'undefined') return 'All';
    return parsePublicRoute(window.location.pathname, window.location.search).category ?? 'All';
  });
  const [route, setRoute] = useState<ActiveRoute>(() => {
    if (typeof window === 'undefined') {
      return state.user.signedIn ? { view: 'home' } : { view: 'auth', mode: 'signin' };
    }
    const parsed = parsePublicRoute(window.location.pathname, window.location.search);
    if (IS_BACKEND_BUILD) {
      return parsed.route;
    }
    if (!state.user.signedIn && isProtectedPublicRoute(parsed.route)) {
      savePendingPublicReturnPath(buildPublicPath(parsed.route, parsed.category));
      return { view: 'auth', mode: 'signin' };
    }
    return parsed.route;
  });
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [liveFocusSeq, setLiveFocusSeq] = useState<number>(0);
  const scrollPositionsRef = useRef<Map<string, number>>(new Map());
  const historyStackRef = useRef<Array<{ route: ActiveRoute; category: string }>>([]);
  const storyOriginRef = useRef<'today' | 'following' | 'watch'>('today');
  const todayTabRef = useRef<'for_you' | 'latest' | 'following'>('for_you');
  const [surfaceTransitionDir, setSurfaceTransitionDir] = useState<'left' | 'right' | null>(null);
  const [backendLiveNbaCount, setBackendLiveNbaCount] = useState<number>(0);
  const [backendNbaGames, setBackendNbaGames] = useState<NbaGame[]>([]);
  const [nbaRouteSelection, setNbaRouteSelection] = useState<NbaTicketSelection | null>(null);
  const [nbaRouteSheetOpen, setNbaRouteSheetOpen] = useState(false);
  const [nbaRouteComboLegs, setNbaRouteComboLegs] = useState<NbaComboLeg[]>([]);
  const [nbaRouteComboOpen, setNbaRouteComboOpen] = useState(false);
  const [viewMode, setViewMode] = useState<DiscoveryViewMode>(() => {
    try {
      const saved = localStorage.getItem(VIEWMODE_STORAGE_KEY);
      return saved === 'trader' ? 'trader' : 'prediction';
    } catch {
      return 'prediction';
    }
  });
  const [watchlist, setWatchlist] = useState<string[]>([]);
  const [watchlistLoading, setWatchlistLoading] = useState(false);
  const watchlistMutations = useRef(new Set<string>());

  // Quick-trade sheet (mobile bottom sheet / desktop modal from Home)
  const [ticketState, setTicketState] = useState<{
    market: Market;
    side: Side;
    mode: 'buy' | 'cashout';
  } | null>(null);

  const [authModal, setAuthModal] = useState<'signin' | 'signup' | null>(null);
  const [depositOpen, setDepositOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [portfolioTab, setPortfolioTab] = useState<PortfolioTab>('open');
  const [shareSocialPayload, setShareSocialPayload] = useState<{
    marketId: string;
    draft: string;
    seq: number;
  } | null>(null);
  const [requestMarketOpen, setRequestMarketOpen] = useState(false);
  const [requestMarketInitialView, setRequestMarketInitialView] =
    useState<RequestMarketModalView>('create');
  const [requestMarketFocusId, setRequestMarketFocusId] = useState<string | undefined>(undefined);
  const openRequestMarket = useCallback(
    (initialView: RequestMarketModalView = 'create', focusId?: string) => {
      setRequestMarketInitialView(initialView);
      setRequestMarketFocusId(focusId);
      setRequestMarketOpen(true);
    },
    []
  );
  const [notifOpen, setNotifOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [priceAlerts, setPriceAlerts] = useState<PriceAlert[]>(() => loadPriceAlerts());
  const [alertModalMarket, setAlertModalMarket] = useState<Market | null>(null);
  const [pushStatus, setPushStatus] = useState<BrowserPushStatus>(() => getBrowserPushStatus());
  const [backendPayments, setBackendPayments] = useState<BackendMeResponse['payments']>([]);
  const [phoneVerificationEnabled, setPhoneVerificationEnabled] = useState(false);
  const stateRef = useRef<ExchangeState>(state);
  const lastSyncedAvailableRef = useRef<number | null>(null);
  const feedback = useOptionalFeedback();
  const { services, lastEvent } = useExchangeIntegration(
    stateRef,
    setState,
    undefined,
    !IS_BACKEND_BUILD || state.user.signedIn
  );
  const discoveryCopy = useMemo(() => getDiscoveryCopy(locale), [locale]);

  useEffect(() => {
    if (services.core.kind !== 'backend') {
      setPhoneVerificationEnabled(false);
      return;
    }
    let cancelled = false;
    void services.core.getHealth().then((res) => {
      if (cancelled || !res.ok || !res.data) return;
      setPhoneVerificationEnabled(Boolean(res.data.capabilities?.phone_verification_enabled));
    });
    return () => {
      cancelled = true;
    };
  }, [services]);

  const refreshBackendMarkets = useCallback(async () => {
    if (services.core.kind !== 'backend') return;
    const [mkRes, evRes, nbaRes] = await Promise.all([
      services.core.listMarkets(),
      services.core.listEvents(),
      services.core.getNbaGames(),
    ]);
    setState((prev) => ({
      ...prev,
      markets: mkRes.ok && mkRes.data ? mkRes.data : prev.markets,
      events: evRes.ok && evRes.data ? evRes.data : prev.events,
    }));
    if (nbaRes.ok && nbaRes.data) {
      const mappedGames = nbaRes.data.games
        .map(mapBackendNbaGame)
        .filter(isPublishedNbaGameMarket);
      setBackendNbaGames(mappedGames);
      setBackendLiveNbaCount(mappedGames.filter((g) => g.status === 'live').length);
    }
  }, [services]);

  // Verify session first; only fetch authenticated catalog, notifications, and alerts when signed in
  useEffect(() => {
    if (services.core.kind !== 'backend') {
      setAuthChecking(false);
      return;
    }
    let cancelled = false;
    setAuthChecking(true);
    void (async () => {
      try {
        const meRes = await services.core.getMe();
        if (cancelled) return;
        if (!meRes.ok || !meRes.data) {
          setBackendPayments([]);
          setBackendNbaGames([]);
          setBackendLiveNbaCount(0);
          setState(createEmptyBackendState());
          return;
        }
        setBackendPayments(meRes.data.payments ?? []);
        const [mkRes, evRes, notifRes, alertsRes] = await Promise.all([
          services.core.listMarkets(),
          services.core.listEvents(),
          services.notifications.listNotifications(),
          services.core.listPriceAlerts ? services.core.listPriceAlerts() : Promise.resolve(null),
        ]);
        if (cancelled) return;
        if (alertsRes && alertsRes.ok && alertsRes.data) {
          setPriceAlerts(alertsRes.data);
        }
        setState((prev) => {
          const next: ExchangeState = {
            ...prev,
            markets: mkRes.ok && mkRes.data ? mkRes.data : prev.markets,
            events: evRes.ok && evRes.data ? evRes.data : prev.events,
          };
          return applyBackendAccountSnapshot(
            next,
            meRes.data!,
            notifRes?.ok ? notifRes.data : undefined
          );
        });
        if (typeof window !== 'undefined') {
          const currentParsed = parsePublicRoute(window.location.pathname, window.location.search);
          if (currentParsed.route.view === 'auth') {
            const returnPath = loadPendingPublicReturnPath();
            savePendingPublicReturnPath(null);
            if (returnPath) {
              const qIdx = returnPath.indexOf('?');
              const targetPath = qIdx >= 0 ? returnPath.slice(0, qIdx) : returnPath;
              const targetSearch = qIdx >= 0 ? returnPath.slice(qIdx) : '';
              const target = parsePublicRoute(targetPath, targetSearch);
              if (target.category) setSelectedCategory(target.category);
              setRoute(target.route);
            } else {
              setRoute({ view: 'home' });
            }
          }
        }
      } finally {
        if (!cancelled) {
          setAuthChecking(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [services]);

  useEffect(() => {
    if (services.core.kind !== 'backend') return;
    let cancelled = false;
    void (async () => {
      try {
        if (!supportsWebPush() || isIosHomeScreenRequired()) {
          setPushStatus('unsupported');
          return;
        }
        const config = await services.core.getPushConfig?.();
        if (cancelled) return;
        if (!config?.ok || !config.data?.enabled || !config.data.publicKey) {
          setPushStatus('unsupported');
          return;
        }
        if (window.Notification.permission === 'denied') {
          setPushStatus('denied');
          return;
        }
        if (window.Notification.permission !== 'granted' || !state.user.signedIn) {
          setPushStatus('default');
          return;
        }
        const subscription = await getCurrentPushSubscription();
        if (cancelled) return;
        if (!subscription) {
          setPushStatus('default');
          return;
        }
        const serialized = subscription.toJSON();
        if (!serialized.endpoint || !serialized.keys?.p256dh || !serialized.keys.auth) {
          setPushStatus('default');
          return;
        }
        const saved = await services.core.savePushSubscription?.({
          endpoint: serialized.endpoint,
          keys: { p256dh: serialized.keys.p256dh, auth: serialized.keys.auth },
          expirationTime: subscription.expirationTime,
          locale,
        });
        if (!cancelled) setPushStatus(saved?.ok ? 'granted' : 'default');
      } catch (error) {
        if (cancelled) return;
        setPushStatus('default');
        showToast(error instanceof Error ? error.message : 'Could not check Web Push settings.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [locale, services.core, state.user.id, state.user.signedIn]);

  // Apply live backend price/status updates from SSE/WS/polling stream
  useEffect(() => {
    if (services.core.kind !== 'backend' || !lastEvent) return;
    if (lastEvent.type !== 'market.price_changed' || !lastEvent.entity_id) return;
    const payload = lastEvent.data as {
      lastYesPrice?: number;
      lastTradeYes?: number | null;
      history?: Array<[number, number] | { ts: number; yes: number }>;
      askYes?: number | null;
      askNo?: number | null;
      bestYesBid?: number | null;
      bestNoBid?: number | null;
      midpointYes?: number | null;
      status?: Market['status'];
      volume?: number;
    };
    const parsedIncomingHistory = Array.isArray(payload.history)
      ? payload.history
          .map((item) => {
            if (Array.isArray(item) && item.length >= 2) {
              const rawTs = Number(item[0]);
              const yes = Number(item[1]);
              if (!Number.isFinite(rawTs) || !Number.isFinite(yes)) return null;
              return { ts: rawTs > 1e12 ? rawTs : Math.round(rawTs * 1000), yes };
            }
            if (item && typeof item === 'object' && 'ts' in item && 'yes' in item) {
              const ts = Number(item.ts);
              const yes = Number(item.yes);
              if (!Number.isFinite(ts) || !Number.isFinite(yes)) return null;
              return { ts: ts > 1e12 ? ts : Math.round(ts * 1000), yes };
            }
            return null;
          })
          .filter((p): p is { ts: number; yes: number } => p !== null)
      : undefined;
    setState((prev) => {
      let changed = false;
      const nextMarkets = prev.markets.map((m) => {
        if (m.id !== lastEvent.entity_id) return m;
        const nextPrice =
          typeof payload.lastYesPrice === 'number' ? payload.lastYesPrice : m.lastYesPrice;
        const nextLastTradeYes =
          payload.lastTradeYes !== undefined ? payload.lastTradeYes : m.lastTradeYes;
        const nextStatus = payload.status ?? m.status;
        const nextVol = typeof payload.volume === 'number' ? payload.volume : m.volumeContracts;
        const nextAskYes = payload.askYes !== undefined ? payload.askYes : m.askYes;
        const nextAskNo = payload.askNo !== undefined ? payload.askNo : m.askNo;
        const nextBestYesBid = payload.bestYesBid !== undefined ? payload.bestYesBid : m.bestYesBid;
        const nextBestNoBid = payload.bestNoBid !== undefined ? payload.bestNoBid : m.bestNoBid;
        const nextMidpointYes = payload.midpointYes !== undefined ? payload.midpointYes : m.midpointYes;
        const historyChanged =
          parsedIncomingHistory !== undefined &&
          (parsedIncomingHistory.length !== m.history.length ||
            parsedIncomingHistory[parsedIncomingHistory.length - 1]?.ts !==
              m.history[m.history.length - 1]?.ts ||
            parsedIncomingHistory[parsedIncomingHistory.length - 1]?.yes !==
              m.history[m.history.length - 1]?.yes);
        if (
          nextPrice === m.lastYesPrice &&
          nextLastTradeYes === m.lastTradeYes &&
          nextStatus === m.status &&
          nextVol === m.volumeContracts &&
          nextAskYes === m.askYes &&
          nextAskNo === m.askNo &&
          nextBestYesBid === m.bestYesBid &&
          nextBestNoBid === m.bestNoBid &&
          nextMidpointYes === m.midpointYes &&
          !historyChanged
        ) {
          return m;
        }
        changed = true;
        return {
          ...m,
          lastYesPrice: nextPrice,
          lastTradeYes: nextLastTradeYes,
          ...(historyChanged && parsedIncomingHistory ? { history: parsedIncomingHistory } : {}),
          askYes: nextAskYes,
          askNo: nextAskNo,
          bestYesBid: nextBestYesBid,
          bestNoBid: nextBestNoBid,
          midpointYes: nextMidpointYes,
          status: nextStatus,
          volumeContracts: nextVol,
        };
      });
      return changed ? { ...prev, markets: nextMarkets } : prev;
    });
    setBackendNbaGames((prev) => {
      if (prev.length === 0) return prev;
      let changed = false;
      const next = prev.map((g) => {
        if (g.backendMarketId !== lastEvent.entity_id) return g;
        const askYes = payload.askYes !== undefined ? payload.askYes : g.askYes;
        const askNo = payload.askNo !== undefined ? payload.askNo : g.askNo;
        const bestYesBid = payload.bestYesBid !== undefined ? payload.bestYesBid : g.bestYesBid;
        const bestNoBid = payload.bestNoBid !== undefined ? payload.bestNoBid : g.bestNoBid;
        const midpointYes = payload.midpointYes !== undefined ? payload.midpointYes : g.midpointYes;
        const homeChance =
          typeof midpointYes === 'number'
            ? midpointYes
            : typeof payload.lastYesPrice === 'number'
              ? payload.lastYesPrice
              : typeof askYes === 'number'
                ? askYes
                : typeof askNo === 'number'
                  ? 100 - askNo
                  : g.homeProb;
        const nextHome = Math.max(1, Math.min(99, Math.round(homeChance)));
        const nextAway = 100 - nextHome;
        const nextStatus = payload.status ?? g.marketStatus;
        const nextVol = typeof payload.volume === 'number' ? payload.volume : g.volumeContracts;
        if (
          nextHome === g.homeProb &&
          nextAway === g.awayProb &&
          askYes === g.askYes &&
          askNo === g.askNo &&
          bestYesBid === g.bestYesBid &&
          bestNoBid === g.bestNoBid &&
          nextStatus === g.marketStatus &&
          nextVol === g.volumeContracts
        ) {
          return g;
        }
        changed = true;
        return {
          ...g,
          homeProb: nextHome,
          awayProb: nextAway,
          askYes,
          askNo,
          bestYesBid,
          bestNoBid,
          midpointYes,
          hasLiveQuote: askYes != null || askNo != null || typeof payload.lastYesPrice === 'number',
          marketStatus: nextStatus,
          volumeContracts: nextVol,
        };
      });
      return changed ? next : prev;
    });
  }, [services, lastEvent]);

  // Keep latest state ref for delayed async modal callbacks & persist mock exchange state
  useEffect(() => {
    stateRef.current = state;
    if (!IS_BACKEND_BUILD && services.core.kind !== 'backend') {
      saveState(state);
    }
  }, [services.core.kind, state]);

  // Persist locale and update <html lang>
  useEffect(() => {
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    } catch {
      // Ignore storage access errors
    }
    document.documentElement.lang = locale;
  }, [locale]);

  // Sync dark mode class on <html>
  useEffect(() => {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage access errors
    }
    if (isDark) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDark]);

  const showToast = useCallback(
    (msg: string) => {
      if (feedback) {
        feedback.notify(msg);
        return;
      }
      setToast(msg);
    },
    [feedback]
  );

  const showTransactionResult = useCallback(
    (config: TransactionResultConfig) => {
      if (feedback) {
        feedback.showResult(config);
        return;
      }
      showToast(config.amount ? `${config.title} (${config.amount})` : config.title);
    },
    [feedback, showToast]
  );

  const reportTransferResult = useCallback(
    (opts: {
      direction: 'deposit' | 'withdraw';
      status: 'pending' | 'success' | 'failed' | undefined;
      amount: number;
      method: PaymentMethod;
      accountHint?: string;
      referenceId?: string | number;
      errorMessage?: string;
      availableBalance?: number;
      showWalletLink?: boolean;
    }): boolean => {
      const copy = getReceiptCopy(locale);
      const isDeposit = opts.direction === 'deposit';
      const formattedAmount = formatMoney(opts.amount, locale);
      const signedAmount = `${isDeposit ? '+' : '-'}${formattedAmount}`;
      const details: ConfirmDetailRow[] = [
        { label: copy.method, value: getPaymentMethodLabel(locale, opts.method) },
      ];
      if (opts.accountHint && opts.accountHint.trim()) {
        details.push({ label: copy.account, value: opts.accountHint.trim() });
      }
      if (opts.status !== 'failed') {
        details.push({ label: copy.fee, value: formatMoney(0, locale) });
      }
      if (opts.status === 'success' && typeof opts.availableBalance === 'number') {
        details.push({
          label: copy.availableBalance,
          value: formatMoney(opts.availableBalance, locale),
          emphasis: 'primary',
        });
      }
      const refStr =
        opts.referenceId !== undefined && opts.referenceId !== null && String(opts.referenceId).trim()
          ? `ESK-${String(opts.referenceId)}`
          : undefined;
      const secondaryAction =
        opts.showWalletLink && opts.status !== 'failed'
          ? {
              label: copy.viewWallet,
              onClick: () => navigateWithScroll({ view: 'wallet' }),
            }
          : undefined;

      if (opts.status === 'pending') {
        showTransactionResult({
          status: 'pending',
          statusLabel: copy.status.pending,
          title: isDeposit ? copy.depositPending : copy.withdrawPending,
          amount: signedAmount,
          subtitle: copy.pendingSubtitle,
          details,
          referenceId: refStr,
          referenceLabel: copy.reference,
          copiedLabel: copy.copied,
          primaryLabel: copy.done,
          secondaryAction,
        });
        return true;
      }

      if (opts.status === 'success') {
        showTransactionResult({
          status: 'success',
          statusLabel: copy.status.success,
          title: isDeposit ? copy.depositComplete : copy.withdrawComplete,
          amount: signedAmount,
          subtitle: isDeposit ? copy.depositSubtitle : copy.withdrawSubtitle,
          details,
          referenceId: refStr,
          referenceLabel: copy.reference,
          copiedLabel: copy.copied,
          primaryLabel: copy.done,
          secondaryAction,
        });
        return true;
      }

      showTransactionResult({
        status: 'error',
        statusLabel: copy.status.error,
        title: isDeposit ? copy.depositFailed : copy.withdrawFailed,
        amount: formattedAmount,
        subtitle: opts.errorMessage ?? translate(locale, 'state.error'),
        details,
        referenceId: refStr,
        referenceLabel: copy.reference,
        copiedLabel: copy.copied,
        primaryLabel: copy.tryAgain,
      });
      return false;
    },
    // navigateWithScroll is defined below as a stable helper using state setters
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [locale, showTransactionResult]
  );

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(id);
  }, [toast]);

  // Enforce strict unauthenticated barrier & clear protected overlays when signed out
  useEffect(() => {
    if (authChecking || state.user.signedIn) return;
    setTicketState(null);
    setDepositOpen(false);
    setNotifOpen(false);
    setAlertModalMarket(null);
    setDrawerOpen(false);
    setAuthModal(null);
    setRoute((curr) => {
      if (!isProtectedPublicRoute(curr)) return curr;
      savePendingPublicReturnPath(buildPublicPath(curr, selectedCategory));
      return { view: 'auth', mode: 'signin' };
    });
  }, [authChecking, selectedCategory, state.user.signedIn]);

  const closeNotificationsRef = useRef<() => void>(() => setNotifOpen(false));

  // Close topmost modal/drawer with Escape key
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (alertModalMarket) setAlertModalMarket(null);
      else if (requestMarketOpen) setRequestMarketOpen(false);
      else if (depositOpen) setDepositOpen(false);
      else if (authModal) setAuthModal(null);
      else if (ticketState) setTicketState(null);
      else if (notifOpen) closeNotificationsRef.current();
      else if (drawerOpen) setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [alertModalMarket, requestMarketOpen, depositOpen, authModal, ticketState, notifOpen, drawerOpen]);

  // Persist price alerts locally only in mock mode; backend mode persists on the server
  useEffect(() => {
    if (services.core.kind === 'backend') return;
    savePriceAlerts(priceAlerts);
  }, [priceAlerts, services.core.kind]);

  // Evaluate active price alerts whenever market prices or active user change
  useEffect(() => {
    if (!state.user.signedIn || services.core.kind === 'backend') return;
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

  // Persist viewMode and mock-mode watchlists only.
  useEffect(() => {
    try {
      localStorage.setItem(VIEWMODE_STORAGE_KEY, viewMode);
    } catch {
      // Ignore storage access errors
    }
  }, [viewMode]);

  useEffect(() => {
    let cancelled = false;
    if (services.core.kind === 'backend') {
      if (!state.user.signedIn) {
        setWatchlist([]);
        setWatchlistLoading(false);
        return () => {
          cancelled = true;
        };
      }
      setWatchlistLoading(true);
      void (async () => {
        const result = await services.core.listWatchlist?.();
        if (cancelled) return;
        if (result?.ok && result.data) {
          setWatchlist(result.data.map(String));
        } else {
          setWatchlist([]);
          showToast(result?.error ?? 'Could not load your watchlist.');
        }
        setWatchlistLoading(false);
      })();
      return () => {
        cancelled = true;
      };
    }

    try {
      const saved = localStorage.getItem(WATCHLIST_STORAGE_KEY);
      const parsed = saved ? JSON.parse(saved) : [];
      setWatchlist(Array.isArray(parsed) ? parsed : []);
    } catch {
      setWatchlist([]);
    }
    setWatchlistLoading(false);
    return () => {
      cancelled = true;
    };
  }, [services.core, state.user.id, state.user.signedIn]);

  useEffect(() => {
    if (services.core.kind !== 'mock') return;
    try {
      localStorage.setItem(WATCHLIST_STORAGE_KEY, JSON.stringify(watchlist));
    } catch {
      // Local storage is only the mock-mode persistence layer.
    }
  }, [services.core.kind, watchlist]);

  const toggleWatch = async (marketId: string) => {
    if (watchlistMutations.current.has(marketId)) return;
    if (services.core.kind === 'backend') {
      if (!state.user.signedIn) {
        showToast('Sign in to save markets to your watchlist.');
        return;
      }
      const marketNumber = Number(marketId);
      if (!Number.isSafeInteger(marketNumber) || marketNumber < 1) {
        showToast('This market cannot be saved to your watchlist.');
        return;
      }
      watchlistMutations.current.add(marketId);
      const removing = watchlist.includes(marketId);
      const result = removing
        ? await services.core.removeWatchlist?.(marketNumber)
        : await services.core.addWatchlist?.(marketNumber);
      watchlistMutations.current.delete(marketId);
      if (!result?.ok) {
        showToast(result?.error ?? 'Could not update your watchlist.');
        return;
      }
      setWatchlist((prev) =>
        removing ? prev.filter((id) => id !== marketId) :
          prev.includes(marketId) ? prev : [...prev, marketId]
      );
      return;
    }
    setWatchlist((prev) => (
      prev.includes(marketId) ? prev.filter((id) => id !== marketId) : [...prev, marketId]
    ));
  };

  const availableCash = useMemo(() => getAvailableCash(state), [state]);
  const totalCash = useMemo(
    () => availableCash + getReservedCash(state),
    [availableCash, state]
  );

  const handleTradeResult = (result: OrderResult, side: Side, isCashout = false) => {
    const copy = getReceiptCopy(locale);
    if (!result.ok) {
      showTransactionResult({
        status: 'error',
        statusLabel: copy.status.error,
        title: isCashout ? copy.cashoutFailed : copy.orderFailed,
        subtitle: translate(locale, (result.error ?? 'state.error') as never),
        primaryLabel: copy.tryAgain,
      });
      return;
    }
    stateRef.current = result.state;
    setState(result.state);
    const updatedAvailable = getAvailableCash(result.state);
    const sideLabel =
      side === 'yes' ? translate(locale, 'answer.yes') : translate(locale, 'answer.no');
    const refStr = result.orderId ? String(result.orderId) : undefined;

    if (isCashout) {
      const netReceived = Math.max(0, result.nettedAmount - result.totalSpent - result.totalFees);
      const details: ConfirmDetailRow[] = [
        { label: copy.side, value: sideLabel },
        { label: copy.contracts, value: String(result.filled) },
      ];
      if (result.totalFees > 0) {
        details.push({ label: copy.fee, value: formatMoney(result.totalFees, locale) });
      }
      details.push({
        label: copy.availableBalance,
        value: formatMoney(updatedAvailable, locale),
        emphasis: 'primary',
      });
      showTransactionResult({
        status: 'success',
        statusLabel: copy.status.success,
        title: copy.cashoutComplete,
        amount: `+${formatMoney(netReceived, locale)}`,
        subtitle: copy.cashoutSubtitle,
        details,
        referenceId: refStr,
        referenceLabel: copy.reference,
        copiedLabel: copy.copied,
        primaryLabel: copy.done,
      });
      return;
    }

    const totalQty = result.filled + result.resting;
    const isRestingOnly = result.filled === 0 && result.resting > 0;
    const details: ConfirmDetailRow[] = [
      { label: copy.side, value: sideLabel },
    ];
    if (result.filled > 0) {
      details.push({ label: copy.filled, value: `${result.filled}` });
    }
    if (result.resting > 0) {
      details.push({ label: copy.resting, value: `${result.resting}`, emphasis: 'warning' });
    }
    if (result.totalSpent > 0) {
      details.push({ label: copy.cost, value: formatMoney(result.totalSpent, locale) });
    }
    if (result.totalFees > 0) {
      details.push({ label: copy.fee, value: formatMoney(result.totalFees, locale) });
    }
    details.push({
      label: copy.availableBalance,
      value: formatMoney(updatedAvailable, locale),
      emphasis: 'primary',
    });
    showTransactionResult({
      status: isRestingOnly ? 'pending' : 'success',
      statusLabel: isRestingOnly ? copy.status.pending : copy.status.success,
      title: isRestingOnly ? copy.orderResting : copy.orderComplete,
      amount: `${totalQty} ${sideLabel}`,
      subtitle: isRestingOnly ? copy.restingSubtitle : copy.orderSubtitle,
      details,
      referenceId: refStr,
      referenceLabel: copy.reference,
      copiedLabel: copy.copied,
      primaryLabel: copy.done,
      secondaryAction: {
        label: copy.viewPositions,
        onClick: () => navigateWithScroll({ view: 'portfolio' }),
      },
    });
  };

  const scrollToTopSmooth = useCallback(() => {
    if (typeof window === 'undefined') return;
    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
  }, []);

  const getScrollKey = useCallback((r: ActiveRoute, cat: string) => {
    if (r.view === 'today') return `today:${r.tab ?? 'for_you'}:${cat}`;
    if (r.view === 'home') return `home:${cat}`;
    if (r.view === 'watchlist' || r.view === 'following' || r.view === 'watch' || r.view === 'browse') {
      return r.view;
    }
    return r.view;
  }, []);

  const navigateWithScroll = useCallback(
    (
      nextRoute: ActiveRoute,
      opts?: {
        category?: string;
        restoreScroll?: boolean;
        slideDir?: 'left' | 'right' | null;
        skipHistory?: boolean;
      }
    ) => {
      if (typeof window !== 'undefined') {
        scrollPositionsRef.current.set(
          getScrollKey(route, selectedCategory),
          window.scrollY || window.pageYOffset || 0
        );
      }
      if (nextRoute.view === 'story') {
        if (route.view === 'following') storyOriginRef.current = 'following';
        else if (route.view === 'watch') storyOriginRef.current = 'watch';
        else storyOriginRef.current = 'today';
      }
      const fallbackCat =
        opts?.category === undefined &&
        (nextRoute.view === 'today' || nextRoute.view === 'home' || nextRoute.view === 'browse') &&
        selectedCategory === 'Watchlist'
          ? 'All'
          : selectedCategory;
      const nextCat = opts?.category ?? fallbackCat;
      if (!opts?.skipHistory && route.view !== 'auth') {
        const curKey = `${buildPublicPath(route, selectedCategory)}`;
        const nextKey = `${buildPublicPath(nextRoute, nextCat)}`;
        if (curKey !== nextKey) {
          const stack = historyStackRef.current;
          stack.push({ route, category: selectedCategory });
          if (stack.length > 30) stack.shift();
        }
      }
      if (nextCat !== selectedCategory) {
        setSelectedCategory(nextCat);
      }
      setSurfaceTransitionDir(opts?.slideDir ?? null);
      setRoute(nextRoute);

      if (typeof window !== 'undefined') {
        const targetKey = getScrollKey(nextRoute, nextCat);
        const saved = opts?.restoreScroll ? scrollPositionsRef.current.get(targetKey) ?? 0 : 0;
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            window.scrollTo({ top: saved, behavior: 'auto' });
          });
        });
      }
    },
    [getScrollKey, route, selectedCategory]
  );

  const goBack = useCallback(
    (fallbackRoute?: ActiveRoute, fallbackCategory?: string) => {
      const currentKey = buildPublicPath(route, selectedCategory);
      while (historyStackRef.current.length > 0) {
        const prev = historyStackRef.current.pop()!;
        if (prev.route.view === 'auth') continue;
        if (buildPublicPath(prev.route, prev.category) === currentKey) continue;
        navigateWithScroll(prev.route, {
          category: prev.category,
          restoreScroll: true,
          skipHistory: true,
        });
        return;
      }
      const defaultRoute: ActiveRoute =
        fallbackRoute ??
        (state.user.signedIn ? { view: 'home' } : { view: 'auth', mode: 'signin' });
      const defaultCat =
        fallbackCategory ??
        (defaultRoute.view === 'home' && selectedCategory === 'Watchlist' ? 'All' : undefined);
      navigateWithScroll(defaultRoute, {
        ...(defaultCat !== undefined ? { category: defaultCat } : {}),
        restoreScroll: true,
        skipHistory: true,
      });
    },
    [navigateWithScroll, route, selectedCategory, state.user.signedIn]
  );

  const handleOpenMarket = (market: Market) => {
    recordMarketVisit(market.id);
    if (market.eventId) {
      navigateWithScroll({ view: 'event', eventId: market.eventId, marketId: market.id });
    } else {
      navigateWithScroll({ view: 'market', marketId: market.id });
    }
  };

  const cycleLocale = () => {
    const next: Locale = locale === 'rw' ? 'en' : locale === 'en' ? 'fr' : 'rw';
    setLocale(next);
  };

  const effectiveRoute: ActiveRoute =
    !authChecking && !state.user.signedIn && isProtectedPublicRoute(route)
      ? { view: 'auth', mode: route.view === 'auth' ? route.mode : 'signin' }
      : route;

  // Redirect legacy /suggestions bookmarks into Social with the Request Market modal open
  useEffect(() => {
    if (authChecking || !state.user.signedIn) return;
    if (effectiveRoute.view !== 'suggestions') return;
    const focusId = effectiveRoute.suggestionId;
    const initialView: RequestMarketModalView =
      focusId || effectiveRoute.tab === 'explore' ? 'browse' : 'create';
    openRequestMarket(initialView, focusId);
    setRoute({ view: 'social', tab: 'feed' });
  }, [authChecking, effectiveRoute, openRequestMarket, state.user.signedIn]);

  // Keep browser URL synced with current ActiveRoute & selectedCategory so refresh returns to the exact page
  useEffect(() => {
    if (typeof window === 'undefined' || authChecking) return;
    if (isPopStateRef.current) {
      isPopStateRef.current = false;
      return;
    }
    const nextPath = buildPublicPath(effectiveRoute, selectedCategory);
    const currentPath = `${window.location.pathname}${window.location.search}`;
    if (currentPath !== nextPath) {
      const replace = !state.user.signedIn && effectiveRoute.view === 'auth';
      if (replace) {
        window.history.replaceState(null, '', nextPath);
      } else {
        window.history.pushState(null, '', nextPath);
      }
    }
  }, [authChecking, effectiveRoute, selectedCategory, state.user.signedIn]);

  // Support browser back/forward navigation across routes with scroll restoration
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      isPopStateRef.current = true;
      const parsed = parsePublicRoute(window.location.pathname, window.location.search);
      const nextCat = parsed.category ?? (parsed.route.view === 'home' ? 'All' : selectedCategory);
      if (parsed.category) setSelectedCategory(parsed.category);
      else if (parsed.route.view === 'home') setSelectedCategory('All');
      setSurfaceTransitionDir(null);
      setRoute(parsed.route);
      const saved = scrollPositionsRef.current.get(getScrollKey(parsed.route, nextCat));
      if (saved && saved > 0) {
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            window.scrollTo({ top: saved, behavior: 'auto' });
          });
        });
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [getScrollKey, selectedCategory]);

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

  const matchedRouteNbaGame = useMemo(() => {
    if (!activeMarket || !isNbaGameMarket(activeMarket)) return null;
    return findNbaGameForMarket(activeMarket, backendNbaGames);
  }, [activeMarket, backendNbaGames]);

  useEffect(() => {
    if (!matchedRouteNbaGame) {
      setNbaRouteSelection(null);
      setNbaRouteSheetOpen(false);
      return;
    }
    setNbaRouteSelection((prev) => {
      if (
        prev &&
        prev.backendMarketId &&
        matchedRouteNbaGame.backendMarketId &&
        prev.backendMarketId === matchedRouteNbaGame.backendMarketId
      ) {
        return prev;
      }
      return makeNbaGameSelection(matchedRouteNbaGame, 'home', 'yes');
    });
  }, [matchedRouteNbaGame]);

  const logoSrc = isDark ? '/logo/lockup-dark.svg' : '/logo/lockup-light.svg';
  const userNotifications = useMemo(
    () => state.notifications.filter((n) => n.userId === state.user.id),
    [state.notifications, state.user.id]
  );
  const unreadNotifCount = userNotifications.filter((n) => !n.read).length;

  const handleMarkNotificationsRead = useCallback(
    (ids?: string[]) => {
      if (ids && ids.length > 0) {
        setState((prev) => markNotificationsRead(prev, ids));
      } else {
        setState((prev) => markAllNotificationsRead(prev));
      }
      if (state.user.signedIn && services.notifications.markNotificationsRead) {
        void services.notifications.markNotificationsRead(ids);
      }
    },
    [services.notifications, state.user.signedIn]
  );

  const handleCloseNotifications = useCallback(() => {
    const unreadIds = userNotifications.filter((n) => !n.read).map((n) => n.id);
    if (unreadIds.length > 0) {
      handleMarkNotificationsRead(unreadIds);
    }
    setNotifOpen(false);
  }, [handleMarkNotificationsRead, userNotifications]);
  closeNotificationsRef.current = handleCloseNotifications;

  const userPriceAlerts = useMemo(
    () => priceAlerts.filter((a) => a.userId === state.user.id),
    [priceAlerts, state.user.id]
  );

  useEffect(() => {
    if (services.core.kind !== 'backend' || !state.user.signedIn) {
      setBackendLiveNbaCount(0);
      setBackendNbaGames([]);
      return;
    }
    let active = true;
    const refreshLiveNbaCount = async () => {
      try {
        const res = await services.core.getNbaGames();
        if (!active) return;
        if (!res.ok || !res.data) {
          setBackendLiveNbaCount(0);
          return;
        }
        const mappedGames = res.data.games
          .map(mapBackendNbaGame)
          .filter(isPublishedNbaGameMarket);
        setBackendNbaGames(mappedGames);
        const liveCount = mappedGames.filter((g) => g.status === 'live').length;
        setBackendLiveNbaCount(liveCount);
      } catch {
        if (active) setBackendLiveNbaCount(0);
      }
    };
    void refreshLiveNbaCount();
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshLiveNbaCount();
    }, 60_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [services.core, state.user.signedIn]);

  const liveEventCount = useMemo(
    () =>
      countLiveSportEvents({
        isBackendMode: services.core.kind === 'backend',
        backendLiveNbaCount,
        sampleGames: NBA_GAMES,
        sampleLeagues: LEAGUE_MARKETS,
      }),
    [services.core.kind, backendLiveNbaCount]
  );

  const handleOpenLiveFeed = () => {
    setSearchQuery('');
    setLiveFocusSeq((n) => n + 1);
    navigateWithScroll({ view: 'home' }, { category: 'Sports' });
  };

  const handleRequestPush = async (): Promise<BrowserPushStatus> => {
    if (services.core.kind !== 'backend') {
      const status = await requestBrowserPushPermission();
      setPushStatus(status);
      return status;
    }
    if (isIosHomeScreenRequired()) {
      showToast('On iPhone or iPad, add eSokoko to the Home Screen before enabling notifications.');
      setPushStatus('unsupported');
      return 'unsupported';
    }
    if (!supportsWebPush() || !state.user.signedIn) {
      showToast(state.user.signedIn
        ? 'This browser does not support Web Push.'
        : 'Sign in before enabling Web Push on this device.');
      return 'unsupported';
    }
    const config = await services.core.getPushConfig?.();
    if (!config?.ok || !config.data?.enabled || !config.data.publicKey) {
      showToast(config?.error ?? 'Web Push is unavailable because VAPID is not configured.');
      setPushStatus('unsupported');
      return 'unsupported';
    }
    try {
      const subscription = await subscribeCurrentDevice(config.data.publicKey);
      const saved = await services.core.savePushSubscription?.({
        ...subscription,
        locale,
      });
      if (!saved?.ok) {
        await unsubscribeCurrentDevice();
        showToast(saved?.error ?? 'Could not save this device subscription.');
        return window.Notification.permission === 'denied' ? 'denied' : 'default';
      }
      setPushStatus('granted');
      showToast(translate(locale, 'alerts.pushGrantedToast'));
      return 'granted';
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not enable Web Push.');
      const status = window.Notification.permission === 'denied' ? 'denied' : 'default';
      setPushStatus(status);
      return status;
    }
  };

  const handleTogglePush = async (enabled: boolean): Promise<BrowserPushStatus> => {
    if (enabled) return handleRequestPush();
    if (services.core.kind !== 'backend') {
      setPushStatus('default');
      return 'default';
    }
    try {
      const subscription = await getCurrentPushSubscription();
      if (subscription) {
        const removed = await services.core.removePushSubscription?.(subscription.endpoint);
        if (!removed?.ok) {
          showToast(removed?.error ?? 'Could not remove this device subscription.');
          return 'granted';
        }
        await subscription.unsubscribe();
      }
      setPushStatus('default');
      return 'default';
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not remove this device subscription.');
      return 'granted';
    }
  };

  const handleCreateAlert = (params: {
    market: Market;
    side: Side;
    direction: AlertDirection;
    targetProbability: number;
    pushEnabled: boolean;
  }) => {
    if (services.core.kind === 'backend' && services.core.createPriceAlert) {
      void services.core
        .createPriceAlert({
          marketId: params.market.id,
          side: params.side,
          direction: params.direction,
          targetProbability: params.targetProbability,
          pushEnabled: params.pushEnabled,
        })
        .then((res) => {
          if (!res.ok || !res.data) {
            showToast(res.error || 'Could not save price alert');
            return;
          }
          setPriceAlerts((prev) => [res.data!, ...prev]);
          const sideLabel =
            params.side === 'yes'
              ? translate(locale, 'answer.yes')
              : translate(locale, 'answer.no');
          const op = params.direction === 'above' ? '≥' : '≤';
          showToast(
            translate(locale, 'alerts.createdToast', {
              side: sideLabel,
              op,
              target: res.data.targetProbability,
            })
          );
        });
      return;
    }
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
    if (services.core.kind === 'backend' && services.core.updatePriceAlert) {
      void services.core.updatePriceAlert(alertId, { status: nextStatus }).then((res) => {
        if (!res.ok || !res.data) {
          showToast(res.error || 'Could not update price alert');
          return;
        }
        setPriceAlerts((prev) => prev.map((a) => (a.id === alertId ? res.data! : a)));
        showToast(
          translate(locale, nextStatus === 'active' ? 'alerts.resumedToast' : 'alerts.pausedToast')
        );
      });
      return;
    }
    setPriceAlerts((prev) =>
      prev.map((a) => (a.id === alertId ? { ...a, status: nextStatus } : a))
    );
    showToast(
      translate(locale, nextStatus === 'active' ? 'alerts.resumedToast' : 'alerts.pausedToast')
    );
  };

  const handleRearmAlert = (alertId: string) => {
    if (services.core.kind === 'backend' && services.core.updatePriceAlert) {
      void services.core.updatePriceAlert(alertId, { status: 'active' }).then((res) => {
        if (!res.ok || !res.data) {
          showToast(res.error || 'Could not re-arm price alert');
          return;
        }
        setPriceAlerts((prev) => prev.map((a) => (a.id === alertId ? res.data! : a)));
        showToast(translate(locale, 'alerts.rearmedToast'));
      });
      return;
    }
    setPriceAlerts((prev) =>
      prev.map((a) =>
        a.id === alertId ? { ...a, status: 'active', triggeredAt: undefined } : a
      )
    );
    showToast(translate(locale, 'alerts.rearmedToast'));
  };

  const handleDeleteAlert = (alertId: string) => {
    if (services.core.kind === 'backend' && services.core.deletePriceAlert) {
      void services.core.deletePriceAlert(alertId).then((res) => {
        if (!res.ok) {
          showToast(res.error || 'Could not delete price alert');
          return;
        }
        setPriceAlerts((prev) => prev.filter((a) => a.id !== alertId));
        showToast(translate(locale, 'alerts.deletedToast'));
      });
      return;
    }
    setPriceAlerts((prev) => prev.filter((a) => a.id !== alertId));
    showToast(translate(locale, 'alerts.deletedToast'));
  };

  const handleOpenMarketById = (marketId: string, label?: string) => {
    const found = state.markets.find((m) => m.id === marketId);
    if (found) {
      handleOpenMarket(found);
      return;
    }
    if (marketId.startsWith('nba-') || marketId.startsWith('be-')) {
      setSelectedCategory('Sports');
      setRoute({ view: 'home' });
      showToast(label ? `Opening Sports for ${label}.` : 'Opening Sports markets.');
      return;
    }
    setRoute({ view: 'home' });
    showToast(label ? `Sample position: ${label} (not listed in this mock market catalog).` : 'Market not found in current catalog.');
  };

  const handleSelectPredictionOutcome = ({
    marketId,
    side,
  }: {
    marketId: string;
    side: 'yes' | 'no';
  }) => {
    const found = state.markets.find((m) => String(m.id) === String(marketId));
    if (found) {
      setTicketState({ market: found, side, mode: 'buy' });
      return;
    }
    handleOpenMarketById(String(marketId));
  };

  const handleOpenSocialHub = (tab: SocialHubTab = 'feed') => {
    navigateWithScroll({ view: 'social', tab });
  };

  const syncBackendSessionUser = useCallback(async () => {
    const [me, notifRes] = await Promise.all([
      services.core.getMe(),
      services.notifications.listNotifications(),
    ]);
    if (me.ok && me.data) {
      setBackendPayments(me.data.payments ?? []);
      const nextNotifs = notifRes.ok ? notifRes.data : undefined;
      const previewNext = applyBackendAccountSnapshot(stateRef.current, me.data, nextNotifs);
      lastSyncedAvailableRef.current = getAvailableCash(previewNext);
      setState((prev) => applyBackendAccountSnapshot(prev, me.data!, nextNotifs));
      return me.data.name;
    }
    return null;
  }, [services]);

  const restorePostAuthRoute = useCallback(() => {
    const returnPath = loadPendingPublicReturnPath();
    savePendingPublicReturnPath(null);
    if (returnPath) {
      const target = parsePublicRoute(returnPath);
      if (target.category) setSelectedCategory(target.category);
      setRoute(target.route);
    } else {
      setRoute((curr) => (curr.view === 'auth' ? { view: 'home' } : curr));
    }
  }, []);

  const performSignIn = async (
    phone: string,
    password: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (IS_BACKEND_BUILD || services.core.kind === 'backend') {
      const res = await services.core.login({ phone, password });
      if (!res.ok) return { ok: false, error: res.error };
      const [name] = await Promise.all([syncBackendSessionUser(), refreshBackendMarkets()]);
      restorePostAuthRoute();
      showToast(`${translate(locale, 'auth.signedInAs')} ${name ?? phone}`);
      return { ok: true };
    }
    const res = signInAccount(stateRef.current, phone, password);
    if (res.ok) {
      setState(res.state);
      restorePostAuthRoute();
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
    if (IS_BACKEND_BUILD || services.core.kind === 'backend') {
      const res = await services.core.register({ name, phone, password, adult });
      if (!res.ok) return { ok: false, error: res.error };
      const [syncedName] = await Promise.all([syncBackendSessionUser(), refreshBackendMarkets()]);
      restorePostAuthRoute();
      showToast(`${translate(locale, 'auth.signedInAs')} ${syncedName ?? name}`);
      return { ok: true };
    }
    const res = registerAccount(stateRef.current, name, phone, password);
    if (res.ok) {
      setState(res.state);
      restorePostAuthRoute();
      showToast(`${translate(locale, 'auth.signedInAs')} ${res.state.user.name}`);
    }
    return { ok: res.ok, error: res.error };
  };

  const performSignOut = async (navigateToSignOutPage = false) => {
    if (services.core.kind === 'backend') {
      let subscription: PushSubscription | null = null;
      try {
        subscription = await getCurrentPushSubscription();
      } catch (error) {
        showToast(error instanceof Error ? error.message : 'Could not check this device subscription.');
      }
      const result = await services.core.logout(subscription?.endpoint);
      if (!result.ok) {
        showToast(result.error ?? 'Could not sign out.');
        return;
      }
      if (subscription) {
        try {
          await subscription.unsubscribe();
        } catch (error) {
          showToast(error instanceof Error ? error.message : 'Could not unsubscribe this device.');
        }
      }
      setBackendPayments([]);
      setBackendNbaGames([]);
      setBackendLiveNbaCount(0);
    }
    savePendingPublicReturnPath(null);
    setState((prev) =>
      IS_BACKEND_BUILD || services.core.kind === 'backend'
        ? createEmptyBackendState()
        : signOutAccount(prev)
    );
    showToast(translate(locale, 'auth.signedOut'));
    if (navigateToSignOutPage) {
      setRoute({ view: 'auth', mode: 'signout' });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const bridgeValue = useMemo(
    () => ({
      services,
      refreshAccount: syncBackendSessionUser,
      refreshMarkets: refreshBackendMarkets,
      notify: showToast,
    }),
    [refreshBackendMarkets, services, showToast, syncBackendSessionUser]
  );

  const navSurface: 'discover' | 'markets' =
    effectiveRoute.view === 'today' ||
    effectiveRoute.view === 'following' ||
    effectiveRoute.view === 'watch' ||
    effectiveRoute.view === 'story'
      ? 'discover'
      : 'markets';

  const userInitials = useMemo(() => {
    const raw = (state.user.name || 'ES').trim();
    const parts = raw.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return raw.slice(0, 2).toUpperCase();
  }, [state.user.name]);

  const openPositionsCount = useMemo(
    () => Object.values(state.positions).filter((p) => p.yes > 0 || p.no > 0).length,
    [state.positions]
  );

  const mobileSectionLabel = (() => {
    switch (effectiveRoute.view) {
      case 'today':
        return discoveryCopy.today;
      case 'following':
        return discoveryCopy.following;
      case 'watch':
        return discoveryCopy.watch;
      case 'watchlist':
        return translate(locale, 'kalshi.watchlist');
      case 'portfolio':
        return translate(locale, 'nav.portfolio');
      case 'wallet':
        return translate(locale, 'wallet.title');
      case 'social':
        return 'Social';
      case 'account':
        return locale === 'fr' ? 'Compte' : locale === 'rw' ? 'Konti' : 'Account';
      case 'help':
        return locale === 'fr' ? "Centre d'aide" : locale === 'rw' ? 'Ubufasha' : 'Help Center';
      case 'legal':
        return translate(
          locale,
          effectiveRoute.page === 'terms'
            ? 'legal.termsTitle'
            : effectiveRoute.page === 'rules'
              ? 'legal.rulesTitle'
              : effectiveRoute.page === 'privacy'
                ? 'legal.privacyTitle'
                : 'legal.responsibleTitle'
        );
      case 'home':
      case 'browse':
        return discoveryCopy.markets;
      default:
        return undefined;
    }
  })();

  const showMobileHeaderBack =
    effectiveRoute.view === 'watchlist' ||
    effectiveRoute.view === 'social' ||
    effectiveRoute.view === 'following' ||
    effectiveRoute.view === 'watch' ||
    effectiveRoute.view === 'account' ||
    effectiveRoute.view === 'help' ||
    effectiveRoute.view === 'legal' ||
    effectiveRoute.view === 'suggestions';

  const moreCallbacks: MoreMenuCallbacks = {
    surface: navSurface,
    locale,
    liveEventCount,
    route: effectiveRoute,
    userName: state.user.name || 'Trader',
    userInitials,
    availableCash,
    watchlistCount: watchlist.length,
    isDark,
    viewMode,
    onToday: () => {
      if (effectiveRoute.view === 'today') {
        scrollToTopSmooth();
      } else {
        navigateWithScroll(
          { view: 'today', tab: 'for_you' },
          {
            restoreScroll: true,
            slideDir:
              effectiveRoute.view === 'home' || effectiveRoute.view === 'browse' ? 'right' : null,
          }
        );
      }
    },
    onFollowing: () => {
      if (effectiveRoute.view === 'following') {
        scrollToTopSmooth();
      } else {
        navigateWithScroll({ view: 'following' }, { restoreScroll: true });
      }
    },
    onWatch: () => {
      if (effectiveRoute.view === 'watch') {
        scrollToTopSmooth();
      } else {
        navigateWithScroll({ view: 'watch' }, { restoreScroll: true });
      }
    },
    onSearch: () => setMobileSearchOpen(true),
    onMarkets: () => {
      const mobile = typeof window !== 'undefined' && window.innerWidth < 768;
      const targetView = mobile ? 'home' : 'browse';
      if (effectiveRoute.view === targetView && (!mobile || selectedCategory === 'All')) {
        scrollToTopSmooth();
      } else {
        setSelectedCategory('All');
        navigateWithScroll(
          { view: targetView },
          {
            category: 'All',
            restoreScroll: true,
            slideDir: effectiveRoute.view === 'today' ? 'left' : null,
          }
        );
      }
    },
    onLive: () => handleOpenLiveFeed(),
    onDeposit: () => setDepositOpen(true),
    onPortfolio: () => {
      setPortfolioTab('open');
      navigateWithScroll({ view: 'portfolio' });
    },
    onSocial: () => handleOpenSocialHub('feed'),
    onWatchlist: () => {
      navigateWithScroll({ view: 'watchlist' });
    },
    onWallet: () => navigateWithScroll({ view: 'wallet' }),
    onAccount: () => navigateWithScroll({ view: 'account' }),
    onToggleTheme: () => setIsDark((d) => !d),
    onCycleLocale: cycleLocale,
    onToggleViewMode: () =>
      setViewMode((m) => (m === 'prediction' ? 'trader' : 'prediction')),
    onSignOut: () => {
      void performSignOut(true);
    },
    onSuggest: () => openRequestMarket('create'),
    onOpenHelp: () => navigateWithScroll({ view: 'help' }),
    onOpenLegal: (page) => navigateWithScroll({ view: 'legal', page }),
  };

  return (
    <ExchangeServicesProvider
      value={bridgeValue}
    >
    <MotionConfig reducedMotion="user">
      <MobileScrollChromeProvider>
      <div className="flex min-h-screen min-w-0 flex-col overflow-x-clip text-[var(--text)] transition-colors duration-150">
        {/* MOBILE SCROLL-AWARE HEADER (<768px) — hidden on dedicated auth screen */}
        {!(effectiveRoute.view === 'auth' && !state.user.signedIn) && (
        <MobileAppHeader
          logoSrc={logoSrc}
          signedIn={state.user.signedIn}
          unreadCount={unreadNotifCount}
          locale={locale}
          userInitials={userInitials}
          sectionLabel={mobileSectionLabel}
          alwaysShowSectionLabel={effectiveRoute.view !== 'home' && effectiveRoute.view !== 'browse'}
          showBack={showMobileHeaderBack}
          onBack={() => goBack()}
          showWalletChip={effectiveRoute.view !== 'wallet'}
          showCategoryStrip={
            effectiveRoute.view === 'today' ||
            effectiveRoute.view === 'home' ||
            effectiveRoute.view === 'browse'
          }
          categoryItems={
            effectiveRoute.view === 'today'
              ? CATEGORY_OPTIONS.map((cat) => ({
                  key: cat,
                  label: cat === 'All' ? discoveryCopy.all : getCategoryLabel(cat, locale),
                  active: selectedCategory === cat,
                  onSelect: () => {
                    setSelectedCategory(cat);
                    scrollToTopSmooth();
                  },
                }))
              : CATEGORIES.map((cat) => ({
                  key: cat,
                  label:
                    cat === 'All'
                      ? translate(locale, 'nav.trending')
                      : translate(locale, CATEGORY_LABELS[cat]),
                  active:
                    (effectiveRoute.view === 'home' || effectiveRoute.view === 'browse') &&
                    selectedCategory === cat,
                  onSelect: () => {
                    setSelectedCategory(cat);
                    if (effectiveRoute.view !== 'home') {
                      navigateWithScroll({ view: 'home' }, { category: cat });
                    } else {
                      scrollToTopSmooth();
                    }
                  },
                }))
          }
          onOpenMenu={() => setDrawerOpen(true)}
          onLogoClick={() => {
            if (!state.user.signedIn) {
              setRoute({ view: 'auth', mode: 'signin' });
              scrollToTopSmooth();
              return;
            }
            if (typeof window !== 'undefined' && window.scrollY > 40) {
              scrollToTopSmooth();
              return;
            }
            if (effectiveRoute.view !== 'home') {
              navigateWithScroll({ view: 'home' }, { category: 'All', restoreScroll: true });
            } else {
              scrollToTopSmooth();
            }
          }}
          totalCash={availableCash}
          onOpenWallet={() => moreCallbacks.onWallet()}
          onOpenSearch={() => setMobileSearchOpen(true)}
          onOpenNotifications={() => setNotifOpen(true)}
          onSignInClick={() => setRoute({ view: 'auth', mode: 'signin' })}
        />
        )}

        {/* DESKTOP TOP BAR (>=768px) — hidden on dedicated auth screen */}
        {!(effectiveRoute.view === 'auth' && !state.user.signedIn) && (
        <header className="glass-bar sticky top-0 z-40 overflow-x-clip hidden md:block">
          <div className="mx-auto flex h-14 max-w-[1280px] items-center justify-between gap-3 px-4 lg:h-[64px] lg:gap-5 lg:px-6">
            {/* Left: Official Esekoko SVG lockup + Unified Desktop Nav */}
            <div className="flex shrink-0 items-center gap-3 md:gap-5">
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('All');
                  if (state.user.signedIn) {
                    navigateWithScroll({ view: 'home' }, { category: 'All' });
                  } else {
                    setRoute({ view: 'auth', mode: 'signin' });
                    scrollToTopSmooth();
                  }
                }}
                aria-label="Esekoko"
                className="flex shrink-0 items-center py-1"
              >
                <img
                  src={logoSrc}
                  alt="Esekoko"
                  className="h-[22px] w-auto lg:h-[25px]"
                />
              </button>

              {state.user.signedIn && (
                <nav aria-label="Primary" className="hidden items-center gap-3.5 xl:flex xl:gap-4">
                  <button
                    type="button"
                    onClick={() => {
                      if (effectiveRoute.view === 'today') {
                        scrollToTopSmooth();
                      } else {
                        navigateWithScroll({ view: 'today', tab: 'for_you' }, { restoreScroll: true });
                      }
                    }}
                    className={`whitespace-nowrap text-sm font-bold transition-colors ${
                      effectiveRoute.view === 'today' || effectiveRoute.view === 'story'
                        ? 'text-[var(--primary)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {discoveryCopy.today}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (effectiveRoute.view === 'following') {
                        scrollToTopSmooth();
                      } else {
                        navigateWithScroll({ view: 'following' }, { restoreScroll: true });
                      }
                    }}
                    className={`whitespace-nowrap text-sm font-bold transition-colors ${
                      effectiveRoute.view === 'following'
                        ? 'text-[var(--primary)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {discoveryCopy.following}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (effectiveRoute.view === 'watch') {
                        scrollToTopSmooth();
                      } else {
                        navigateWithScroll({ view: 'watch' }, { restoreScroll: true });
                      }
                    }}
                    className={`whitespace-nowrap text-sm font-bold transition-colors ${
                      effectiveRoute.view === 'watch'
                        ? 'text-[var(--primary)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {discoveryCopy.watch}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (effectiveRoute.view === 'browse') {
                        scrollToTopSmooth();
                      } else {
                        setSelectedCategory('All');
                        navigateWithScroll({ view: 'browse' }, { category: 'All' });
                      }
                    }}
                    className={`whitespace-nowrap text-sm font-bold transition-colors ${
                      effectiveRoute.view === 'home' ||
                      effectiveRoute.view === 'browse' ||
                      effectiveRoute.view === 'market' ||
                      effectiveRoute.view === 'event'
                        ? 'text-[var(--primary)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {translate(locale, 'nav.markets')}
                  </button>

                  <span className="h-4 w-px bg-[var(--line)]" aria-hidden="true" />

                  {liveEventCount > 0 && (
                    <button
                      type="button"
                      onClick={handleOpenLiveFeed}
                      className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-extrabold uppercase tracking-[0.03em] transition-colors ${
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
                    onClick={() => {
                      setPortfolioTab('open');
                      navigateWithScroll({ view: 'portfolio' });
                    }}
                    className={`whitespace-nowrap text-xs font-bold transition-colors ${
                      effectiveRoute.view === 'portfolio'
                        ? 'text-[var(--text)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {translate(locale, 'nav.portfolio')}
                  </button>
                  <DesktopMoreMenu {...moreCallbacks} />
                </nav>
              )}
            </div>

            {/* Center: Unified Search Bar (Authenticated Desktop) */}
            {state.user.signedIn && (
              <DesktopUnifiedSearch
                services={services}
                state={state}
                markets={state.markets}
                locale={locale}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                onSelectStory={(storyId) => {
                  navigateWithScroll({ view: 'story', storyId: String(storyId) });
                }}
                onSelectMarket={handleOpenMarket}
                onSelectMarketById={(mid) => handleOpenMarketById(mid)}
                onSelectCategory={(cat) => {
                  navigateWithScroll({ view: 'today', tab: 'for_you' }, { category: cat });
                }}
                onBrowseMarkets={(q) => {
                  setSearchQuery(q);
                  navigateWithScroll({ view: 'browse' });
                }}
              />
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
                  state.user.signedIn ? 'hidden lg:flex' : 'flex'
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
                  state.user.signedIn ? 'hidden lg:flex' : 'flex'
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
                      className="h-9 whitespace-nowrap rounded-[8px] px-3 text-sm font-bold proportional-nums text-[var(--text)] transition-colors hover:bg-[var(--field)]"
                    >
                      {formatMoney(availableCash, locale)}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDepositOpen(true)}
                      className="btn-crystal-primary h-9 whitespace-nowrap rounded-[8px] bg-[var(--primary)] px-3.5 text-xs font-extrabold text-[var(--on-primary)] hover:bg-[var(--primary-hover)]"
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
                <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                  <button
                    type="button"
                    onClick={() => setRoute({ view: 'auth', mode: 'signin' })}
                    className={`${
                      effectiveRoute.view === 'auth' && effectiveRoute.mode === 'signin'
                        ? 'hidden sm:inline-flex'
                        : 'inline-flex'
                    } h-9 items-center justify-center whitespace-nowrap shrink-0 rounded-[8px] px-2.5 text-xs font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)] sm:px-3 sm:text-sm`}
                  >
                    {translate(locale, 'nav.signIn')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRoute({ view: 'auth', mode: 'signup' })}
                    className={`${
                      effectiveRoute.view === 'auth' && effectiveRoute.mode === 'signup'
                        ? 'hidden sm:inline-flex'
                        : 'inline-flex'
                    } btn-crystal-primary h-9 items-center justify-center whitespace-nowrap shrink-0 rounded-[8px] bg-[var(--primary)] px-3 text-xs font-bold text-[var(--on-primary)] hover:bg-[var(--primary-hover)] sm:px-4 sm:text-sm`}
                  >
                    {translate(locale, 'nav.signUp')}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Category Tabs row (Authenticated Home & Browse Markets) */}
          {state.user.signedIn &&
            (effectiveRoute.view === 'home' || effectiveRoute.view === 'browse') && (
            <div className="glass-subbar relative border-t border-[var(--glass-border)]">
              <div className="no-scrollbar mx-auto flex max-w-[1280px] items-center gap-4 overflow-x-auto px-4 pr-8 sm:gap-6 lg:px-6 lg:pr-6">
                {CATEGORIES.map((cat) => {
                  const active = effectiveRoute.view === 'home' && selectedCategory === cat;
                  const label =
                    cat === 'All'
                      ? translate(locale, 'nav.trending')
                      : translate(locale, CATEGORY_LABELS[cat]);
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        setSelectedCategory(cat);
                        if (effectiveRoute.view !== 'home') {
                          setRoute({ view: 'home' });
                        }
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className={`relative shrink-0 whitespace-nowrap py-2.5 text-[13px] font-bold transition-colors sm:py-3 sm:text-sm ${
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
              <div className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-[var(--surface)] to-transparent lg:hidden" />
            </div>
          )}
        </header>
        )}

        {/* MAIN CONTENT */}
        <main className={`mx-auto w-full flex-1 ${
          effectiveRoute.view === 'auth' && !state.user.signedIn
            ? 'max-w-none px-4 py-0 lg:px-8'
            : `max-w-[1280px] px-4 pt-3 md:pb-0 lg:px-6 lg:pt-6 ${state.user.signedIn ? 'pb-28' : 'pb-6'}`
        }`}>
          <AnimatePresence mode="wait">
            {authChecking && isProtectedPublicRoute(effectiveRoute) && (
              <div
                key="auth-checking"
                className="mx-auto flex min-h-[50vh] max-w-[460px] flex-col items-center justify-center py-16 text-center"
              >
                <div className="h-8 w-8 animate-spin rounded-full border-2 border-[var(--line)] border-t-[var(--primary)]" />
                <p className="mt-4 text-sm font-semibold text-[var(--muted)]">
                  {locale === 'fr'
                    ? 'Chargement de votre session…'
                    : locale === 'rw'
                      ? 'Turimo gukurura konti yawe…'
                      : 'Restoring your session…'}
                </p>
              </div>
            )}

            {/* HOME / EXISTING PUBLIC MARKETS EXPLORER + DEDICATED WATCHLIST ROUTE (Authenticated only) */}
            {state.user.signedIn &&
              (effectiveRoute.view === 'home' || effectiveRoute.view === 'watchlist') && (
              <motion.div
                key={effectiveRoute.view === 'watchlist' ? 'watchlist-wrapper' : 'home-wrapper'}
                initial={
                  surfaceTransitionDir
                    ? { x: surfaceTransitionDir === 'left' ? 32 : -32, opacity: 0.72 }
                    : false
                }
                animate={{ x: 0, opacity: 1 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              >
                <EdgeSafeSwipe
                  enabled={effectiveRoute.view === 'home'}
                  rightHintLabel={discoveryCopy.today}
                  onSwipeRight={() => {
                    navigateWithScroll(
                      { view: 'today', tab: 'for_you' },
                      { restoreScroll: true, slideDir: 'right' }
                    );
                  }}
                >
                  <HomeView
                    state={state}
                    locale={locale}
                    selectedCategory={
                      effectiveRoute.view === 'watchlist' ? 'Watchlist' : selectedCategory
                    }
                    searchQuery={searchQuery}
                    viewMode={viewMode}
                    watchlist={watchlist}
                    watchlistLoading={watchlistLoading}
                    liveFocusSeq={liveFocusSeq}
                    initialBackendNbaGames={backendNbaGames}
                    onSelectCategory={(cat) => {
                      if (cat === 'Watchlist') {
                        navigateWithScroll({ view: 'watchlist' });
                        return;
                      }
                      if (effectiveRoute.view === 'watchlist') {
                        navigateWithScroll({ view: 'home' }, { category: cat });
                        return;
                      }
                      setSelectedCategory(cat);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    onClearSearch={() => setSearchQuery('')}
                    onSetViewMode={setViewMode}
                    onToggleWatch={toggleWatch}
                    onOpenMarket={handleOpenMarket}
                    onQuickTrade={(market, side) => setTicketState({ market, side, mode: 'buy' })}
                    onTrade={handleTradeResult}
                    onGoToWallet={() => navigateWithScroll({ view: 'wallet' })}
                    onOpenDeposit={() => setDepositOpen(true)}
                    onGoToSuggestions={() => openRequestMarket('create')}
                    onOpenAuth={() => setAuthModal('signin')}
                    onNotify={showToast}
                    onOpenHelp={() => navigateWithScroll({ view: 'help' })}
                    onOpenSocialHub={handleOpenSocialHub}
                    onRequestMarket={() => openRequestMarket('create')}
                    onOpenMarketById={handleOpenMarketById}
                    activeAlertCountByMarketId={userPriceAlerts.reduce<Record<string, number>>((acc, a) => {
                      if (a.status === 'active') acc[a.marketId] = (acc[a.marketId] ?? 0) + 1;
                      return acc;
                    }, {})}
                    onOpenAlertModal={(market) => {
                      if (!state.user.signedIn) {
                        setAuthModal('signin');
                        return;
                      }
                      setAlertModalMarket(market);
                    }}
                  />
                </EdgeSafeSwipe>
              </motion.div>
            )}

            {/* BROWSE MARKETS GRID (Desktop >=768px /markets route; mobile falls back to Trending HomeView) */}
            {state.user.signedIn && effectiveRoute.view === 'browse' && (
              <>
                <div key="browse-wrapper" className="hidden md:block">
                  <BrowseMarketsView
                    state={state}
                    locale={locale}
                    searchQuery={searchQuery}
                    viewMode={viewMode}
                    watchlist={watchlist}
                    onClearSearch={() => setSearchQuery('')}
                    onToggleWatch={toggleWatch}
                    onOpenMarket={handleOpenMarket}
                    onQuickTrade={(market, side) => setTicketState({ market, side, mode: 'buy' })}
                  />
                </div>
                <div key="browse-mobile-home" className="md:hidden">
                  <HomeView
                    state={state}
                    locale={locale}
                    selectedCategory={selectedCategory}
                    searchQuery={searchQuery}
                    viewMode={viewMode}
                    watchlist={watchlist}
                    watchlistLoading={watchlistLoading}
                    liveFocusSeq={liveFocusSeq}
                    initialBackendNbaGames={backendNbaGames}
                    onSelectCategory={(cat) => {
                      if (cat === 'Watchlist') {
                        navigateWithScroll({ view: 'watchlist' });
                        return;
                      }
                      navigateWithScroll({ view: 'home' }, { category: cat });
                    }}
                    onClearSearch={() => setSearchQuery('')}
                    onSetViewMode={setViewMode}
                    onToggleWatch={toggleWatch}
                    onOpenMarket={handleOpenMarket}
                    onQuickTrade={(market, side) => setTicketState({ market, side, mode: 'buy' })}
                    onTrade={handleTradeResult}
                    onGoToWallet={() => navigateWithScroll({ view: 'wallet' })}
                    onOpenDeposit={() => setDepositOpen(true)}
                    onGoToSuggestions={() => openRequestMarket('create')}
                    onOpenAuth={() => setAuthModal('signin')}
                    onNotify={showToast}
                    onOpenHelp={() => navigateWithScroll({ view: 'help' })}
                    onOpenSocialHub={handleOpenSocialHub}
                    onRequestMarket={() => openRequestMarket('create')}
                    onOpenMarketById={handleOpenMarketById}
                    activeAlertCountByMarketId={userPriceAlerts.reduce<Record<string, number>>((acc, a) => {
                      if (a.status === 'active') acc[a.marketId] = (acc[a.marketId] ?? 0) + 1;
                      return acc;
                    }, {})}
                    onOpenAlertModal={(market) => {
                      if (!state.user.signedIn) {
                        setAuthModal('signin');
                        return;
                      }
                      setAlertModalMarket(market);
                    }}
                  />
                </div>
              </>
            )}

            {/* EVENT / MARKET DETAIL VIEW (Authenticated only) */}
            {state.user.signedIn && (effectiveRoute.view === 'market' || effectiveRoute.view === 'event') && (
              activeMarket ? (
                matchedRouteNbaGame ? (
                  (() => {
                    const activeRouteSelection =
                      nbaRouteSelection ?? makeNbaGameSelection(matchedRouteNbaGame, 'home', 'yes');
                    return (
                      <div
                        key={`nba-detail-${activeMarket.id}`}
                        className="pb-12"
                      >
                        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_344px] lg:gap-10">
                          <NbaGameDetailView
                            gameId={matchedRouteNbaGame.id}
                            locale={locale}
                            services={services}
                            onOpenStory={(sid) => {
                              setRoute({ view: 'story', storyId: String(sid) });
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            traderHandle={state.user.name}
                            viewerId={state.user.id || 'guest'}
                            isSignedIn={state.user.signedIn}
                            selectedSelectionId={activeRouteSelection.id}
                            backendGames={backendNbaGames}
                            linkedMarket={activeMarket}
                            isWatched={watchlist.includes(activeMarket.id)}
                            activeAlertCount={
                              userPriceAlerts.filter(
                                (a) => a.marketId === activeMarket.id && a.status === 'active'
                              ).length
                            }
                            userYesQty={getPosition(state, activeMarket.id).yes}
                            userNoQty={getPosition(state, activeMarket.id).no}
                            availableCash={availableCash}
                            onOpenComboBuilder={() => setNbaRouteComboOpen(true)}
                            onToggleWatch={() => {
                              void toggleWatch(activeMarket.id);
                            }}
                            onOpenAlertModal={() => {
                              if (!state.user.signedIn) {
                                setAuthModal('signin');
                                return;
                              }
                              setAlertModalMarket(activeMarket);
                            }}
                            onSelectOutcome={(sel, openMobile) => {
                              setNbaRouteSelection(sel);
                              if (openMobile) setNbaRouteSheetOpen(true);
                            }}
                            onOpenGame={(gid) => {
                              const target =
                                backendNbaGames.find(
                                  (g) => g.id === gid || `be-${g.backendGameId}` === gid
                                ) ?? NBA_GAMES.find((g) => g.id === gid);
                              if (target?.backendMarketId) {
                                handleOpenMarketById(target.backendMarketId);
                                return;
                              }
                              setSelectedCategory('Sports');
                              setRoute({ view: 'home' });
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            onBack={() => goBack({ view: 'home' }, 'Sports')}
                            onNotify={showToast}
                            onOpenHelp={() => navigateWithScroll({ view: 'help' })}
                            onRequestMarket={() => setRequestMarketOpen(true)}
                            onOpenSocialHub={handleOpenSocialHub}
                            onOpenMarketById={handleOpenMarketById}
                            positions={state.markets
                              .map((m): AttachablePositionOption | null => {
                                const p = getPosition(state, m.id);
                                if (p.yes <= 0 && p.no <= 0) return null;
                                const side: 'yes' | 'no' = p.yes > 0 ? 'yes' : 'no';
                                return {
                                  marketId: m.id,
                                  title: m.title[locale],
                                  side,
                                  contracts: side === 'yes' ? p.yes : p.no,
                                  costRwf: (side === 'yes' ? p.yesCostTotal : p.noCostTotal) ?? undefined,
                                  status:
                                    m.status === 'voided' ||
                                    m.status === 'determined' ||
                                    m.status === 'closed'
                                      ? 'closed'
                                      : 'open',
                                };
                              })
                              .filter((p): p is AttachablePositionOption => Boolean(p))}
                          />

                          <aside className="hidden min-w-0 w-full lg:sticky lg:top-[84px] lg:block lg:max-h-[calc(100vh-100px)] lg:overflow-x-hidden lg:overflow-y-auto lg:overscroll-contain lg:pr-1 lg:pb-2">
                            {(() => {
                              const pos = getPosition(state, activeMarket.id);
                              const prices = getMarketPrices(state, activeMarket, activeRouteSelection.side);
                              const bid = prices.sideBid;
                              const ask = prices.sideAsk;
                              return (
                            <NbaTradeTicket
                              selection={activeRouteSelection}
                              comboLegs={nbaRouteComboLegs}
                              availableCash={availableCash}
                              locale={locale}
                              marketStatus={activeMarket.status}
                              heldYes={pos.yes}
                              heldNo={pos.no}
                              heldYesCostInclFee={(pos.yesCostInclFee ?? pos.yesCostTotal) ?? undefined}
                              heldNoCostInclFee={(pos.noCostInclFee ?? pos.noCostTotal) ?? undefined}
                              bestBid={bid}
                              bestAsk={ask}
                              onChangeSide={(side) =>
                                setNbaRouteSelection((prev) => ({
                                  ...(prev ?? activeRouteSelection),
                                  side,
                                }))
                              }
                              onToggleComboLeg={(leg) =>
                                setNbaRouteComboLegs((prev) =>
                                  prev.some((l) => l.selectionId === leg.selectionId)
                                    ? prev.filter((l) => l.selectionId !== leg.selectionId)
                                    : [...prev, leg]
                                )
                              }
                              onRemoveComboLeg={(id) =>
                                setNbaRouteComboLegs((prev) => prev.filter((l) => l.selectionId !== id))
                              }
                              onClearCombo={() => setNbaRouteComboLegs([])}
                              onOpenComboBuilder={() => setNbaRouteComboOpen(true)}
                              onSubmitOrder={(summary) => {
                                const copy = getReceiptCopy(locale);
                                showTransactionResult({
                                  status: 'success',
                                  statusLabel: copy.status.success,
                                  title: copy.orderComplete,
                                  subtitle: summary,
                                  primaryLabel: copy.done,
                                  secondaryAction: {
                                    label: copy.viewPositions,
                                    onClick: () => navigateWithScroll({ view: 'portfolio' }),
                                  },
                                });
                              }}
                            />
                              );
                            })()}
                          </aside>
                        </div>

                        <AnimatePresence>
                          {nbaRouteSheetOpen && (
                            <div className="fixed inset-0 z-50 flex items-end justify-center lg:hidden">
                              <motion.div
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                onClick={() => setNbaRouteSheetOpen(false)}
                                className="fixed inset-0 bg-[#08140F]/55 backdrop-blur-[2px]"
                              />
                              <motion.div
                                initial={{ y: '100%' }}
                                animate={{ y: 0 }}
                                exit={{ y: '100%' }}
                                transition={{ type: 'spring', stiffness: 380, damping: 36 }}
                                className="relative z-10 max-h-[88vh] w-full min-w-0 overflow-x-hidden overflow-y-auto overscroll-contain pb-safe rounded-t-[20px] bg-[var(--surface)] shadow-2xl"
                              >
                                {(() => {
                                  const pos = getPosition(state, activeMarket.id);
                                  const prices = getMarketPrices(state, activeMarket, activeRouteSelection.side);
                                  const bid = prices.sideBid;
                                  const ask = prices.sideAsk;
                                  return (
                                <NbaTradeTicket
                                  selection={activeRouteSelection}
                                  comboLegs={nbaRouteComboLegs}
                                  availableCash={availableCash}
                                  locale={locale}
                                  isSheet
                                  marketStatus={activeMarket.status}
                                  heldYes={pos.yes}
                                  heldNo={pos.no}
                                  heldYesCostInclFee={(pos.yesCostInclFee ?? pos.yesCostTotal) ?? undefined}
                                  heldNoCostInclFee={(pos.noCostInclFee ?? pos.noCostTotal) ?? undefined}
                                  bestBid={bid}
                                  bestAsk={ask}
                                  onChangeSide={(side) =>
                                    setNbaRouteSelection((prev) => ({
                                      ...(prev ?? activeRouteSelection),
                                      side,
                                    }))
                                  }
                                  onToggleComboLeg={(leg) =>
                                    setNbaRouteComboLegs((prev) =>
                                      prev.some((l) => l.selectionId === leg.selectionId)
                                        ? prev.filter((l) => l.selectionId !== leg.selectionId)
                                        : [...prev, leg]
                                    )
                                  }
                                  onRemoveComboLeg={(id) =>
                                    setNbaRouteComboLegs((prev) => prev.filter((l) => l.selectionId !== id))
                                  }
                                  onClearCombo={() => setNbaRouteComboLegs([])}
                                  onOpenComboBuilder={() => {
                                    setNbaRouteSheetOpen(false);
                                    setNbaRouteComboOpen(true);
                                  }}
                                  onSubmitOrder={(summary) => {
                                    const copy = getReceiptCopy(locale);
                                    setNbaRouteSheetOpen(false);
                                    showTransactionResult({
                                      status: 'success',
                                      statusLabel: copy.status.success,
                                      title: copy.orderComplete,
                                      subtitle: summary,
                                      primaryLabel: copy.done,
                                      secondaryAction: {
                                        label: copy.viewPositions,
                                        onClick: () => navigateWithScroll({ view: 'portfolio' }),
                                      },
                                    });
                                  }}
                                  onClose={() => setNbaRouteSheetOpen(false)}
                                />
                                  );
                                })()}
                              </motion.div>
                            </div>
                          )}
                        </AnimatePresence>

                        <ComboBuilderModal
                          open={nbaRouteComboOpen}
                          onClose={() => setNbaRouteComboOpen(false)}
                          state={state}
                          locale={locale}
                          comboLegs={nbaRouteComboLegs}
                          backendNbaGames={backendNbaGames}
                          onChangeComboLegs={setNbaRouteComboLegs}
                          onNotify={showToast}
                        />
                      </div>
                    );
                  })()
                ) : (
                <MarketDetailView
                  key={`detail-${activeEvent?.id ?? activeMarket.id}`}
                  state={state}
                  services={services}
                  onOpenStory={(sid) => {
                    setRoute({ view: 'story', storyId: String(sid) });
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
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
                  onRequestMarket={() => setRequestMarketOpen(true)}
                  onOpenSocialHub={handleOpenSocialHub}
                  onOpenHelp={() => navigateWithScroll({ view: 'help' })}
                  onSelectMarket={(marketId) => {
                    if (activeEvent) {
                      setRoute({ view: 'event', eventId: activeEvent.id, marketId });
                    } else {
                      setRoute({ view: 'market', marketId });
                    }
                  }}
                  onOpenRelatedMarket={handleOpenMarket}
                  onBack={() => goBack({ view: 'home' }, 'All')}
                  onTrade={handleTradeResult}
                  onOpenMobileTicket={(market, side, mode = 'buy') =>
                    setTicketState({ market, side, mode })
                  }
                  onNotify={showToast}
                />
                )
              ) : (
                <div
                  key="market-not-found"
                  className="mx-auto my-12 max-w-[480px] rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-6 text-center"
                >
                  <p className="text-base font-bold text-[var(--text)]">
                    Market unavailable
                  </p>
                  <p className="mt-1.5 text-sm text-[var(--muted)]">
                    This market may have been removed or is not active right now.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      const mobile = typeof window !== 'undefined' && window.innerWidth < 768;
                      setSelectedCategory('All');
                      setRoute({ view: mobile ? 'home' : 'browse' });
                    }}
                    className="mt-4 inline-flex h-9 items-center justify-center rounded-[8px] bg-[var(--primary)] px-4 text-xs font-extrabold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)]"
                  >
                    {translate(locale, 'nav.markets')}
                  </button>
                </div>
              )
            )}

            {/* PORTFOLIO VIEW (Authenticated only) */}
            {state.user.signedIn && effectiveRoute.view === 'portfolio' && (
              <PortfolioView
                key="portfolio"
                state={state}
                locale={locale}
                initialTab={portfolioTab}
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
                onExecuteCashout={async (market, side, qty) => {
                  const copy = getReceiptCopy(locale);
                  if (services.core.kind === 'backend') {
                    const res = await services.core.cashout({
                      marketId: market.id,
                      side,
                      qty,
                    });
                    if (!res.ok) {
                      showTransactionResult({
                        status: 'error',
                        statusLabel: copy.status.error,
                        title: copy.cashoutFailed,
                        subtitle: res.error ?? translate(locale, 'state.error'),
                        primaryLabel: copy.tryAgain,
                      });
                      return false;
                    }
                    await Promise.all([syncBackendSessionUser(), refreshBackendMarkets()]);
                    const qtyFilled = res.data?.filled ?? qty;
                    const receivedAmount = res.data
                      ? Math.max(0, res.data.nettedAmount - res.data.totalSpent - res.data.totalFees)
                      : quoteCashout(stateRef.current, market.id, side, qty).receive;
                    const details: ConfirmDetailRow[] = [
                      { label: copy.side, value: getOutcomeLabel(market, side, locale) },
                      { label: copy.contracts, value: String(qtyFilled) },
                    ];
                    if (res.data?.totalFees && res.data.totalFees > 0) {
                      details.push({ label: copy.fee, value: formatMoney(res.data.totalFees, locale) });
                    }
                    if (typeof lastSyncedAvailableRef.current === 'number') {
                      details.push({
                        label: copy.availableBalance,
                        value: formatMoney(lastSyncedAvailableRef.current, locale),
                        emphasis: 'primary',
                      });
                    }
                    showTransactionResult({
                      status: 'success',
                      statusLabel: copy.status.success,
                      title: copy.cashoutComplete,
                      amount: `+${formatMoney(receivedAmount, locale)}`,
                      subtitle: copy.cashoutSubtitle,
                      details,
                      referenceId: res.data?.orderId ? String(res.data.orderId) : undefined,
                      referenceLabel: copy.reference,
                      copiedLabel: copy.copied,
                      primaryLabel: copy.done,
                    });
                    return true;
                  }
                  const res = placeOrder(
                    stateRef.current,
                    market.id,
                    otherSide(side),
                    99,
                    qty,
                    'ioc'
                  );
                  if (!res.ok) {
                    showTransactionResult({
                      status: 'error',
                      statusLabel: copy.status.error,
                      title: copy.cashoutFailed,
                      subtitle: translate(locale, (res.error ?? 'state.error') as never),
                      primaryLabel: copy.tryAgain,
                    });
                    return false;
                  }
                  handleTradeResult(res, side, true);
                  return true;
                }}
                onBrowseMarkets={() => {
                  const mobile = typeof window !== 'undefined' && window.innerWidth < 768;
                  setSelectedCategory('All');
                  navigateWithScroll(
                    { view: mobile ? 'home' : 'browse' },
                    { category: 'All' }
                  );
                }}
                onOpenDeposit={() => setDepositOpen(true)}
                onOpenWallet={() => navigateWithScroll({ view: 'wallet' })}
                onSharePosition={(marketId, shareText) => {
                  setShareSocialPayload((prev) => ({
                    marketId,
                    draft: shareText,
                    seq: (prev?.seq ?? 0) + 1,
                  }));
                  navigateWithScroll({ view: 'social', tab: 'feed' });
                }}
              />
            )}

            {/* Legacy /suggestions route opens Social + Request Market modal */}

            {/* FULL-PAGE AUTHENTICATION, RECOVERY & SIGN-OUT */}
            {!authChecking && effectiveRoute.view === 'auth' && (
              <AuthView
                key={`auth-${effectiveRoute.mode}`}
                mode={effectiveRoute.mode}
                state={state}
                services={services}
                locale={locale}
                isDark={isDark}
                hideFooterLegal
                onCycleLocale={cycleLocale}
                onToggleTheme={() => setIsDark((d) => !d)}
                onChangeMode={(mode: AuthPageMode) => setRoute({ view: 'auth', mode })}
                onSignIn={performSignIn}
                onSignUp={performSignUp}
                onSignOut={() => performSignOut(false)}
                onQuickSwitchAccount={(accountId) => {
                  if (IS_BACKEND_BUILD || services.core.kind === 'backend') return;
                  setState((prev) => {
                    const next = switchDemoAccount(prev, accountId);
                    showToast(`${translate(locale, 'auth.signedInAs')} ${next.user.name}`);
                    return next;
                  });
                  restorePostAuthRoute();
                }}
                onBackToMarkets={restorePostAuthRoute}
                onGoToPortfolio={() => navigateWithScroll({ view: 'portfolio' })}
                onOpenLegal={(page) => navigateWithScroll({ view: 'legal', page })}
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
                  goBack(
                    state.user.signedIn
                      ? { view: 'home' }
                      : { view: 'auth', mode: 'signin' }
                  )
                }
              />
            )}

            {/* HELP CENTER & SUPPORT (Trilingual EN / FR / RW) */}
            {effectiveRoute.view === 'help' && (
              <HelpView
                key="help"
                locale={locale}
                viewerId={state.user.id || 'guest'}
                viewerHandle={state.user.name || 'trader'}
                isSignedIn={state.user.signedIn}
                onBack={() =>
                  goBack(
                    state.user.signedIn
                      ? { view: 'home' }
                      : { view: 'auth', mode: 'signin' }
                  )
                }
                onRequireAuth={() => setAuthModal('signin')}
                onNotify={showToast}
              />
            )}

            {/* FULL-PAGE SOCIAL HUB (Feed, Chats, Profile/Positions, Leaderboard) */}
            {state.user.signedIn && effectiveRoute.view === 'social' && (
              <SocialHubView
                key={`social-${effectiveRoute.tab ?? 'feed'}-${effectiveRoute.profileUserId ?? ''}`}
                state={state}
                locale={locale}
                initialTab={effectiveRoute.tab ?? 'feed'}
                initialProfileUserId={effectiveRoute.profileUserId}
                initialProfileHandle={effectiveRoute.profileHandle}
                initialDraft={shareSocialPayload?.draft}
                initialAttachMarketIds={
                  shareSocialPayload ? [shareSocialPayload.marketId] : undefined
                }
                prepopulateKey={shareSocialPayload?.seq}
                onNotify={showToast}
                onRequireAuth={() => setAuthModal('signin')}
                onRequestMarket={() => setRequestMarketOpen(true)}
                onOpenMarketById={handleOpenMarketById}
              />
            )}

            {/* STAGE 3: DISCOVERY PLATFORM SCREENS (Today, Story, Watch, Following) */}
            {state.user.signedIn && effectiveRoute.view === 'today' && (
              <motion.div
                key="discovery-today"
                initial={
                  surfaceTransitionDir
                    ? { x: surfaceTransitionDir === 'left' ? 32 : -32, opacity: 0.72 }
                    : false
                }
                animate={{ x: 0, opacity: 1 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              >
                <TodayView
                  services={services}
                  locale={locale}
                  currentUserId={state.user.id ? Number(state.user.id) || null : null}
                  currentUserName={state.user.name || null}
                  tab={effectiveRoute.tab ?? 'for_you'}
                  selectedCategory={selectedCategory}
                  onChangeTab={(nextTab) => {
                    if (nextTab === 'saved') {
                      navigateWithScroll({ view: 'following' });
                      return;
                    }
                    todayTabRef.current = nextTab;
                    navigateWithScroll({ view: 'today', tab: nextTab });
                  }}
                  onSelectCategory={(cat) => {
                    setSelectedCategory(cat);
                    scrollToTopSmooth();
                  }}
                  onOpenStory={(storyId) => {
                    todayTabRef.current = effectiveRoute.tab ?? 'for_you';
                    navigateWithScroll({ view: 'story', storyId: String(storyId) });
                  }}
                  onOpenWatch={(itemId, videoId, startSeconds) => {
                    navigateWithScroll(
                      {
                        view: 'watch',
                        ...(itemId ? { itemId } : {}),
                        ...(videoId ? { videoId } : {}),
                        ...(startSeconds !== undefined ? { startSeconds } : {}),
                      },
                      { restoreScroll: !itemId && !videoId }
                    );
                  }}
                  onOpenFollowing={() => {
                    navigateWithScroll({ view: 'following' }, { restoreScroll: true });
                  }}
                  onOpenMarkets={() => {
                    navigateWithScroll(
                      { view: 'home' },
                      { restoreScroll: true, slideDir: 'left' }
                    );
                  }}
                  onOpenMarketById={(mid) => handleOpenMarketById(String(mid))}
                  exchangeState={state}
                  onSelectPredictionOutcome={handleSelectPredictionOutcome}
                  requirePhoneVerification={
                    phoneVerificationEnabled && !Boolean(state.user.phoneVerified)
                  }
                  onVerifyPhone={() => {
                    navigateWithScroll({ view: 'account' });
                  }}
                  onNotify={showToast}
                />
              </motion.div>
            )}

            {state.user.signedIn && effectiveRoute.view === 'story' && (
              <StoryDetailView
                key={`discovery-story-${effectiveRoute.storyId}`}
                services={services}
                storyId={effectiveRoute.storyId}
                locale={locale}
                currentUserId={state.user.id ? Number(state.user.id) || null : null}
                currentUserName={state.user.name || null}
                requirePhoneVerification={
                  phoneVerificationEnabled && !Boolean(state.user.phoneVerified)
                }
                onVerifyPhone={() => {
                  navigateWithScroll({ view: 'account' });
                }}
                onBack={() => {
                  const fallbackTarget =
                    storyOriginRef.current === 'following'
                      ? ({ view: 'following' } as const)
                      : storyOriginRef.current === 'watch'
                        ? ({ view: 'watch' } as const)
                        : ({ view: 'today', tab: todayTabRef.current } as const);
                  goBack(fallbackTarget);
                }}
                onOpenWatch={(itemId, videoId, startSeconds) => {
                  navigateWithScroll({
                    view: 'watch',
                    ...(itemId ? { itemId } : {}),
                    ...(videoId ? { videoId } : {}),
                    ...(startSeconds !== undefined ? { startSeconds } : {}),
                  });
                }}
                onNotify={showToast}
                onOpenMarket={(card) => {
                  const firstMarketId =
                    card.options[0]?.market_id ??
                    (card.target_type === 'market' ? card.target_id : undefined);
                  if (firstMarketId !== undefined) {
                    handleOpenMarketById(String(firstMarketId));
                  } else {
                    navigateWithScroll({ view: 'home' });
                  }
                }}
                exchangeState={state}
                onSelectPredictionOutcome={handleSelectPredictionOutcome}
              />
            )}

            {state.user.signedIn && effectiveRoute.view === 'watch' && (
              <WatchView
                key={`discovery-watch-${effectiveRoute.itemId ?? 'daily'}`}
                services={services}
                locale={locale}
                focusItemId={effectiveRoute.itemId}
                focusVideoId={effectiveRoute.videoId}
                startSeconds={effectiveRoute.startSeconds}
                exchangeState={state}
                onSelectPredictionOutcome={handleSelectPredictionOutcome}
                onOpenMarketById={(mid) => handleOpenMarketById(String(mid))}
                onNotify={showToast}
                onBackToToday={() => {
                  navigateWithScroll({ view: 'today', tab: todayTabRef.current }, { restoreScroll: true });
                }}
                onOpenMarkets={() => {
                  navigateWithScroll({ view: 'home' }, { restoreScroll: true });
                }}
                onOpenFollowing={() => {
                  navigateWithScroll({ view: 'following' }, { restoreScroll: true });
                }}
                onOpenStory={(storyId) => {
                  navigateWithScroll({ view: 'story', storyId: String(storyId) });
                }}
              />
            )}

            {state.user.signedIn && effectiveRoute.view === 'following' && (
              <FollowingView
                key="discovery-following"
                services={services}
                locale={locale}
                currentUserId={state.user.id ? Number(state.user.id) || null : null}
                currentUserName={state.user.name || null}
                onNotify={showToast}
                onBackToToday={() => {
                  navigateWithScroll({ view: 'today', tab: todayTabRef.current }, { restoreScroll: true });
                }}
                onOpenStory={(storyId) => {
                  navigateWithScroll({ view: 'story', storyId: String(storyId) });
                }}
                onOpenMarkets={() => {
                  navigateWithScroll({ view: 'home' }, { restoreScroll: true });
                }}
                onOpenMarketById={(mid) => handleOpenMarketById(String(mid))}
                exchangeState={state}
                onSelectPredictionOutcome={handleSelectPredictionOutcome}
                onOpenWatch={(itemId, videoId, startSeconds) => {
                  navigateWithScroll({
                    view: 'watch',
                    ...(itemId ? { itemId } : {}),
                    ...(videoId ? { videoId } : {}),
                    ...(startSeconds !== undefined ? { startSeconds } : {}),
                  });
                }}
                requirePhoneVerification={
                  phoneVerificationEnabled && !Boolean(state.user.phoneVerified)
                }
                onVerifyPhone={() => {
                  navigateWithScroll({ view: 'account' });
                }}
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
                      reportTransferResult({
                        direction: 'deposit',
                        status: 'failed',
                        amount,
                        method,
                        accountHint,
                        errorMessage: res.error ?? translate(locale, 'state.error'),
                      });
                      return;
                    }
                    await syncBackendSessionUser();
                    reportTransferResult({
                      direction: 'deposit',
                      status: res.data?.status,
                      amount,
                      method,
                      accountHint,
                      referenceId: res.data?.id,
                      availableBalance: lastSyncedAvailableRef.current ?? undefined,
                    });
                    return;
                  }
                  const res = depositPlayFunds(stateRef.current, amount, method, accountHint);
                  if (!res.ok) {
                    reportTransferResult({
                      direction: 'deposit',
                      status: 'failed',
                      amount,
                      method,
                      accountHint,
                      errorMessage: translate(locale, (res.error ?? 'state.error') as never, {
                        remaining: formatMoney(res.remaining ?? 0, locale),
                      }),
                    });
                    return;
                  }
                  stateRef.current = res.state;
                  setState(res.state);
                  reportTransferResult({
                    direction: 'deposit',
                    status: 'success',
                    amount,
                    method,
                    accountHint,
                    availableBalance: getAvailableCash(res.state),
                  });
                }}
                onWithdraw={async (amount, method, accountHint) => {
                  if (services.core.kind === 'backend') {
                    const res = await services.core.withdraw({ amount, method, accountHint });
                    if (!res.ok) {
                      reportTransferResult({
                        direction: 'withdraw',
                        status: 'failed',
                        amount,
                        method,
                        accountHint,
                        errorMessage: res.error ?? translate(locale, 'state.error'),
                      });
                      return;
                    }
                    await syncBackendSessionUser();
                    reportTransferResult({
                      direction: 'withdraw',
                      status: res.data?.status,
                      amount,
                      method,
                      accountHint,
                      referenceId: res.data?.id,
                      availableBalance: lastSyncedAvailableRef.current ?? undefined,
                    });
                    return;
                  }
                  const res = withdrawPlayFunds(stateRef.current, amount, method, accountHint);
                  if (!res.ok) {
                    reportTransferResult({
                      direction: 'withdraw',
                      status: 'failed',
                      amount,
                      method,
                      accountHint,
                      errorMessage: translate(locale, (res.error ?? 'state.error') as never),
                    });
                    return;
                  }
                  stateRef.current = res.state;
                  setState(res.state);
                  reportTransferResult({
                    direction: 'withdraw',
                    status: 'success',
                    amount,
                    method,
                    accountHint,
                    availableBalance: getAvailableCash(res.state),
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
                  if (IS_BACKEND_BUILD || services.core.kind === 'backend') {
                    showToast('Demo reset is disabled while connected to the live backend.');
                    return;
                  }
                  const fresh = createInitialState();
                  setState(fresh);
                  showToast(translate(locale, 'wallet.resetDone'));
                }}
                onOpenPortfolioOrders={() => {
                  setPortfolioTab('orders');
                  navigateWithScroll({ view: 'portfolio' });
                }}
                onOpenAccount={() => navigateWithScroll({ view: 'account' })}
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
                    navigateWithScroll({ view: 'watchlist' });
                  } else if (view === 'suggestions') {
                    openRequestMarket('create');
                  } else {
                    navigateWithScroll({ view });
                  }
                }}
                onOpenNotifications={() => setNotifOpen(true)}
                onOpenAuth={(mode) => setAuthModal(mode)}
                onSwitchAccount={(accountId) => {
                  if (IS_BACKEND_BUILD || services.core.kind === 'backend') return;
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
                  if (IS_BACKEND_BUILD || services.core.kind === 'backend') {
                    showToast('Demo reset is disabled while connected to the live backend.');
                    return;
                  }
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
              <div className="grid grid-cols-2 gap-6 lg:grid-cols-4 lg:gap-8">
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
                        onClick={() => navigateWithScroll({ view: 'watchlist' })}
                        className="hover:text-[var(--text)]"
                      >
                        {translate(locale, 'kalshi.watchlist')}
                      </button>
                    </li>
                    <li>
                      <button
                        type="button"
                        onClick={() => openRequestMarket('create')}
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
                    <li>
                      <button
                        type="button"
                        onClick={() => {
                          setRoute({ view: 'help' });
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="hover:text-[var(--text)]"
                      >
                        {locale === 'fr' ? "Centre d'aide" : locale === 'rw' ? 'Ubufasha' : 'Help Center'}
                      </button>
                    </li>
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
          <footer className={effectiveRoute.view === 'auth' ? 'bg-transparent' : 'border-t border-[var(--line)] bg-[var(--surface-subtle)]'}>
            <div className="mx-auto flex max-w-[1120px] flex-wrap items-center justify-between gap-3 px-4 py-5 text-[11px] text-[var(--muted)] lg:px-0">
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
                <button
                  type="button"
                  onClick={() => {
                    setRoute({ view: 'help' });
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="hover:text-[var(--text)]"
                >
                  {locale === 'fr' ? "Centre d'aide" : locale === 'rw' ? 'Ubufasha' : 'Help Center'}
                </button>
              </div>
            </div>
          </footer>
        )}

        {/* UNIFIED DISCOVERY & MARKETS SEARCH SHEET (Mobile & Triggered Search) */}
        {state.user.signedIn && (
          <SearchOverlaySheet
            open={mobileSearchOpen}
            onClose={() => setMobileSearchOpen(false)}
            services={services}
            state={state}
            markets={state.markets}
            locale={locale}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            onSelectStory={(storyId) => {
              navigateWithScroll({ view: 'story', storyId: String(storyId) });
            }}
            onSelectMarket={handleOpenMarket}
            onSelectMarketById={(mid) => handleOpenMarketById(mid)}
            onSelectCategory={(cat) => {
              navigateWithScroll({ view: 'today', tab: 'for_you' }, { category: cat });
            }}
            onBrowseAll={(q) => {
              const mobile = typeof window !== 'undefined' && window.innerWidth < 768;
              setSearchQuery(q);
              navigateWithScroll(
                { view: mobile ? 'home' : 'browse' },
                mobile ? { category: 'All' } : undefined
              );
            }}
          />
        )}

        {/* MOBILE CONTEXTUAL MORE SHEET */}
        {state.user.signedIn && (
          <MobileMoreSheet
            open={moreSheetOpen}
            onClose={() => setMoreSheetOpen(false)}
            {...moreCallbacks}
          />
        )}

        {/* MOBILE CONSISTENT 5-TAB BOTTOM DOCK (Explore · Today · Positions · Wallet · More) */}
        {state.user.signedIn && (
          <MobileBottomDock
            route={effectiveRoute}
            locale={locale}
            liveEventCount={liveEventCount}
            openPositionsCount={openPositionsCount}
            moreOpen={moreSheetOpen}
            hidden={
              effectiveRoute.view === 'market' ||
              effectiveRoute.view === 'event' ||
              effectiveRoute.view === 'story' ||
              effectiveRoute.view === 'auth'
            }
            onExplore={() => {
              if (effectiveRoute.view === 'home' && selectedCategory === 'All') {
                scrollToTopSmooth();
              } else {
                setSelectedCategory('All');
                navigateWithScroll({ view: 'home' }, { category: 'All', restoreScroll: true });
              }
            }}
            onToday={() => moreCallbacks.onToday()}
            onPortfolio={() => moreCallbacks.onPortfolio()}
            onWallet={() => moreCallbacks.onWallet()}
            onMore={() => setMoreSheetOpen(true)}
          />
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
                className="glass-backdrop fixed inset-0"
              />
              <motion.div
                initial={{ y: '100%', opacity: 0.8 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: '100%', opacity: 0.8 }}
                transition={{ type: 'spring', stiffness: 380, damping: 36 }}
                className="surface-crystal-static relative z-10 max-h-[90vh] w-full min-w-0 overflow-x-hidden overflow-y-auto overscroll-contain rounded-t-[20px] shadow-2xl sm:max-w-[400px] sm:rounded-[16px]"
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
                      {ticketState.market.eventTitle
                        ? ticketState.market.eventTitle[locale]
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
              liveEventCount={liveEventCount}
              viewMode={viewMode}
              locale={locale}
              isDark={isDark}
              onClose={() => setDrawerOpen(false)}
              onNavigate={(view) => {
                if (view === 'watchlist') {
                  navigateWithScroll({ view: 'watchlist' });
                  return;
                } else if (view === 'live') {
                  handleOpenLiveFeed();
                  return;
                } else if (view === 'suggestions') {
                  openRequestMarket('create');
                  return;
                } else if (view === 'social') {
                  handleOpenSocialHub('feed');
                  return;
                } else if (view === 'legal') {
                  navigateWithScroll({ view: 'legal', page: 'rules' });
                  return;
                } else {
                  navigateWithScroll({ view });
                }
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
                    reportTransferResult({
                      direction: 'deposit',
                      status: 'failed',
                      amount,
                      method,
                      accountHint,
                      errorMessage: res.error ?? translate(locale, 'state.error'),
                    });
                    return false;
                  }
                  await syncBackendSessionUser();
                  return reportTransferResult({
                    direction: 'deposit',
                    status: res.data?.status,
                    amount,
                    method,
                    accountHint,
                    referenceId: res.data?.id,
                    availableBalance: lastSyncedAvailableRef.current ?? undefined,
                    showWalletLink: true,
                  });
                }
                const res = depositPlayFunds(stateRef.current, amount, method, accountHint);
                if (!res.ok) {
                  reportTransferResult({
                    direction: 'deposit',
                    status: 'failed',
                    amount,
                    method,
                    accountHint,
                    errorMessage: translate(locale, (res.error ?? 'state.error') as never, {
                      remaining: formatMoney(res.remaining ?? 0, locale),
                    }),
                  });
                  return false;
                }
                stateRef.current = res.state;
                setState(res.state);
                reportTransferResult({
                  direction: 'deposit',
                  status: 'success',
                  amount,
                  method,
                  accountHint,
                  availableBalance: getAvailableCash(res.state),
                  showWalletLink: true,
                });
                return true;
              }}
              onWithdraw={async (amount, method, accountHint) => {
                if (services.core.kind === 'backend') {
                  const res = await services.core.withdraw({ amount, method, accountHint });
                  if (!res.ok) {
                    reportTransferResult({
                      direction: 'withdraw',
                      status: 'failed',
                      amount,
                      method,
                      accountHint,
                      errorMessage: res.error ?? translate(locale, 'state.error'),
                    });
                    return false;
                  }
                  await syncBackendSessionUser();
                  return reportTransferResult({
                    direction: 'withdraw',
                    status: res.data?.status,
                    amount,
                    method,
                    accountHint,
                    referenceId: res.data?.id,
                    availableBalance: lastSyncedAvailableRef.current ?? undefined,
                    showWalletLink: true,
                  });
                }
                const res = withdrawPlayFunds(stateRef.current, amount, method, accountHint);
                if (!res.ok) {
                  reportTransferResult({
                    direction: 'withdraw',
                    status: 'failed',
                    amount,
                    method,
                    accountHint,
                    errorMessage: translate(locale, (res.error ?? 'state.error') as never),
                  });
                  return false;
                }
                stateRef.current = res.state;
                setState(res.state);
                reportTransferResult({
                  direction: 'withdraw',
                  status: 'success',
                  amount,
                  method,
                  accountHint,
                  availableBalance: getAvailableCash(res.state),
                  showWalletLink: true,
                });
                return true;
              }}
              onOpenFullWallet={() => navigateWithScroll({ view: 'wallet' })}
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
              onMarkAllRead={() => handleMarkNotificationsRead()}
              onMarkRead={(ids) => handleMarkNotificationsRead(ids)}
              onOpenSuggestion={(suggestionId) =>
                openRequestMarket('browse', suggestionId)
              }
              onOpenMarket={handleOpenMarketById}
              onOpenPortfolio={(tab) => {
                setPortfolioTab(tab);
                navigateWithScroll({ view: 'portfolio' });
              }}
              onOpenStory={(clusterId) => {
                navigateWithScroll({ view: 'story', storyId: String(clusterId) });
              }}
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
              onTogglePush={handleTogglePush}
              onCreateAlert={handleCreateAlert}
              onToggleAlert={handleToggleAlert}
              onRearmAlert={handleRearmAlert}
              onDeleteAlert={handleDeleteAlert}
              onClose={() => setAlertModalMarket(null)}
            />
          )}
        </AnimatePresence>

        {/* REQUEST MARKET 3-STEP KALSHI WIZARD + COMMUNITY REQUESTS MODAL */}
        <RequestMarketModal
          open={requestMarketOpen}
          onClose={() => setRequestMarketOpen(false)}
          state={state}
          onStateChange={setState}
          locale={locale}
          initialView={requestMarketInitialView}
          focusSuggestionId={requestMarketFocusId}
          onOpenMarket={handleOpenMarket}
          onNotify={showToast}
          onRequireAuth={() => setAuthModal('signin')}
        />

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
                if (IS_BACKEND_BUILD || services.core.kind === 'backend') {
                  return { ok: false, error: 'Use full-page sign-in for backend sessions.' };
                }
                const res = signInAccount(state, phone, password);
                if (res.ok) {
                  setState(res.state);
                  restorePostAuthRoute();
                  showToast(`${translate(locale, 'auth.signedInAs')} ${res.state.user.name}`);
                }
                return res;
              }}
              onSignUp={(name, phone, password) => {
                if (IS_BACKEND_BUILD || services.core.kind === 'backend') {
                  return { ok: false, error: 'Use full-page sign-up for backend accounts.' };
                }
                const res = registerAccount(state, name, phone, password);
                if (res.ok) {
                  setState(res.state);
                  restorePostAuthRoute();
                  showToast(`${translate(locale, 'auth.signedInAs')} ${res.state.user.name}`);
                }
                return res;
              }}
              onSignOut={() => {
                void performSignOut(true);
              }}
              onQuickSwitchAccount={(accountId) => {
                if (IS_BACKEND_BUILD || services.core.kind === 'backend') return;
                setState((prev) => {
                  const next = switchDemoAccount(prev, accountId);
                  showToast(`${translate(locale, 'auth.signedInAs')} ${next.user.name}`);
                  return next;
                });
                restorePostAuthRoute();
              }}
            />
          )}
        </AnimatePresence>

        {/* Fallback toast viewport only when rendered outside FeedbackProvider */}
        {!feedback && toast && (
          <ToastViewport
            toasts={[{ id: 'fallback', tone: 'info', title: toast, durationMs: 3500 }]}
            onDismiss={() => setToast(null)}
          />
        )}
      </div>
      </MobileScrollChromeProvider>
    </MotionConfig>
    </ExchangeServicesProvider>
  );
}
