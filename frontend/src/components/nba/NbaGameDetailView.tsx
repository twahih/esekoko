import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  BarChart2,
  Bookmark,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Heart,
  Info,
  ListFilter,
  MessageCircle,
  MoreHorizontal,
  Plus,
  Search,
  Share2,
  ShieldAlert,
  Star,
  Upload,
} from 'lucide-react';
import { PAYOUT } from '../../shared/stateSelectors';
import { formatKigaliDate, formatKigaliTime, formatVolumeContracts, translate, type Locale } from '../../i18n';
import { getTimeZoneShortLabel } from '../../utils/time';
import { useOptionalBackendBridge } from '../../api/ExchangeServicesContext';
import {
  buildFallbackNbaGameFromMarket,
  getTeamDisplayMeta,
  mapBackendNbaGame,
} from '../../sports/nbaBackendBridge';
import {
  getNbaGameDetail,
  NBA_DAY_SECTIONS,
  NBA_GAMES,
} from '../../sports/nbaMockData';
import type {
  NbaGame,
  NbaScheduleDayKey,
  NbaSocialComment,
  NbaTicketSelection,
} from '../../sports/nbaTypes';
import type { MarketGovernanceDetail } from '../../api/contracts';
import type { Market, Side } from '../../types';
import { filterHistoryByTimeframe, type ChartTimeframe } from '../StepLineChart';
import { ComboDiamondIcon } from '../ComboLaunchButton';
import { UnifiedMarketHeader } from '../market/UnifiedMarketHeader';
import { UnifiedMatchupStrip } from '../market/UnifiedMatchupStrip';
import { UnifiedMarketChart } from '../market/UnifiedMarketChart';
import { KalshiOrderBookDrawer } from '../market/KalshiOrderBookDrawer';
import { SportsLogo } from '../sports/SportsLogo';
import { SocialFeed } from '../social/SocialFeed';
import { useScrollChrome } from '../mobile/MobileScrollChrome';
import { OutcomeDetailSheet, type OutcomeSheetTab } from '../mobile/OutcomeDetailSheet';
import {
  MobileKalshiTradeSheet,
  type MobileTradeEntryMode,
} from '../mobile/MobileKalshiTradeSheet';
import { buildOrderResultConfig, useOptionalFeedback } from '../feedback';
import type {
  AttachablePositionOption,
  SocialActivityItem,
  SocialHubTab,
  SocialPost,
} from '../../social/socialTypes';
import { makeNbaGameSelection } from './LiveNbaCard';
import { NbaTeamBadge } from './NbaTeamBadge';
import { ContextStoriesPanel } from '../../discovery/ContextStoriesPanel';
import { getDiscoveryCopy } from '../../discovery/predictionMath';
import type { ExchangeServices } from '../../api/services';

interface NbaGameDetailViewProps {
  gameId: string;
  locale: Locale;
  traderHandle: string;
  viewerId?: string;
  isSignedIn?: boolean;
  selectedSelectionId: string;
  backendGames?: NbaGame[];
  linkedMarket?: Market;
  isWatched?: boolean;
  activeAlertCount?: number;
  userYesQty?: number;
  userNoQty?: number;
  onToggleWatch?: () => void;
  onOpenAlertModal?: () => void;
  onSelectOutcome: (selection: NbaTicketSelection, openMobileSheet?: boolean) => void;
  onOpenGame: (gameId: string) => void;
  onBack: () => void;
  onNotify?: (msg: string) => void;
  onOpenHelp?: () => void;
  onRequestMarket?: () => void;
  onOpenSocialHub?: (tab: SocialHubTab) => void;
  onOpenMarketById?: (marketId: string, label?: string) => void;
  positions?: AttachablePositionOption[];
  availableCash?: number;
  onOpenComboBuilder?: () => void;
  onShare?: () => void;
  services?: ExchangeServices;
  onOpenStory?: (storyId: number) => void;
}

// High-contrast, distinct chart line colors matching Kalshi's crisp pairing
const TEAM_CHART_COLORS: Record<string, string> = {
  BKN: 'var(--text)',
  NYK: '#F58426',
  DEN: '#6E93D6',
  IND: '#FDBB30',
  WAS: '#6FA8FF',
  CLE: '#E5484D',
  BOS: '#2EE6A6',
  LAL: '#FDB927',
  GSW: '#3B82F6',
  MIL: '#34D399',
  MIA: '#F43F5E',
  PHI: '#60A5FA',
  CHI: '#EF4444',
  DET: '#60A5FA',
  TOR: '#F43F5E',
  ATL: '#EF4444',
  SAS: 'var(--text)',
  PHX: '#F97316',
  OKC: '#38BDF8',
  HOU: '#EF4444',
  DAL: '#60A5FA',
  MEM: '#93B4E8',
  MIN: '#38BDF8',
  NOP: '#EAB308',
  SAC: '#A78BFA',
  UTA: '#2DD4BF',
  CHA: '#22D3EE',
  ORL: '#3B82F6',
  POR: '#F43F5E',
  LAC: '#60A5FA',
};

function getPairChartColors(awayCode: string, homeCode: string): [string, string] {
  const c1 = TEAM_CHART_COLORS[awayCode] ?? '#94A3B8';
  let c2 = TEAM_CHART_COLORS[homeCode] ?? '#F59E0B';
  if (c1 === c2) {
    c2 = c1 === 'var(--text)' ? '#F58426' : '#2EE6A6';
  }
  return [c1, c2];
}

const YES_BTN_CLASS =
  'h-8 min-w-[82px] rounded-[8px] border border-[#00875F]/35 bg-[#00875F]/10 px-3 text-xs font-extrabold tabular-nums text-[#007A52] transition-colors hover:border-[#00875F] hover:bg-[#00875F]/18 dark:border-[#00A870]/45 dark:bg-[#00A870]/12 dark:text-[#2EE6A6] dark:hover:border-[#00A870] dark:hover:bg-[#00A870]/22 whitespace-nowrap';

const NO_BTN_CLASS =
  'h-8 min-w-[82px] rounded-[8px] border border-[#D92D20]/30 bg-[#D92D20]/8 px-3 text-xs font-extrabold tabular-nums text-[#B42318] transition-colors hover:border-[#D92D20] hover:bg-[#D92D20]/15 dark:border-[#EF4444]/40 dark:bg-[#EF4444]/10 dark:text-[#F87171] dark:hover:border-[#EF4444] dark:hover:bg-[#EF4444]/20 whitespace-nowrap';

function formatMult(price: number): string {
  if (price <= 0) return '—';
  const m = PAYOUT / price;
  return `${m >= 10 ? m.toFixed(1) : m.toFixed(2)}x`;
}

function buildTicker(gameId: string, awayCode: string, homeCode: string, timestampMs?: number) {
  let dateTag = '';
  if (timestampMs && Number.isFinite(timestampMs) && timestampMs > 0) {
    const d = new Date(timestampMs);
    const yy = String(d.getUTCFullYear()).slice(-2);
    const mon = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }).toUpperCase();
    const dd = String(d.getUTCDate()).padStart(2, '0');
    dateTag = `${yy}${mon}${dd}`;
  }
  const suffix = gameId.replace(/^(nba-|be-)/i, '').toUpperCase().replace(/-/g, '');
  const eventCode = `ESKNBA-${dateTag}${awayCode}${homeCode}`;
  return {
    series: 'ESKNBA',
    event: eventCode,
    market: `${eventCode}-${homeCode || suffix}`,
  };
}

