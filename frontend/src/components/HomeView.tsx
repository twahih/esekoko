import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Lock,
  Menu,
  MessageSquarePlus,
  Scale,
  ShieldCheck,
  Star,
  Trophy,
  Wallet,
  X,
} from 'lucide-react';
import { CategorySubtopicPillGrid } from './mobile/CategorySubtopicPillGrid';
import { RecentVisitsRail } from './mobile/RecentVisitsRail';
import { SportsLeaguePickerSheet } from './mobile/SportsLeaguePickerSheet';
import { getCategoryConfig, groupSubFilters } from '../categoryConfig';
import { getAvailableCash, getPosition, PAYOUT } from '../engine';
import {
  CATEGORY_LABELS,
  formatKigaliDate,
  formatVolumeContracts,
  translate,
  type Locale,
} from '../i18n';
import { getMarketPrices, isMarketOpenForTrading } from '../utils/marketPricing';
import {
  CLUB_LOGOS,
  FEATURED_LEAGUES,
  LEAGUE_BY_ID,
  LEAGUE_MARKETS,
  SPORT_ACCORDION_GROUPS,
} from '../sports/leaguesData';
import { useOptionalBackendBridge } from '../api/ExchangeServicesContext';
import {
  formatNbaMarketDisplayTitle,
  getTeamDisplayMeta,
  isNbaGameMarket,
  isPublishedNbaGameMarket,
  isRplMarket,
  mapBackendNbaGame,
  resolveActiveNbaGames,
  resolveActiveNbaTickerItems,
} from '../sports/nbaBackendBridge';
import { NBA_GAMES, NBA_SCOREBOARD_TICKER, NBA_TEAMS } from '../sports/nbaMockData';
import type { NbaComboLeg, NbaGame, NbaTicketSelection } from '../sports/nbaTypes';
import type { ExchangeState, Market, OrderResult, Side } from '../types';
import { BetTicket } from './BetTicket';
import { CategoryIcon } from './CategoryIcon';
import { ComboBuilderModal } from './ComboBuilderModal';
import { ComboLaunchButton } from './ComboLaunchButton';
import { FeaturedCarousel, type FeaturedSlide } from './FeaturedCarousel';
import { MarketCard, MarketListRow, type DiscoveryViewMode } from './MarketCard';
import { LiveNbaCard, makeNbaGameSelection } from './nba/LiveNbaCard';
import { NbaGameDetailView } from './nba/NbaGameDetailView';
import type { AttachablePositionOption, SocialHubTab } from '../social/socialTypes';
import { NbaHubView } from './nba/NbaHubView';
import { NbaTeamBadge } from './nba/NbaTeamBadge';
import { NbaTradeTicket } from './nba/NbaTradeTicket';
import { LeagueHubView } from './sports/LeagueHubView';
import { SportsLogo } from './sports/SportsLogo';
import { COMPANIES_MARKETS, makeCompanySelection } from '../hubs/companiesData';
import { FINANCE_MARKETS, makeFinanceSelection } from '../hubs/financeData';
import { makeWeatherMarketSelection, WEATHER_MARKETS } from '../hubs/weatherData';
import { formatNbaMultiplier } from '../sports/nbaMockData';
import { CompaniesHubView } from './hubs/CompaniesHubView';
import { FinanceHubView } from './hubs/FinanceHubView';
import { WeatherHubView } from './hubs/WeatherHubView';
import {
  countGroupedEvents,
  getGroupKeyForMarket,
  groupMarketsToDisplayItems,
  resolveEventForMarket,
} from '../utils/eventGrouping';
import { getClubLogoMeta, getTicketOutcomeLogo } from '../utils/entityLogos';
import {
  CategoryFilterToolbar,
  SortPopoverButton,
  StatusSettingsPopover,
  type MarketFrequencyFilter,
  type MarketStatusFilter,
  type ToolbarMenuId,
  type UnifiedMarketSort,
} from './category/CategoryFilterToolbar';
import { CategoryGuidesSection } from './category/CategoryGuidesSection';
import { CategoryLeftRail } from './category/CategoryLeftRail';

export type MarketSort = UnifiedMarketSort;
export type { MarketFrequencyFilter, MarketStatusFilter };

interface HomeViewProps {
  state: ExchangeState;
  locale: Locale;
  selectedCategory: string;
  searchQuery: string;
  viewMode: DiscoveryViewMode;
  watchlist: string[];
  watchlistLoading?: boolean;
  liveFocusSeq?: number;
  initialBackendNbaGames?: NbaGame[];
  onSelectCategory: (cat: string) => void;
  onClearSearch: () => void;
  onSetViewMode: (mode: DiscoveryViewMode) => void;
  onToggleWatch: (marketId: string) => void;
  onOpenMarket: (market: Market) => void;
  onQuickTrade: (market: Market, side: Side) => void;
  onTrade: (result: OrderResult, side: Side, isCashout?: boolean) => void;
  onGoToWallet: () => void;
  onOpenDeposit: () => void;
  onGoToSuggestions: () => void;
  onOpenAuth: () => void;
  onNotify?: (msg: string) => void;
  onOpenHelp?: () => void;
  onOpenSocialHub?: (tab: SocialHubTab) => void;
  onRequestMarket?: () => void;
  onOpenMarketById?: (marketId: string, label?: string) => void;
  activeAlertCountByMarketId?: Record<string, number>;
  onOpenAlertModal?: (market: Market) => void;
}

const SECTION_ORDER = ['Economy', 'Culture', 'Weather & farming', 'Finance', 'Companies', 'Sports'] as const;

function getDelta(m: Market): number {
  const first = m.history[0]?.yes ?? m.lastYesPrice;
  return m.lastYesPrice - first;
}

function getVolatility(m: Market): number {
  if (m.history.length < 2) return Math.abs(getDelta(m));
  let high = m.history[0].yes;
  let low = m.history[0].yes;
  for (const pt of m.history) {
    if (pt.yes > high) high = pt.yes;
    if (pt.yes < low) low = pt.yes;
  }
  return high - low;
}

function inferMarketFrequency(m: Market): Exclude<MarketFrequencyFilter, 'all'> {
  const metaFreq = String(m.metadata?.frequency ?? m.eventMetadata?.frequency ?? '').toLowerCase();
  if (metaFreq === 'daily' || metaFreq === 'weekly' || metaFreq === 'monthly' || metaFreq === 'annual') {
    return metaFreq;
  }
  const period = `${m.period ?? ''} ${m.title.en}`.toLowerCase();
  if (period.includes('daily') || period.includes('day')) return 'daily';
  if (period.includes('week')) return 'weekly';
  if (period.includes('month')) return 'monthly';
  return 'annual';
}

function formatMult(ask: number): string {
  if (ask <= 0) return '—';
  const m = PAYOUT / ask;
  return `${m >= 10 ? m.toFixed(1) : m.toFixed(2)}x`;
}

