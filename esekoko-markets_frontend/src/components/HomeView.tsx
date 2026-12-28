import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Lock,
  MessageSquarePlus,
  Scale,
  ShieldCheck,
  Star,
  Wallet,
  X,
} from 'lucide-react';
import { getCategoryConfig, groupSubFilters } from '../categoryConfig';
import { getAvailableCash, getBestAsk, PAYOUT } from '../engine';
import {
  CATEGORY_LABELS,
  formatKigaliDate,
  formatNumber,
  translate,
  type Locale,
} from '../i18n';
import {
  CLUB_LOGOS,
  FEATURED_LEAGUES,
  LEAGUE_BY_ID,
  LEAGUE_MARKETS,
  SPORT_ACCORDION_GROUPS,
} from '../sports/leaguesData';
import { NBA_GAMES, NBA_SCOREBOARD_TICKER, NBA_TEAMS } from '../sports/nbaMockData';
import type { NbaComboLeg, NbaTicketSelection } from '../sports/nbaTypes';
import type { ExchangeState, Market, OrderResult, Side } from '../types';
import { BetTicket } from './BetTicket';
import { CategoryIcon } from './CategoryIcon';
import { FeaturedCarousel, type FeaturedSlide } from './FeaturedCarousel';
import { MarketCard, type DiscoveryViewMode } from './MarketCard';
import { LiveNbaCard, makeNbaGameSelection } from './nba/LiveNbaCard';
import { NbaGameDetailView } from './nba/NbaGameDetailView';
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

export type MarketSort = 'trending' | 'volume' | 'movers' | 'closing';

interface HomeViewProps {
  state: ExchangeState;
  locale: Locale;
  selectedCategory: string;
  searchQuery: string;
  viewMode: DiscoveryViewMode;
  watchlist: string[];
  liveFocusSeq?: number;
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
}

const SECTION_ORDER = ['Economy', 'Weather & farming', 'Finance', 'Companies', 'Sports'] as const;