export const NbaGameDetailView: React.FC<NbaGameDetailViewProps> = ({
  gameId,
  locale,
  traderHandle,
  viewerId = 'guest',
  isSignedIn = true,
  selectedSelectionId,
  backendGames,
  linkedMarket,
  isWatched,
  activeAlertCount = 0,
  userYesQty = 0,
  userNoQty = 0,
  onToggleWatch,
  onOpenAlertModal,
  onSelectOutcome,
  onOpenGame,
  onBack,
  onNotify,
  onOpenHelp,
  onRequestMarket,
  onOpenSocialHub,
  onOpenMarketById,
  positions = [],
  availableCash = 0,
  onOpenComboBuilder,
  onShare,
  services,
  onOpenStory,
}) => {
  const bridge = useOptionalBackendBridge();
  const feedback = useOptionalFeedback();
  const isBackendMode = bridge?.services.core.kind === 'backend';
  const { pushFocusedDetail, isCollapsedDetail, chromeVisible } = useScrollChrome();

  // Hide global mobile header, category strip, search pill, and 5-tab dock on NBA matchup detail
  React.useEffect(() => {
    return pushFocusedDetail();
  }, [pushFocusedDetail]);

  const [mobileOutcomeSheet, setMobileOutcomeSheet] = useState<{
    open: boolean;
    teamSide: 'away' | 'home';
    tab: OutcomeSheetTab;
  }>({ open: false, teamSide: 'away', tab: 'book' });

  const [mobileTradeSheet, setMobileTradeSheet] = useState<{
    open: boolean;
    teamSide: 'away' | 'home';
    displaySide: Side;
  }>({ open: false, teamSide: 'away', displaySide: 'yes' });
  const [mobileTradeSubmitting, setMobileTradeSubmitting] = useState(false);
  const [mobileTradeError, setMobileTradeError] = useState<string | null>(null);

  const initialBackendFallback = useMemo(() => {
    if (backendGames && backendGames.length > 0) {
      const match = backendGames.find(
        (g) => g.id === gameId || `be-${g.backendGameId}` === gameId
      );
      if (match) return match;
    }
    if (!isBackendMode) return null;
    if (gameId.startsWith('be-mkt-') && linkedMarket) {
      return buildFallbackNbaGameFromMarket(linkedMarket);
    }
    return null;
  }, [backendGames, gameId, isBackendMode, linkedMarket]);

  const [liveBackendGame, setLiveBackendGame] = useState<NbaGame | null>(
    () => initialBackendFallback
  );
  const [marketDetail, setMarketDetail] = useState<MarketGovernanceDetail | null>(null);
  const [bookRefreshTick, setBookRefreshTick] = useState(0);
  const [expandedTeamSide, setExpandedTeamSide] = useState<'away' | 'home' | null>(null);
  const [backendLoadState, setBackendLoadState] = useState<'idle' | 'loading' | 'loaded' | 'error'>(
    () => (initialBackendFallback ? 'loaded' : 'idle')
  );
  const [backendLoadError, setBackendLoadError] = useState<string | null>(null);
  const prevGameIdRef = React.useRef<string>(gameId);
  const prevDetailMarketIdRef = React.useRef<string | undefined>(undefined);
  const linkedMarketRef = React.useRef(linkedMarket);
  const initialFallbackRef = React.useRef(initialBackendFallback);
  linkedMarketRef.current = linkedMarket;
  initialFallbackRef.current = initialBackendFallback;

  // Only reset cached game/book detail when navigating to a different gameId
  React.useEffect(() => {
    if (prevGameIdRef.current !== gameId) {
      prevGameIdRef.current = gameId;
      setLiveBackendGame(initialFallbackRef.current);
      setMarketDetail(null);
      setBackendLoadError(null);
    }
  }, [gameId]);

  // Keep synthesized fallback game in sync when linkedMarket updates in be-mkt-* mode
  React.useEffect(() => {
    if (!isBackendMode || !gameId.startsWith('be-mkt-') || !linkedMarket) return;
    const synthesized = buildFallbackNbaGameFromMarket(linkedMarket);
    if (synthesized) {
      setLiveBackendGame(synthesized);
      setBackendLoadState('loaded');
    }
  }, [gameId, isBackendMode, linkedMarket]);

  React.useEffect(() => {
    if (!isBackendMode || !bridge) {
      setBackendLoadState('idle');
      return;
    }
    const fallback = initialFallbackRef.current;
    const currentLinked = linkedMarketRef.current;
    if (gameId.startsWith('be-mkt-') && currentLinked) {
      const synthesized = fallback ?? buildFallbackNbaGameFromMarket(currentLinked);
      if (synthesized) {
        setLiveBackendGame(synthesized);
        setBackendLoadState('loaded');
        return;
      }
    }
    const rawNumeric = gameId.startsWith('be-') ? gameId.slice(3) : gameId;
    const numericId = Number(rawNumeric);
    if (!Number.isInteger(numericId) || numericId <= 0) {
      if (fallback) {
        setLiveBackendGame(fallback);
        setBackendLoadState('loaded');
      } else {
        setBackendLoadState('error');
        setBackendLoadError('This NBA game is not linked to a backend game record.');
      }
      return;
    }

    let active = true;
    if (!fallback) {
      setBackendLoadState('loading');
    }
    void bridge.services.core
      .getNbaGame(numericId)
      .then((res) => {
        if (!active) return;
        if (res.ok && res.data && res.data.market) {
          setLiveBackendGame(mapBackendNbaGame(res.data));
          setBackendLoadState('loaded');
        } else if (linkedMarketRef.current) {
          const synth = buildFallbackNbaGameFromMarket(linkedMarketRef.current);
          if (synth) {
            setLiveBackendGame(synth);
            setBackendLoadState('loaded');
            return;
          }
          setBackendLoadState('error');
          setBackendLoadError(res.error || 'Game not found on the backend.');
        } else {
          setBackendLoadState('error');
          setBackendLoadError(res.error || 'Game not found on the backend.');
        }
      })
      .catch(() => {
        if (!active) return;
        setBackendLoadState('error');
        setBackendLoadError('Could not reach the backend NBA feed.');
      });
    return () => {
      active = false;
    };
  }, [gameId, isBackendMode, bridge]);

  const resolvedBackendMarketId = liveBackendGame?.backendMarketId ?? linkedMarket?.id;

  React.useEffect(() => {
    const onOrderUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ marketId?: string; marketIds?: string[] }>).detail;
      if (
        !detail ||
        !resolvedBackendMarketId ||
        detail.marketId === resolvedBackendMarketId ||
        (Array.isArray(detail.marketIds) && detail.marketIds.includes(resolvedBackendMarketId))
      ) {
        setBookRefreshTick((t) => t + 1);
      }
    };
    window.addEventListener('esekoko:order-updated', onOrderUpdated);
    return () => window.removeEventListener('esekoko:order-updated', onOrderUpdated);
  }, [resolvedBackendMarketId]);

  const marketSnapshotKey = [
    resolvedBackendMarketId ?? '',
    linkedMarket?.volumeContracts ?? '',
    linkedMarket?.humanVolumeContracts ?? '',
    linkedMarket?.lastYesPrice ?? '',
    linkedMarket?.bestYesBid ?? '',
    linkedMarket?.bestNoBid ?? '',
    linkedMarket?.askYes ?? '',
    linkedMarket?.askNo ?? '',
  ].join('|');

  React.useEffect(() => {
    if (!isBackendMode || !bridge || !resolvedBackendMarketId) {
      prevDetailMarketIdRef.current = undefined;
      setMarketDetail(null);
      return;
    }
    if (prevDetailMarketIdRef.current !== resolvedBackendMarketId) {
      prevDetailMarketIdRef.current = resolvedBackendMarketId;
      setMarketDetail(null);
    }
    let active = true;
    void bridge.services.core
      .getMarketDetail(resolvedBackendMarketId)
      .then((res) => {
        if (active && res.ok && res.data) {
          setMarketDetail(res.data);
        }
      })
      .catch(() => {
        // ignore optional order book detail error
      });
    return () => {
      active = false;
    };
  }, [isBackendMode, bridge, resolvedBackendMarketId, marketSnapshotKey, bookRefreshTick]);

  const baseDetail = useMemo(
    () => getNbaGameDetail(gameId, liveBackendGame ?? undefined),
    [gameId, liveBackendGame]
  );

  const detail = useMemo(() => {
    if (!liveBackendGame) return baseDetail;

    const rawHistory =
      (marketDetail?.history && marketDetail.history.length > 0 ? marketDetail.history : null) ??
      (linkedMarket?.history && linkedMarket.history.length > 0 ? linkedMarket.history : null) ??
      [];

    const nextHomeHistory = rawHistory;
    const nextAwayHistory = nextHomeHistory.map((pt) => ({
      ts: pt.ts,
      yes: Math.max(1, Math.min(99, 100 - pt.yes)),
    }));

    return {
      ...baseDetail,
      game: liveBackendGame,
      awayHistory: nextAwayHistory,
      homeHistory: nextHomeHistory,
    };
  }, [baseDetail, isBackendMode, liveBackendGame, marketDetail, linkedMarket]);

  const { game } = detail;
  const away = getTeamDisplayMeta(game.awayTeam);
  const home = getTeamDisplayMeta(game.homeTeam);

  const isLive = game.status === 'live';
  const [timeframe, setTimeframe] = useState<ChartTimeframe>(isLive ? 'LIVE' : 'ALL');
  const [sortAsc, setSortAsc] = useState(false);

  const [openAccordions, setOpenAccordions] = useState<Record<string, boolean>>({
    rules: true,
    meetings: false,
    timeline: true,
    insider: false,
  });

  const [rulesTeamSide, setRulesTeamSide] = useState<'home' | 'away'>('home');
  const [showAllRelated, setShowAllRelated] = useState(false);
  const [watched, setWatched] = useState(false);

  // Schedule switcher popover triggered by the calendar icon button
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleDay, setScheduleDay] = useState<NbaScheduleDayKey>(game.dayKey);
  const [scheduleQuery, setScheduleQuery] = useState('');
  const [scheduleStatus, setScheduleStatus] = useState<'all' | 'live' | 'upcoming' | 'final'>('all');

  const [liveChatOpen, setLiveChatOpen] = useState(false);

  const socialRef = useRef<HTMLDivElement>(null);
  const commentInputRef = useRef<HTMLInputElement>(null);
  const scheduleRef = useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    setScheduleDay(detail.game.dayKey);
    setTimeframe(detail.game.status === 'live' ? 'LIVE' : 'ALL');
    setExpandedTeamSide(null);
  }, [detail.game.id, detail.game.dayKey, detail.game.status]);

  React.useEffect(() => {
    if (!scheduleOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (scheduleRef.current && !scheduleRef.current.contains(e.target as Node)) {
        setScheduleOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setScheduleOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [scheduleOpen]);

  const schedulePool = isBackendMode ? backendGames ?? [] : NBA_GAMES;

  const scheduleDaySections = useMemo(() => {
    if (!isBackendMode) {
      return NBA_DAY_SECTIONS;
    }
    if (!backendGames || backendGames.length === 0) {
      return [];
    }
    const map = new Map<string, { key: string; label: string; sortTs: number }>();
    for (const g of backendGames) {
      const key = g.dayKey || 'today';
      const ts = g.startTimestampMs ?? Number.MAX_SAFE_INTEGER;
      const prev = map.get(key);
      if (prev) {
        prev.sortTs = Math.min(prev.sortTs, ts);
      } else {
        map.set(key, {
          key,
          label: g.tipoffHeading || g.dayLabel || key,
          sortTs: ts,
        });
      }
    }
    return Array.from(map.values())
      .sort((a, b) => a.sortTs - b.sortTs)
      .map(({ key, label }) => ({ key, label }));
  }, [isBackendMode, backendGames]);

  const scheduleDayIndex = Math.max(
    0,
    scheduleDaySections.findIndex((d) => d.key === scheduleDay)
  );
  const formatDayHeading = (dayKey: NbaScheduleDayKey): string => {
    if (!isBackendMode) {
      if (dayKey === 'today') return 'Sun, Dec 27';
      if (dayKey === 'tomorrow') return 'Mon, Dec 28';
    }
    return scheduleDaySections.find((d) => d.key === dayKey)?.label ?? 'Schedule';
  };
  const scheduleGames = useMemo(() => {
    const q = scheduleQuery.trim().toLowerCase();
    return schedulePool.filter((g) => {
      if (scheduleDaySections.some((d) => d.key === scheduleDay) && g.dayKey !== scheduleDay) {
        return false;
      }
      if (scheduleStatus !== 'all' && g.status !== scheduleStatus) return false;
      if (!q) return true;
      const aw = getTeamDisplayMeta(g.awayTeam);
      const hm = getTeamDisplayMeta(g.homeTeam);
      return (
        aw.name.toLowerCase().includes(q) ||
        aw.city.toLowerCase().includes(q) ||
        aw.code.toLowerCase().includes(q) ||
        hm.name.toLowerCase().includes(q) ||
        hm.city.toLowerCase().includes(q) ||
        hm.code.toLowerCase().includes(q)
      );
    });
  }, [schedulePool, scheduleDaySections, scheduleDay, scheduleQuery, scheduleStatus]);

  if (!away || !home) return null;

  const [awayColor, homeColor] = getPairChartColors(away.code, home.code);
  const ticker = buildTicker(
    game.id,
    away.code,
    home.code,
    game.startTimestampMs ?? linkedMarket?.closesAt
  );

  const anchorEndMs = liveBackendGame
    ? Date.now()
    : Math.max(
        detail.awayHistory[detail.awayHistory.length - 1]?.ts ?? 0,
        detail.homeHistory[detail.homeHistory.length - 1]?.ts ?? 0
      );
  const startCandidates = [
    marketDetail?.openAt ?? null,
    linkedMarket?.openAt ?? null,
    marketDetail?.createdAt ?? null,
    linkedMarket?.createdAt ?? null,
    detail.homeHistory[0]?.ts ?? null,
    detail.awayHistory[0]?.ts ?? null,
  ].filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0);
  const anchorStartMs = startCandidates.length > 0 ? Math.min(...startCandidates) : undefined;

  const liveHomeProb = liveBackendGame
    ? (liveBackendGame.hasLiveQuote ? game.homeProb : null)
    : undefined;
  const liveAwayProb = liveBackendGame
    ? (liveBackendGame.hasLiveQuote ? game.awayProb : null)
    : undefined;

  const filteredAwayHistory = filterHistoryByTimeframe(
    detail.awayHistory,
    timeframe,
    {
      anchorStartMs,
      anchorEndMs: anchorEndMs > 0 ? anchorEndMs : undefined,
      currentPrice: liveAwayProb,
    }
  );
  const filteredHomeHistory = filterHistoryByTimeframe(
    detail.homeHistory,
    timeframe,
    {
      anchorStartMs,
      anchorEndMs: anchorEndMs > 0 ? anchorEndMs : undefined,
      currentPrice: liveHomeProb,
    }
  );

  const awayDeltaDisplay =
    filteredAwayHistory.length >= 2
      ? Math.round(
          filteredAwayHistory[filteredAwayHistory.length - 1].yes - filteredAwayHistory[0].yes
        )
      : (game.awayDelta ?? 0);
  const homeDeltaDisplay =
    filteredHomeHistory.length >= 2
      ? Math.round(
          filteredHomeHistory[filteredHomeHistory.length - 1].yes - filteredHomeHistory[0].yes
        )
      : (game.homeDelta ?? 0);

  const chartSeries = [
    {
      id: `${game.id}-away-series`,
      label: away.code,
      color: awayColor,
      points: filteredAwayHistory,
    },
    {
      id: `${game.id}-home-series`,
      label: home.code,
      color: homeColor,
      points: filteredHomeHistory,
    },
  ];

  const selectMoneyline = (
    teamSide: 'away' | 'home',
    actionSide: 'yes' | 'no',
    prefill?: { price: number; action?: 'buy' | 'sell' }
  ) => {
    const baseSel = makeNbaGameSelection(game, teamSide, actionSide);
    onSelectOutcome(
      prefill
        ? {
            ...baseSel,
            prefillLimit: {
              price: prefill.price,
              side: baseSel.side,
              action: prefill.action,
              seq: Date.now(),
            },
          }
        : baseSel,
      !prefill && window.innerWidth < 1024
    );
  };

  const handleDownloadSnapshot = () => {
    try {
      const payload = {
        exported_at: new Date().toISOString(),
        game: {
          id: game.id,
          away: away.shortName,
          home: home.shortName,
          status: game.status,
          away_prob: game.awayProb,
          home_prob: game.homeProb,
          volume_contracts: game.volumeContracts,
        },
        book: marketDetail?.fullBook ?? marketDetail?.book ?? null,
        recent_trades: marketDetail?.recentTrades ?? [],
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${away.code}-${home.code}-snapshot.json`.toLowerCase();
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onNotify?.('Exported NBA matchup snapshot');
    } catch {
      onNotify?.('Could not export snapshot');
    }
  };

  const toggleAcc = (key: string) => {
    setOpenAccordions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const relatedGames = schedulePool.filter((g) => g.id !== game.id).slice(
    0,
    showAllRelated ? 6 : 3
  );

  const moneylineRows = [
    { team: away, teamSide: 'away' as const, prob: game.awayProb, delta: game.awayDelta },
    { team: home, teamSide: 'home' as const, prob: game.homeProb, delta: game.homeDelta },
  ];
  const orderedMoneyline = sortAsc
    ? [...moneylineRows].sort((a, b) => b.prob - a.prob)
    : moneylineRows;

  const nbaSeedPosts: SocialPost[] = useMemo(
    () =>
      isBackendMode
        ? []
        : detail.socialComments.map((c: NbaSocialComment, idx: number) => ({
            id: `nba-${game.id}-${c.id}`,
            targetType: 'nba_game',
            targetId: String(game.id),
            targetTitle: `${away.code} vs ${home.code}`,
            parentId: null,
            authorId: `u-nba-${c.author.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
            authorHandle: c.author,
            body: c.body,
            positions: c.positionTag
              ? [{ marketId: String(game.id), label: c.positionTag.label, side: c.positionTag.side }]
              : [],
            status: 'active',
            likesCount: c.likes,
            replyCount: c.replies?.length ?? 0,
            likedByMe: false,
            savedByMe: false,
            createdAt: Date.now() - (idx + 1) * 18 * 60_000,
            replies: (c.replies ?? []).map((r, rIdx) => ({
              id: `nba-${game.id}-${r.id}`,
              targetType: 'nba_game',
              targetId: String(game.id),
              parentId: `nba-${game.id}-${c.id}`,
              authorId: `u-nba-${r.author.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
              authorHandle: r.author,
              body: r.body,
              positions: [],
              status: 'active',
              likesCount: 0,
              replyCount: 0,
              likedByMe: false,
              savedByMe: false,
              createdAt: Date.now() - (idx * 60 + rIdx + 1) * 60_000,
              replies: [],
            })),
          })),
    [away.code, detail.socialComments, game.id, home.code, isBackendMode]
  );

  const nbaActivityItems: SocialActivityItem[] = useMemo(
    () =>
      isBackendMode
        ? []
        : detail.activityTape.map((act, idx) => ({
            id: act.id,
            marketId: String(game.id),
            title: `${away.code} vs ${home.code} · ${act.outcomeLabel}`,
            side: act.side,
            contracts: act.contracts,
            priceRwf: act.priceCents,
            amountRwf: act.contracts * act.priceCents,
            createdAt: Date.now() - (idx + 1) * 4 * 60_000,
            trader: act.trader,
          })),
    [away.code, detail.activityTape, game.id, home.code, isBackendMode]
  );

  if (isBackendMode && !liveBackendGame) {
    return (
      <div className="min-w-0 space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 py-12 text-center">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.05em] text-[var(--primary)] hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to NBA</span>
        </button>
        <p className="text-sm font-semibold text-[var(--text)]">
          {backendLoadState === 'loading' || backendLoadState === 'idle'
            ? 'Loading NBA game from the backend…'
            : 'NBA game unavailable'}
        </p>
        <p className="text-xs text-[var(--muted)]">
          {backendLoadError ||
            'Sample game scores, volume, and trader activity are disabled in backend mode.'}
        </p>
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-6 pb-32 md:pb-6">
      {/* MOBILE COLLAPSED STICKY HEADER (shows on scroll down, matches Kalshi 2.38.53 PM) */}
      <div
        className={`glass-bar fixed left-0 right-0 top-0 z-30 border-b border-[var(--line)] px-3 pb-2 pt-safe transition-transform duration-200 md:hidden ${
          isCollapsedDetail ? 'translate-y-0' : '-translate-y-full pointer-events-none'
        }`}
        aria-hidden={!isCollapsedDetail}
        data-testid="nba-collapsed-header"
      >
        <div className="flex h-[48px] items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to NBA"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--text)] active:bg-[var(--field)]"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <span className="min-w-0 flex-1 truncate text-center text-[15px] font-extrabold text-[var(--text)]">
            {away.shortName} vs {home.shortName}
          </span>
          <button
            type="button"
            onClick={() => {
              if (onShare) onShare();
              else onNotify?.('Matchup link copied');
            }}
            aria-label="Share"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--text)] active:bg-[var(--field)]"
          >
            <Share2 className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-1 flex items-center justify-between px-2 text-xs font-extrabold tabular-nums">
          <div className="flex items-center gap-2">
            <NbaTeamBadge teamCode={away.code} size="sm" />
            <div>
              <div className="text-[11px] leading-none text-[var(--text)]">{away.code}</div>
              <div className="mt-0.5 text-[12px] leading-none" style={{ color: awayColor }}>
                {game.awayProb}%
              </div>
            </div>
          </div>
          <div className="text-center text-[11px] font-semibold text-[var(--muted)]">
            {isLive ? (
              <span className="font-extrabold text-[#EF4444]">LIVE {game.livePeriod ?? ''}</span>
            ) : (
              <div>{game.tipoffHeading ?? game.tipoffTimeLabel ?? game.dateTimeLabel}</div>
            )}
          </div>
          <div className="flex items-center gap-2 text-right">
            <div>
              <div className="text-[11px] leading-none text-[var(--text)]">{home.code}</div>
              <div className="mt-0.5 text-[12px] leading-none" style={{ color: homeColor }}>
                {game.homeProb}%
              </div>
            </div>
            <NbaTeamBadge teamCode={home.code} size="sm" />
          </div>
        </div>
      </div>

      {/* MOBILE TOP SIBLING-GAMES TICKER STRIP (matches Kalshi 2.38.35 PM) */}
      {schedulePool.length > 1 && (
        <div
          className="-mx-4 overflow-x-auto px-4 pb-2 pt-safe no-scrollbar md:hidden"
          data-testid="nba-mobile-ticker-strip"
        >
          <div className="flex gap-2">
            {schedulePool.slice(0, 12).map((g) => {
              const gAw = getTeamDisplayMeta(g.awayTeam);
              const gHm = getTeamDisplayMeta(g.homeTeam);
              const isAct = g.id === game.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => onOpenGame(g.id)}
                  className={`flex w-[144px] shrink-0 flex-col gap-1 rounded-[12px] border px-2.5 py-2 text-left transition-colors ${
                    isAct
                      ? 'border-[var(--primary)] bg-[var(--surface-subtle)]'
                      : 'border-[var(--line)] bg-[var(--surface)]/70'
                  }`}
                >
                  <div className="truncate text-[10px] font-semibold text-[var(--muted)]">
                    {g.status === 'live' ? (
                      <span className="font-extrabold text-[#EF4444]">LIVE · {g.livePeriod ?? ''}</span>
                    ) : (
                      g.tipoffTimeLabel ?? g.dateTimeLabel
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-1 text-xs font-extrabold tabular-nums">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <NbaTeamBadge teamCode={gAw.code} size="xs" />
                      <span className="truncate text-[var(--text)]">{gAw.code}</span>
                    </span>
                    <span className="text-[var(--text)]">{g.awayProb}%</span>
                  </div>
                  <div className="flex items-center justify-between gap-1 text-xs font-extrabold tabular-nums">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <NbaTeamBadge teamCode={gHm.code} size="xs" />
                      <span className="truncate text-[var(--text)]">{gHm.code}</span>
                    </span>
                    <span className="text-[var(--text)]">{g.homeProb}%</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* MOBILE FOCUSED ACTION BAR + TITLE (no global header, no category strip) */}
      <div className="space-y-2 md:hidden">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to NBA"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--text)] active:bg-[var(--field)]"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (onToggleWatch) onToggleWatch();
                else {
                  setWatched((w) => !w);
                  onNotify?.(watched ? 'Removed from watchlist' : 'Added to watchlist');
                }
              }}
              aria-label={(isWatched ?? watched) ? 'Remove from watchlist' : 'Add to watchlist'}
              className={`flex h-10 w-10 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface-subtle)] active:bg-[var(--field)] ${
                (isWatched ?? watched) ? 'text-[var(--primary)]' : 'text-[var(--text)]'
              }`}
            >
              <Star className={`h-4 w-4 ${(isWatched ?? watched) ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => {
                if (onShare) onShare();
                else onNotify?.('Matchup link copied');
              }}
              aria-label="Share"
              className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--text)] active:bg-[var(--field)]"
            >
              <Share2 className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="text-center">
          <div className="text-[11px] font-extrabold uppercase tracking-[0.08em] text-[var(--muted)]">
            NBA
          </div>
          <h1 className="mt-0.5 text-[24px] font-extrabold leading-tight tracking-[-0.025em] text-[var(--text)]">
            {away.shortName} vs {home.shortName}
          </h1>
        </div>
      </div>

      {/* Desktop Unified Kalshi/NBA Header */}
      <div className="hidden md:block">
      <UnifiedMarketHeader
        logo={
          <SportsLogo
            src="/assets/sports/leagues/nba.png"
            alt="NBA"
            fallbackCode="NBA"
            color="#1D428A"
            size="lg"
            rounded="square"
          />
        }
        backLabel="NBA"
        backTitle="Back to NBA games"
        title={`${away.shortName} vs ${home.shortName}`}
        subtitle={game.venue ? <span>{game.venue}</span> : undefined}
        onBack={onBack}
        onCalendarClick={() => setScheduleOpen((open) => !open)}
        calendarTitle="Schedule & games"
        calendarExpanded={scheduleOpen}
        calendarHasPopup
        calendarContainerRef={scheduleRef}
        calendarPopover={
          scheduleOpen ? (
            <div
              role="dialog"
              aria-label="NBA schedule"
              className="glass-popover fixed inset-x-3 top-[120px] z-50 overflow-hidden rounded-[16px] sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[368px]"
            >
              {/* Month & Today header */}
              <div className="relative flex items-center justify-center border-b border-[var(--line)]/60 px-4 py-3">
                <span className="inline-flex items-center gap-1 text-sm font-extrabold text-[var(--text)]">
                  <span>
                    {new Date(game.startTimestampMs ?? Date.now()).toLocaleDateString(undefined, {
                      month: 'long',
                      year: 'numeric',
                    })}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 text-[var(--muted)]" />
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setScheduleDay('today');
                    setScheduleStatus('all');
                    setScheduleQuery('');
                  }}
                  className="absolute right-4 text-xs font-extrabold text-[var(--primary)] hover:underline"
                >
                  Today
                </button>
              </div>

              {/* Controls: Date stepper + Search + Status filter */}
              <div className="space-y-2.5 px-3.5 pb-2.5 pt-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={scheduleDayIndex <= 0}
                    onClick={() =>
                      setScheduleDay(scheduleDaySections[Math.max(0, scheduleDayIndex - 1)].key)
                    }
                    aria-label="Previous day"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] text-[var(--muted)] transition-colors hover:bg-[var(--field)] hover:text-[var(--text)] disabled:opacity-30"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <div className="relative flex-1">
                    <select
                      aria-label="Select game day"
                      value={scheduleDay}
                      onChange={(e) => setScheduleDay(e.target.value as NbaScheduleDayKey)}
                      className="h-9 w-full appearance-none rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] pl-3 pr-8 text-center text-xs font-bold text-[var(--text)] focus:outline-none"
                    >
                      {scheduleDaySections.map((d) => (
                        <option key={d.key} value={d.key}>
                          {formatDayHeading(d.key)}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
                  </div>
                  <button
                    type="button"
                    disabled={scheduleDayIndex >= scheduleDaySections.length - 1}
                    onClick={() =>
                      setScheduleDay(
                        scheduleDaySections[
                          Math.min(scheduleDaySections.length - 1, scheduleDayIndex + 1)
                        ].key
                      )
                    }
                    aria-label="Next day"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] text-[var(--muted)] transition-colors hover:bg-[var(--field)] hover:text-[var(--text)] disabled:opacity-30"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative min-w-0 flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
                    <input
                      type="search"
                      value={scheduleQuery}
                      onChange={(e) => setScheduleQuery(e.target.value)}
                      placeholder="Search"
                      className="h-9 w-full rounded-full border border-[var(--line)] bg-transparent pl-8 pr-3 text-xs text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
                    />
                  </div>
                  <div className="relative shrink-0">
                    <select
                      aria-label="Filter games by status"
                      value={scheduleStatus}
                      onChange={(e) =>
                        setScheduleStatus(e.target.value as 'all' | 'live' | 'upcoming' | 'final')
                      }
                      className="h-9 appearance-none rounded-full border border-[var(--line)] bg-transparent pl-3 pr-7 text-xs font-bold text-[var(--text)] focus:outline-none"
                    >
                      <option value="all">All</option>
                      <option value="live">Live</option>
                      <option value="upcoming">Upcoming</option>
                      <option value="final">Final</option>
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-[var(--muted)]" />
                  </div>
                </div>
              </div>

              {/* Games list */}
              <div className="max-h-[360px] divide-y divide-[var(--line)]/60 overflow-y-auto px-2 py-1">
                {scheduleGames.length === 0 ? (
                  <div className="px-4 py-8 text-center text-xs text-[var(--muted)]">
                    No games match this day or filter.
                  </div>
                ) : (
                  scheduleGames.map((g) => {
                    const aw = getTeamDisplayMeta(g.awayTeam);
                    const hm = getTeamDisplayMeta(g.homeTeam);
                    const active = g.id === gameId;
                    const awayWon =
                      g.status === 'final' && (g.awayScore ?? 0) > (g.homeScore ?? 0);
                    const homeWon =
                      g.status === 'final' && (g.homeScore ?? 0) > (g.awayScore ?? 0);
                    const shortPeriod = g.livePeriod
                      ? g.livePeriod.startsWith('1')
                        ? 'Q1'
                        : g.livePeriod.startsWith('2')
                          ? 'Q2'
                          : g.livePeriod.startsWith('3')
                            ? 'Q3'
                            : g.livePeriod.startsWith('4')
                              ? 'Q4'
                              : g.livePeriod.split('·')[0].trim()
                      : 'LIVE';
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => {
                          onOpenGame(g.id);
                          setScheduleOpen(false);
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-[10px] px-3 py-2.5 text-left transition-colors ${
                          active
                            ? 'border border-[var(--primary)] bg-[var(--primary)]/8'
                            : 'border border-transparent hover:bg-[var(--field)]/60'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2 text-xs">
                          <span className="flex min-w-0 items-center gap-1.5">
                            <NbaTeamBadge teamCode={aw.code} size="xs" />
                            <span className="truncate font-bold text-[var(--text)]">{aw.name}</span>
                          </span>
                          <span className="shrink-0 text-[11px] font-medium text-[var(--muted)]">
                            vs
                          </span>
                          <span className="flex min-w-0 items-center gap-1.5">
                            <NbaTeamBadge teamCode={hm.code} size="xs" />
                            <span className="truncate font-bold text-[var(--text)]">{hm.name}</span>
                          </span>
                        </div>

                        <div className="flex shrink-0 items-center gap-2 text-xs tabular-nums whitespace-nowrap">
                          {g.status === 'live' ? (
                            <>
                              <span className="text-[11px] font-extrabold text-[#EF4444]">
                                {shortPeriod}
                              </span>
                              <span className="font-extrabold text-[var(--text)]">
                                {g.awayScore ?? 0}
                                <span className="text-[var(--muted)]">–</span>
                                {g.homeScore ?? 0}
                              </span>
                            </>
                          ) : g.status === 'final' ? (
                            <span>
                              <span
                                className={
                                  awayWon
                                    ? 'font-extrabold text-[var(--text)]'
                                    : 'font-medium text-[var(--muted)]'
                                }
                              >
                                {g.awayScore ?? 0}
                              </span>
                              <span className="text-[var(--muted)]">–</span>
                              <span
                                className={
                                  homeWon
                                    ? 'font-extrabold text-[var(--text)]'
                                    : 'font-medium text-[var(--muted)]'
                                }
                              >
                                {g.homeScore ?? 0}
                              </span>
                            </span>
                          ) : (
                            <span className="text-[11px] font-semibold text-[var(--muted)]">
                              {g.tipoffTimeLabel?.replace(' ET', '') ??
                                g.dateTimeLabel.split('@')[1]?.trim() ??
                                'TBD'}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              {/* Footer */}
              <div className="flex items-center justify-between border-t border-[var(--line)] px-4 py-2.5 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => {
                    setScheduleOpen(false);
                    onNotify?.('Playoff bracket view coming soon');
                  }}
                  className="text-[var(--muted)] transition-colors hover:text-[var(--text)]"
                >
                  Playoff bracket
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setScheduleOpen(false);
                    onBack();
                  }}
                  className="text-[var(--text)] transition-colors hover:text-[var(--primary)]"
                >
                  All events
                </button>
              </div>
            </div>
          ) : null
        }
        onChatClick={() => socialRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
        chatBadge={!isBackendMode ? game.commentsLabel ?? '5.9K' : undefined}
        onDownloadClick={handleDownloadSnapshot}
        downloadTitle="Download snapshot"
        onAlertClick={() => {
          if (onOpenAlertModal) {
            onOpenAlertModal();
          } else {
            onNotify?.('Open this market to configure price alerts');
          }
        }}
        alertLabel={translate(locale, 'alerts.setAlert')}
        activeAlertCount={activeAlertCount}
        isWatched={isWatched ?? watched}
        onToggleWatch={() => {
          if (onToggleWatch) {
            onToggleWatch();
          } else {
            setWatched((w) => !w);
            onNotify?.(watched ? 'Removed from watchlist' : 'Added to watchlist');
          }
        }}
        watchLabel={(isWatched ?? watched) ? translate(locale, 'kalshi.unwatch') : translate(locale, 'kalshi.watch')}
        onLiveChatClick={() => setLiveChatOpen(true)}
        isLive={isLive}
        liveChatLabel={
          game.liveChatLabel || (game.tradersLabel && !isBackendMode)
            ? game.liveChatLabel ?? game.tradersLabel
            : undefined
        }
      />
      </div>

      {/* Unified Matchup Strip + Step Chart */}
      <section className="space-y-0">
        <UnifiedMatchupStrip
          status={game.status}
          away={{
            code: away.code,
            badge: <NbaTeamBadge teamCode={away.code} size="lg" />,
            score: game.awayScore,
          }}
          home={{
            code: home.code,
            badge: <NbaTeamBadge teamCode={home.code} size="lg" />,
            score: game.homeScore,
          }}
          heading={game.tipoffHeading ?? 'Scheduled'}
          timeLabel={game.tipoffTimeLabel ?? game.dateTimeLabel}
          livePeriod={game.livePeriod}
          finalDateLabel={game.dateTimeLabel}
          periods={
            Array.isArray(game.periods) && game.periods.length > 0
              ? (game.periods as Array<Record<string, unknown>>).map((p, idx) => ({
                  label: String(p.period ?? p.name ?? `Q${idx + 1}`),
                  away: String(p.away ?? p.away_score ?? '—'),
                  home: String(p.home ?? p.home_score ?? '—'),
                }))
              : undefined
          }
          lastPlay={game.lastPlay}
        />

        <UnifiedMarketChart
          series={chartSeries}
          legendItems={[
            {
              id: away.code,
              label: away.code,
              value: game.awayProb,
              delta: awayDeltaDisplay,
              color: awayColor,
            },
            {
              id: home.code,
              label: home.code,
              value: game.homeProb,
              delta: homeDeltaDisplay,
              color: homeColor,
            },
          ]}
          locale={locale}
          timeframe={timeframe}
          timeframes={
            isLive
              ? (['LIVE', '1H', '1D', '1W', '1M', 'ALL'] as const)
              : (['1H', '1D', '1W', '1M', 'ALL'] as const)
          }
          onChangeTimeframe={setTimeframe}
          volumeContent={
            <>
              {game.volumeContracts > 0
                ? formatVolumeContracts(game.volumeContracts, locale)
                : game.tradersLabel ?? 'No volume yet'}
              {liveBackendGame ? <span className="hidden sm:inline"> · Powered by SportScore</span> : null}
            </>
          }
        />
      </section>

      {/* MOBILE INLINE COMMENT TRIGGER BAR (matches Kalshi 2.38.53 PM) */}
      <button
        type="button"
        onClick={() => socialRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
        className="flex w-full items-center justify-between gap-3 rounded-[16px] border border-[var(--line)] bg-[var(--surface-subtle)] px-4 py-3 text-left transition-colors active:bg-[var(--field)] md:hidden"
        data-testid="nba-mobile-comment-bar"
      >
        <div className="min-w-0 flex-1">
          {detail.socialComments[0] ? (
            <>
              <div className="truncate text-xs font-extrabold text-[var(--text)]">
                {detail.socialComments[0].author}
              </div>
              <div className="mt-0.5 truncate text-xs text-[var(--muted)]">
                {detail.socialComments[0].body}
              </div>
            </>
          ) : (
            <div className="text-xs font-semibold text-[var(--muted)]">
              Get the conversation started
            </div>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-center gap-0.5 text-[var(--muted)]">
          <MessageCircle className="h-4 w-4" />
          <span className="text-[11px] font-bold tabular-nums">
            {game.commentsLabel ?? detail.socialComments.length}
          </span>
        </div>
      </button>

      {/* MOBILE COMPACT KALSHI MARKETS LIST (opens OutcomeDetailSheet popover — NO inline accordion!) */}
      <section className="space-y-2 md:hidden" data-testid="nba-mobile-markets-list">
        <h2 className="text-[20px] font-extrabold tracking-[-0.02em] text-[var(--text)]">
          Markets
        </h2>
        <div className="divide-y divide-[var(--line)]/50">
          {orderedMoneyline.map(({ team, teamSide, prob }) => {
            const rawYesBook = marketDetail?.book?.yes ?? [];
            const rawNoBook = marketDetail?.book?.no ?? [];
            const liveYesBid = rawYesBook[0]?.[0] ?? game.bestYesBid ?? null;
            const liveNoBid = rawNoBook[0]?.[0] ?? game.bestNoBid ?? null;
            const liveAskHome =
              liveNoBid !== null
                ? Math.max(1, Math.min(99, PAYOUT - liveNoBid))
                : game.askYes ?? null;
            const liveAskAway =
              liveYesBid !== null
                ? Math.max(1, Math.min(99, PAYOUT - liveYesBid))
                : game.askNo ?? null;
            const teamYesPct = Math.max(1, Math.min(99, Math.round(prob)));
            const teamNoPct = Math.max(1, Math.min(99, 100 - teamYesPct));
            const teamColor = teamSide === 'away' ? awayColor : homeColor;
            const teamYesAsk = teamSide === 'home' ? liveAskHome : liveAskAway;
            const teamNoAsk = teamSide === 'home' ? liveAskAway : liveAskHome;

            return (
              <div
                key={`mob-${team.code}`}
                role="button"
                tabIndex={0}
                onClick={() =>
                  setMobileOutcomeSheet({ open: true, teamSide, tab: 'book' })
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setMobileOutcomeSheet({ open: true, teamSide, tab: 'book' });
                  }
                }}
                className="flex cursor-pointer items-center justify-between gap-3 py-3.5 transition-colors active:bg-[var(--field)]/40"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <NbaTeamBadge teamCode={team.code} size="md" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-bold text-[var(--text)]">
                      {team.shortName}
                    </div>
                    <div className="mt-1.5 h-[3px] w-full max-w-[140px] overflow-hidden rounded-full bg-[var(--field)]">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.max(4, teamYesPct)}%`,
                          backgroundColor: teamColor,
                        }}
                      />
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    aria-label={`${team.shortName} Yes ${teamYesAsk ?? teamYesPct}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setMobileTradeError(null);
                      setMobileTradeSheet({ open: true, teamSide, displaySide: 'yes' });
                    }}
                    className="flex h-10 min-w-[60px] items-center justify-center rounded-full border border-[#00A870]/45 bg-[#00A870]/12 px-3 text-[13px] font-extrabold tabular-nums text-[#00A870] dark:text-[#2EE6A6]"
                  >
                    {teamYesPct}%
                  </button>
                  <button
                    type="button"
                    aria-label={`${team.shortName} No ${teamNoAsk ?? teamNoPct}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setMobileTradeError(null);
                      setMobileTradeSheet({ open: true, teamSide, displaySide: 'no' });
                    }}
                    className="flex h-10 min-w-[60px] items-center justify-center rounded-full border border-[#D92D20]/40 bg-[#D92D20]/10 px-3 text-[13px] font-extrabold tabular-nums text-[#D92D20] dark:text-[#F87171]"
                  >
                    {teamNoPct}%
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Desktop Expandable Moneyline Outcome Rows (Kalshi Inline Order Book / Graph Drawer) */}
      <section className="hidden border-t border-[var(--line)]/70 md:block">
        {isBackendMode && (linkedMarket?.status ?? game.marketStatus) && (linkedMarket?.status ?? game.marketStatus) !== 'open' && (
          <div className="my-2.5 flex items-center justify-between rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] px-4 py-2.5 text-xs">
            <span className="font-bold text-[var(--text)]">
              Market status: <span className="capitalize">{linkedMarket?.status ?? game.marketStatus}</span>
            </span>
            <span className="text-[var(--muted)]">
              {(linkedMarket?.status ?? game.marketStatus) === 'paused' ||
              (linkedMarket?.status ?? game.marketStatus) === 'halted'
                ? 'Trading temporarily paused by exchange operator.'
                : 'Contract trading is closed for this fixture.'}
            </span>
          </div>
        )}

        <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-4 border-b border-[var(--line)]/60 py-2.5 text-xs font-semibold text-[var(--muted)]">
          <span />
          <span className="min-w-[84px] text-center">Chance</span>
          <div className="flex min-w-[172px] items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => onNotify?.('Showing active moneyline contracts')}
              aria-label="Filter contracts"
              className="rounded p-1 text-[var(--muted)] hover:text-[var(--text)]"
            >
              <ListFilter className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setSortAsc((s) => !s)}
              aria-label="Sort by probability"
              className={`rounded p-1 transition-colors hover:text-[var(--text)] ${
                sortAsc ? 'text-[var(--primary)]' : 'text-[var(--muted)]'
              }`}
            >
              <ArrowUpDown className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="divide-y divide-[var(--line)]/60 border-b border-[var(--line)]/60">
          {orderedMoneyline.map(({ team, teamSide, prob, delta }) => {
            const selId = `${game.id}:${team.code}`;
            const active = selectedSelectionId === selId;
            const isExpanded = expandedTeamSide === teamSide;
            const rawYesBook = marketDetail?.book?.yes ?? [];
            const rawNoBook = marketDetail?.book?.no ?? [];
            const rawFullYes = marketDetail?.fullBook?.yes ?? rawYesBook;
            const rawFullNo = marketDetail?.fullBook?.no ?? rawNoBook;
            const liveYesBid = rawYesBook[0]?.[0] ?? game.bestYesBid ?? null;
            const liveNoBid = rawNoBook[0]?.[0] ?? game.bestNoBid ?? null;
            const liveAskHome =
              liveNoBid !== null
                ? Math.max(1, Math.min(99, PAYOUT - liveNoBid))
                : game.askYes ?? null;
            const liveAskAway =
              liveYesBid !== null
                ? Math.max(1, Math.min(99, PAYOUT - liveYesBid))
                : game.askNo ?? null;
            const rowYesAsk = teamSide === 'home' ? liveAskHome : liveAskAway;
            const rowNoAsk = teamSide === 'home' ? liveAskAway : liveAskHome;
            const hasChance = game.midpointYes != null || Boolean(game.hasLiveQuote) || !isBackendMode;

            // Mirror book/history/trades accurately when viewing the away team row
            const rowBook =
              teamSide === 'home'
                ? { yes: rawYesBook, no: rawNoBook }
                : { yes: rawNoBook, no: rawYesBook };
            const rowFullBook =
              teamSide === 'home'
                ? { yes: rawFullYes, no: rawFullNo }
                : { yes: rawFullNo, no: rawFullYes };
            const rowHistory = teamSide === 'home' ? detail.homeHistory : detail.awayHistory;
            const rowTrades = (marketDetail?.recentTrades ?? []).map((tr) =>
              teamSide === 'home'
                ? tr
                : {
                    ...tr,
                    yesPrice: Math.max(1, Math.min(99, PAYOUT - tr.yesPrice)),
                    takerSide: tr.takerSide === 'yes' ? ('no' as const) : ('yes' as const),
                  }
            );
            const rowUserYes = teamSide === 'home' ? userYesQty : userNoQty;
            const rowUserNo = teamSide === 'home' ? userNoQty : userYesQty;

            return (
              <div key={team.code}>
                <div
                  role="button"
                  tabIndex={0}
                  aria-expanded={isExpanded}
                  onClick={() => {
                    setExpandedTeamSide((prev) => (prev === teamSide ? null : teamSide));
                    selectMoneyline(teamSide, 'yes');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setExpandedTeamSide((prev) => (prev === teamSide ? null : teamSide));
                      selectMoneyline(teamSide, 'yes');
                    }
                  }}
                  className={`flex cursor-pointer flex-wrap items-center justify-between gap-3 py-3.5 transition-colors sm:grid sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:gap-4 ${
                    active || isExpanded
                      ? 'bg-[var(--field)]/30 -mx-2 px-2 rounded-[8px]'
                      : 'hover:bg-[var(--field)]/20 -mx-2 px-2 rounded-[8px]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <NbaTeamBadge teamCode={team.code} size="md" />
                    <span className="truncate text-sm font-extrabold text-[var(--text)]">
                      {team.shortName}
                    </span>
                  </div>

                  <div className="flex min-w-[84px] items-baseline justify-center gap-1.5 tabular-nums">
                    <span className="text-lg font-extrabold text-[var(--text)]">
                      {hasChance ? `${prob}%` : '—'}
                    </span>
                    {typeof delta === 'number' && delta !== 0 && (
                      <span
                        className={`text-[11px] font-bold ${
                          delta > 0 ? 'text-[#00875F] dark:text-[#2EE6A6]' : 'text-[#D92D20] dark:text-[#F87171]'
                        }`}
                      >
                        {delta > 0 ? `▲ ${delta}` : `▼ ${Math.abs(delta)}`}
                      </span>
                    )}
                  </div>

                  <div className="grid w-full grid-cols-2 items-center gap-2 sm:flex sm:w-auto sm:min-w-[172px] sm:justify-end">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        selectMoneyline(teamSide, 'yes');
                      }}
                      className={`${YES_BTN_CLASS} h-9 w-full sm:h-8 sm:w-auto`}
                    >
                      {translate(locale, 'answer.yes')} {rowYesAsk !== null ? `${rowYesAsk} RWF` : '—'}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        selectMoneyline(teamSide, 'no');
                      }}
                      className={`${NO_BTN_CLASS} h-9 w-full sm:h-8 sm:w-auto`}
                    >
                      {translate(locale, 'answer.no')} {rowNoAsk !== null ? `${rowNoAsk} RWF` : '—'}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <KalshiOrderBookDrawer
                    outcomeLabel={team.shortName}
                    locale={locale}
                    book={rowBook}
                    fullBook={rowFullBook}
                    history={rowHistory}
                    currentProb={hasChance ? prob : null}
                    lastTradedPrice={rowTrades[0]?.yesPrice ?? (hasChance ? prob : null)}
                    volumeContracts={game.volumeContracts}
                    openInterest={marketDetail?.openInterest}
                    recentTrades={rowTrades}
                    userYesQty={rowUserYes}
                    userNoQty={rowUserNo}
                    isLive={isLive}
                    anchorStartMs={anchorStartMs}
                    anchorEndMs={anchorEndMs > 0 ? anchorEndMs : undefined}
                    onSelectPrice={(side, price, action) => {
                      selectMoneyline(teamSide, side, { price, action });
                    }}
                  />
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Extended Markets (only in non-backend mock mode — backend shows clean real markets only) */}
      {isBackendMode ? null : (
      <div className="space-y-5 pt-2">
        {/* Spread and Total */}
        <section className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="heading-tight text-[15px] text-[var(--text)]">Spread and Total</h2>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--muted)]">
                Spread · {detail.spreadTeamCode}
              </div>
              <div className="space-y-1.5">
                {detail.spreadOptions.slice(0, 3).map((opt) => {
                  const selId = `${game.id}:spread:${opt.line}`;
                  const active = selectedSelectionId === selId;
                  return (
                    <button
                      key={`spread-${opt.line}`}
                      type="button"
                      onClick={() =>
                        onSelectOutcome({
                          id: selId,
                          kind: 'market',
                          eventTitle: `${away.shortName} vs ${home.shortName}`,
                          outcomeLabel: `${detail.spreadTeamCode} -${opt.line}`,
                          teamCode: detail.spreadTeamCode,
                          color: home.primaryColor,
                          yesProb: opt.prob,
                          subtitle: `Spread · ${detail.spreadTeamCode} -${opt.line}`,
                          side: 'yes',
                        })
                      }
                      className={`flex w-full items-center justify-between rounded-[8px] border px-3 py-2 text-xs transition-colors ${
                        active
                          ? 'border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--text)]'
                          : 'border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--text)] hover:border-[var(--muted)]'
                      }`}
                    >
                      <span className="font-bold">
                        {detail.spreadTeamCode} -{opt.line}
                      </span>
                      <span className="font-extrabold tabular-nums">{opt.prob} RWF</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--muted)]">
                Total Points
              </div>
              <div className="space-y-1.5">
                {detail.totalOptions.slice(0, 3).map((opt) => {
                  const selId = `${game.id}:total:${opt.line}`;
                  const active = selectedSelectionId === selId;
                  return (
                    <button
                      key={`total-${opt.line}`}
                      type="button"
                      onClick={() =>
                        onSelectOutcome({
                          id: selId,
                          kind: 'market',
                          eventTitle: `${away.shortName} vs ${home.shortName}`,
                          outcomeLabel: `Over ${opt.line}`,
                          teamCode: 'O/U',
                          color: home.primaryColor,
                          yesProb: opt.prob,
                          subtitle: `Total Points · O/U ${opt.line}`,
                          side: 'yes',
                        })
                      }
                      className={`flex w-full items-center justify-between rounded-[8px] border px-3 py-2 text-xs transition-colors ${
                        active
                          ? 'border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--text)]'
                          : 'border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--text)] hover:border-[var(--muted)]'
                      }`}
                    >
                      <span className="font-bold">O/U {opt.line}</span>
                      <span className="font-extrabold tabular-nums">{opt.prob} RWF</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Ranges */}
        <section className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="heading-tight text-[15px] text-[var(--text)]">Ranges</h2>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {detail.totalRangeOptions.map((opt) => {
              const selId = `${game.id}:range:${opt.id}`;
              const active = selectedSelectionId === selId;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    onSelectOutcome({
                      id: selId,
                      kind: 'market',
                      eventTitle: `${away.shortName} vs ${home.shortName}`,
                      outcomeLabel: opt.label,
                      teamCode: 'RNG',
                      color: home.primaryColor,
                      yesProb: opt.prob,
                      subtitle: `Total Range · ${opt.label}`,
                      side: 'yes',
                    })
                  }
                  className={`flex flex-col items-start rounded-[8px] border px-3 py-2 text-left text-xs transition-colors ${
                    active
                      ? 'border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--text)]'
                      : 'border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--text)] hover:border-[var(--muted)]'
                  }`}
                >
                  <span className="font-bold">{opt.label}</span>
                  <span className="mt-1 font-extrabold tabular-nums">{opt.prob}%</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Team Totals */}
        <section className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="heading-tight text-[15px] text-[var(--text)]">Team Totals</h2>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-[var(--muted)]">{away.shortName}</div>
              {detail.awayTeamTotals.slice(0, 2).map((opt) => {
                const selId = `${game.id}:away-tt:${opt.line}`;
                const active = selectedSelectionId === selId;
                return (
                  <button
                    key={`away-tt-${opt.line}`}
                    type="button"
                    onClick={() =>
                      onSelectOutcome({
                        id: selId,
                        kind: 'market',
                        eventTitle: `${away.shortName} vs ${home.shortName}`,
                        outcomeLabel: `${away.shortName} Over ${opt.line}`,
                        teamCode: away.code,
                        color: away.primaryColor,
                        yesProb: opt.prob,
                        subtitle: `Team Total · ${away.shortName}`,
                        side: 'yes',
                      })
                    }
                    className={`flex w-full items-center justify-between rounded-[8px] border px-3 py-2 text-xs transition-colors ${
                      active
                        ? 'border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--text)]'
                        : 'border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--text)] hover:border-[var(--muted)]'
                    }`}
                  >
                    <span className="font-bold">Over {opt.line}</span>
                    <span className="font-extrabold tabular-nums">{opt.prob} RWF</span>
                  </button>
                );
              })}
            </div>
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-[var(--muted)]">{home.shortName}</div>
              {detail.homeTeamTotals.slice(0, 2).map((opt) => {
                const selId = `${game.id}:home-tt:${opt.line}`;
                const active = selectedSelectionId === selId;
                return (
                  <button
                    key={`home-tt-${opt.line}`}
                    type="button"
                    onClick={() =>
                      onSelectOutcome({
                        id: selId,
                        kind: 'market',
                        eventTitle: `${away.shortName} vs ${home.shortName}`,
                        outcomeLabel: `${home.shortName} Over ${opt.line}`,
                        teamCode: home.code,
                        color: home.primaryColor,
                        yesProb: opt.prob,
                        subtitle: `Team Total · ${home.shortName}`,
                        side: 'yes',
                      })
                    }
                    className={`flex w-full items-center justify-between rounded-[8px] border px-3 py-2 text-xs transition-colors ${
                      active
                        ? 'border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--text)]'
                        : 'border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--text)] hover:border-[var(--muted)]'
                    }`}
                  >
                    <span className="font-bold">Over {opt.line}</span>
                    <span className="font-extrabold tabular-nums">{opt.prob} RWF</span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Player Props */}
        <section className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="heading-tight text-[15px] text-[var(--text)]">Player Props</h2>
          </div>
          <div className="divide-y divide-[var(--line)]/60">
            {detail.playerProps.slice(0, 4).map((prop) => (
              <div key={prop.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-[var(--text)]">{prop.player}</div>
                  <div className="text-[11px] uppercase text-[var(--muted)]">
                    {prop.teamCode} · {prop.category}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {prop.milestones.slice(0, 3).map((m) => {
                    const selId = `${game.id}:prop:${prop.id}:${m.threshold}`;
                    const active = selectedSelectionId === selId;
                    return (
                      <button
                        key={`${prop.id}-${m.threshold}`}
                        type="button"
                        onClick={() =>
                          onSelectOutcome({
                            id: selId,
                            kind: 'market',
                            eventTitle: `${away.shortName} vs ${home.shortName}`,
                            outcomeLabel: `${prop.player} ${m.threshold}`,
                            teamCode: prop.teamCode,
                            color: prop.teamCode === home.code ? home.primaryColor : away.primaryColor,
                            yesProb: m.prob,
                            subtitle: `Player Prop · ${prop.category}`,
                            side: 'yes',
                          })
                        }
                        className={`rounded-[8px] border px-2.5 py-1 text-[11px] font-bold tabular-nums transition-colors ${
                          active
                            ? 'border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--text)]'
                            : 'border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--text)] hover:border-[var(--muted)]'
                        }`}
                      >
                        {m.threshold} · {m.prob}%
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Game Lines & Game Props */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <section className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <h2 className="heading-tight text-[15px] text-[var(--text)]">Game Lines</h2>
            </div>
            <div className="space-y-2">
              {detail.gameLinesExtra.map((item) => {
                const selId = `${game.id}:line:${item.id}`;
                const active = selectedSelectionId === selId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() =>
                      onSelectOutcome({
                        id: selId,
                        kind: 'market',
                        eventTitle: `${away.shortName} vs ${home.shortName}`,
                        outcomeLabel: item.label,
                        teamCode: 'LN',
                        color: home.primaryColor,
                        yesProb: item.prob,
                        subtitle: 'Game Line',
                        side: 'yes',
                      })
                    }
                    className={`flex w-full items-center justify-between gap-2 rounded-[8px] border px-3 py-2 text-left text-xs transition-colors ${
                      active
                        ? 'border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--text)]'
                        : 'border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--text)] hover:border-[var(--muted)]'
                    }`}
                  >
                    <span className="truncate font-bold">{item.label}</span>
                    <span className="shrink-0 font-extrabold tabular-nums">{item.prob}%</span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <h2 className="heading-tight text-[15px] text-[var(--text)]">Game Props</h2>
            </div>
            <div className="space-y-2">
              {detail.gamePropsExtra.map((item) => {
                const selId = `${game.id}:gp:${item.id}`;
                const active = selectedSelectionId === selId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() =>
                      onSelectOutcome({
                        id: selId,
                        kind: 'market',
                        eventTitle: `${away.shortName} vs ${home.shortName}`,
                        outcomeLabel: item.label,
                        teamCode: 'GP',
                        color: home.primaryColor,
                        yesProb: item.prob,
                        subtitle: 'Game Prop',
                        side: 'yes',
                      })
                    }
                    className={`flex w-full items-center justify-between gap-2 rounded-[8px] border px-3 py-2 text-left text-xs transition-colors ${
                      active
                        ? 'border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--text)]'
                        : 'border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--text)] hover:border-[var(--muted)]'
                    }`}
                  >
                    <span className="truncate font-bold">{item.label}</span>
                    <span className="shrink-0 font-extrabold tabular-nums">{item.prob}%</span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </div>
      )}

      {/* Editorial Odds Summary */}
      <section className="space-y-1.5 pt-4">
        <h2 className="heading-tight text-[17px] text-[var(--text)]">
          {away.name} vs. {home.name} Odds
        </h2>
        <p className="text-xs leading-relaxed text-[var(--muted)] sm:text-[13px]">
          {isBackendMode
            ? !game.hasLiveQuote && game.volumeContracts === 0
              ? `No active quotes yet for ${away.shortName} at ${home.shortName} (${game.dateTimeLabel}). Place a limit order on either side to set the initial book.`
              : `Implied moneyline odds show ${
                  game.homeProb >= game.awayProb ? home.name : away.name
                } at ${Math.max(game.awayProb, game.homeProb)}% (${away.shortName} ${
                  game.awayProb
                }% · ${home.shortName} ${game.homeProb}%) for ${game.dateTimeLabel}.`
            : detail.oddsSummary}
        </p>
      </section>

      {/* Market Rules, Timeline & Payout Stepper, Insider Notice (Matches Kalshi Image 2) */}
      <section className="divide-y divide-[var(--line)]/60 border-t border-b border-[var(--line)]/60">
        {/* Market Rules */}
        <div>
          <button
            type="button"
            onClick={() => toggleAcc('rules')}
            className="flex w-full items-center justify-between py-4 text-left text-[15px] font-extrabold text-[var(--text)]"
          >
            <span>Market Rules</span>
            <ChevronDown
              className={`h-4 w-4 text-[var(--muted)] transition-transform ${
                openAccordions.rules ? 'rotate-180' : ''
              }`}
            />
          </button>
          {openAccordions.rules && (
            <div className="space-y-3 pb-5 text-xs">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setRulesTeamSide((s) => (s === 'home' ? 'away' : 'home'))}
                  className="inline-flex items-center gap-1 font-extrabold text-[#00875F] dark:text-[#2EE6A6] hover:underline"
                >
                  <span>{rulesTeamSide === 'home' ? home.shortName : away.shortName}</span>
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
                <Info className="h-3.5 w-3.5 text-[var(--muted)]" />
              </div>
              <p className="leading-relaxed text-[var(--muted)]">
                {isBackendMode
                  ? rulesTeamSide === 'home'
                    ? linkedMarket?.rules[locale] ??
                      `${home.city} ${home.name} wins if ${home.shortName} wins this game, including overtime.${linkedMarket?.source ? ` Official source: ${linkedMarket.source}.` : ''} Delayed games follow the 48-hour void rule.`
                    : `${away.city} ${away.name} wins if ${away.shortName} wins this game, including overtime.${linkedMarket?.source ? ` Official source: ${linkedMarket.source}.` : ''}`
                  : detail.rulesText}
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onNotify?.('Official NBA settlement contract specification')}
                  className="rounded-full border border-[var(--line)] bg-transparent px-3.5 py-1.5 text-[11px] font-bold text-[var(--text)] hover:bg-[var(--field)]"
                >
                  View full rules
                </button>
                <button
                  type="button"
                  onClick={() => (onOpenHelp ? onOpenHelp() : onNotify?.('Open Help Center from the footer'))}
                  className="rounded-full border border-[var(--line)] bg-transparent px-3.5 py-1.5 text-[11px] font-bold text-[var(--text)] hover:bg-[var(--field)]"
                >
                  Help center
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (onOpenHelp) {
                      onOpenHelp();
                    } else {
                      onNotify?.('Use the Report button on any comment or contact Support in Help.');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--text)] px-3.5 py-1.5 text-[11px] font-extrabold text-[var(--bg)] transition-opacity hover:opacity-90"
                >
                  <ShieldAlert className="h-3 w-3" />
                  <span>Report suspicious activity</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Timeline and payout — vertical stepper matching Kalshi Image 2 */}
        <div>
          <button
            type="button"
            onClick={() => toggleAcc('timeline')}
            className="flex w-full items-center justify-between py-4 text-left text-sm font-bold text-[var(--text)]"
          >
            <span className="inline-flex items-center gap-2">
              <Clock className="h-4 w-4 text-[var(--muted)]" />
              <span>Timeline and payout</span>
            </span>
            <ChevronDown
              className={`h-4 w-4 text-[var(--muted)] transition-transform ${
                openAccordions.timeline ? 'rotate-180' : ''
              }`}
            />
          </button>
          {openAccordions.timeline && (
            <div className="space-y-4 pb-5 text-xs">
              <div className="relative space-y-4 pl-6">
                <span className="absolute bottom-2 left-[7px] top-2 w-px bg-[var(--line)]" />

                <div className="relative">
                  <span className="absolute -left-6 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#00A870] text-white">
                    <Check className="h-2.5 w-2.5 stroke-[3]" />
                  </span>
                  <div className="font-bold text-[var(--text)]">
                    {marketDetail?.openAt ?? linkedMarket?.openAt
                      ? 'Market open'
                      : 'Market created (open time unset)'}
                  </div>
                  <div className="text-[11px] text-[var(--muted)]">
                    {(() => {
                      const openTs = marketDetail?.openAt ?? linkedMarket?.openAt;
                      if (openTs) {
                        return `${formatKigaliDate(openTs, locale)} · ${formatKigaliTime(openTs)} ${getTimeZoneShortLabel(openTs, 'Africa/Kigali')}`;
                      }
                      const createdTs = marketDetail?.createdAt ?? linkedMarket?.createdAt;
                      return createdTs
                        ? `${formatKigaliDate(createdTs, locale)} · ${formatKigaliTime(createdTs)} ${getTimeZoneShortLabel(createdTs, 'Africa/Kigali')}`
                        : 'Open time not recorded';
                    })()}
                  </div>
                </div>

                <div className="relative">
                  <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border border-[var(--muted)] bg-[var(--bg)]" />
                  <div className="font-bold text-[var(--text)]">Market closes</div>
                  <div className="text-[11px] text-[var(--muted)]">
                    {linkedMarket?.closesAt
                      ? `${formatKigaliDate(linkedMarket.closesAt, locale)} · ${formatKigaliTime(linkedMarket.closesAt)} ${getTimeZoneShortLabel(linkedMarket.closesAt, 'Africa/Kigali')}`
                      : 'After the outcome occurs'}
                  </div>
                </div>

                <div className="relative">
                  <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border border-[var(--muted)] bg-[var(--bg)]" />
                  <div className="font-bold text-[var(--text)]">Latest determination deadline</div>
                  <div className="text-[11px] text-[var(--muted)]">
                    {(marketDetail?.latestDeterminationAt ?? linkedMarket?.latestDeterminationAt)
                      ? `Deadline: ${formatKigaliDate((marketDetail?.latestDeterminationAt ?? linkedMarket?.latestDeterminationAt)!, locale)}`
                      : 'After official result verification'}
                  </div>
                </div>
              </div>

              <div className="space-y-2 text-[11px] leading-relaxed text-[var(--muted)]">
                <p>
                  This market will close and settle after an official winner is declared for{' '}
                  {away.shortName} at {home.shortName}
                  {game.dateTimeLabel ? ` (${game.dateTimeLabel})` : ''}.
                </p>
                <p className="font-mono text-[10px]">
                  Series <strong className="text-[var(--text)]">{ticker.series}</strong>{' '}
                  <span className="mx-1 text-[var(--line)]">·</span> Event{' '}
                  <strong className="text-[var(--text)]">{ticker.event}</strong>{' '}
                  <span className="mx-1 text-[var(--line)]">·</span> Market{' '}
                  <strong className="text-[var(--text)]">{ticker.market}</strong>
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Insider trading prohibition */}
        <div>
          <button
            type="button"
            onClick={() => toggleAcc('insider')}
            className="flex w-full items-center justify-between py-4 text-left text-sm font-bold text-[var(--text)]"
          >
            <span className="inline-flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-[var(--muted)]" />
              <span>Insider trading is prohibited</span>
            </span>
            <ChevronDown
              className={`h-4 w-4 text-[var(--muted)] transition-transform ${
                openAccordions.insider ? 'rotate-180' : ''
              }`}
            />
          </button>
          {openAccordions.insider && (
            <div className="pb-4 text-xs leading-relaxed text-[var(--muted)]">
              League personnel, referees, team staff, and players are strictly prohibited from trading on material non-public injury or lineup information.
            </div>
          )}
        </div>
      </section>

      {/* People are also trading */}
      <section className="space-y-3 pt-2">
        <h2 className="heading-tight text-[17px] text-[var(--text)]">People are also trading</h2>
        <div className="divide-y divide-[var(--line)]/50">
          {relatedGames.map((rel) => {
            const relAway = getTeamDisplayMeta(rel.awayTeam);
            const relHome = getTeamDisplayMeta(rel.homeTeam);
            return (
              <button
                key={rel.id}
                type="button"
                onClick={() => onOpenGame(rel.id)}
                className="flex w-full items-center justify-between gap-3 py-3 text-left transition-opacity hover:opacity-80"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <SportsLogo
                    src="/assets/sports/leagues/nba.png"
                    alt="NBA"
                    fallbackCode="NBA"
                    color="#1D428A"
                    size="sm"
                    rounded="square"
                  />
                  <span className="truncate text-sm font-extrabold text-[var(--text)]">
                    {relAway.shortName} vs {relHome.shortName}
                  </span>
                </div>
                <span className="shrink-0 text-xs font-bold tabular-nums text-[#00875F] dark:text-[#2EE6A6]">
                  {relAway.code} {rel.awayProb}% · {relHome.code} {rel.homeProb}%
                </span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => setShowAllRelated((v) => !v)}
          className="rounded-full border border-[var(--line)] bg-transparent px-3.5 py-1.5 text-xs font-bold text-[#00875F] dark:text-[#2EE6A6] transition-colors hover:bg-[var(--field)]"
        >
          {showAllRelated ? 'Show less' : 'Show more'}
        </button>
      </section>

      {/* Bidirectional Discovery Context Panel (Stage 3 — preserves open trade ticket) */}
      {services && onOpenStory && (
        <section
          className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4"
          data-testid="nba-context-tab"
        >
          <h3 className="mb-3 text-xs font-extrabold uppercase tracking-[0.06em] text-[var(--muted)]">
            {getDiscoveryCopy(locale).contextTab}
          </h3>
          <ContextStoriesPanel
            services={services}
            locale={locale}
            marketId={linkedMarket?.id}
            onOpenStory={onOpenStory}
          />
        </section>
      )}

      {/* Shared Reusable Social & Activity Feed (Preserves exact mock look & feel) */}
      <div ref={socialRef}>
        <SocialFeed
          targetType="nba_game"
          targetId={String(game.id)}
          targetTitle={`${away.code} vs ${home.code}`}
          viewerId={viewerId}
          viewerHandle={traderHandle.replace(/\s+/g, '') || 'EsekokoTrader'}
          isSignedIn={isSignedIn}
          locale={locale}
          positions={positions}
          seedPosts={nbaSeedPosts}
          activityItems={nbaActivityItems}
          liveChatOpenExternal={liveChatOpen}
          onLiveChatOpenChange={setLiveChatOpen}
          composerInputRef={commentInputRef}
          onNotify={onNotify}
          onRequestMarket={onRequestMarket}
          onOpenSocialHub={onOpenSocialHub}
          onOpenMarket={(mid, label) => {
            if (mid.startsWith('nba-') || mid.startsWith('be-')) onOpenGame(mid);
            else onOpenMarketById?.(mid, label);
          }}
        />
      </div>

      {/* MOBILE STICKY BOTTOM DUAL CTA BAR + COMBO BAR (reveals on scroll up, hides on scroll down) */}
      <div
        aria-hidden={!chromeVisible}
        className={`glass-dock fixed bottom-0 left-0 right-0 z-40 border-t border-[var(--line)] px-4 pt-2.5 pb-safe transition-all duration-200 ease-out md:hidden ${
          chromeVisible
            ? 'translate-y-0 opacity-100 pointer-events-auto'
            : 'translate-y-full opacity-0 pointer-events-none'
        }`}
        data-testid="nba-mobile-sticky-trade-bar"
      >
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              setMobileTradeError(null);
              setMobileTradeSheet({ open: true, teamSide: 'away', displaySide: 'yes' });
            }}
            className="flex flex-col items-center gap-1 transition-transform active:scale-[0.98]"
          >
            <span
              className="flex h-12 w-full items-center justify-center rounded-full px-3 text-[15px] font-extrabold tabular-nums text-white shadow-sm"
              style={{ backgroundColor: away.primaryColor || '#1763D6' }}
            >
              {away.code} · {game.awayProb}%
            </span>
            <span className="text-xs font-bold tabular-nums text-[var(--muted)]">
              {formatMult(game.awayProb)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMobileTradeError(null);
              setMobileTradeSheet({ open: true, teamSide: 'home', displaySide: 'yes' });
            }}
            className="flex flex-col items-center gap-1 transition-transform active:scale-[0.98]"
          >
            <span
              className="flex h-12 w-full items-center justify-center rounded-full px-3 text-[15px] font-extrabold tabular-nums text-white shadow-sm"
              style={{ backgroundColor: home.primaryColor || '#D92D20' }}
            >
              {home.code} · {game.homeProb}%
            </span>
            <span className="text-xs font-bold tabular-nums text-[var(--muted)]">
              {formatMult(game.homeProb)}
            </span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            if (onOpenComboBuilder) onOpenComboBuilder();
            else selectMoneyline('home', 'yes');
          }}
          className="mt-1 flex h-10 w-full items-center justify-center gap-2 border-t border-[var(--line)]/60 text-sm font-extrabold text-[var(--text)] active:opacity-75"
        >
          <ComboDiamondIcon className="h-4 w-4" />
          <span>Combo</span>
        </button>
      </div>

      {/* MOBILE OUTCOME DETAIL SHEET (RULES | ORDER BOOK | CHART) */}
      {(() => {
        const sheetIsHome = mobileOutcomeSheet.teamSide === 'home';
        const sheetTeam = sheetIsHome ? home : away;
        const otherTeam = sheetIsHome ? away : home;
        const rawYesBook = marketDetail?.book?.yes ?? [];
        const rawNoBook = marketDetail?.book?.no ?? [];
        const sheetBook = sheetIsHome
          ? { yes: rawYesBook, no: rawNoBook }
          : { yes: rawNoBook, no: rawYesBook };
        const liveYesBid = rawYesBook[0]?.[0] ?? game.bestYesBid ?? null;
        const liveNoBid = rawNoBook[0]?.[0] ?? game.bestNoBid ?? null;
        const liveAskHome =
          liveNoBid !== null
            ? Math.max(1, Math.min(99, PAYOUT - liveNoBid))
            : game.askYes ?? null;
        const liveAskAway =
          liveYesBid !== null
            ? Math.max(1, Math.min(99, PAYOUT - liveYesBid))
            : game.askNo ?? null;

        return (
          <OutcomeDetailSheet
            open={mobileOutcomeSheet.open}
            onClose={() => setMobileOutcomeSheet((prev) => ({ ...prev, open: false }))}
            outcomeTitle={sheetTeam.shortName}
            subtitle={`${away.shortName} vs ${home.shortName}`}
            source={linkedMarket?.source ?? 'NBA · Official league feed'}
            resolvesYesLine={`${sheetTeam.shortName} wins the ${away.shortName} vs ${home.shortName} game, including overtime.`}
            rulesText={
              linkedMarket?.rules[locale] ??
              `${sheetTeam.shortName} resolves Yes if ${sheetTeam.shortName} defeats ${otherTeam.shortName}. Delayed games follow the 48-hour void rule.`
            }
            closesAt={linkedMarket?.closesAt ?? game.startTimestampMs}
            volumeContracts={game.volumeContracts}
            book={sheetBook}
            history={sheetIsHome ? detail.homeHistory : detail.awayHistory}
            yesProb={sheetIsHome ? game.homeProb : game.awayProb}
            yesAsk={sheetIsHome ? liveAskHome : liveAskAway}
            noAsk={sheetIsHome ? liveAskAway : liveAskHome}
            yesBid={sheetIsHome ? liveYesBid : liveNoBid}
            noBid={sheetIsHome ? liveNoBid : liveYesBid}
            lastTradedPrice={
              (sheetIsHome ? game.homeProb : game.awayProb)
            }
            isLive={isLive}
            locale={locale}
            initialTab={mobileOutcomeSheet.tab}
            zIndexClass="z-[70]"
            onOpenHelp={onOpenHelp}
            onReadFullRules={() => {
              setMobileTradeSheet((prev) => ({ ...prev, open: false }));
              setOpenAccordions((prev) => ({ ...prev, rules: true }));
            }}
            onTrade={(side) => {
              setMobileTradeError(null);
              setMobileTradeSheet({
                open: true,
                teamSide: mobileOutcomeSheet.teamSide,
                displaySide: side,
              });
            }}
          />
        );
      })()}

      {/* MOBILE FULL-SCREEN KALSHI TRADE TICKET */}
      {(() => {
        const isHome = mobileTradeSheet.teamSide === 'home';
        const selectedTeam = isHome ? home : away;
        const otherTeam = isHome ? away : home;
        const rawYesBook = marketDetail?.book?.yes ?? [];
        const rawNoBook = marketDetail?.book?.no ?? [];
        const liveYesBid = rawYesBook[0]?.[0] ?? game.bestYesBid ?? null;
        const liveNoBid = rawNoBook[0]?.[0] ?? game.bestNoBid ?? null;
        const liveAskHome =
          liveNoBid !== null
            ? Math.max(1, Math.min(99, PAYOUT - liveNoBid))
            : game.askYes ?? null;
        const liveAskAway =
          liveYesBid !== null
            ? Math.max(1, Math.min(99, PAYOUT - liveYesBid))
            : game.askNo ?? null;
        const teamYesChance = isHome ? game.homeProb : game.awayProb;
        const teamYesAsk = isHome ? liveAskHome : liveAskAway;
        const teamNoAsk = isHome ? liveAskAway : liveAskHome;
        const teamYesBid = isHome ? liveYesBid : liveNoBid;
        const teamNoBid = isHome ? liveNoBid : liveYesBid;
        const teamHeldYes = isHome ? userYesQty : userNoQty;
        const teamHeldNo = isHome ? userNoQty : userYesQty;

        const handleMobileSubmit = async (payload: {
          action: 'buy' | 'sell';
          side: Side;
          mode: MobileTradeEntryMode;
          amountRwf: number;
          contracts: number;
          limitPrice: number;
        }): Promise<boolean> => {
          const marketId = resolvedBackendMarketId;
          if (!isBackendMode || !bridge || !marketId) {
            setMobileTradeError('No live backend market linked to this game.');
            return false;
          }
          // Map displayed team-centric YES/NO back to underlying home-win market side
          const underlyingSide: Side = isHome
            ? payload.side
            : payload.side === 'yes'
              ? 'no'
              : 'yes';
          const underlyingPrice =
            payload.mode === 'limit'
              ? payload.limitPrice
              : (payload.side === 'yes' ? teamYesAsk : teamNoAsk) ?? teamYesChance;

          setMobileTradeError(null);
          setMobileTradeSubmitting(true);
          try {
            let res;
            if (payload.action === 'buy') {
              if (payload.mode === 'rwf' && (payload.side === 'yes' ? teamYesAsk : teamNoAsk) !== null) {
                res = await bridge.services.core.quickBet({
                  marketId,
                  side: underlyingSide,
                  amount: payload.amountRwf,
                  maxPrice: underlyingPrice,
                });
              } else {
                res = await bridge.services.core.placeOrder({
                  marketId,
                  side: underlyingSide,
                  price: Math.max(1, Math.min(99, underlyingPrice)),
                  qty: payload.contracts,
                  tif: payload.mode === 'limit' ? 'gtc' : 'ioc',
                });
              }
            } else if (payload.mode === 'limit') {
              res = await bridge.services.core.placeOrder({
                marketId,
                side: underlyingSide === 'yes' ? 'no' : 'yes',
                price: Math.max(1, Math.min(99, 100 - payload.limitPrice)),
                qty: payload.contracts,
                tif: 'gtc',
              });
            } else {
              res = await bridge.services.core.cashout({
                marketId,
                side: underlyingSide,
                qty: payload.contracts,
              });
            }
            const outcomeShort = payload.side === 'yes' ? selectedTeam.shortName : otherTeam.shortName;
            if (!res.ok) {
              const errMsg = res.error ?? 'Order rejected.';
              setMobileTradeError(errMsg);
              feedback?.showResult(
                buildOrderResultConfig({
                  locale,
                  action: payload.action,
                  outcomeLabel: outcomeShort,
                  ok: false,
                  isLimit: payload.mode === 'limit',
                  errorMessage: errMsg,
                })
              );
              return false;
            }
            await Promise.all([bridge.refreshAccount(), bridge.refreshMarkets()]);
            window.dispatchEvent(new CustomEvent('esekoko:order-updated', { detail: { marketId } }));
            const resultConfig = buildOrderResultConfig({
              locale,
              action: payload.action,
              outcomeLabel: outcomeShort,
              ok: true,
              isLimit: payload.mode === 'limit',
              limitPrice: payload.mode === 'limit' ? payload.limitPrice : undefined,
              filled: res.data?.filled ?? 0,
              resting: res.data?.resting ?? 0,
              cancelled: res.data?.cancelled ?? 0,
              requestedQty: payload.contracts,
              totalSpent: res.data?.totalSpent ?? (payload.action === 'buy' ? payload.amountRwf : 0),
              totalFees: res.data?.totalFees ?? 0,
              netReceived:
                payload.action === 'sell' && res.data
                  ? Math.max(0, res.data.nettedAmount - res.data.totalSpent - res.data.totalFees)
                  : undefined,
              referenceId: res.data?.orderId,
            });
            if (feedback) {
              feedback.showResult(resultConfig);
            } else {
              onNotify?.(resultConfig.title);
            }
            return true;
          } finally {
            setMobileTradeSubmitting(false);
          }
        };

        return (
          <MobileKalshiTradeSheet
            open={mobileTradeSheet.open}
            onClose={() => setMobileTradeSheet((prev) => ({ ...prev, open: false }))}
            eventTitle={`${away.shortName} vs ${home.shortName}`}
            outcomeTitle={selectedTeam.shortName}
            logo={<NbaTeamBadge teamCode={selectedTeam.code} size="sm" />}
            selectedSide={mobileTradeSheet.displaySide}
            onChangeSide={(nextSide) =>
              setMobileTradeSheet((prev) => ({ ...prev, displaySide: nextSide }))
            }
            yesAsk={teamYesAsk}
            noAsk={teamNoAsk}
            yesBid={teamYesBid}
            noBid={teamNoBid}
            yesChance={teamYesChance}
            availableCash={availableCash}
            heldYes={teamHeldYes}
            heldNo={teamHeldNo}
            locale={locale}
            isSports
            onOpenCombo={onOpenComboBuilder}
            onReadRules={() =>
              setMobileOutcomeSheet({
                open: true,
                teamSide: mobileTradeSheet.teamSide,
                tab: 'rules',
              })
            }
            winConditionLabel={
              mobileTradeSheet.displaySide === 'yes'
                ? `if ${selectedTeam.shortName} wins`
                : `if ${otherTeam.shortName} wins`
            }
            disabled={!isBackendMode || !resolvedBackendMarketId}
            disabledMessage="Preview contract — no live market"
            submitting={mobileTradeSubmitting}
            error={mobileTradeError}
            onSubmitOrder={handleMobileSubmit}
          />
        );
      })()}
    </div>
  );
};