export const HomeView: React.FC<HomeViewProps> = ({
  state,
  locale,
  selectedCategory,
  searchQuery,
  viewMode,
  watchlist,
  watchlistLoading = false,
  liveFocusSeq = 0,
  initialBackendNbaGames,
  onSelectCategory,
  onClearSearch,
  onSetViewMode: _onSetViewMode,
  onToggleWatch,
  onOpenMarket,
  onQuickTrade,
  onTrade,
  onGoToWallet,
  onOpenDeposit,
  onGoToSuggestions,
  onOpenAuth,
  onNotify,
  onOpenHelp,
  onOpenSocialHub,
  onRequestMarket,
  onOpenMarketById,
  activeAlertCountByMarketId,
  onOpenAlertModal,
}) => {
  const [sort, setSort] = useState<MarketSort>('trending');
  const [reverseSort, setReverseSort] = useState(false);
  const [frequencyFilter, setFrequencyFilter] = useState<MarketFrequencyFilter>('all');
  const [statusFilter, setStatusFilter] = useState<MarketStatusFilter>('open');
  const [listView, setListView] = useState(false);
  const [openMenu, setOpenMenu] = useState<ToolbarMenuId>(null);
  const [expandedSubParents, setExpandedSubParents] = useState<Record<string, boolean>>({ movies: true });
  const [subFilterId, setSubFilterId] = useState<string>('all');
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);
  const [selectedSportsMarketId, setSelectedSportsMarketId] = useState<string | null>(null);
  const [sportsTicketSide, setSportsTicketSide] = useState<Side>('yes');

  const [sportsLeagueId, setSportsLeagueId] = useState<string>('all');
  const [sportsTypeFilter, setSportsTypeFilter] = useState<'all' | 'games' | 'futures'>('all');
  const [activeNbaGameId, setActiveNbaGameId] = useState<string | null>(null);
  const [expandedSports, setExpandedSports] = useState<Record<string, boolean>>({
    Soccer: true,
    Basketball: true,
    Volleyball: false,
    Cycling: false,
    NFL: false,
    UFC: false,
    MLB: false,
    NHL: false,
  });

  // Preview selection state for NBA & other Sports hubs (ready for backend API swap)
  const [nbaSelection, setNbaSelection] = useState<NbaTicketSelection>(() => {
    const defaultGame = NBA_GAMES[1] ?? NBA_GAMES[0];
    const away = NBA_TEAMS[defaultGame.awayTeam];
    const home = NBA_TEAMS[defaultGame.homeTeam];
    return {
      id: `${defaultGame.id}:${away.code}`,
      kind: 'game',
      eventTitle: `${away.shortName} vs ${home.shortName}`,
      outcomeLabel: away.shortName,
      teamCode: away.code,
      logoSrc: `/assets/sports/nba/${away.code}.png`,
      color: away.primaryColor,
      yesProb: defaultGame.awayProb,
      subtitle: `${defaultGame.dateTimeLabel} · NBA`,
      side: 'yes',
    };
  });
  const [nbaComboLegs, setNbaComboLegs] = useState<NbaComboLeg[]>([]);
  const [nbaMobileSheetOpen, setNbaMobileSheetOpen] = useState(false);
  const [sportsLeagueSheetOpen, setSportsLeagueSheetOpen] = useState(false);
  const [comboBuilderOpen, setComboBuilderOpen] = useState(false);

  // Selection state for Weather, Finance, and Companies hubs
  const [hubSelection, setHubSelection] = useState<NbaTicketSelection>(() =>
    makeWeatherMarketSelection(WEATHER_MARKETS[0], WEATHER_MARKETS[0].outcomes[0])
  );
  const [hubComboLegs, setHubComboLegs] = useState<NbaComboLeg[]>([]);
  const [hubLiveMarketId, setHubLiveMarketId] = useState<string | null>(null);
  const [hubTicketSide, setHubTicketSide] = useState<Side>('yes');
  const [hubMobileSheetOpen, setHubMobileSheetOpen] = useState(false);
  const skipNextCategoryResetRef = useRef(false);

  const [backendNbaGames, setBackendNbaGames] = useState<NbaGame[]>(() =>
    (initialBackendNbaGames ?? []).filter(isPublishedNbaGameMarket)
  );
  const bridge = useOptionalBackendBridge();
  const isBackendMode = bridge?.services.core.kind === 'backend';

  useEffect(() => {
    if (initialBackendNbaGames && initialBackendNbaGames.length > 0) {
      setBackendNbaGames(initialBackendNbaGames.filter(isPublishedNbaGameMarket));
    }
  }, [initialBackendNbaGames]);

  const preferredBackendNbaGame = useMemo(() => {
    if (backendNbaGames.length === 0) return null;
    return (
      backendNbaGames.find((g) => g.status === 'live') ??
      backendNbaGames.find((g) => g.status === 'upcoming' && g.hasLiveQuote) ??
      backendNbaGames.find((g) => g.status === 'upcoming') ??
      backendNbaGames[0]
    );
  }, [backendNbaGames]);

  useEffect(() => {
    if (!isBackendMode || !bridge) return;
    let active = true;
    void bridge.services.core
      .getNbaGames()
      .then((res) => {
        if (!active) return;
        if (!res.ok || !res.data) {
          if (!initialBackendNbaGames?.length) setBackendNbaGames([]);
          return;
        }
        const mapped = res.data.games.map(mapBackendNbaGame).filter(isPublishedNbaGameMarket);
        setBackendNbaGames(mapped);
      })
      .catch(() => {
        if (active && !initialBackendNbaGames?.length) setBackendNbaGames([]);
      });
    return () => {
      active = false;
    };
  }, [isBackendMode, bridge, selectedCategory, initialBackendNbaGames]);

  // Keep right-rail NBA ticket selection synced with live backend games in backend mode
  useEffect(() => {
    if (!isBackendMode || !preferredBackendNbaGame) return;
    if (sportsLeagueId === 'nba' && !nbaSelection.backendGameId) {
      setNbaSelection(makeNbaGameSelection(preferredBackendNbaGame, 'home'));
    }
  }, [isBackendMode, preferredBackendNbaGame, sportsLeagueId, nbaSelection.backendGameId]);

  const availableCash = useMemo(() => getAvailableCash(state), [state]);

  // Helper to pre-select the first market when switching leagues
  const selectSportsLeague = (leagueId: string) => {
    setActiveNbaGameId(null);
    setSportsLeagueId(leagueId);
    setSportsTypeFilter('all');
    setSubFilterId(leagueId);
    if (leagueId === 'nba') {
      const g = isBackendMode ? preferredBackendNbaGame : NBA_GAMES[0];
      if (g) {
        setNbaSelection(makeNbaGameSelection(g, 'home'));
      }
    } else if (leagueId !== 'rpl' && !isBackendMode) {
      const firstCard = LEAGUE_MARKETS.find((c) => c.leagueId === leagueId);
      const firstOutcome = firstCard?.outcomes[0];
      if (firstCard && firstOutcome) {
        setNbaSelection({
          id: `${firstCard.id}:${firstOutcome.id}`,
          kind: firstCard.kind === 'game' ? 'game' : 'market',
          eventTitle: firstCard.title,
          outcomeLabel: firstOutcome.label,
          teamCode: firstOutcome.fallbackCode,
          logoSrc: firstOutcome.logoSrc,
          logoPad: firstOutcome.logoPad,
          color: firstOutcome.color,
          yesProb: firstOutcome.prob,
          subtitle: `${firstCard.category} · ${firstCard.closesLabel}`,
          side: 'yes',
        });
      }
    }
  };

  const openNbaGameDetail = (gameId: string) => {
    const pool = resolveActiveNbaGames(isBackendMode, backendNbaGames, NBA_GAMES);
    const g = pool.find((x) => x.id === gameId);
    if (g) {
      setNbaSelection(makeNbaGameSelection(g, 'home'));
    }
    skipNextCategoryResetRef.current = true;
    setSportsLeagueId('nba');
    setSubFilterId('nba');
    setActiveNbaGameId(gameId);
    if (selectedCategory !== 'Sports') {
      onSelectCategory('Sports');
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Jump straight to NBA live games when user clicks top nav LIVE counter
  useEffect(() => {
    if (liveFocusSeq === 0) return;
    skipNextCategoryResetRef.current = true;
    setSportsLeagueId('nba');
    setSubFilterId('nba');
    setActiveNbaGameId(null);
    const liveGame = isBackendMode
      ? preferredBackendNbaGame
      : NBA_GAMES.find((g) => g.status === 'live') ?? NBA_GAMES[0];
    if (liveGame) setNbaSelection(makeNbaGameSelection(liveGame, 'home'));
  }, [liveFocusSeq, isBackendMode, preferredBackendNbaGame]);

  // Reset sub-filter and hub defaults when switching categories (unless jumping directly via a spotlight card)
  useEffect(() => {
    setSubFilterId('all');
    setFrequencyFilter('all');
    setOpenMenu(null);
    setHubLiveMarketId(null);
    if (skipNextCategoryResetRef.current) {
      skipNextCategoryResetRef.current = false;
      return;
    }
    setActiveNbaGameId(null);
    if (selectedCategory === 'Sports') {
      setSportsLeagueId('all');
      setSportsTypeFilter('all');
    }
    if (selectedCategory === 'Weather & farming') {
      setHubSelection(
        makeWeatherMarketSelection(WEATHER_MARKETS[0], WEATHER_MARKETS[0].outcomes[0])
      );
    } else if (selectedCategory === 'Finance') {
      setHubSelection(
        makeFinanceSelection(FINANCE_MARKETS[0], FINANCE_MARKETS[0].outcomes[0])
      );
    } else if (selectedCategory === 'Companies') {
      setHubSelection(
        makeCompanySelection(COMPANIES_MARKETS[0], COMPANIES_MARKETS[0].outcomes[0])
      );
    }
  }, [selectedCategory]);

  const isExplorerMode = selectedCategory !== 'All' || searchQuery.trim() !== '';
  const activeCatConfig = getCategoryConfig(selectedCategory);

  const allSlides = useMemo<FeaturedSlide[]>(() => {
    const grouped = groupMarketsToDisplayItems(
      state.markets.filter((m) => !isNbaGameMarket(m)),
      state.events
    );
    const featured = grouped.filter((g) => g.event?.featured);
    const rest = grouped
      .filter((g) => !g.event?.featured)
      .sort((a, b) => b.totalVolume - a.totalVolume)
      .slice(0, 3);
    const picked = [...featured, ...rest];
    const seen = new Set<string>();
    const slides: FeaturedSlide[] = [];
    for (const grp of picked) {
      if (seen.has(grp.key)) continue;
      seen.add(grp.key);
      slides.push({
        id: `grp_${grp.key}`,
        event: grp.event,
        markets: grp.markets,
        primaryMarket: grp.primaryMarket,
      });
    }
    return slides;
  }, [state.events, state.markets]);

  const categorySlides = useMemo<FeaturedSlide[]>(() => {
    if (selectedCategory === 'All' || selectedCategory === 'Watchlist') return allSlides;
    const catGrouped = groupMarketsToDisplayItems(
      state.markets.filter((m) => m.category === selectedCategory && !isNbaGameMarket(m)),
      state.events
    )
      .sort((a, b) => b.totalVolume - a.totalVolume)
      .slice(0, 3)
      .map((grp) => ({
        id: `grp_${grp.key}`,
        event: grp.event,
        markets: grp.markets,
        primaryMarket: grp.primaryMarket,
      }));
    const matchingEvents = allSlides.filter((s) => s.primaryMarket.category === selectedCategory);
    return matchingEvents.length > 0 ? matchingEvents : catGrouped;
  }, [allSlides, selectedCategory, state.markets, state.events]);

  const dedupeByEvent = (sortedMarkets: Market[], limit: number): Market[] => {
    const seen = new Set<string>();
    const out: Market[] = [];
    for (const m of sortedMarkets) {
      const k = getGroupKeyForMarket(m);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(m);
      if (out.length >= limit) break;
    }
    return out;
  };

  const trendingMarkets = useMemo(
    () =>
      dedupeByEvent(
        [...state.markets]
          .filter((m) => isMarketOpenForTrading(m) && (!isNbaGameMarket(m) || m.volumeContracts > 0))
          .sort((a, b) => {
            const twoA = getMarketPrices(state, a).isTwoSided ? 0 : 1;
            const twoB = getMarketPrices(state, b).isTwoSided ? 0 : 1;
            if (twoA !== twoB) return twoA - twoB;
            const ra = a.trendingRank ?? 99;
            const rb = b.trendingRank ?? 99;
            if (ra !== rb) return ra - rb;
            return b.volumeContracts - a.volumeContracts;
          }),
        4
      ),
    [state]
  );

  const topMovers = useMemo(
    () =>
      dedupeByEvent(
        [...state.markets]
          .filter((m) => isMarketOpenForTrading(m) && (!isNbaGameMarket(m) || m.volumeContracts > 0))
          .sort((a, b) => {
            const twoA = getMarketPrices(state, a).isTwoSided ? 0 : 1;
            const twoB = getMarketPrices(state, b).isTwoSided ? 0 : 1;
            if (twoA !== twoB) return twoA - twoB;
            return Math.abs(getDelta(b)) - Math.abs(getDelta(a));
          }),
        3
      ),
    [state]
  );

  const highestVolume = useMemo(
    () =>
      dedupeByEvent(
        [...state.markets]
          .filter((m) => isMarketOpenForTrading(m) && (!isNbaGameMarket(m) || m.volumeContracts > 0))
          .sort((a, b) => {
            const twoA = getMarketPrices(state, a).isTwoSided ? 0 : 1;
            const twoB = getMarketPrices(state, b).isTwoSided ? 0 : 1;
            if (twoA !== twoB) return twoA - twoB;
            return b.volumeContracts - a.volumeContracts;
          }),
        3
      ),
    [state]
  );

  // Real onboarding progress
  const stepSignedIn = state.user.signedIn;
  const stepDeposited = state.ledger.some(
    (l) => l.kind === 'deposit' && l.ref !== 'signup-play-bonus'
  );
  const stepTraded =
    Object.keys(state.positions).length > 0 || state.ledger.some((l) => l.kind === 'trade');
  const completedSteps = (stepSignedIn ? 1 : 0) + (stepDeposited ? 1 : 0) + (stepTraded ? 1 : 0);
  const showOnboarding = !onboardingDismissed && completedSteps < 3;

  const nextStepAction = !stepSignedIn
    ? {
        label: translate(locale, 'nav.signIn'),
        title: translate(locale, 'kalshi.stepSignIn'),
        onClick: onOpenAuth,
      }
    : !stepDeposited
      ? {
          label: translate(locale, 'kalshi.addFunds'),
          title: translate(locale, 'kalshi.stepDeposit'),
          onClick: onOpenDeposit,
        }
      : {
          label: translate(locale, 'kalshi.tradeNow'),
          title: translate(locale, 'kalshi.stepFirstTrade'),
          onClick: () => {
            const first = trendingMarkets[0];
            if (first) onOpenMarket(first);
          },
        };

  // Filtered & sorted list for Explorer mode
  const activeSubFilter = activeCatConfig?.subFilters.find((f) => f.id === subFilterId);

  const explorerMarkets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = state.markets.filter((m) => {
      if (selectedCategory === 'Watchlist') {
        if (!watchlist.includes(m.id)) return false;
      } else if (activeCatConfig) {
        if (m.category !== activeCatConfig.id) return false;
        if (activeSubFilter && !activeSubFilter.match(m)) return false;
      } else if (selectedCategory !== 'All' && m.category !== selectedCategory) {
        return false;
      }
      if (statusFilter === 'open' && !isMarketOpenForTrading(m)) return false;
      if (statusFilter === 'closed' && isMarketOpenForTrading(m)) return false;
      if (frequencyFilter !== 'all' && inferMarketFrequency(m) !== frequencyFilter) return false;
      if (!q) return true;
      const evTitle = m.eventTitle
        ? `${m.eventTitle.en} ${m.eventTitle.rw} ${m.eventTitle.fr}`.toLowerCase()
        : '';
      return (
        m.title.en.toLowerCase().includes(q) ||
        m.title.rw.toLowerCase().includes(q) ||
        m.title.fr.toLowerCase().includes(q) ||
        evTitle.includes(q) ||
        m.source.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q)
      );
    });

    const getStartTimeMs = (m: Market): number => {
      const raw = m.game?.startTime;
      if (typeof raw === 'number' && Number.isFinite(raw)) return raw < 1e12 ? raw * 1000 : raw;
      if (typeof raw === 'string') {
        const parsed = Date.parse(raw);
        if (Number.isFinite(parsed)) return parsed;
      }
      return m.closesAt;
    };

    const sorted = [...list].sort((a, b) => {
      if (sort === 'start_time') return getStartTimeMs(a) - getStartTimeMs(b);
      if (sort === 'volume') return b.volumeContracts - a.volumeContracts;
      if (sort === 'volatile' || sort === 'movers') return getVolatility(b) - getVolatility(a);
      if (sort === 'new') return (b.createdAt ?? b.closesAt) - (a.createdAt ?? a.closesAt);
      if (sort === 'closing') return a.closesAt - b.closesAt;
      if (sort === 'fifty') return Math.abs(a.lastYesPrice - 50) - Math.abs(b.lastYesPrice - 50);
      const ra = a.trendingRank ?? 99;
      const rb = b.trendingRank ?? 99;
      if (ra !== rb) return ra - rb;
      return b.volumeContracts - a.volumeContracts;
    });
    return reverseSort ? sorted.reverse() : sorted;
  }, [
    state.markets,
    selectedCategory,
    activeCatConfig,
    activeSubFilter,
    searchQuery,
    watchlist,
    statusFilter,
    frequencyFilter,
    sort,
    reverseSort,
  ]);

  const explorerGroups = useMemo(() => {
    const grouped = groupMarketsToDisplayItems(explorerMarkets, state.events);
    const sorted = [...grouped].sort((a, b) => {
      if (sort === 'start_time') {
        const getMs = (m: Market) => {
          const raw = m.game?.startTime;
          if (typeof raw === 'number' && Number.isFinite(raw)) return raw < 1e12 ? raw * 1000 : raw;
          if (typeof raw === 'string') {
            const parsed = Date.parse(raw);
            if (Number.isFinite(parsed)) return parsed;
          }
          return m.closesAt;
        };
        const sa = Math.min(...a.markets.map(getMs));
        const sb = Math.min(...b.markets.map(getMs));
        return sa - sb;
      }
      if (sort === 'volume') return b.totalVolume - a.totalVolume;
      if (sort === 'volatile' || sort === 'movers') {
        const ma = Math.max(...a.markets.map(getVolatility), 0);
        const mb = Math.max(...b.markets.map(getVolatility), 0);
        return mb - ma;
      }
      if (sort === 'new') {
        const na = Math.max(...a.markets.map((x) => x.createdAt ?? x.closesAt), 0);
        const nb = Math.max(...b.markets.map((x) => x.createdAt ?? x.closesAt), 0);
        return nb - na;
      }
      if (sort === 'closing') {
        const ca = Math.min(...a.markets.map((x) => x.closesAt));
        const cb = Math.min(...b.markets.map((x) => x.closesAt));
        return ca - cb;
      }
      if (sort === 'fifty') {
        const fa = Math.min(...a.markets.map((x) => Math.abs(x.lastYesPrice - 50)));
        const fb = Math.min(...b.markets.map((x) => Math.abs(x.lastYesPrice - 50)));
        return fa - fb;
      }
      const ra = Math.min(...a.markets.map((x) => x.trendingRank ?? 99));
      const rb = Math.min(...b.markets.map((x) => x.trendingRank ?? 99));
      if (ra !== rb) return ra - rb;
      return b.totalVolume - a.totalVolume;
    });
    return reverseSort ? sorted.reverse() : sorted;
  }, [explorerMarkets, state.events, sort, reverseSort]);

  // Selected Sports markets (All sports landing feed + Rwanda Premier League filtered view)
  const allSportsMarkets = useMemo(
    () => state.markets.filter((m) => m.category === 'Sports'),
    [state.markets]
  );
  const allSportsEventCount = useMemo(
    () => countGroupedEvents(allSportsMarkets, state.events),
    [allSportsMarkets, state.events]
  );
  const rplMarkets = useMemo(
    () => state.markets.filter(isRplMarket),
    [state.markets]
  );
  const rplEventCount = useMemo(
    () => countGroupedEvents(rplMarkets, state.events),
    [rplMarkets, state.events]
  );
  const activeSportsMarket =
    (sportsLeagueId === 'all' ? allSportsMarkets : rplMarkets).find(
      (m) => m.id === selectedSportsMarketId
    ) ??
    (sportsLeagueId === 'all' ? allSportsMarkets[0] : explorerMarkets.find(isRplMarket) ?? rplMarkets[0]);

  // Mobile Sub-Category Icon Strip component (Kalshi iOS IMG_1483 pattern)
  const renderMobileSubStrip = () => {
    if (!activeCatConfig) return null;
    return (
      <div className="no-scrollbar -mx-4 mb-4 flex items-center gap-3 overflow-x-auto px-4 pb-1 lg:hidden">
        {activeCatConfig.subFilters.map((f) => {
          const Icon = f.icon;
          const active = subFilterId === f.id;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => setSubFilterId(f.id)}
              className="flex shrink-0 flex-col items-center gap-1.5 text-center"
            >
              <span
                className={`flex h-11 w-11 items-center justify-center rounded-[12px] border transition-colors ${
                  active
                    ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)]'
                    : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)]'
                }`}
              >
                <Icon className="h-5 w-5" strokeWidth={2} />
              </span>
              <span
                className={`max-w-[68px] truncate text-[10px] font-bold ${
                  active ? 'text-[var(--text)]' : 'text-[var(--muted)]'
                }`}
              >
                {f.shortLabel[locale]}
              </span>
            </button>
          );
        })}
      </div>
    );
  };

  // DEFAULT TRENDING HOME
  if (!isExplorerMode) {
    return (
      <motion.div
        key="home-main"
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -4 }}
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        className="pb-24 lg:pb-12"
      >
        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-6">
            <FeaturedCarousel
              state={state}
              slides={allSlides}
              locale={locale}
              onOpenMarket={onOpenMarket}
              onQuickTrade={onQuickTrade}
            />

            <RecentVisitsRail
              state={state}
              markets={state.markets}
              locale={locale}
              onOpenMarket={onOpenMarket}
            />

            {showOnboarding && (
              <section className="flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 py-3.5">
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--muted)]">
                    {translate(locale, 'kalshi.getReady')}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-3">
                    <span className="text-sm font-extrabold text-[var(--text)]">
                      {nextStepAction.title}
                    </span>
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 w-24 overflow-hidden rounded-full bg-[var(--field)]">
                        <div
                          className="h-full rounded-full bg-[var(--primary)] transition-all duration-300"
                          style={{ width: `${Math.round((completedSteps / 3) * 100)}%` }}
                        />
                      </div>
                      <span className="text-xs font-medium tabular-nums text-[var(--muted)]">
                        {completedSteps}/3
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={nextStepAction.onClick}
                    className="h-9 whitespace-nowrap rounded-[8px] bg-[var(--primary)] px-4 text-xs font-bold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)]"
                  >
                    {nextStepAction.label}
                  </button>
                  <button
                    type="button"
                    onClick={() => setOnboardingDismissed(true)}
                    aria-label="Dismiss"
                    className="flex h-8 w-8 items-center justify-center rounded-[8px] text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </section>
            )}

            {/* HAPPENING NOW LIVE SECTION (Screenshot 1 parity) */}
            {(() => {
              const homeLiveGames = resolveActiveNbaGames(
                isBackendMode,
                backendNbaGames,
                NBA_GAMES
              ).filter((g) => g.status === 'live');
              if (homeLiveGames.length === 0) return null;
              return (
                <section className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <h2 className="heading-tight text-lg text-[var(--text)]">Happening now</h2>
                      {isBackendMode ? (
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.04em] text-[#EF4444]">
                          <span className="relative flex h-2 w-2">
                            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#EF4444] opacity-75" />
                            <span className="relative inline-flex h-2 w-2 rounded-full bg-[#EF4444]" />
                          </span>
                          <span>LIVE</span>
                        </span>
                      ) : (
                        <span className="rounded-[6px] border border-[var(--line)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--muted)]">
                          {translate(locale, 'badge.sampleData')}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        skipNextCategoryResetRef.current = true;
                        setSportsLeagueId('nba');
                        setSubFilterId('nba');
                        setActiveNbaGameId(null);
                        onSelectCategory('Sports');
                      }}
                      className="inline-flex items-center gap-1 text-xs font-bold text-[var(--primary)] hover:underline"
                    >
                      <span>All live sports</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {homeLiveGames.map((game) => (
                      <LiveNbaCard
                        key={game.id}
                        game={game}
                        isSampleData={!isBackendMode}
                        onOpenGame={openNbaGameDetail}
                      />
                    ))}
                  </div>
                </section>
              );
            })()}

            {/* KALSHI-STYLE NBA MATCHUPS 2×2 GRID ON TRENDING HOME */}
            {(() => {
              const allPool = resolveActiveNbaGames(isBackendMode, backendNbaGames, NBA_GAMES);
              if (allPool.length === 0) return null;
              const rank = (g: NbaGame) =>
                g.status === 'live'
                  ? 0
                  : g.status === 'upcoming' && g.hasLiveQuote
                    ? 1
                    : g.status === 'upcoming'
                      ? 2
                      : 3;
              const homeNbaCards = [...allPool].sort((a, b) => rank(a) - rank(b)).slice(0, 4);
              return (
                <section className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        skipNextCategoryResetRef.current = true;
                        setSportsLeagueId('nba');
                        setSubFilterId('nba');
                        setActiveNbaGameId(null);
                        onSelectCategory('Sports');
                      }}
                      className="group inline-flex items-center gap-1.5 text-left"
                    >
                      <h2 className="heading-tight text-lg text-[var(--text)] group-hover:underline">
                        NBA
                      </h2>
                      <ChevronRight className="h-4 w-4 text-[var(--muted)] transition-transform group-hover:translate-x-0.5" />
                      {!isBackendMode && (
                        <span className="ml-1 rounded-[6px] border border-[var(--line)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--muted)]">
                          {translate(locale, 'badge.sampleData')}
                        </span>
                      )}
                    </button>
                    <span className="text-xs font-medium tabular-nums text-[var(--muted)]">
                      {allPool.length} games
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {homeNbaCards.map((game) => {
                      const away = getTeamDisplayMeta(game.awayTeam);
                      const home = getTeamDisplayMeta(game.homeTeam);
                      const quoted = !isBackendMode || Boolean(game.hasLiveQuote);
                      const linkedSource = game.backendMarketId
                        ? state.markets.find((m) => String(m.id) === String(game.backendMarketId))?.source
                        : undefined;
                      return (
                        <article
                          key={game.id}
                          onClick={() => openNbaGameDetail(game.id)}
                          className="surface-crystal group flex h-full cursor-pointer flex-col justify-between rounded-[12px] p-4"
                        >
                          <div>
                            <div className="flex items-start gap-3">
                              <SportsLogo
                                src="/assets/sports/leagues/nba.png"
                                alt="NBA"
                                fallbackCode="NBA"
                                color="#1D428A"
                                pad
                                size="md"
                                rounded="square"
                              />
                              <div className="min-w-0 flex-1">
                                <h3 className="truncate text-[14px] font-bold leading-snug text-[var(--text)] group-hover:underline">
                                  {away.shortName} vs {home.shortName}
                                </h3>
                                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-[var(--muted)]">
                                  {game.status === 'live' ? (
                                    <span className="font-extrabold text-[#EF4444]">
                                      LIVE · {game.livePeriod ?? 'In play'}
                                    </span>
                                  ) : (
                                    <span>{game.dateTimeLabel}</span>
                                  )}
                                  {game.marketStatus && game.marketStatus !== 'open' && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="capitalize">{game.marketStatus}</span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="mt-4 space-y-2.5">
                              {(
                                [
                                  { team: away, prob: game.awayProb, side: 'away' as const },
                                  { team: home, prob: game.homeProb, side: 'home' as const },
                                ] as const
                              ).map(({ team, prob, side }) => (
                                <div key={team.code} className="flex items-center justify-between gap-2">
                                  <div className="flex min-w-0 flex-1 items-center gap-2">
                                    <NbaTeamBadge teamCode={team.code} size="xs" />
                                    <div className="min-w-0 flex-1">
                                      <div className="truncate text-[13px] font-bold text-[var(--text)]">
                                        {team.shortName}
                                      </div>
                                      <div className="mt-1 h-[3px] w-full overflow-hidden rounded-full bg-[var(--field)]">
                                        <div
                                          className="h-full rounded-full transition-all duration-200"
                                          style={{
                                            width: `${quoted ? Math.max(4, prob) : 50}%`,
                                            backgroundColor: quoted ? team.primaryColor : 'var(--muted)',
                                          }}
                                        />
                                      </div>
                                    </div>
                                  </div>
                                  <div className="flex shrink-0 items-center gap-2">
                                    <span className="text-[11px] font-medium tabular-nums text-[var(--muted)]">
                                      {quoted ? formatNbaMultiplier(prob) : '—'}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openNbaGameDetail(game.id);
                                        setNbaSelection(makeNbaGameSelection(game, side));
                                      }}
                                      className="flex h-8 min-w-[56px] items-center justify-center rounded-full border border-[var(--primary)]/50 bg-[var(--primary)]/10 px-2.5 text-xs font-extrabold tabular-nums text-[var(--primary)] transition-colors hover:bg-[var(--primary)]/20"
                                    >
                                      {quoted ? `${prob}%` : 'Quote'}
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>

                          <div className="mt-4 flex items-center justify-between border-t border-[var(--line)]/70 pt-2.5 text-[11px] font-medium text-[var(--muted)]">
                            <span className="tabular-nums">
                              {game.volumeContracts > 0
                                ? formatVolumeContracts(game.volumeContracts, locale)
                                : quoted
                                  ? 'Live book'
                                  : 'No trades yet'}
                            </span>
                            {linkedSource ? (
                              <span className="font-semibold">{linkedSource}</span>
                            ) : null}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              );
            })()}

            {SECTION_ORDER.map((cat) => {
              const rawMarkets = state.markets.filter(
                (m) => m.category === cat && (cat !== 'Sports' || !isNbaGameMarket(m))
              );
              if (rawMarkets.length === 0) return null;

              const sectionGroups = groupMarketsToDisplayItems(rawMarkets, state.events);

              // Add complementary Rwanda hub spotlight cards when a section has an odd card count so every Trending grid row stays balanced
              type SpotlightCard = {
                id: string;
                category: string;
                leagueId?: string;
                title: string;
                subtitle: string;
                logoSrc?: string;
                logoPad?: boolean;
                fallbackCode: string;
                fallbackColor: string;
                volumeContracts: number;
                outcomes: Array<{ id: string; label: string; prob: number; color: string }>;
                onClick: () => void;
              };

              const spotlights: SpotlightCard[] = [];
              if (!isBackendMode && cat === 'Finance') {
                for (const fm of FINANCE_MARKETS.slice(0, sectionGroups.length % 2 === 1 ? 3 : 2)) {
                  spotlights.push({
                    id: `spot_${fm.id}`,
                    category: 'Finance',
                    title: fm.title,
                    subtitle: fm.subtitle,
                    logoSrc: fm.logoSrc,
                    logoPad: fm.logoPad,
                    fallbackCode: fm.fallbackCode,
                    fallbackColor: fm.fallbackColor,
                    volumeContracts: fm.volumeContracts,
                    outcomes: fm.outcomes,
                    onClick: () => {
                      skipNextCategoryResetRef.current = true;
                      setHubSelection(makeFinanceSelection(fm, fm.outcomes[0]));
                      onSelectCategory('Finance');
                    },
                  });
                }
              } else if (!isBackendMode && cat === 'Companies') {
                const picks = [
                  COMPANIES_MARKETS[0], // REG Energy
                  COMPANIES_MARKETS[7], // BK Group
                  COMPANIES_MARKETS[11], // MTN Rwanda
                ].filter(Boolean);
                for (const cm of picks.slice(0, sectionGroups.length % 2 === 1 ? 3 : 2)) {
                  spotlights.push({
                    id: `spot_${cm.id}`,
                    category: 'Companies',
                    title: cm.title,
                    subtitle: cm.companyName,
                    logoSrc: cm.logoSrc,
                    logoPad: cm.logoPad,
                    fallbackCode: cm.fallbackCode,
                    fallbackColor: cm.fallbackColor,
                    volumeContracts: cm.volumeContracts,
                    outcomes: cm.outcomes,
                    onClick: () => {
                      skipNextCategoryResetRef.current = true;
                      setHubSelection(makeCompanySelection(cm, cm.outcomes[0]));
                      onSelectCategory('Companies');
                    },
                  });
                }
              } else if (!isBackendMode && cat === 'Sports') {
                const picks = [
                  LEAGUE_MARKETS.find((l) => l.leagueId === 'bk-pro'),
                  LEAGUE_MARKETS.find((l) => l.leagueId === 'bal'),
                  LEAGUE_MARKETS.find((l) => l.leagueId === 'epl'),
                ].filter((x): x is NonNullable<typeof x> => Boolean(x));
                for (const lm of picks.slice(0, sectionGroups.length % 2 === 1 ? 3 : 2)) {
                  const leagueMeta = LEAGUE_BY_ID[lm.leagueId];
                  spotlights.push({
                    id: `spot_${lm.id}`,
                    category: 'Sports',
                    leagueId: lm.leagueId,
                    title: lm.title,
                    subtitle: lm.subtitle,
                    logoSrc: leagueMeta?.logoSrc,
                    logoPad: leagueMeta?.logoPad,
                    fallbackCode: leagueMeta?.fallbackCode ?? 'SPT',
                    fallbackColor: leagueMeta?.fallbackColor ?? '#00875F',
                    volumeContracts: lm.volumeContracts,
                    outcomes: lm.outcomes.slice(0, 2),
                    onClick: () => {
                      skipNextCategoryResetRef.current = true;
                      onSelectCategory('Sports');
                      selectSportsLeague(lm.leagueId);
                    },
                  });
                }
              }

              const catKey = CATEGORY_LABELS[cat] ?? 'category.all';
              const totalCount = sectionGroups.length + spotlights.length;
              return (
                <section key={cat} className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onSelectCategory(cat)}
                      className="group inline-flex items-center gap-1 text-left"
                    >
                      <h2 className="heading-tight text-lg text-[var(--text)] group-hover:underline">
                        {translate(locale, catKey)}
                      </h2>
                      <ChevronRight className="h-4 w-4 text-[var(--muted)] transition-transform group-hover:translate-x-0.5" />
                    </button>
                    <span className="text-xs font-medium tabular-nums text-[var(--muted)]">
                      {totalCount} {translate(locale, 'kalshi.marketsCount')}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {sectionGroups.map((grp) => (
                      <MarketCard
                        key={grp.key}
                        state={state}
                        market={grp.primaryMarket}
                        eventGroup={grp}
                        locale={locale}
                        viewMode={viewMode}
                        isWatched={grp.markets.some((m) => watchlist.includes(m.id))}
                        onToggleWatch={onToggleWatch}
                        onOpenMarket={onOpenMarket}
                        onQuickTrade={onQuickTrade}
                      />
                    ))}

                    {spotlights.map((sp) => (
                      <article
                        key={sp.id}
                        onClick={sp.onClick}
                        className="surface-crystal group flex h-full cursor-pointer flex-col justify-between rounded-[12px] p-4"
                      >
                        <div>
                          <div className="flex items-start gap-3">
                            <SportsLogo
                              src={sp.logoSrc}
                              alt={sp.subtitle}
                              fallbackCode={sp.fallbackCode}
                              color={sp.fallbackColor}
                              pad={sp.logoPad}
                              size="md"
                              rounded="square"
                            />
                            <div className="min-w-0 flex-1">
                              <h3 className="line-clamp-2 text-[14px] font-bold leading-snug text-[var(--text)] group-hover:underline">
                                {sp.title}
                              </h3>
                              <div className="mt-0.5 text-[11px] font-medium text-[var(--muted)]">
                                {sp.subtitle}
                              </div>
                            </div>
                          </div>

                          <div className="mt-4 space-y-2.5">
                            {sp.outcomes.slice(0, 2).map((o) => (
                              <div key={o.id} className="flex items-center justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <div className="truncate text-[13px] font-bold text-[var(--text)]">
                                    {o.label}
                                  </div>
                                  <div className="mt-1 h-[3px] w-full overflow-hidden rounded-full bg-[var(--field)]">
                                    <div
                                      className="h-full rounded-full"
                                      style={{
                                        width: `${Math.max(4, o.prob)}%`,
                                        backgroundColor: o.color,
                                      }}
                                    />
                                  </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-2">
                                  <span className="text-[11px] font-medium tabular-nums text-[var(--muted)]">
                                    {formatNbaMultiplier(o.prob)}
                                  </span>
                                  <span className="flex h-8 min-w-[56px] items-center justify-center rounded-full border border-[var(--primary)]/50 bg-[var(--primary)]/10 px-2.5 text-xs font-extrabold tabular-nums text-[var(--primary)]">
                                    {o.prob}%
                                  </span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>

                        <div className="mt-4 flex items-center justify-between border-t border-[var(--line)]/70 pt-2.5 text-[11px] font-medium text-[var(--muted)]">
                          <span className="tabular-nums">
                            {formatVolumeContracts(sp.volumeContracts, locale)}
                          </span>
                          <span className="font-bold text-[var(--muted)]">
                            {translate(locale, 'badge.sampleData')}
                          </span>
                        </div>
                      </article>
                    ))}
                  </div>
                </section>
              );
            })}

            <section className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-3">
              <div className="flex items-start gap-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
                <Scale className="mt-0.5 h-5 w-5 shrink-0 text-[var(--primary)]" />
                <div>
                  <div className="text-xs font-extrabold text-[var(--text)]">
                    {translate(locale, 'kalshi.trustIntegrity')}
                  </div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--muted)]">
                    {translate(locale, 'kalshi.trustIntegrityBody')}
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
                <Lock className="mt-0.5 h-5 w-5 shrink-0 text-[var(--primary)]" />
                <div>
                  <div className="text-xs font-extrabold text-[var(--text)]">
                    {translate(locale, 'kalshi.trustCollateral')}
                  </div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--muted)]">
                    {translate(locale, 'wallet.collateralNote')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onGoToWallet}
                className="flex items-start gap-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4 text-left transition-colors hover:border-[var(--muted)]/55"
              >
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[var(--primary)]" />
                <div>
                  <div className="text-xs font-extrabold text-[var(--text)]">
                    {translate(locale, 'kalshi.trustResponsible')}
                  </div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--muted)]">
                    {translate(locale, 'limits.pauseHint')}
                  </p>
                </div>
              </button>
            </section>
          </div>

          <aside className="hidden space-y-4 lg:sticky lg:top-[128px] lg:block">
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={onGoToSuggestions}
                className="group flex w-full items-center justify-between gap-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-3.5 text-left transition-colors hover:border-[var(--muted)]/55"
              >
                <div className="min-w-0">
                  <div className="text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--primary)]">
                    {translate(locale, 'kalshi.communityKicker')}
                  </div>
                  <div className="mt-0.5 text-xs font-extrabold text-[var(--text)]">
                    {translate(locale, 'nav.suggest')}
                  </div>
                </div>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--field)] text-[var(--text)] transition-transform group-hover:translate-x-0.5">
                  <MessageSquarePlus className="h-4 w-4" />
                </span>
              </button>

              <button
                type="button"
                onClick={onOpenDeposit}
                className="group flex w-full items-center justify-between gap-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-3.5 text-left transition-colors hover:border-[var(--muted)]/55"
              >
                <div className="min-w-0">
                  <div className="text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--yes)]">
                    {translate(locale, 'kalshi.walletKicker')}
                  </div>
                  <div className="mt-0.5 text-xs font-extrabold text-[var(--text)]">
                    {translate(locale, 'kalshi.momoAirtelBank')}
                  </div>
                </div>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--field)] text-[var(--text)] transition-transform group-hover:translate-x-0.5">
                  <Wallet className="h-4 w-4" />
                </span>
              </button>
            </div>

            <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
              <h2 className="text-sm font-extrabold text-[var(--text)]">
                {translate(locale, 'home.trendingNow')}
              </h2>
              <div className="mt-2 divide-y divide-[var(--line)]/70">
                {trendingMarkets.map((m) => {
                  const d = getDelta(m);
                  const bundle = resolveEventForMarket(m, state.events, state.markets);
                  const titleText = isNbaGameMarket(m)
                    ? formatNbaMarketDisplayTitle(m, locale)
                    : bundle.event && bundle.eventMarkets.length > 1
                      ? `${bundle.event.title[locale]}${m.shortLabel ? ` · ${m.shortLabel[locale]}` : ''}`
                      : `${m.shortLabel ? `${m.shortLabel[locale]} · ` : ''}${m.title[locale]}`;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onOpenMarket(m)}
                      className="group flex w-full items-start justify-between gap-3 py-2.5 text-left"
                    >
                      <div className="min-w-0">
                        <div className="line-clamp-2 text-xs font-bold leading-snug text-[var(--text)] group-hover:underline">
                          {titleText}
                        </div>
                        <div className="mt-0.5 text-[10px] text-[var(--muted)]">{m.source}</div>
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <div className="text-xs font-extrabold text-[var(--text)]">
                          {(() => {
                            const c = getMarketPrices(state, m).chancePct;
                            return c !== null ? `${c}%` : '—';
                          })()}
                        </div>
                        {d !== 0 && (
                          <div
                            className={`text-[10px] font-bold ${
                              d > 0 ? 'text-[var(--yes)]' : 'text-[var(--no)]'
                            }`}
                          >
                            {d > 0 ? `▲ ${d}` : `▼ ${Math.abs(d)}`}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
              <h2 className="text-sm font-extrabold text-[var(--text)]">
                {translate(locale, 'kalshi.topMovers')}
              </h2>
              <div className="mt-2 divide-y divide-[var(--line)]/70">
                {topMovers.map((m) => {
                  const d = getDelta(m);
                  const bundle = resolveEventForMarket(m, state.events, state.markets);
                  const titleText = isNbaGameMarket(m)
                    ? formatNbaMarketDisplayTitle(m, locale)
                    : bundle.event && bundle.eventMarkets.length > 1
                      ? `${bundle.event.title[locale]}${m.shortLabel ? ` · ${m.shortLabel[locale]}` : ''}`
                      : `${m.shortLabel ? `${m.shortLabel[locale]} · ` : ''}${m.title[locale]}`;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onOpenMarket(m)}
                      className="group flex w-full items-start justify-between gap-3 py-2.5 text-left"
                    >
                      <div className="line-clamp-2 min-w-0 text-xs font-bold leading-snug text-[var(--text)] group-hover:underline">
                        {titleText}
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <div className="text-xs font-extrabold text-[var(--text)]">
                          {(() => {
                            const c = getMarketPrices(state, m).chancePct;
                            return c !== null ? `${c}%` : '—';
                          })()}
                        </div>
                        <div
                          className={`text-[10px] font-bold ${
                            d >= 0 ? 'text-[var(--yes)]' : 'text-[var(--no)]'
                          }`}
                        >
                          {d > 0 ? `▲ ${d}` : d < 0 ? `▼ ${Math.abs(d)}` : '—'}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
              <h2 className="text-sm font-extrabold text-[var(--text)]">
                {translate(locale, 'kalshi.highestVolume')}
              </h2>
              <div className="mt-2 divide-y divide-[var(--line)]/70">
                {highestVolume.map((m) => {
                  const bundle = resolveEventForMarket(m, state.events, state.markets);
                  const titleText = isNbaGameMarket(m)
                    ? formatNbaMarketDisplayTitle(m, locale)
                    : bundle.event && bundle.eventMarkets.length > 1
                      ? `${bundle.event.title[locale]}${m.shortLabel ? ` · ${m.shortLabel[locale]}` : ''}`
                      : `${m.shortLabel ? `${m.shortLabel[locale]} · ` : ''}${m.title[locale]}`;
                  return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onOpenMarket(m)}
                    className="group flex w-full items-start justify-between gap-3 py-2.5 text-left"
                  >
                    <div className="min-w-0">
                      <div className="line-clamp-2 text-xs font-bold leading-snug text-[var(--text)] group-hover:underline">
                        {titleText}
                      </div>
                      <div className="mt-0.5 text-[10px] tabular-nums text-[var(--muted)]">
                        {formatVolumeContracts(m.volumeContracts, locale)}
                      </div>
                    </div>
                    <span className="shrink-0 text-xs font-extrabold tabular-nums text-[var(--text)]">
                      {(() => {
                        const c = getMarketPrices(state, m).chancePct;
                        return c !== null ? `${c}%` : '—';
                      })()}
                    </span>
                  </button>
                  );
                })}
              </div>
            </div>
          </aside>
        </div>

        <ComboBuilderModal
          open={comboBuilderOpen}
          onClose={() => setComboBuilderOpen(false)}
          state={state}
          locale={locale}
          comboLegs={nbaComboLegs}
          backendNbaGames={backendNbaGames}
          onChangeComboLegs={setNbaComboLegs}
          onNotify={onNotify}
        />
      </motion.div>
    );
  }

  // DISTINCT SPORTS 3-COLUMN HUB (Kalshi image_452a789e.png structure!)
  if (selectedCategory === 'Sports' && !searchQuery.trim() && activeCatConfig) {
    const groups = groupSubFilters(activeCatConfig.subFilters);
    const yesWord = translate(locale, 'answer.yes');
    const noWord = translate(locale, 'answer.no');

    const isGameDetailView = sportsLeagueId === 'nba' && Boolean(activeNbaGameId);
    const activeNbaGames = resolveActiveNbaGames(isBackendMode, backendNbaGames, NBA_GAMES);
    const nbaGameCount = activeNbaGames.length;
    const tickerItems = resolveActiveNbaTickerItems(
      isBackendMode,
      activeNbaGames,
      NBA_SCOREBOARD_TICKER
    );
    return (
      <motion.div
        key="sports-hub"
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -4 }}
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        className="pb-24 lg:pb-12"
      >
        {/* Mobile Featured Leagues Strip with real official logos (hidden on game detail) */}
        {!isGameDetailView && (
        <div className="no-scrollbar -mx-4 mb-4 flex items-center gap-3 overflow-x-auto px-4 pb-1 lg:hidden">
          <button
            type="button"
            onClick={() => selectSportsLeague('all')}
            className="flex shrink-0 flex-col items-center gap-1.5 text-center"
          >
            <span
              className={`flex h-11 w-11 items-center justify-center rounded-[12px] border p-1 transition-colors ${
                sportsLeagueId === 'all'
                  ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)]'
                  : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)]'
              }`}
            >
              <Trophy className="h-5 w-5" strokeWidth={2} />
            </span>
            <span
              className={`max-w-[66px] truncate text-[10px] font-bold ${
                sportsLeagueId === 'all' ? 'text-[var(--text)]' : 'text-[var(--muted)]'
              }`}
            >
              All
            </span>
          </button>
          {FEATURED_LEAGUES.map((league) => {
            const active = sportsLeagueId === league.id;
            return (
              <button
                key={league.id}
                type="button"
                onClick={() => selectSportsLeague(league.id)}
                className="flex shrink-0 flex-col items-center gap-1.5 text-center"
              >
                <span
                  className={`flex h-11 w-11 items-center justify-center rounded-[12px] border p-1 transition-colors ${
                    active
                      ? 'border-[var(--primary)] bg-[var(--primary)]/12'
                      : 'border-[var(--line)] bg-[var(--surface)]'
                  }`}
                >
                  <SportsLogo
                    src={league.logoSrc}
                    alt={league.label}
                    fallbackCode={league.fallbackCode}
                    color={league.fallbackColor}
                    pad={league.logoPad}
                    size="md"
                    rounded="square"
                  />
                </span>
                <span
                  className={`max-w-[66px] truncate text-[10px] font-bold ${
                    active ? 'text-[var(--text)]' : 'text-[var(--muted)]'
                  }`}
                >
                  {league.shortLabel}
                </span>
              </button>
            );
          })}
          {/* Circular list button opening SportsLeaguePickerSheet */}
          <button
            type="button"
            onClick={() => setSportsLeagueSheetOpen(true)}
            aria-label="Browse all leagues"
            className="flex shrink-0 flex-col items-center gap-1.5 text-center"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface)] text-[var(--text)] transition-colors active:bg-[var(--field)]">
              <Menu className="h-5 w-5" />
            </span>
            <span className="max-w-[66px] truncate text-[10px] font-bold text-[var(--muted)]">
              {locale === 'fr' ? 'Ligues' : locale === 'rw' ? 'Shampiyona' : 'Leagues'}
            </span>
          </button>
        </div>
        )}

        <SportsLeaguePickerSheet
          open={sportsLeagueSheetOpen}
          onClose={() => setSportsLeagueSheetOpen(false)}
          locale={locale}
          selectedLeague={sportsLeagueId}
          onSelectLeague={(key) => selectSportsLeague(key)}
          leagues={[
            {
              key: 'all',
              label: locale === 'fr' ? 'Tous les sports' : locale === 'rw' ? 'Imikino yose' : 'All sports',
              count: countGroupedEvents(
                state.markets.filter((m) => m.category === 'Sports'),
                state.events
              ),
              icon: <Trophy className="h-5 w-5 text-[var(--primary)]" />,
            },
            ...FEATURED_LEAGUES.map((league) => ({
              key: league.id,
              label: league.label,
              count:
                league.id === 'nba'
                  ? nbaGameCount
                  : countGroupedEvents(
                      state.markets.filter((m) => {
                        if (m.category !== 'Sports') return false;
                        const text = `${m.source} ${String(m.metadata?.subcategory ?? '')} ${m.title.en}`.toLowerCase();
                        return text.includes(league.id.toLowerCase()) || text.includes(league.shortLabel.toLowerCase());
                      }),
                      state.events
                    ),
              icon: (
                <SportsLogo
                  src={league.logoSrc}
                  alt={league.label}
                  fallbackCode={league.fallbackCode}
                  color={league.fallbackColor}
                  pad={league.logoPad}
                  size="sm"
                  rounded="square"
                />
              ),
            })),
          ]}
        />

        {/* Top Horizontal Sports Ticker Strip (hidden on game detail or when backend feed is empty) */}
        {!isGameDetailView && tickerItems.length > 0 && (
        <div className="no-scrollbar mb-6 flex gap-3 overflow-x-auto pb-1">
          {tickerItems.map((item) => {
            const resolveTickerLogo = (league: string, code: string) => {
              if (league === 'NBA') return { src: `/assets/sports/nba/${code}.png`, pad: false };
              if (league === 'NFL') {
                const map: Record<string, string> = { NE: 'nfl_ne', NYJ: 'nfl_nyj', CAR: 'nfl_car', PIT: 'nfl_pit', CLE: 'nfl_cle', BAL: 'nfl_bal' };
                return map[code] ? { src: `/assets/sports/clubs/${map[code]}.png`, pad: false } : undefined;
              }
              if (league === 'EPL') {
                const map: Record<string, string> = { MUN: 'manutd', NFO: 'nfo', CRY: 'cry', ARS: 'arsenal' };
                return map[code] ? { src: `/assets/sports/clubs/${map[code]}.png`, pad: false } : undefined;
              }
              return undefined;
            };
            const awayLogo = resolveTickerLogo(item.league, item.awayCode);
            const homeLogo = resolveTickerLogo(item.league, item.homeCode);
            const isActive =
              item.nbaGameId
                ? sportsLeagueId === 'nba' && nbaSelection.id.startsWith(`${item.nbaGameId}:`)
                : sportsLeagueId === item.league.toLowerCase();

            const isTickerLive = isBackendMode && item.league === 'NBA' && item.status === 'live';

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.nbaGameId) {
                    openNbaGameDetail(item.nbaGameId);
                  } else if (item.league === 'EPL') {
                    selectSportsLeague('epl');
                  } else if (item.league === 'NFL') {
                    selectSportsLeague('nfl');
                  }
                }}
                style={
                  isTickerLive
                    ? {
                        backgroundImage:
                          'radial-gradient(180px 90px at 0% 0%, rgba(239, 68, 68, 0.14), transparent 72%)',
                      }
                    : undefined
                }
                className={`min-w-[205px] shrink-0 rounded-[12px] border px-3.5 py-2.5 text-left transition-colors ${
                  isActive
                    ? 'border-[var(--primary)] bg-[var(--surface)]'
                    : isTickerLive
                      ? 'border-[var(--line)] bg-[var(--surface)] hover:border-[#EF4444]/45'
                      : 'border-[var(--line)] bg-[var(--surface)] hover:border-[var(--muted)]/55'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--muted)]">
                  <span>
                    <strong className="text-[var(--text)]">{item.league}</strong> ·{' '}
                    {item.groupMeta}
                  </span>
                  {isTickerLive ? (
                    <span className="inline-flex items-center gap-1.5 text-[#EF4444]">
                      <span className="relative flex h-1.5 w-1.5 shrink-0">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#EF4444] opacity-75" />
                        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-[#EF4444]" />
                      </span>
                      LIVE
                    </span>
                  ) : item.status === 'final' ? (
                    <span className="font-extrabold text-[var(--text)]">
                      {item.timeOrStatus}
                    </span>
                  ) : (
                    <span className="truncate">
                      {isBackendMode && item.league === 'NBA'
                        ? item.timeOrStatus
                        : translate(locale, 'badge.sampleData')}
                    </span>
                  )}
                </div>
                <div className="mt-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <SportsLogo
                        src={awayLogo?.src}
                        alt={item.awayLabel}
                        fallbackCode={item.awayCode}
                        color={item.awayColor}
                        pad={awayLogo?.pad}
                        size="xs"
                      />
                      <span className="truncate font-bold text-[var(--text)]">
                        {item.awayLabel}
                      </span>
                    </span>
                    <span className="shrink-0 font-extrabold tabular-nums text-[var(--text)]">
                      {item.awayValue}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <SportsLogo
                        src={homeLogo?.src}
                        alt={item.homeLabel}
                        fallbackCode={item.homeCode}
                        color={item.homeColor}
                        pad={homeLogo?.pad}
                        size="xs"
                      />
                      <span className="truncate font-bold text-[var(--text)]">
                        {item.homeLabel}
                      </span>
                    </span>
                    <span className="shrink-0 font-extrabold tabular-nums text-[var(--text)]">
                      {item.homeValue}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
        )}

        {/* 2-Column Game Detail Layout (Kalshi) or 3-Column Sports Hub */}
        <div
          className={
            isGameDetailView
              ? 'grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_344px] lg:gap-10'
              : 'grid grid-cols-1 items-start gap-6 lg:grid-cols-[224px_minmax(0,1fr)_330px]'
          }
        >
          {/* SPORTS-SPECIFIC LEFT RAIL (hidden when viewing a selected game) */}
          {!isGameDetailView && (
          <aside className="hidden space-y-5 lg:sticky lg:top-[128px] lg:block">
            {/* FEATURED SECTION */}
            <div>
              <div className="px-2.5 text-[11px] font-extrabold uppercase tracking-[0.05em] text-[var(--muted)]">
                Featured
              </div>
              <div className="mt-1.5 space-y-0.5">
                {FEATURED_LEAGUES.map((league) => {
                  const active = sportsLeagueId === league.id;
                  const count =
                    league.id === 'rpl'
                      ? rplEventCount
                      : league.id === 'nba'
                        ? nbaGameCount
                        : isBackendMode
                          ? 0
                          : LEAGUE_MARKETS.filter((m) => m.leagueId === league.id).length;
                  return (
                    <button
                      key={league.id}
                      type="button"
                      onClick={() => selectSportsLeague(league.id)}
                      className={`flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-2 text-left text-xs transition-colors ${
                        active
                          ? 'bg-[var(--field)] font-extrabold text-[var(--primary)]'
                          : 'font-bold text-[var(--text)]/85 hover:bg-[var(--field)]/60 hover:text-[var(--text)]'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <SportsLogo
                          src={league.logoSrc}
                          alt={league.label}
                          fallbackCode={league.fallbackCode}
                          color={league.fallbackColor}
                          pad={league.logoPad}
                          size="xs"
                          rounded="square"
                        />
                        <span className="truncate">{league.label}</span>
                      </span>
                      <span className="text-[11px] tabular-nums text-[var(--muted)]">{count}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* ALL SPORTS (All landing button + expandable accordions matching Kalshi Sports screenshot) */}
            <div className="border-t border-[var(--line)] pt-4">
              <button
                type="button"
                onClick={() => selectSportsLeague('all')}
                className={`mb-2 flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-2 text-left text-xs transition-colors ${
                  sportsLeagueId === 'all'
                    ? 'bg-[var(--field)] font-extrabold text-[var(--primary)]'
                    : 'font-bold text-[var(--text)]/85 hover:bg-[var(--field)]/60 hover:text-[var(--text)]'
                }`}
              >
                <span className="truncate">All</span>
                <span className="text-[11px] tabular-nums text-[var(--muted)]">
                  {allSportsEventCount}
                </span>
              </button>
              <div className="mb-1.5 px-2.5 text-[11px] font-extrabold uppercase tracking-[0.05em] text-[var(--muted)]">
                All sports
              </div>
              <div className="space-y-1">
                {SPORT_ACCORDION_GROUPS.map((grp) => {
                  const isExpanded = Boolean(expandedSports[grp.sport]);
                  const grpCount = grp.leagueIds.reduce((acc, lid) => {
                    if (lid === 'rpl') return acc + rplEventCount;
                    if (lid === 'nba') return acc + nbaGameCount;
                    return isBackendMode
                      ? acc
                      : acc + LEAGUE_MARKETS.filter((m) => m.leagueId === lid).length;
                  }, 0);
                  const containsActive = grp.leagueIds.includes(sportsLeagueId);
                  return (
                    <div key={grp.sport}>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedSports((prev) => ({
                            ...prev,
                            [grp.sport]: !prev[grp.sport],
                          }))
                        }
                        className={`flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-2 text-left text-xs transition-colors ${
                          containsActive
                            ? 'font-extrabold text-[var(--text)]'
                            : 'font-bold text-[var(--text)]/80 hover:bg-[var(--field)]/60 hover:text-[var(--text)]'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <SportsLogo
                            src={grp.logoSrc}
                            alt={grp.label}
                            color="#08140F"
                            pad={grp.logoPad}
                            size="xs"
                            rounded="square"
                          />
                          <span className="truncate">{grp.label}</span>
                          <span className="text-[11px] font-medium tabular-nums text-[var(--muted)]">
                            ({grpCount})
                          </span>
                        </span>
                        <ChevronDown
                          className={`h-3.5 w-3.5 shrink-0 text-[var(--muted)] transition-transform ${
                            isExpanded ? 'rotate-180' : ''
                          }`}
                        />
                      </button>

                      {isExpanded && (
                        <div className="ml-4 mt-0.5 space-y-0.5 border-l border-[var(--line)] pl-2.5">
                          {grp.leagueIds.map((lid) => {
                            const league = LEAGUE_BY_ID[lid];
                            if (!league) return null;
                            const active = sportsLeagueId === league.id;
                            const lCount =
                              lid === 'rpl'
                                ? rplEventCount
                                : lid === 'nba'
                                  ? nbaGameCount
                                  : isBackendMode
                                    ? 0
                                    : LEAGUE_MARKETS.filter((m) => m.leagueId === lid).length;
                            return (
                              <button
                                key={league.id}
                                type="button"
                                onClick={() => selectSportsLeague(league.id)}
                                className={`flex w-full items-center justify-between gap-2 rounded-[6px] px-2 py-1.5 text-left text-[11px] transition-colors ${
                                  active
                                    ? 'bg-[var(--field)] font-extrabold text-[var(--primary)]'
                                    : 'font-semibold text-[var(--muted)] hover:bg-[var(--field)]/50 hover:text-[var(--text)]'
                                }`}
                              >
                                <span className="flex min-w-0 items-center gap-1.5">
                                  <SportsLogo
                                    src={league.logoSrc}
                                    alt={league.label}
                                    fallbackCode={league.fallbackCode}
                                    color={league.fallbackColor}
                                    pad={league.logoPad}
                                    size="xs"
                                  />
                                  <span className="truncate">{league.label}</span>
                                </span>
                                <span className="tabular-nums">{lCount}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-[var(--line)] pt-4">
              <button
                type="button"
                onClick={() => onSelectCategory('Watchlist')}
                className="flex w-full items-center justify-between rounded-[8px] px-2.5 py-2 text-xs font-bold text-[var(--muted)] hover:bg-[var(--field)]/60 hover:text-[var(--text)]"
              >
                <span className="flex items-center gap-2">
                  <Star className="h-3.5 w-3.5" />
                  <span>{translate(locale, 'kalshi.watchlist')}</span>
                </span>
                <span className="tabular-nums">{watchlist.length}</span>
              </button>
            </div>
          </aside>
          )}

          {/* CENTER SPORTS COLUMN */}
          {sportsLeagueId === 'nba' ? (
            activeNbaGameId ? (
              (() => {
                const pool = resolveActiveNbaGames(isBackendMode, backendNbaGames, NBA_GAMES);
                const foundGame = pool.find((g) => g.id === activeNbaGameId);
                const linkedNbaMarket = foundGame?.backendMarketId
                  ? state.markets.find((m) => m.id === foundGame.backendMarketId)
                  : undefined;
                const linkedPos = linkedNbaMarket ? getPosition(state, linkedNbaMarket.id) : null;
                return (
              <NbaGameDetailView
                gameId={activeNbaGameId}
                locale={locale}
                traderHandle={state.user.name}
                viewerId={state.user.id || 'guest'}
                isSignedIn={state.user.signedIn}
                selectedSelectionId={nbaSelection.id}
                backendGames={backendNbaGames}
                linkedMarket={linkedNbaMarket}
                isWatched={linkedNbaMarket ? watchlist.includes(linkedNbaMarket.id) : false}
                activeAlertCount={
                  linkedNbaMarket ? (activeAlertCountByMarketId?.[linkedNbaMarket.id] ?? 0) : 0
                }
                userYesQty={linkedPos?.yes ?? 0}
                userNoQty={linkedPos?.no ?? 0}
                onToggleWatch={() => {
                  if (linkedNbaMarket) onToggleWatch(linkedNbaMarket.id);
                }}
                onOpenAlertModal={
                  linkedNbaMarket && onOpenAlertModal
                    ? () => onOpenAlertModal(linkedNbaMarket)
                    : undefined
                }
                onSelectOutcome={(sel, openMobile) => {
                  setNbaSelection(sel);
                  if (openMobile) setNbaMobileSheetOpen(true);
                }}
                onOpenGame={openNbaGameDetail}
                onBack={() => setActiveNbaGameId(null)}
                onNotify={onNotify}
                onOpenHelp={onOpenHelp}
                onRequestMarket={onRequestMarket ?? onGoToSuggestions}
                onOpenSocialHub={onOpenSocialHub}
                onOpenMarketById={onOpenMarketById}
                availableCash={availableCash}
                onOpenComboBuilder={() => setComboBuilderOpen(true)}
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
                        m.status === 'voided' || m.status === 'determined' || m.status === 'closed'
                          ? 'closed'
                          : 'open',
                    };
                  })
                  .filter((p): p is AttachablePositionOption => Boolean(p))}
              />
                );
              })()
            ) : (
              <NbaHubView
                locale={locale}
                selectedSelectionId={nbaSelection.id}
                backendGames={backendNbaGames}
                stateMarkets={state.markets}
                stateEvents={state.events}
                onOpenMarket={onOpenMarket}
                onBackendGamesLoaded={setBackendNbaGames}
                onSelectOutcome={(sel, openMobile) => {
                  setNbaSelection(sel);
                  if (openMobile) setNbaMobileSheetOpen(true);
                }}
                onOpenGame={openNbaGameDetail}
                onNotify={onNotify}
              />
            )
          ) : sportsLeagueId !== 'rpl' && sportsLeagueId !== 'all' ? (
            isBackendMode ? (
              (() => {
                const league = LEAGUE_BY_ID[sportsLeagueId];
                return (
                  <div className="min-w-0 space-y-4">
                    {league && (
                      <div className="flex items-center gap-3">
                        <SportsLogo
                          src={league.logoSrc}
                          alt={league.label}
                          fallbackCode={league.fallbackCode}
                          color={league.fallbackColor}
                          pad={league.logoPad}
                          size="lg"
                          rounded="square"
                        />
                        <div>
                          <h1 className="heading-tight text-2xl text-[var(--text)] sm:text-[28px]">
                            {league.label}
                          </h1>
                          <div className="text-xs font-medium text-[var(--muted)]">
                            {league.region} · {league.sport}
                          </div>
                        </div>
                      </div>
                    )}
                    <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 py-12 text-center">
                      <p className="text-sm font-semibold text-[var(--text)]">
                        No live markets open for {league?.label ?? 'this league'} yet
                      </p>
                      <p className="mt-1 text-xs text-[var(--muted)]">
                        Connect an official feed or create markets from the Control Centre to list fixtures here.
                      </p>
                      <button
                        type="button"
                        onClick={onGoToSuggestions}
                        className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-4 text-xs font-bold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)]"
                      >
                        <MessageSquarePlus className="h-3.5 w-3.5" />
                        <span>{translate(locale, 'sug.suggestInCategory')}</span>
                      </button>
                    </div>
                  </div>
                );
              })()
            ) : (
              <LeagueHubView
                leagueId={sportsLeagueId}
                locale={locale}
                selectedSelectionId={nbaSelection.id}
              />
            )
          ) : (() => {
            const isAllSports = sportsLeagueId === 'all';
            const basePool = isAllSports ? allSportsMarkets : rplMarkets;
            const statusFilteredPool = basePool.filter((m) => {
              if (statusFilter === 'open') return isMarketOpenForTrading(m);
              if (statusFilter === 'closed') return !isMarketOpenForTrading(m);
              return true;
            });
            const isGamePoolMarket = (m: Market) =>
              isRplMarket(m) || isNbaGameMarket(m) || Boolean(m.game);
            const isFuturesPoolMarket = (m: Market) =>
              Boolean(m.eventId) && !isRplMarket(m) && !isNbaGameMarket(m) && !m.game;
            const gamesCount = countGroupedEvents(
              statusFilteredPool.filter(isGamePoolMarket),
              state.events
            );
            const futuresCount = countGroupedEvents(
              statusFilteredPool.filter(isFuturesPoolMarket),
              state.events
            );
            const typeFilteredPool = isAllSports
              ? statusFilteredPool.filter((m) => {
                  if (sportsTypeFilter === 'games') return isGamePoolMarket(m);
                  if (sportsTypeFilter === 'futures') return isFuturesPoolMarket(m);
                  return true;
                })
              : statusFilteredPool;
            const sortedSports = [...typeFilteredPool].sort((a, b) => {
              if (sort === 'start_time') {
                const getMs = (m: Market) => {
                  const raw = m.game?.startTime;
                  if (typeof raw === 'number' && Number.isFinite(raw)) {
                    return raw < 1e12 ? raw * 1000 : raw;
                  }
                  if (typeof raw === 'string') {
                    const parsed = Date.parse(raw);
                    if (Number.isFinite(parsed)) return parsed;
                  }
                  return m.closesAt;
                };
                return getMs(a) - getMs(b);
              }
              if (sort === 'volume') return b.volumeContracts - a.volumeContracts;
              if (sort === 'volatile' || sort === 'movers') {
                return getVolatility(b) - getVolatility(a);
              }
              if (sort === 'new') {
                return (b.createdAt ?? b.closesAt) - (a.createdAt ?? a.closesAt);
              }
              if (sort === 'closing') return a.closesAt - b.closesAt;
              if (sort === 'fifty') {
                return Math.abs(a.lastYesPrice - 50) - Math.abs(b.lastYesPrice - 50);
              }
              const ra = a.trendingRank ?? 99;
              const rb = b.trendingRank ?? 99;
              if (ra !== rb) return ra - rb;
              return a.closesAt - b.closesAt;
            });
            if (reverseSort) sortedSports.reverse();
            const rplGroups = groupMarketsToDisplayItems(sortedSports, state.events);

            return (
            <div className="min-w-0 space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                {isAllSports ? (
                  <div className="min-w-0">
                    <h1 className="heading-tight text-[24px] leading-tight text-[var(--text)] sm:text-[28px]">
                      {translate(locale, CATEGORY_LABELS.Sports)}
                    </h1>
                  </div>
                ) : (
                  <div className="flex min-w-0 items-center gap-3">
                    <SportsLogo
                      src="/assets/sports/leagues/rpl.png"
                      alt="Rwanda Premier League"
                      fallbackCode="RPL"
                      color="#00875F"
                      pad
                      size="lg"
                      rounded="square"
                    />
                    <div className="min-w-0">
                      <h1 className="heading-tight text-[21px] leading-tight text-[var(--text)] sm:text-[28px]">
                        Rwanda Premier League
                      </h1>
                      <div className="mt-0.5 text-xs font-medium text-[var(--muted)]">
                        Rwanda · Live exchange markets
                      </div>
                    </div>
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <SortPopoverButton
                    locale={locale}
                    sort={sort}
                    reverseSort={reverseSort}
                    includeStartTime
                    open={openMenu === 'sort'}
                    align="right"
                    onToggleOpen={() => setOpenMenu(openMenu === 'sort' ? null : 'sort')}
                    onSelectSort={(val) => {
                      setSort(val);
                      setOpenMenu(null);
                    }}
                    onToggleReverse={() => setReverseSort((v) => !v)}
                  />
                  <StatusSettingsPopover
                    locale={locale}
                    statusFilter={statusFilter}
                    open={openMenu === 'more'}
                    onToggleOpen={() => setOpenMenu(openMenu === 'more' ? null : 'more')}
                    onSelectStatus={setStatusFilter}
                  />
                </div>
              </div>

              {isAllSports && (
                <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
                  {(
                    [
                      { id: 'all', label: 'All', count: countGroupedEvents(statusFilteredPool, state.events) },
                      { id: 'games', label: 'Games', count: gamesCount },
                      ...(futuresCount > 0
                        ? [{ id: 'futures' as const, label: 'Futures & titles', count: futuresCount }]
                        : []),
                    ] as const
                  ).map((chip) => {
                    const active = sportsTypeFilter === chip.id;
                    return (
                      <button
                        key={chip.id}
                        type="button"
                        onClick={() => setSportsTypeFilter(chip.id)}
                        className={`shrink-0 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-bold transition-colors ${
                          active
                            ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)]'
                            : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        {chip.label} ({chip.count})
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Interactive Sports Outcome Board (All sports or strictly RPL/FERWAFA, grouped by event) */}
              {rplGroups.length === 0 ? (
                <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 py-12 text-center">
                  <p className="text-sm text-[var(--muted)]">{translate(locale, 'home.noMatches')}</p>
                  <button
                    type="button"
                    onClick={onGoToSuggestions}
                    className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-4 text-xs font-bold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)]"
                  >
                    <MessageSquarePlus className="h-3.5 w-3.5" />
                    <span>{translate(locale, 'sug.suggestInCategory')}</span>
                  </button>
                </div>
              ) : (
                    <div className="space-y-4">
                      {rplGroups.map((grp) => {
                        const groupKey = grp.key;
                        const groupEvent = grp.event;
                        const groupMarkets = grp.markets;
                        const firstMarket = grp.primaryMarket;
                        const gameMeta = firstMarket.game;
                        const isLive = gameMeta?.status === 'live';
                        const isFinal = gameMeta?.status === 'final';
                        const hasScore =
                          gameMeta &&
                          gameMeta.homeScore !== undefined &&
                          gameMeta.homeScore !== null &&
                          gameMeta.awayScore !== undefined &&
                          gameMeta.awayScore !== null;
                        const isNbaCard = isNbaGameMarket(firstMarket);
                        const cardLogoSrc = isNbaCard
                          ? '/assets/sports/leagues/nba.svg'
                          : '/assets/sports/leagues/ferwafa.jpg';
                        const cardLogoAlt = isNbaCard ? 'NBA' : 'FERWAFA';
                        const cardLogoCode = isNbaCard ? 'NBA' : 'RPL';
                        const cardLeagueText = isNbaCard ? 'NBA' : 'FERWAFA';
                        return (
                          <section
                            key={groupKey}
                            className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]"
                          >
                            <div className="flex items-start gap-3 border-b border-[var(--line)] px-3.5 py-3 sm:items-center sm:px-4 sm:py-3.5">
                              <SportsLogo
                                src={cardLogoSrc}
                                alt={cardLogoAlt}
                                fallbackCode={cardLogoCode}
                                color={isNbaCard ? '#1D428A' : '#00875F'}
                                pad
                                size="md"
                                rounded="square"
                              />
                              <div className="min-w-0 flex-1">
                                <button
                                  type="button"
                                  onClick={() => onOpenMarket(firstMarket)}
                                  className="line-clamp-2 w-full break-words text-left text-[15px] font-extrabold leading-snug text-[var(--text)] hover:underline sm:text-base"
                                >
                                  {(groupEvent ? groupEvent.title[locale] : firstMarket.title[locale]).replace(
                                    /^Rwanda Premier League\s*:\s*/i,
                                    ''
                                  )}
                                </button>
                                <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] font-medium text-[var(--muted)]">
                                  {isLive ? (
                                    <span className="whitespace-nowrap font-extrabold text-[#EF4444]">
                                      LIVE{hasScore ? ` ${gameMeta!.homeScore}-${gameMeta!.awayScore}` : ''}
                                    </span>
                                  ) : isFinal && hasScore ? (
                                    <span className="whitespace-nowrap font-bold text-[var(--text)]">
                                      Final {gameMeta!.homeScore}-{gameMeta!.awayScore}
                                    </span>
                                  ) : (
                                    <span className="whitespace-nowrap">{cardLeagueText}</span>
                                  )}
                                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                                    <span aria-hidden="true">·</span>
                                    <span>{formatKigaliDate(firstMarket.closesAt, locale)}</span>
                                  </span>
                                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums">
                                    <span aria-hidden="true">·</span>
                                    <span>{formatVolumeContracts(grp.totalVolume, locale)}</span>
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="divide-y divide-[var(--line)]">
                              {groupMarkets.map((m, idx) => {
                                const selected = activeSportsMarket?.id === m.id;
                                const snap = getMarketPrices(state, m);
                                const yAsk = snap.bestYesAsk;
                                const nAsk = snap.bestNoAsk;
                                const isMultiOutcomeGroup = groupMarkets.length > 1;
                                const barColor =
                                  m.seriesColor ??
                                  (idx === 0
                                    ? 'var(--series-1)'
                                    : idx === 1
                                      ? 'var(--series-2)'
                                      : 'var(--series-3)');
                                const rowLabel = m.shortLabel ? m.shortLabel[locale] : m.title[locale];
                                const clubLogo =
                                  getTicketOutcomeLogo(m, rowLabel) ??
                                  getClubLogoMeta(rowLabel);
                                return (
                                  <div
                                    key={m.id}
                                    onClick={() => {
                                      setSelectedSportsMarketId(m.id);
                                      setSportsTicketSide('yes');
                                    }}
                                    className={`flex cursor-pointer flex-wrap items-center justify-between gap-3 px-4 py-3.5 transition-colors sm:flex-nowrap ${
                                      selected ? 'bg-[var(--field)]/60' : 'hover:bg-[var(--field)]/35'
                                    }`}
                                  >
                                    <div className="flex min-w-0 flex-1 items-center gap-3">
                                      <SportsLogo
                                        src={clubLogo?.src}
                                        alt={rowLabel}
                                        fallbackCode={clubLogo?.code || (m.shortLabel?.en ?? m.title.en).slice(0, 3)}
                                        color={clubLogo?.color ?? barColor}
                                        pad={clubLogo?.pad}
                                        size="md"
                                        rounded={clubLogo?.rounded ?? 'full'}
                                      />
                                      <div className="min-w-0 flex-1">
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            onOpenMarket(m);
                                          }}
                                          className="line-clamp-2 w-full break-words text-left text-sm font-extrabold leading-snug text-[var(--text)] hover:underline sm:truncate"
                                        >
                                          {m.shortLabel ? m.shortLabel[locale] : m.title[locale]}
                                        </button>
                                        <div className="mt-1.5 h-[3px] w-full max-w-[240px] overflow-hidden rounded-full bg-[var(--field)]">
                                          <div
                                            className="h-full rounded-full"
                                            style={{
                                              width: `${snap.chancePct !== null ? Math.max(4, snap.chancePct) : 0}%`,
                                              backgroundColor: barColor,
                                            }}
                                          />
                                        </div>
                                      </div>
                                    </div>

                                    <div
                                      className={`flex shrink-0 items-center gap-2 ${
                                        !isMultiOutcomeGroup ? 'w-full sm:w-auto' : ''
                                      }`}
                                    >
                                      <span className="hidden text-xs font-medium tabular-nums text-[var(--muted)] sm:inline">
                                        {yAsk !== null ? formatMult(yAsk) : '—'}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setSelectedSportsMarketId(m.id);
                                          setSportsTicketSide('yes');
                                          if (window.innerWidth < 1024) onQuickTrade(m, 'yes');
                                        }}
                                        className={`flex h-9 items-center justify-center gap-1 rounded-[7px] bg-[var(--yes-bg)] px-2.5 text-xs font-extrabold tabular-nums text-[var(--yes)] hover:bg-[var(--yes-bg-hover)] sm:h-8 ${
                                          !isMultiOutcomeGroup ? 'flex-1 sm:flex-none sm:min-w-[72px]' : 'min-w-[76px]'
                                        }`}
                                      >
                                        <span className="truncate max-w-[110px] sm:max-w-none">
                                          {isMultiOutcomeGroup
                                            ? m.shortLabel
                                              ? m.shortLabel[locale]
                                              : m.yesLabel?.[locale] || yesWord
                                            : yesWord}
                                        </span>
                                        <span className="shrink-0">{yAsk !== null ? yAsk : '—'}</span>
                                      </button>
                                      {!isMultiOutcomeGroup && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setSelectedSportsMarketId(m.id);
                                            setSportsTicketSide('no');
                                            if (window.innerWidth < 1024) onQuickTrade(m, 'no');
                                          }}
                                          className="flex h-9 flex-1 items-center justify-center gap-1 rounded-[7px] bg-[var(--no-bg)] px-2.5 text-xs font-extrabold tabular-nums text-[var(--no)] hover:bg-[var(--no-bg-hover)] sm:h-8 sm:flex-none sm:min-w-[72px]"
                                        >
                                          <span>{noWord}</span>
                                          <span>{nAsk !== null ? nAsk : '—'}</span>
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </section>
                        );
                      })}
                    </div>
              )}

              {/* Featured chart carousel underneath */}
              {categorySlides.length > 0 && (
                <FeaturedCarousel
                  state={state}
                  slides={categorySlides}
                  locale={locale}
                  onOpenMarket={onOpenMarket}
                  onQuickTrade={onQuickTrade}
                />
              )}
            </div>
            );
          })()}

          {/* RIGHT-RAIL INLINE BET TICKET */}
          <aside className={`hidden lg:sticky lg:block lg:max-h-[calc(100vh-140px)] lg:overflow-y-auto lg:overscroll-contain lg:pr-1 lg:pb-2 ${isGameDetailView ? 'lg:top-[124px]' : 'lg:top-[128px]'}`}>
            {sportsLeagueId !== 'rpl' && sportsLeagueId !== 'all' ? (
              isBackendMode && sportsLeagueId !== 'nba' ? (
                <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5 text-center">
                  <p className="text-sm font-bold text-[var(--text)]">No live market selected</p>
                  <p className="mt-1 text-xs text-[var(--muted)]">
                    Markets for this league will appear here once a feed or operator creates them.
                  </p>
                </div>
              ) : isBackendMode && sportsLeagueId === 'nba' && !nbaSelection.backendGameId ? (
                <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5 text-center">
                  <p className="text-sm font-bold text-[var(--text)]">No NBA game available</p>
                  <p className="mt-1 text-xs text-[var(--muted)]">
                    Select a backend-fed NBA game once the feed has live or scheduled fixtures.
                  </p>
                </div>
              ) : (
                (() => {
                  const ticketMarketId =
                    sportsLeagueId === 'nba' ? nbaSelection.backendMarketId : undefined;
                  const ticketMarket = ticketMarketId
                    ? state.markets.find((m) => m.id === ticketMarketId)
                    : undefined;
                  const pos = ticketMarketId ? getPosition(state, ticketMarketId) : null;
                  const prices = ticketMarket
                    ? getMarketPrices(state, ticketMarket, nbaSelection.side)
                    : null;
                  const bid = prices ? prices.sideBid : null;
                  const ask = prices ? prices.sideAsk : null;
                  return (
                <NbaTradeTicket
                  selection={nbaSelection}
                  comboLegs={nbaComboLegs}
                  availableCash={availableCash}
                  locale={locale}
                  sampleDataOnly={sportsLeagueId !== 'nba'}
                  marketStatus={
                    sportsLeagueId === 'nba' && nbaSelection.backendMarketId
                      ? (state.markets.find((m) => m.id === nbaSelection.backendMarketId)?.status ??
                          backendNbaGames.find((g) => g.backendMarketId === nbaSelection.backendMarketId)?.marketStatus)
                      : undefined
                  }
                  heldYes={pos?.yes}
                  heldNo={pos?.no}
                  heldYesCostInclFee={(pos?.yesCostInclFee ?? pos?.yesCostTotal) ?? undefined}
                  heldNoCostInclFee={(pos?.noCostInclFee ?? pos?.noCostTotal) ?? undefined}
                  bestBid={bid}
                  bestAsk={ask}
                  onChangeSide={(side) => setNbaSelection((prev) => ({ ...prev, side }))}
                  onToggleComboLeg={(leg) =>
                    setNbaComboLegs((prev) =>
                      prev.some((l) => l.selectionId === leg.selectionId)
                        ? prev.filter((l) => l.selectionId !== leg.selectionId)
                        : [...prev, leg]
                    )
                  }
                  onRemoveComboLeg={(id) =>
                    setNbaComboLegs((prev) => prev.filter((l) => l.selectionId !== id))
                  }
                  onClearCombo={() => setNbaComboLegs([])}
                  onOpenComboBuilder={() => setComboBuilderOpen(true)}
                  onSubmitOrder={(summary) => onNotify?.(summary)}
                />
                  );
                })()
              )
            ) : (
              activeSportsMarket && (
                <div className="space-y-3">
                  <ComboLaunchButton
                    legCount={nbaComboLegs.length}
                    onClick={() => setComboBuilderOpen(true)}
                  />
                  <BetTicket
                    state={state}
                    market={activeSportsMarket}
                    locale={locale}
                    initialSide={sportsTicketSide}
                    onTrade={onTrade}
                  />
                </div>
              )
            )}
          </aside>
        </div>

        {/* MOBILE PREVIEW TRADE SHEET (for NBA, BK Pro, BAL, Volleyball, EPL & other sports) */}
        <AnimatePresence>
          {sportsLeagueId !== 'rpl' &&
            sportsLeagueId !== 'all' &&
            nbaMobileSheetOpen &&
            !(isBackendMode && sportsLeagueId !== 'nba') &&
            !(isBackendMode && sportsLeagueId === 'nba' && !nbaSelection.backendGameId) && (
            <div className="fixed inset-0 z-50 flex items-end justify-center lg:hidden">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setNbaMobileSheetOpen(false)}
                className="glass-backdrop fixed inset-0"
              />
              <motion.div
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ type: 'spring', stiffness: 380, damping: 36 }}
                className="relative z-10 max-h-[88vh] w-full overflow-y-auto overscroll-contain pb-safe rounded-t-[20px] bg-[var(--surface)] shadow-2xl"
              >
                {(() => {
                  const ticketMarketId =
                    sportsLeagueId === 'nba' ? nbaSelection.backendMarketId : undefined;
                  const ticketMarket = ticketMarketId
                    ? state.markets.find((m) => m.id === ticketMarketId)
                    : undefined;
                  const pos = ticketMarketId ? getPosition(state, ticketMarketId) : null;
                  const prices = ticketMarket
                    ? getMarketPrices(state, ticketMarket, nbaSelection.side)
                    : null;
                  const bid = prices ? prices.sideBid : null;
                  const ask = prices ? prices.sideAsk : null;
                  return (
                <NbaTradeTicket
                  selection={nbaSelection}
                  comboLegs={nbaComboLegs}
                  availableCash={availableCash}
                  locale={locale}
                  isSheet
                  sampleDataOnly={sportsLeagueId !== 'nba'}
                  marketStatus={
                    sportsLeagueId === 'nba' && nbaSelection.backendMarketId
                      ? (state.markets.find((m) => m.id === nbaSelection.backendMarketId)?.status ??
                          backendNbaGames.find((g) => g.backendMarketId === nbaSelection.backendMarketId)?.marketStatus)
                      : undefined
                  }
                  heldYes={pos?.yes}
                  heldNo={pos?.no}
                  heldYesCostInclFee={(pos?.yesCostInclFee ?? pos?.yesCostTotal) ?? undefined}
                  heldNoCostInclFee={(pos?.noCostInclFee ?? pos?.noCostTotal) ?? undefined}
                  bestBid={bid}
                  bestAsk={ask}
                  onChangeSide={(side) => setNbaSelection((prev) => ({ ...prev, side }))}
                  onToggleComboLeg={(leg) =>
                    setNbaComboLegs((prev) =>
                      prev.some((l) => l.selectionId === leg.selectionId)
                        ? prev.filter((l) => l.selectionId !== leg.selectionId)
                        : [...prev, leg]
                    )
                  }
                  onRemoveComboLeg={(id) =>
                    setNbaComboLegs((prev) => prev.filter((l) => l.selectionId !== id))
                  }
                  onClearCombo={() => setNbaComboLegs([])}
                  onOpenComboBuilder={() => {
                    setNbaMobileSheetOpen(false);
                    setComboBuilderOpen(true);
                  }}
                  onSubmitOrder={(summary) => {
                    onNotify?.(summary);
                    setNbaMobileSheetOpen(false);
                  }}
                  onClose={() => setNbaMobileSheetOpen(false)}
                />
                  );
                })()}
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        <ComboBuilderModal
          open={comboBuilderOpen}
          onClose={() => setComboBuilderOpen(false)}
          state={state}
          locale={locale}
          comboLegs={nbaComboLegs}
          backendNbaGames={backendNbaGames}
          onChangeComboLegs={setNbaComboLegs}
          onNotify={onNotify}
        />
      </motion.div>
    );
  }

  // DEDICATED RWANDA PREVIEW HUBS (mock/preview mode only; backend mode renders live markets strictly)
  if (
    !isBackendMode &&
    !searchQuery.trim() &&
    (selectedCategory === 'Weather & farming' ||
      selectedCategory === 'Finance' ||
      selectedCategory === 'Companies')
  ) {
    const categoryLiveMarkets = state.markets.filter((m) => m.category === selectedCategory);
    const activeHubLiveMarket = hubLiveMarketId
      ? categoryLiveMarkets.find((m) => m.id === hubLiveMarketId) ?? null
      : null;

    const handleSelectPreviewOutcome = () => {
      // Sample-data hubs have trading disabled
    };

    const handleSelectLiveMarket = (market: Market, side: Side, openMobile = false) => {
      setHubLiveMarketId(market.id);
      setHubTicketSide(side);
      if (openMobile) setHubMobileSheetOpen(true);
    };

    return (
      <motion.div
        key={`hub-${selectedCategory}`}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -4 }}
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        className="pb-24 lg:pb-12"
      >
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_330px]">
          <div className="min-w-0">
            {selectedCategory === 'Weather & farming' && (
              <WeatherHubView
                state={state}
                locale={locale}
                liveMarkets={categoryLiveMarkets}
                selectedSelectionId={hubLiveMarketId ? '' : hubSelection.id}
                activeLiveMarketId={hubLiveMarketId}
                watchlistCount={watchlist.length}
                onSelectPreviewOutcome={handleSelectPreviewOutcome}
                onSelectLiveMarket={handleSelectLiveMarket}
                onOpenMarket={onOpenMarket}
                onSelectWatchlist={() => onSelectCategory('Watchlist')}
              />
            )}
            {selectedCategory === 'Finance' && (
              <FinanceHubView
                state={state}
                locale={locale}
                liveMarkets={categoryLiveMarkets}
                selectedSelectionId={hubLiveMarketId ? '' : hubSelection.id}
                activeLiveMarketId={hubLiveMarketId}
                watchlistCount={watchlist.length}
                onSelectPreviewOutcome={handleSelectPreviewOutcome}
                onSelectLiveMarket={handleSelectLiveMarket}
                onOpenMarket={onOpenMarket}
                onSelectWatchlist={() => onSelectCategory('Watchlist')}
              />
            )}
            {selectedCategory === 'Companies' && (
              <CompaniesHubView
                state={state}
                locale={locale}
                liveMarkets={categoryLiveMarkets}
                selectedSelectionId={hubLiveMarketId ? '' : hubSelection.id}
                activeLiveMarketId={hubLiveMarketId}
                watchlistCount={watchlist.length}
                onSelectPreviewOutcome={handleSelectPreviewOutcome}
                onSelectLiveMarket={handleSelectLiveMarket}
                onOpenMarket={onOpenMarket}
                onSelectWatchlist={() => onSelectCategory('Watchlist')}
              />
            )}
          </div>

          <aside className="hidden lg:sticky lg:top-[128px] lg:block lg:max-h-[calc(100vh-144px)] lg:overflow-y-auto lg:overscroll-contain lg:pr-1 lg:pb-2">
            {activeHubLiveMarket ? (
              <div className="space-y-3">
                <ComboLaunchButton
                  legCount={hubComboLegs.length}
                  onClick={() => setComboBuilderOpen(true)}
                />
                <BetTicket
                  state={state}
                  market={activeHubLiveMarket}
                  locale={locale}
                  initialSide={hubTicketSide}
                  onTrade={onTrade}
                />
              </div>
            ) : (
              <NbaTradeTicket
                selection={hubSelection}
                comboLegs={hubComboLegs}
                availableCash={availableCash}
                locale={locale}
                sampleDataOnly
                onChangeSide={() => {}}
                onOpenComboBuilder={() => setComboBuilderOpen(true)}
                onSubmitOrder={() => {}}
              />
            )}
          </aside>
        </div>

        {/* Mobile bottom sheet for live markets inside hubs */}
        <AnimatePresence>
          {activeHubLiveMarket && hubMobileSheetOpen && (
            <div className="fixed inset-0 z-50 flex items-end justify-center lg:hidden">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setHubMobileSheetOpen(false)}
                className="glass-backdrop fixed inset-0"
              />
              <motion.div
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ type: 'spring', stiffness: 380, damping: 36 }}
                className="relative z-10 max-h-[88vh] w-full overflow-y-auto overscroll-contain pb-safe rounded-t-[20px] bg-[var(--surface)] shadow-2xl"
              >
                <BetTicket
                  state={state}
                  market={activeHubLiveMarket}
                  locale={locale}
                  initialSide={hubTicketSide}
                  isSheet
                  onTrade={(res, s, isCashout) => {
                    onTrade(res, s, isCashout);
                    setHubMobileSheetOpen(false);
                  }}
                  onClose={() => setHubMobileSheetOpen(false)}
                />
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        <ComboBuilderModal
          open={comboBuilderOpen}
          onClose={() => setComboBuilderOpen(false)}
          state={state}
          locale={locale}
          comboLegs={hubComboLegs}
          backendNbaGames={backendNbaGames}
          onChangeComboLegs={setHubComboLegs}
          onNotify={onNotify}
        />
      </motion.div>
    );
  }

  // DISTINCT CATEGORY EXPLORER (Economy / Watchlist / Search)
  const headingText =
    searchQuery.trim() !== ''
      ? `"${searchQuery.trim()}"`
      : selectedCategory === 'Watchlist'
        ? translate(locale, 'kalshi.watchlist')
        : selectedCategory === 'All'
          ? translate(locale, 'category.all')
          : translate(locale, CATEGORY_LABELS[selectedCategory] ?? 'category.all');

  const categoryAllMarkets = activeCatConfig
    ? state.markets.filter((m) => m.category === activeCatConfig.id)
    : state.markets;

  const subHeadingText =
    activeSubFilter && activeSubFilter.id !== 'all'
      ? activeSubFilter.label[locale]
      : headingText;

  const isSubcategoryView = Boolean(activeSubFilter && activeSubFilter.id !== 'all');
  const quickChipConfig = activeCatConfig?.quickChip;

  return (
    <motion.div
      key={`explorer-${selectedCategory}`}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className="pb-24 lg:pb-12"
    >
      {/* Mobile icon sub-category strip */}
      {renderMobileSubStrip()}

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[220px_minmax(0,1fr)]">
        {/* CATEGORY-SPECIFIC LEFT RAIL */}
        <aside className="hidden space-y-5 lg:sticky lg:top-[128px] lg:block">
          {activeCatConfig ? (
            <CategoryLeftRail
              config={activeCatConfig}
              allCategoryMarkets={categoryAllMarkets}
              events={state.events}
              subFilterId={subFilterId}
              expandedSubParents={expandedSubParents}
              watchlistCount={watchlist.length}
              locale={locale}
              countGroupedEvents={countGroupedEvents}
              onSelectSubFilter={setSubFilterId}
              onToggleParent={(id) =>
                setExpandedSubParents((prev) => ({ ...prev, [id]: !prev[id] }))
              }
              onGoToSuggestions={onGoToSuggestions}
              onOpenWatchlist={() => onSelectCategory('Watchlist')}
            />
          ) : (
            <div className="space-y-0.5">
              {(
                [
                  'All',
                  'Watchlist',
                  'Economy',
                  'Sports',
                  'Culture',
                  'Weather & farming',
                  'Finance',
                  'Companies',
                  'Tech & business',
                ] as const
              ).map((cat) => {
                const active = selectedCategory === cat;
                const label =
                  cat === 'All'
                    ? translate(locale, 'category.all')
                    : cat === 'Watchlist'
                      ? translate(locale, 'kalshi.watchlist')
                      : translate(locale, CATEGORY_LABELS[cat]);
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => onSelectCategory(cat)}
                    className={`flex w-full items-center justify-between rounded-[8px] px-3 py-2 text-left text-xs transition-colors ${
                      active
                        ? 'bg-[var(--field)] font-extrabold text-[var(--primary)]'
                        : 'font-bold text-[var(--muted)] hover:bg-[var(--field)]/60 hover:text-[var(--text)]'
                    }`}
                  >
                    <span>{label}</span>
                    {cat === 'Watchlist' && <span className="tabular-nums">{watchlist.length}</span>}
                  </button>
                );
              })}
            </div>
          )}
        </aside>

        {/* Main Explorer Column */}
        <div className="min-w-0 space-y-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                {activeSubFilter && activeSubFilter.id !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setSubFilterId('all')}
                    className="text-xs font-bold text-[var(--muted)] hover:text-[var(--text)]"
                  >
                    {headingText} /
                  </button>
                )}
              </div>
              <h1 className="heading-tight text-[24px] leading-tight text-[var(--text)] sm:text-[28px]">
                {subHeadingText}
              </h1>
              <div className="mt-0.5 text-xs text-[var(--muted)]">
                {explorerGroups.length}{' '}
                {locale === 'en' && explorerGroups.length === 1
                  ? 'market'
                  : translate(locale, 'kalshi.marketsCount')}
                {searchQuery.trim() && (
                  <>
                    {' · '}
                    <button
                      type="button"
                      onClick={onClearSearch}
                      className="font-bold text-[var(--primary)] hover:underline"
                    >
                      {translate(locale, 'home.clearSearch')}
                    </button>
                  </>
                )}
              </div>
            </div>

            <CategoryFilterToolbar
              locale={locale}
              sort={sort}
              reverseSort={reverseSort}
              frequencyFilter={frequencyFilter}
              statusFilter={statusFilter}
              listView={listView}
              openMenu={openMenu}
              quickChip={
                quickChipConfig
                  ? {
                      label: quickChipConfig.label[locale],
                      active: subFilterId === quickChipConfig.subFilterId,
                      onClick: () =>
                        setSubFilterId(
                          subFilterId === quickChipConfig.subFilterId
                            ? 'all'
                            : quickChipConfig.subFilterId
                        ),
                    }
                  : undefined
              }
              onSetOpenMenu={setOpenMenu}
              onSelectSort={setSort}
              onToggleReverseSort={() => setReverseSort((v) => !v)}
              onSelectFrequency={setFrequencyFilter}
              onSelectStatus={setStatusFilter}
              onToggleListView={() => setListView((v) => !v)}
            />
          </div>

          {/* Mobile 2-row compact subcategory icon pill grid (non-Sports categories) */}
          {activeCatConfig && (
            <>
              <CategorySubtopicPillGrid
                items={activeCatConfig.subFilters.map((f) => ({
                  key: f.id,
                  label: f.label[locale],
                  count: countGroupedEvents(categoryAllMarkets.filter(f.match), state.events),
                }))}
                selectedKey={subFilterId}
                onSelect={(key) => setSubFilterId(key)}
              />
              {/* Tablet-only single row fallback (768px-1023px) */}
              <div className="relative hidden md:block lg:hidden">
                <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1 pr-6">
                  {activeCatConfig.subFilters.map((f) => {
                    const count = countGroupedEvents(categoryAllMarkets.filter(f.match), state.events);
                    const active = subFilterId === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setSubFilterId(f.id)}
                        className={`shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-bold transition-colors ${
                          active
                            ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)]'
                            : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        {f.label[locale]} ({count})
                      </button>
                    );
                  })}
                </div>
                <div className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-[var(--bg)] to-transparent" />
              </div>
            </>
          )}

          {/* Category Hero Carousel (landing page only; hidden when drilling into a subcategory) */}
          {!searchQuery.trim() &&
            !isSubcategoryView &&
            selectedCategory !== 'Watchlist' &&
            categorySlides.length > 0 && (
              <FeaturedCarousel
                state={state}
                slides={categorySlides}
                locale={locale}
                onOpenMarket={onOpenMarket}
                onQuickTrade={onQuickTrade}
              />
            )}

          {/* 2-Column Grid */}
          {explorerGroups.length === 0 ? (
            <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 py-14 text-center">
              {selectedCategory === 'Watchlist' && !watchlistLoading ? (
                <Star className="mx-auto mb-3 h-7 w-7 text-[var(--muted)]" />
              ) : null}
              <p className="text-sm font-medium text-[var(--muted)]">
                {selectedCategory === 'Watchlist' && watchlistLoading
                  ? 'Loading your watchlist…'
                  : selectedCategory === 'Watchlist'
                  ? translate(locale, 'kalshi.watchlistEmpty')
                  : translate(locale, 'home.noMatches')}
              </p>
              {!watchlistLoading && <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {selectedCategory !== 'Watchlist' && (
                  <button
                    type="button"
                    onClick={onGoToSuggestions}
                    className="inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-4 text-xs font-bold text-[var(--text)] hover:bg-[var(--field)]"
                  >
                    <MessageSquarePlus className="h-3.5 w-3.5 text-[var(--primary)]" />
                    <span>{translate(locale, 'sug.suggestInCategory')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onClearSearch();
                    onSelectCategory('All');
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-4 text-xs font-bold text-[var(--on-primary)]"
                >
                  <span>{translate(locale, 'portfolio.exploreMarkets')}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>}
            </div>
          ) : listView ? (
            <div className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
              {explorerGroups.map((grp) => (
                <MarketListRow
                  key={grp.key}
                  state={state}
                  market={grp.primaryMarket}
                  eventGroup={grp}
                  locale={locale}
                  viewMode={viewMode}
                  isWatched={grp.markets.some((m) => watchlist.includes(m.id))}
                  onToggleWatch={onToggleWatch}
                  onOpenMarket={onOpenMarket}
                  onQuickTrade={onQuickTrade}
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {explorerGroups.map((grp) => (
                <MarketCard
                  key={grp.key}
                  state={state}
                  market={grp.primaryMarket}
                  eventGroup={grp}
                  locale={locale}
                  viewMode={viewMode}
                  isWatched={grp.markets.some((m) => watchlist.includes(m.id))}
                  onToggleWatch={onToggleWatch}
                  onOpenMarket={onOpenMarket}
                  onQuickTrade={onQuickTrade}
                />
              ))}
            </div>
          )}

          {/* Bottom <Category> Odds & Guides directory (unified across all non-Sports categories) */}
          {activeCatConfig && !searchQuery.trim() && selectedCategory !== 'Watchlist' && (
            <CategoryGuidesSection
              categoryLabel={headingText}
              config={activeCatConfig}
              allCategoryMarkets={categoryAllMarkets}
              events={state.events}
              subFilterId={subFilterId}
              locale={locale}
              countGroupedEvents={countGroupedEvents}
              onSelectSubFilter={setSubFilterId}
              onGoToSuggestions={onGoToSuggestions}
            />
          )}
        </div>
      </div>

      <ComboBuilderModal
        open={comboBuilderOpen}
        onClose={() => setComboBuilderOpen(false)}
        state={state}
        locale={locale}
        comboLegs={nbaComboLegs}
        backendNbaGames={backendNbaGames}
        onChangeComboLegs={setNbaComboLegs}
        onNotify={onNotify}
      />
    </motion.div>
  );
};