function getDelta(m: Market): number {
  const first = m.history[0]?.yes ?? m.lastYesPrice;
  return m.lastYesPrice - first;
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
  liveFocusSeq = 0,
  onSelectCategory,
  onClearSearch,
  onSetViewMode,
  onToggleWatch,
  onOpenMarket,
  onQuickTrade,
  onTrade,
  onGoToWallet,
  onOpenDeposit,
  onGoToSuggestions,
  onOpenAuth,
  onNotify,
}) => {
  const [sort, setSort] = useState<MarketSort>('trending');
  const [subFilterId, setSubFilterId] = useState<string>('all');
  const [viewCardDismissed, setViewCardDismissed] = useState(false);
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);
  const [selectedSportsMarketId, setSelectedSportsMarketId] = useState<string | null>(null);
  const [sportsTicketSide, setSportsTicketSide] = useState<Side>('yes');

  const [sportsLeagueId, setSportsLeagueId] = useState<string>('rpl');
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

  // Selection state for Weather, Finance, and Companies hubs
  const [hubSelection, setHubSelection] = useState<NbaTicketSelection>(() =>
    makeWeatherMarketSelection(WEATHER_MARKETS[0], WEATHER_MARKETS[0].outcomes[0])
  );
  const [hubComboLegs, setHubComboLegs] = useState<NbaComboLeg[]>([]);
  const [hubLiveMarketId, setHubLiveMarketId] = useState<string | null>(null);
  const [hubTicketSide, setHubTicketSide] = useState<Side>('yes');
  const [hubMobileSheetOpen, setHubMobileSheetOpen] = useState(false);
  const skipNextCategoryResetRef = useRef(false);

  const availableCash = useMemo(() => getAvailableCash(state), [state]);

  // Helper to pre-select the first market when switching leagues
  const selectSportsLeague = (leagueId: string) => {
    setActiveNbaGameId(null);
    setSportsLeagueId(leagueId);
    setSubFilterId(leagueId);
    if (leagueId === 'nba') {
      const g = NBA_GAMES[0];
      const away = NBA_TEAMS[g.awayTeam];
      const home = NBA_TEAMS[g.homeTeam];
      setNbaSelection({
        id: `${g.id}:${away.code}`,
        kind: 'game',
        eventTitle: `${away.shortName} vs ${home.shortName}`,
        outcomeLabel: away.shortName,
        teamCode: away.code,
        logoSrc: `/assets/sports/nba/${away.code}.png`,
        color: away.primaryColor,
        yesProb: g.awayProb,
        subtitle: `${g.dateTimeLabel} · NBA`,
        side: 'yes',
      });
    } else if (leagueId !== 'rpl') {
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
    const g = NBA_GAMES.find((x) => x.id === gameId);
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
    const liveGame = NBA_GAMES.find((g) => g.status === 'live') ?? NBA_GAMES[0];
    if (liveGame) setNbaSelection(makeNbaGameSelection(liveGame, 'home'));
  }, [liveFocusSeq]);

  // Reset sub-filter and hub defaults when switching categories (unless jumping directly via a spotlight card)
  useEffect(() => {
    setSubFilterId('all');
    setHubLiveMarketId(null);
    if (skipNextCategoryResetRef.current) {
      skipNextCategoryResetRef.current = false;
      return;
    }
    setActiveNbaGameId(null);
    if (selectedCategory === 'Sports') setSportsLeagueId('rpl');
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
    const slides: FeaturedSlide[] = [];
    const featuredEvents = state.events.filter((e) => e.featured);
    for (const ev of featuredEvents) {
      const evMarkets = ev.marketIds
        .map((id) => state.markets.find((m) => m.id === id))
        .filter((m): m is Market => Boolean(m));
      if (evMarkets.length > 0) {
        slides.push({
          id: `ev_${ev.id}`,
          event: ev,
          markets: evMarkets,
          primaryMarket: evMarkets[0],
        });
      }
    }
    const topSingles = state.markets
      .filter((m) => !m.eventId)
      .sort((a, b) => b.volumeContracts - a.volumeContracts)
      .slice(0, 3);
    for (const m of topSingles) {
      slides.push({ id: `m_${m.id}`, markets: [m], primaryMarket: m });
    }
    return slides;
  }, [state.events, state.markets]);

  const categorySlides = useMemo<FeaturedSlide[]>(() => {
    if (selectedCategory === 'All' || selectedCategory === 'Watchlist') return allSlides;
    const catSingles = state.markets
      .filter((m) => m.category === selectedCategory && !m.eventId)
      .sort((a, b) => b.volumeContracts - a.volumeContracts)
      .map((m) => ({ id: `m_${m.id}`, markets: [m], primaryMarket: m }));
    const matchingEvents = allSlides.filter((s) => s.primaryMarket.category === selectedCategory);
    return matchingEvents.length > 0 ? matchingEvents : catSingles;
  }, [allSlides, selectedCategory, state.markets]);

  const trendingMarkets = useMemo(
    () =>
      [...state.markets]
        .sort((a, b) => {
          const ra = a.trendingRank ?? 99;
          const rb = b.trendingRank ?? 99;
          if (ra !== rb) return ra - rb;
          return b.volumeContracts - a.volumeContracts;
        })
        .slice(0, 4),
    [state.markets]
  );

  const topMovers = useMemo(
    () =>
      [...state.markets]
        .sort((a, b) => Math.abs(getDelta(b)) - Math.abs(getDelta(a)))
        .slice(0, 3),
    [state.markets]
  );

  const highestVolume = useMemo(
    () =>
      [...state.markets]
        .sort((a, b) => b.volumeContracts - a.volumeContracts)
        .slice(0, 3),
    [state.markets]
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
      if (!q) return true;
      return (
        m.title.en.toLowerCase().includes(q) ||
        m.title.rw.toLowerCase().includes(q) ||
        m.title.fr.toLowerCase().includes(q) ||
        m.source.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sort === 'volume') return b.volumeContracts - a.volumeContracts;
      if (sort === 'movers') return Math.abs(getDelta(b)) - Math.abs(getDelta(a));
      if (sort === 'closing') return a.closesAt - b.closesAt;
      const ra = a.trendingRank ?? 99;
      const rb = b.trendingRank ?? 99;
      if (ra !== rb) return ra - rb;
      return b.volumeContracts - a.volumeContracts;
    });
  }, [state.markets, selectedCategory, activeCatConfig, activeSubFilter, searchQuery, watchlist, sort]);

  const getEventBundle = (m: Market) => {
    if (!m.eventId) return { event: undefined, eventMarkets: undefined };
    const ev = state.events.find((e) => e.id === m.eventId);
    if (!ev) return { event: undefined, eventMarkets: undefined };
    const evMarkets = ev.marketIds
      .map((id) => state.markets.find((x) => x.id === id))
      .filter((x): x is Market => Boolean(x));
    return { event: ev, eventMarkets: evMarkets };
  };

  // Selected Sports market for right-rail inline ticket
  const sportsMarkets = useMemo(
    () => state.markets.filter((m) => m.category === 'Sports'),
    [state.markets]
  );
  const activeSportsMarket =
    sportsMarkets.find((m) => m.id === selectedSportsMarketId) ??
    explorerMarkets[0] ??
    sportsMarkets[0];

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
            {NBA_GAMES.some((g) => g.status === 'live') && (
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <h2 className="heading-tight text-lg text-[var(--text)]">Happening now</h2>
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.04em] text-[#EF4444]">
                      <span className="relative flex h-2 w-2">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#EF4444] opacity-75" />
                        <span className="relative inline-flex h-2 w-2 rounded-full bg-[#EF4444]" />
                      </span>
                      <span>LIVE</span>
                    </span>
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
                  {NBA_GAMES.filter((g) => g.status === 'live').map((game) => (
                    <LiveNbaCard
                      key={game.id}
                      game={game}
                      onOpenGame={openNbaGameDetail}
                    />
                  ))}
                </div>
              </section>
            )}

            {SECTION_ORDER.map((cat) => {
              const rawMarkets = state.markets.filter((m) => m.category === cat);
              if (rawMarkets.length === 0) return null;

              const seenEvents = new Set<string>();
              const sectionItems: Market[] = [];
              for (const m of rawMarkets) {
                if (m.eventId) {
                  if (seenEvents.has(m.eventId)) continue;
                  seenEvents.add(m.eventId);
                }
                sectionItems.push(m);
              }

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
              if (cat === 'Finance') {
                for (const fm of FINANCE_MARKETS.slice(0, sectionItems.length % 2 === 1 ? 3 : 2)) {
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
              } else if (cat === 'Companies') {
                const picks = [
                  COMPANIES_MARKETS[0], // REG Energy
                  COMPANIES_MARKETS[7], // BK Group
                  COMPANIES_MARKETS[11], // MTN Rwanda
                ].filter(Boolean);
                for (const cm of picks.slice(0, sectionItems.length % 2 === 1 ? 3 : 2)) {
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
              } else if (cat === 'Sports') {
                const picks = [
                  LEAGUE_MARKETS.find((l) => l.leagueId === 'bk-pro'),
                  LEAGUE_MARKETS.find((l) => l.leagueId === 'bal'),
                  LEAGUE_MARKETS.find((l) => l.leagueId === 'epl'),
                ].filter((x): x is NonNullable<typeof x> => Boolean(x));
                for (const lm of picks.slice(0, sectionItems.length % 2 === 1 ? 3 : 2)) {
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
              const totalCount = rawMarkets.length + spotlights.length;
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
                    {sectionItems.map((m) => {
                      const bundle = getEventBundle(m);
                      return (
                        <MarketCard
                          key={m.id}
                          state={state}
                          market={m}
                          event={bundle.event}
                          eventMarkets={bundle.eventMarkets}
                          locale={locale}
                          viewMode={viewMode}
                          isWatched={watchlist.includes(m.id)}
                          onToggleWatch={onToggleWatch}
                          onOpenMarket={onOpenMarket}
                          onQuickTrade={onQuickTrade}
                        />
                      );
                    })}

                    {spotlights.map((sp) => (
                      <article
                        key={sp.id}
                        onClick={sp.onClick}
                        className="group flex h-full cursor-pointer flex-col justify-between rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4 transition-colors hover:border-[var(--muted)]/55"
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
                            RWF {formatNumber(sp.volumeContracts, locale)} {translate(locale, 'kalshi.volShort')}
                          </span>
                          <span className="font-bold text-[var(--primary)]">Explore →</span>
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

            {!viewCardDismissed && (
              <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xs font-extrabold text-[var(--text)]">
                    {translate(locale, 'kalshi.customizeView')}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setViewCardDismissed(true)}
                    aria-label="Hide view switcher"
                    className="text-[var(--muted)] hover:text-[var(--text)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-1 rounded-[8px] bg-[var(--field)] p-1">
                  <button
                    type="button"
                    onClick={() => onSetViewMode('prediction')}
                    className={`h-8 rounded-[6px] text-xs font-bold transition-colors ${
                      viewMode === 'prediction'
                        ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {translate(locale, 'kalshi.modePrediction')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetViewMode('trader')}
                    className={`h-8 rounded-[6px] text-xs font-bold transition-colors ${
                      viewMode === 'trader'
                        ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {translate(locale, 'kalshi.modeTrader')}
                  </button>
                </div>
                <p className="mt-2.5 text-[11px] leading-relaxed text-[var(--muted)]">
                  {viewMode === 'prediction'
                    ? translate(locale, 'kalshi.modePredictionDesc')
                    : translate(locale, 'kalshi.modeTraderDesc')}
                </p>
              </div>
            )}

            <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
              <h2 className="text-sm font-extrabold text-[var(--text)]">
                {translate(locale, 'home.trendingNow')}
              </h2>
              <div className="mt-2 divide-y divide-[var(--line)]/70">
                {trendingMarkets.map((m) => {
                  const d = getDelta(m);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onOpenMarket(m)}
                      className="group flex w-full items-start justify-between gap-3 py-2.5 text-left"
                    >
                      <div className="min-w-0">
                        <div className="line-clamp-2 text-xs font-bold leading-snug text-[var(--text)] group-hover:underline">
                          {m.shortLabel ? `${m.shortLabel[locale]} · ` : ''}
                          {m.title[locale]}
                        </div>
                        <div className="mt-0.5 text-[10px] text-[var(--muted)]">{m.source}</div>
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <div className="text-xs font-extrabold text-[var(--text)]">
                          {m.lastYesPrice}%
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
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onOpenMarket(m)}
                      className="group flex w-full items-start justify-between gap-3 py-2.5 text-left"
                    >
                      <div className="line-clamp-2 min-w-0 text-xs font-bold leading-snug text-[var(--text)] group-hover:underline">
                        {m.shortLabel ? `${m.shortLabel[locale]} · ` : ''}
                        {m.title[locale]}
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <div className="text-xs font-extrabold text-[var(--text)]">
                          {m.lastYesPrice}%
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
                {highestVolume.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onOpenMarket(m)}
                    className="group flex w-full items-start justify-between gap-3 py-2.5 text-left"
                  >
                    <div className="min-w-0">
                      <div className="line-clamp-2 text-xs font-bold leading-snug text-[var(--text)] group-hover:underline">
                        {m.shortLabel ? `${m.shortLabel[locale]} · ` : ''}
                        {m.title[locale]}
                      </div>
                      <div className="mt-0.5 text-[10px] tabular-nums text-[var(--muted)]">
                        {formatNumber(m.volumeContracts, locale)} {translate(locale, 'kalshi.volShort')}
                      </div>
                    </div>
                    <span className="shrink-0 text-xs font-extrabold tabular-nums text-[var(--text)]">
                      {m.lastYesPrice}%
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </aside>
        </div>
      </motion.div>
    );
  }

  // DISTINCT SPORTS 3-COLUMN HUB (Kalshi image_452a789e.png structure!)
  if (selectedCategory === 'Sports' && !searchQuery.trim() && activeCatConfig) {
    const groups = groupSubFilters(activeCatConfig.subFilters);
    const yesWord = translate(locale, 'answer.yes');
    const noWord = translate(locale, 'answer.no');
    const rplEvent = state.events.find((e) => e.category === 'Sports');
    const rplMarkets = rplEvent
      ? rplEvent.marketIds
          .map((id) => state.markets.find((m) => m.id === id))
          .filter((m): m is Market => Boolean(m))
      : sportsMarkets;

    const isGameDetailView = sportsLeagueId === 'nba' && Boolean(activeNbaGameId);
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
        </div>
        )}

        {/* Top Horizontal Sports Ticker Strip (hidden on game detail to match Kalshi) */}
        {!isGameDetailView && (
        <div className="no-scrollbar mb-6 flex gap-3 overflow-x-auto pb-1">
          {NBA_SCOREBOARD_TICKER.map((item) => {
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
                  item.status === 'live'
                    ? {
                        backgroundImage:
                          'radial-gradient(180px 90px at 0% 0%, rgba(239, 68, 68, 0.14), transparent 72%)',
                      }
                    : undefined
                }
                className={`min-w-[205px] shrink-0 rounded-[12px] border px-3.5 py-2.5 text-left transition-colors ${
                  isActive
                    ? 'border-[var(--primary)] bg-[var(--surface)]'
                    : item.status === 'live'
                      ? 'border-[var(--line)] bg-[var(--surface)] hover:border-[#EF4444]/45'
                      : 'border-[var(--line)] bg-[var(--surface)] hover:border-[var(--muted)]/55'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--muted)]">
                  <span>
                    <strong className="text-[var(--text)]">{item.league}</strong> ·{' '}
                    {item.groupMeta}
                  </span>
                  {item.status === 'live' ? (
                    <span className="inline-flex items-center gap-1.5 text-[#EF4444]">
                      <span className="relative flex h-1.5 w-1.5 shrink-0">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#EF4444] opacity-75" />
                        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-[#EF4444]" />
                      </span>
                      LIVE
                    </span>
                  ) : (
                    <span className="truncate">{item.timeOrStatus}</span>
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
                      ? sportsMarkets.length
                      : league.id === 'nba'
                        ? NBA_GAMES.length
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

            {/* ALL OTHER SPORTS (Expandable accordions matching screenshot) */}
            <div className="border-t border-[var(--line)] pt-4">
              <div className="mb-1.5 px-2.5 text-[11px] font-extrabold uppercase tracking-[0.05em] text-[var(--muted)]">
                All sports
              </div>
              <div className="space-y-1">
                {SPORT_ACCORDION_GROUPS.map((grp) => {
                  const isExpanded = Boolean(expandedSports[grp.sport]);
                  const grpCount = grp.leagueIds.reduce((acc, lid) => {
                    if (lid === 'rpl') return acc + sportsMarkets.length;
                    if (lid === 'nba') return acc + NBA_GAMES.length;
                    return acc + LEAGUE_MARKETS.filter((m) => m.leagueId === lid).length;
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
                                ? sportsMarkets.length
                                : lid === 'nba'
                                  ? NBA_GAMES.length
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
              <NbaGameDetailView
                gameId={activeNbaGameId}
                locale={locale}
                traderHandle={state.user.name}
                selectedSelectionId={nbaSelection.id}
                onSelectOutcome={(sel, openMobile) => {
                  setNbaSelection(sel);
                  if (openMobile) setNbaMobileSheetOpen(true);
                }}
                onOpenGame={openNbaGameDetail}
                onBack={() => setActiveNbaGameId(null)}
                onNotify={onNotify}
              />
            ) : (
              <NbaHubView
                selectedSelectionId={nbaSelection.id}
                onSelectOutcome={(sel, openMobile) => {
                  setNbaSelection(sel);
                  if (openMobile) setNbaMobileSheetOpen(true);
                }}
                onOpenGame={openNbaGameDetail}
                onNotify={onNotify}
              />
            )
          ) : sportsLeagueId !== 'rpl' ? (
            <LeagueHubView
              leagueId={sportsLeagueId}
              selectedSelectionId={nbaSelection.id}
              onSelectOutcome={(sel, openMobile) => {
                setNbaSelection(sel);
                if (openMobile) setNbaMobileSheetOpen(true);
              }}
            />
          ) : (
            <div className="min-w-0 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <SportsLogo
                    src="/assets/sports/leagues/rpl.png"
                    alt="Rwanda Premier League"
                    fallbackCode="RPL"
                    color="#00875F"
                    pad
                    size="lg"
                    rounded="square"
                  />
                  <div>
                    <h1 className="heading-tight text-2xl text-[var(--text)] sm:text-[28px]">
                      Rwanda Premier League
                    </h1>
                    <div className="text-xs font-medium text-[var(--muted)]">
                      Rwanda · Live exchange markets
                    </div>
                  </div>
                </div>
                <select
                  aria-label={translate(locale, 'kalshi.sortBy')}
                  value={sort}
                  onChange={(e) => setSort(e.target.value as MarketSort)}
                  className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] focus:outline-none"
                >
                  <option value="trending">{translate(locale, 'home.trendingNow')}</option>
                  <option value="volume">{translate(locale, 'kalshi.highestVolume')}</option>
                  <option value="movers">{translate(locale, 'kalshi.topMovers')}</option>
                  <option value="closing">{translate(locale, 'kalshi.closingSoon')}</option>
                </select>
              </div>

              {/* Interactive Rwanda Premier League Outcome Board (real club crests!) */}
              {sportsMarkets.length === 0 ? (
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
                <section className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
                  <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3.5">
                    <div className="flex min-w-0 items-center gap-3">
                      <SportsLogo
                        src="/assets/sports/leagues/ferwafa.jpg"
                        alt="FERWAFA"
                        fallbackCode="RPL"
                        color="#00875F"
                        pad
                        size="md"
                        rounded="square"
                      />
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => onOpenMarket(sportsMarkets[0])}
                          className="truncate text-left text-base font-extrabold text-[var(--text)] hover:underline"
                        >
                          {rplEvent ? rplEvent.title[locale] : translate(locale, 'category.sports')}
                        </button>
                        <div className="text-[11px] font-medium text-[var(--muted)]">
                          {rplMarkets[0]?.source} · {formatKigaliDate(rplMarkets[0]?.closesAt ?? Date.now(), locale)}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="divide-y divide-[var(--line)]">
                    {sportsMarkets.map((m, idx) => {
                      const selected = activeSportsMarket?.id === m.id;
                      const yAsk = getBestAsk(state, m.id, 'yes');
                      const nAsk = getBestAsk(state, m.id, 'no');
                      const barColor =
                        m.seriesColor ??
                        (idx === 0
                          ? 'var(--series-1)'
                          : idx === 1
                            ? 'var(--series-2)'
                            : 'var(--series-3)');
                      const lowerName = (m.shortLabel?.en ?? m.title.en).toLowerCase();
                      const clubLogo = lowerName.includes('apr')
                        ? CLUB_LOGOS.apr
                        : lowerName.includes('rayon')
                          ? CLUB_LOGOS.rayon
                          : undefined;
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
                              alt={m.shortLabel ? m.shortLabel[locale] : m.title[locale]}
                              fallbackCode={(m.shortLabel?.en ?? m.title.en).slice(0, 3)}
                              color={barColor}
                              pad={clubLogo?.pad}
                              size="md"
                            />
                            <div className="min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenMarket(m);
                                }}
                                className="truncate text-left text-sm font-extrabold text-[var(--text)] hover:underline"
                              >
                                {m.shortLabel ? m.shortLabel[locale] : m.title[locale]}
                              </button>
                              <div className="mt-1.5 h-[3px] w-full max-w-[240px] overflow-hidden rounded-full bg-[var(--field)]">
                                <div
                                  className="h-full rounded-full"
                                  style={{
                                    width: `${Math.max(4, m.lastYesPrice)}%`,
                                    backgroundColor: barColor,
                                  }}
                                />
                              </div>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-2">
                            <span className="hidden text-xs font-medium tabular-nums text-[var(--muted)] sm:inline">
                              {formatMult(yAsk)}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedSportsMarketId(m.id);
                                setSportsTicketSide('yes');
                                if (window.innerWidth < 1024) onQuickTrade(m, 'yes');
                              }}
                              className="flex h-8 min-w-[72px] items-center justify-center gap-1 rounded-[7px] bg-[var(--yes-bg)] px-2.5 text-xs font-extrabold tabular-nums text-[var(--yes)] hover:bg-[var(--yes-bg-hover)]"
                            >
                              <span>{yesWord}</span>
                              <span>{yAsk}</span>
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedSportsMarketId(m.id);
                                setSportsTicketSide('no');
                                if (window.innerWidth < 1024) onQuickTrade(m, 'no');
                              }}
                              className="flex h-8 min-w-[72px] items-center justify-center gap-1 rounded-[7px] bg-[var(--no-bg)] px-2.5 text-xs font-extrabold tabular-nums text-[var(--no)] hover:bg-[var(--no-bg-hover)]"
                            >
                              <span>{noWord}</span>
                              <span>{nAsk}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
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
          )}

          {/* RIGHT-RAIL INLINE BET TICKET */}
          <aside className={`hidden lg:sticky lg:block ${isGameDetailView ? 'lg:top-[124px]' : 'lg:top-[128px]'}`}>
            {sportsLeagueId !== 'rpl' ? (
              <NbaTradeTicket
                selection={nbaSelection}
                comboLegs={nbaComboLegs}
                availableCash={availableCash}
                locale={locale}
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
                onSubmitOrder={(summary) => onNotify?.(summary)}
              />
            ) : (
              activeSportsMarket && (
                <BetTicket
                  state={state}
                  market={activeSportsMarket}
                  locale={locale}
                  initialSide={sportsTicketSide}
                  onTrade={onTrade}
                />
              )
            )}
          </aside>
        </div>

        {/* MOBILE PREVIEW TRADE SHEET (for NBA, BK Pro, BAL, Volleyball, EPL & other sports) */}
        <AnimatePresence>
          {sportsLeagueId !== 'rpl' && nbaMobileSheetOpen && (
            <div className="fixed inset-0 z-50 flex items-end justify-center lg:hidden">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setNbaMobileSheetOpen(false)}
                className="fixed inset-0 bg-[#08140F]/55 backdrop-blur-[2px]"
              />
              <motion.div
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ type: 'spring', stiffness: 380, damping: 36 }}
                className="relative z-10 max-h-[88vh] w-full overflow-y-auto rounded-t-[20px] bg-[var(--surface)] shadow-2xl"
              >
                <NbaTradeTicket
                  selection={nbaSelection}
                  comboLegs={nbaComboLegs}
                  availableCash={availableCash}
                  locale={locale}
                  isSheet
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
                  onSubmitOrder={(summary) => {
                    onNotify?.(summary);
                    setNbaMobileSheetOpen(false);
                  }}
                  onClose={() => setNbaMobileSheetOpen(false)}
                />
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </motion.div>
    );
  }

  // DEDICATED RWANDA HUBS: Weather & farming (Rwandan cities), Finance (BNR/RSE/MoMo), Companies (Rwandan sectors)
  if (
    !searchQuery.trim() &&
    (selectedCategory === 'Weather & farming' ||
      selectedCategory === 'Finance' ||
      selectedCategory === 'Companies')
  ) {
    const categoryLiveMarkets = state.markets.filter((m) => m.category === selectedCategory);
    const activeHubLiveMarket = hubLiveMarketId
      ? categoryLiveMarkets.find((m) => m.id === hubLiveMarketId) ?? null
      : null;

    const handleSelectPreviewOutcome = (
      selection: NbaTicketSelection,
      openMobileSheet?: boolean
    ) => {
      setHubLiveMarketId(null);
      setHubSelection(selection);
      if (openMobileSheet) setHubMobileSheetOpen(true);
    };

    const handleSelectLiveMarket = (market: Market, side: Side, openMobile?: boolean) => {
      setHubLiveMarketId(market.id);
      setHubTicketSide(side);
      if (openMobile) onQuickTrade(market, side);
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

          <aside className="hidden lg:sticky lg:top-[128px] lg:block">
            {activeHubLiveMarket ? (
              <BetTicket
                state={state}
                market={activeHubLiveMarket}
                locale={locale}
                initialSide={hubTicketSide}
                onTrade={onTrade}
              />
            ) : (
              <NbaTradeTicket
                selection={hubSelection}
                comboLegs={hubComboLegs}
                availableCash={availableCash}
                locale={locale}
                onChangeSide={(side) => setHubSelection((prev) => ({ ...prev, side }))}
                onToggleComboLeg={(leg) =>
                  setHubComboLegs((prev) =>
                    prev.some((l) => l.selectionId === leg.selectionId)
                      ? prev.filter((l) => l.selectionId !== leg.selectionId)
                      : [...prev, leg]
                  )
                }
                onRemoveComboLeg={(id) =>
                  setHubComboLegs((prev) => prev.filter((l) => l.selectionId !== id))
                }
                onClearCombo={() => setHubComboLegs([])}
                onSubmitOrder={(summary) => onNotify?.(summary)}
              />
            )}
          </aside>
        </div>

        {/* Mobile bottom sheet for preview contracts */}
        <AnimatePresence>
          {!activeHubLiveMarket && hubMobileSheetOpen && (
            <div className="fixed inset-0 z-50 flex items-end justify-center lg:hidden">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setHubMobileSheetOpen(false)}
                className="fixed inset-0 bg-[#08140F]/55 backdrop-blur-[2px]"
              />
              <motion.div
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ type: 'spring', stiffness: 380, damping: 36 }}
                className="relative z-10 max-h-[88vh] w-full overflow-y-auto rounded-t-[20px] bg-[var(--surface)] shadow-2xl"
              >
                <NbaTradeTicket
                  selection={hubSelection}
                  comboLegs={hubComboLegs}
                  availableCash={availableCash}
                  locale={locale}
                  isSheet
                  onChangeSide={(side) => setHubSelection((prev) => ({ ...prev, side }))}
                  onToggleComboLeg={(leg) =>
                    setHubComboLegs((prev) =>
                      prev.some((l) => l.selectionId === leg.selectionId)
                        ? prev.filter((l) => l.selectionId !== leg.selectionId)
                        : [...prev, leg]
                    )
                  }
                  onRemoveComboLeg={(id) =>
                    setHubComboLegs((prev) => prev.filter((l) => l.selectionId !== id))
                  }
                  onClearCombo={() => setHubComboLegs([])}
                  onSubmitOrder={(summary) => {
                    onNotify?.(summary);
                    setHubMobileSheetOpen(false);
                  }}
                  onClose={() => setHubMobileSheetOpen(false)}
                />
              </motion.div>
            </div>
          )}
        </AnimatePresence>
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

  const groupedFilters = activeCatConfig ? groupSubFilters(activeCatConfig.subFilters) : [];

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
            <>
              {groupedFilters.map((grp) => (
                <div key={grp.title.en}>
                  <div className="px-3 text-[11px] font-extrabold uppercase tracking-[0.05em] text-[var(--muted)]">
                    {grp.title[locale]}
                  </div>
                  <div className="mt-1.5 space-y-0.5">
                    {grp.items.map((item) => {
                      const Icon = item.icon;
                      const count = categoryAllMarkets.filter(item.match).length;
                      const active = subFilterId === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setSubFilterId(item.id)}
                          className={`flex w-full items-center justify-between gap-2 rounded-[8px] px-3 py-2 text-left text-xs transition-colors ${
                            active
                              ? 'bg-[var(--field)] font-extrabold text-[var(--primary)]'
                              : 'font-bold text-[var(--text)]/80 hover:bg-[var(--field)]/60 hover:text-[var(--text)]'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <Icon className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">{item.label[locale]}</span>
                          </span>
                          <span className="text-[11px] tabular-nums text-[var(--muted)]">{count}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              {/* Contextual link unique to each market type */}
              <div className="border-t border-[var(--line)] pt-4">
                <button
                  type="button"
                  onClick={onGoToSuggestions}
                  className="flex w-full items-center gap-2 rounded-[8px] px-3 py-2 text-left text-xs font-bold text-[var(--primary)] transition-colors hover:bg-[var(--field)]/60"
                >
                  <MessageSquarePlus className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{translate(locale, 'nav.suggest')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSelectCategory('Watchlist')}
                  className="mt-0.5 flex w-full items-center justify-between rounded-[8px] px-3 py-2 text-xs font-bold text-[var(--muted)] hover:bg-[var(--field)]/60 hover:text-[var(--text)]"
                >
                  <span className="flex items-center gap-2">
                    <Star className="h-3.5 w-3.5" />
                    <span>{translate(locale, 'kalshi.watchlist')}</span>
                  </span>
                  <span className="tabular-nums">{watchlist.length}</span>
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-0.5">
              {(['All', 'Watchlist', 'Economy', 'Sports', 'Weather & farming', 'Finance', 'Companies'] as const).map((cat) => {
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
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="heading-tight text-2xl text-[var(--text)] sm:text-[28px]">
                {headingText}
              </h1>
              <div className="mt-0.5 text-xs text-[var(--muted)]">
                {explorerMarkets.length} {translate(locale, 'kalshi.marketsCount')}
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

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-[8px] bg-[var(--field)] p-0.5">
                <button
                  type="button"
                  onClick={() => onSetViewMode('prediction')}
                  className={`h-8 rounded-[6px] px-2.5 text-xs font-bold transition-colors ${
                    viewMode === 'prediction'
                      ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm'
                      : 'text-[var(--muted)]'
                  }`}
                >
                  {translate(locale, 'kalshi.modePrediction')}
                </button>
                <button
                  type="button"
                  onClick={() => onSetViewMode('trader')}
                  className={`h-8 rounded-[6px] px-2.5 text-xs font-bold transition-colors ${
                    viewMode === 'trader'
                      ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm'
                      : 'text-[var(--muted)]'
                  }`}
                >
                  {translate(locale, 'kalshi.modeTrader')}
                </button>
              </div>

              <select
                aria-label={translate(locale, 'kalshi.sortBy')}
                value={sort}
                onChange={(e) => setSort(e.target.value as MarketSort)}
                className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] focus:outline-none"
              >
                <option value="trending">{translate(locale, 'home.trendingNow')}</option>
                <option value="volume">{translate(locale, 'kalshi.highestVolume')}</option>
                <option value="movers">{translate(locale, 'kalshi.topMovers')}</option>
                <option value="closing">{translate(locale, 'kalshi.closingSoon')}</option>
              </select>
            </div>
          </div>

          {/* Horizontal sub-filter chips (mobile/tablet only; desktop uses left rail) */}
          {activeCatConfig && (
            <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1 lg:hidden">
              {activeCatConfig.subFilters.map((f) => {
                const count = categoryAllMarkets.filter(f.match).length;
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
          )}

          {/* Weather & farming top highlight cards strip (like Kalshi's Weather city cards!) */}
          {selectedCategory === 'Weather & farming' && !searchQuery.trim() && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {categoryAllMarkets.map((wm) => (
                <button
                  key={wm.id}
                  type="button"
                  onClick={() => onOpenMarket(wm)}
                  className="flex items-center justify-between gap-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface-subtle)] p-4 text-left transition-colors hover:border-[var(--muted)]/55"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold text-[#C97A10] dark:text-[#F0A342]">
                      {wm.source}
                    </div>
                    <div className="mt-0.5 line-clamp-2 text-sm font-extrabold text-[var(--text)]">
                      {wm.title[locale]}
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--muted)]">
                      {formatKigaliDate(wm.closesAt, locale)}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="heading-tight text-2xl tabular-nums text-[var(--text)]">
                      {wm.lastYesPrice}%
                    </div>
                    <div className="text-[10px] font-bold text-[var(--yes)]">
                      {translate(locale, 'answer.yes')}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* Category Hero Carousel (skip when Weather highlight strip already shows all <=2 markets) */}
          {!searchQuery.trim() &&
            selectedCategory !== 'Watchlist' &&
            categorySlides.length > 0 &&
            !(selectedCategory === 'Weather & farming' && categoryAllMarkets.length <= 2) && (
              <FeaturedCarousel
                state={state}
                slides={categorySlides}
                locale={locale}
                onOpenMarket={onOpenMarket}
                onQuickTrade={onQuickTrade}
              />
            )}

          {/* 2-Column Grid */}
          {explorerMarkets.length === 0 ? (
            <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 py-14 text-center">
              {selectedCategory === 'Watchlist' ? (
                <Star className="mx-auto mb-3 h-7 w-7 text-[var(--muted)]" />
              ) : null}
              <p className="text-sm font-medium text-[var(--muted)]">
                {selectedCategory === 'Watchlist'
                  ? translate(locale, 'kalshi.watchlistEmpty')
                  : translate(locale, 'home.noMatches')}
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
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
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {explorerMarkets.map((m) => (
                <MarketCard
                  key={m.id}
                  state={state}
                  market={m}
                  locale={locale}
                  viewMode={viewMode}
                  isWatched={watchlist.includes(m.id)}
                  onToggleWatch={onToggleWatch}
                  onOpenMarket={onOpenMarket}
                  onQuickTrade={onQuickTrade}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
};
