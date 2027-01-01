import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowUpDown,
  Check,
  ChevronDown,
  Clock,
  ListFilter,
  ShieldCheck,
} from 'lucide-react';
import {
  getOrderBook,
  getPosition,
  PAYOUT,
} from '../engine';
import {
  CATEGORY_LABELS,
  formatKigaliDate,
  formatKigaliTime,
  formatNumber,
  formatPrice,
  formatVolumeContracts,
  translate,
  type Locale,
} from '../i18n';
import type { ExchangeServices } from '../api/services';
import type { MarketGovernanceDetail } from '../api/contracts';
import type { ExchangeState, Market, MarketEvent, OrderResult, Side } from '../types';
import type { NbaComboLeg } from '../sports/nbaTypes';
import { groupMarketsToDisplayItems, resolveEventForMarket } from '../utils/eventGrouping';
import {
  getClubLogoMeta,
  getMarketEntityLogo,
  getTicketOutcomeLogo,
  type EntityLogoMeta,
} from '../utils/entityLogos';
import { getMarketPrices, isMarketOpenForTrading } from '../utils/marketPricing';
import { getTimeZoneShortLabel } from '../utils/time';
import { BetTicket } from './BetTicket';
import { CategoryIcon } from './CategoryIcon';
import { ComboBuilderModal } from './ComboBuilderModal';
import { ComboDiamondIcon, ComboLaunchButton } from './ComboLaunchButton';
import { SportsLogo } from './sports/SportsLogo';
import {
  filterHistoryByTimeframe,
  type ChartSeries,
  type ChartTimeframe,
} from './StepLineChart';
import { UnifiedMarketHeader } from './market/UnifiedMarketHeader';
import { UnifiedMatchupStrip } from './market/UnifiedMatchupStrip';
import { UnifiedMarketChart } from './market/UnifiedMarketChart';
import { KalshiOrderBookDrawer } from './market/KalshiOrderBookDrawer';
import { SocialFeed } from './social/SocialFeed';
import { ContextStoriesPanel } from '../discovery/ContextStoriesPanel';
import { getDiscoveryCopy } from '../discovery/predictionMath';
import type { AttachablePositionOption, SocialActivityItem, SocialHubTab } from '../social/socialTypes';
import { MatchupTickerStrip } from './mobile/MatchupTickerStrip';
import { OutcomeDetailSheet, type OutcomeSheetTab } from './mobile/OutcomeDetailSheet';
import { useScrollChrome } from './mobile/MobileScrollChrome';
import { ArrowLeft, MessageCircle, Share2, Star } from 'lucide-react';

type Timeframe = '1D' | '1W' | '1M' | 'ALL';

interface MarketDetailViewProps {
  state: ExchangeState;
  services?: ExchangeServices;
  market: Market;
  event?: MarketEvent;
  locale: Locale;
  isWatched: boolean;
  activeAlertCount?: number;
  onToggleWatch: (marketId: string) => void;
  onOpenAlertModal?: (market: Market) => void;
  onShare: () => void;
  onSelectMarket: (marketId: string) => void;
  onOpenRelatedMarket: (market: Market) => void;
  onBack: () => void;
  onTrade: (result: OrderResult, side: Side, isCashout?: boolean) => void;
  onOpenMobileTicket: (market: Market, side: Side, mode?: 'buy' | 'cashout') => void;
  onNotify?: (msg: string) => void;
  onRequestMarket?: () => void;
  onOpenHelp?: () => void;
  onOpenSocialHub?: (tab: SocialHubTab) => void;
  onOpenStory?: (storyId: number) => void;
}

const LIFECYCLE_STEPS = [
  'market.state.open',
  'market.state.closed',
  'market.state.determined',
  'market.state.disputed',
  'market.state.settled',
] as const;

function getOutcomeRowLogoMeta(
  m: Market,
  rowLabel: string,
  isSportsFixture: boolean
): EntityLogoMeta | null {
  const resolved = getTicketOutcomeLogo(m, rowLabel);
  if (resolved) return resolved;
  if (isSportsFixture || (m.category === 'Sports' && !rowLabel.toLowerCase().includes('league') && !rowLabel.toLowerCase().includes('championship'))) {
    return getClubLogoMeta(rowLabel);
  }
  return getMarketEntityLogo(m);
}

export const MarketDetailView: React.FC<MarketDetailViewProps> = ({
  state,
  services,
  market,
  event,
  locale,
  isWatched,
  activeAlertCount = 0,
  onToggleWatch,
  onOpenAlertModal,
  onShare,
  onSelectMarket,
  onOpenRelatedMarket,
  onBack,
  onTrade,
  onOpenMobileTicket,
  onNotify,
  onRequestMarket,
  onOpenSocialHub,
  onOpenStory,
}) => {
  const [timeframe, setTimeframe] = useState<ChartTimeframe>('ALL');
  const [ticketSide, setTicketSide] = useState<Side>('yes');
  const [prefillLimit, setPrefillLimit] = useState<{
    price: number;
    side: Side;
    seq: number;
  } | null>(null);
  const [rulesOpen, setRulesOpen] = useState(true);
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [governance, setGovernance] = useState<MarketGovernanceDetail | null>(null);
  const [detailByMarketId, setDetailByMarketId] = useState<Record<string, MarketGovernanceDetail>>({});
  const [expandedMarketId, setExpandedMarketId] = useState<string | null>(null);
  const [sortAsc, setSortAsc] = useState(false);
  const [liveChatOpen, setLiveChatOpen] = useState(false);
  const [outcomeSheetState, setOutcomeSheetState] = useState<{
    open: boolean;
    tab: OutcomeSheetTab;
    marketId?: string;
  }>({ open: false, tab: 'book' });
  const { isCollapsedDetail, pushFocusedDetail, chromeVisible } = useScrollChrome();

  useEffect(() => {
    return pushFocusedDetail();
  }, [pushFocusedDetail]);
  const [disputeReason, setDisputeReason] = useState('');
  const [comboBuilderOpen, setComboBuilderOpen] = useState(false);
  const [comboLegs, setComboLegs] = useState<NbaComboLeg[]>([]);
  const [rulesMarketId, setRulesMarketId] = useState<string>(market.id);
  const [bookRefreshTick, setBookRefreshTick] = useState(0);

  const socialRef = useRef<HTMLDivElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setRulesMarketId(market.id);
    setExpandedMarketId(null);
  }, [market.id]);

  useEffect(() => {
    const onOrderUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ marketId?: string; marketIds?: string[] }>).detail;
      if (
        !detail ||
        detail.marketId === market.id ||
        (expandedMarketId && detail.marketId === expandedMarketId) ||
        (Array.isArray(detail.marketIds) &&
          (detail.marketIds.includes(market.id) ||
            (expandedMarketId ? detail.marketIds.includes(expandedMarketId) : false)))
      ) {
        setBookRefreshTick((t) => t + 1);
      }
    };
    window.addEventListener('esekoko:order-updated', onOrderUpdated);
    return () => window.removeEventListener('esekoko:order-updated', onOrderUpdated);
  }, [market.id, expandedMarketId]);

  const isBackendMode = services?.core.kind === 'backend';
  const targetDetailMarketId = expandedMarketId ?? market.id;
  const marketSnapshotKey = [
    market.id,
    market.volumeContracts ?? '',
    market.humanVolumeContracts ?? '',
    market.lastYesPrice ?? '',
    market.bestYesBid ?? '',
    market.bestNoBid ?? '',
    market.askYes ?? '',
    market.askNo ?? '',
  ].join('|');

  useEffect(() => {
    if (!services || (!timelineOpen && !isBackendMode)) return;
    let active = true;
    void services.core.getMarketDetail(market.id).then((res) => {
      if (active && res.ok && res.data) {
        const payload = res.data;
        setGovernance(payload);
        setDetailByMarketId((prev) => ({ ...prev, [market.id]: payload }));
      }
    });
    return () => {
      active = false;
    };
  }, [services, timelineOpen, isBackendMode, market.id, marketSnapshotKey, bookRefreshTick]);

  useEffect(() => {
    if (!services || !isBackendMode || !targetDetailMarketId || targetDetailMarketId === market.id) return;
    let active = true;
    void services.core.getMarketDetail(targetDetailMarketId).then((res) => {
      if (active && res.ok && res.data) {
        const payload = res.data;
        setDetailByMarketId((prev) => ({ ...prev, [targetDetailMarketId]: payload }));
      }
    });
    return () => {
      active = false;
    };
  }, [services, isBackendMode, targetDetailMarketId, market.id, bookRefreshTick]);

  const resolvedBundle = useMemo(
    () =>
      resolveEventForMarket(
        market,
        event ? [event, ...state.events.filter((e) => e.id !== event.id)] : state.events,
        state.markets
      ),
    [market, event, state.events, state.markets]
  );

  const resolvedEvent = resolvedBundle.event;
  const siblingMarkets = useMemo(
    () => (resolvedBundle.eventMarkets.length > 1 ? resolvedBundle.eventMarkets : []),
    [resolvedBundle.eventMarkets]
  );

  const relatedGroups = useMemo(() => {
    const siblingIds = new Set(resolvedBundle.eventMarkets.map((m) => m.id));
    const candidates = state.markets.filter(
      (m) => !siblingIds.has(m.id) && isMarketOpenForTrading(m)
    );
    return groupMarketsToDisplayItems(candidates, state.events)
      .sort((a, b) => {
        const twoSidedA = getMarketPrices(state, a.primaryMarket).isTwoSided ? 0 : 1;
        const twoSidedB = getMarketPrices(state, b.primaryMarket).isTwoSided ? 0 : 1;
        if (twoSidedA !== twoSidedB) return twoSidedA - twoSidedB;
        const sameCatA = a.primaryMarket.category === market.category ? 0 : 1;
        const sameCatB = b.primaryMarket.category === market.category ? 0 : 1;
        if (sameCatA !== sameCatB) return sameCatA - sameCatB;
        return b.totalVolume - a.totalVolume;
      })
      .slice(0, 4);
  }, [state, market.category, resolvedBundle.eventMarkets]);

  const activeHistory =
    isBackendMode && governance?.marketId === market.id && governance.history && governance.history.length > 0
      ? governance.history
      : market.history;

  const book = useMemo(() => {
    if (isBackendMode && governance?.marketId === market.id && governance.book) {
      return governance.book;
    }
    return getOrderBook(state, market.id);
  }, [isBackendMode, governance, state, market.id]);

  const marketPrices = useMemo(
    () =>
      getMarketPrices(state, market, undefined, {
        bestYesBid: book.yes[0]?.[0] ?? null,
        bestNoBid: book.no[0]?.[0] ?? null,
      }),
    [state, market, book]
  );

  const anchorEndMs = Date.now();
  const anchorStartMs = useMemo(() => {
    const rows = resolvedEvent && siblingMarkets.length > 1 ? siblingMarkets : [market];
    const candidates = rows
      .flatMap((m) => [
        m.openAt ?? null,
        m.createdAt ?? null,
        ...(m.id === market.id ? [activeHistory[0]?.ts ?? null] : [m.history[0]?.ts ?? null]),
      ])
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0);
    return candidates.length > 0 ? Math.min(...candidates) : undefined;
  }, [resolvedEvent, siblingMarkets, market, activeHistory]);

  const chartSeries: ChartSeries[] = useMemo(() => {
    if (resolvedEvent && siblingMarkets.length > 1) {
      return siblingMarkets.map((m, idx) => {
        const rowPrices = m.id === market.id ? marketPrices : getMarketPrices(state, m);
        return {
          id: m.id,
          label: m.shortLabel ? m.shortLabel[locale] : m.title[locale],
          color:
            m.seriesColor ??
            (idx === 0
              ? 'var(--series-1)'
              : idx === 1
                ? 'var(--series-2)'
                : idx === 2
                  ? 'var(--series-3)'
                  : 'var(--primary)'),
          points: filterHistoryByTimeframe(
            m.id === market.id ? activeHistory : m.history,
            timeframe,
            {
              anchorStartMs,
              anchorEndMs,
              currentPrice: rowPrices.chancePct,
            }
          ),
        };
      });
    }
    return [
      {
        id: market.id,
        label: translate(locale, 'answer.yes'),
        color: 'var(--yes)',
        points: filterHistoryByTimeframe(activeHistory, timeframe, {
          anchorStartMs,
          anchorEndMs,
          currentPrice: marketPrices.chancePct,
        }),
      },
    ];
  }, [
    resolvedEvent,
    siblingMarkets,
    market,
    marketPrices,
    state,
    activeHistory,
    timeframe,
    anchorStartMs,
    anchorEndMs,
    locale,
  ]);

  const recentTrades = useMemo(() => {
    if (isBackendMode && governance?.marketId === market.id && governance.recentTrades) {
      return governance.recentTrades.slice(0, 12);
    }
    return state.trades.filter((t) => t.marketId === market.id).slice(0, 12);
  }, [isBackendMode, governance, state.trades, market.id]);

  const pos = getPosition(state, market.id);

  const catKey = CATEGORY_LABELS[market.category] ?? 'category.all';
  const activeStepIdx =
    market.status === 'open'
      ? 0
      : market.status === 'closed'
        ? 1
        : market.status === 'determined'
          ? 2
          : market.status === 'disputed'
            ? 3
            : 4;

  const yesWord = translate(locale, 'answer.yes');
  const noWord = translate(locale, 'answer.no');
  const outcomeRows = resolvedEvent && siblingMarkets.length > 1 ? siblingMarkets : [market];
  const entityLogo = getMarketEntityLogo(market);
  const totalEventVolume = outcomeRows.reduce(
    (sum, item) => sum + (item.humanVolumeContracts ?? item.volumeContracts),
    0
  );
  const rulesTargetMarket =
    outcomeRows.find((o) => o.id === rulesMarketId) ?? market;
  const gameMeta = market.game;

  const importantNotice = useMemo(() => {
    if (gameMeta?.league === 'rwanda-premier-league' || market.category === 'Sports' && outcomeRows.length >= 3) {
      return 'Settled on official 90 minutes plus stoppage time (does not include extra time or penalties). Exactly one outcome resolves Yes.';
    }
    if (resolvedEvent?.mutuallyExclusive && outcomeRows.length > 1) {
      return 'Mutually exclusive event group: exactly one outcome range resolves Yes based on the final official release.';
    }
    if (market.category === 'Weather & farming') {
      return 'Settled against verified daily weather station observations for the specified station and date window.';
    }
    if (market.category === 'Economy' || market.category === 'Finance') {
      return 'Trading closes before scheduled official publication. Settlement uses the first official release for the specified period.';
    }
    return null;
  }, [gameMeta?.league, market.category, outcomeRows.length, resolvedEvent?.mutuallyExclusive]);

  const handleBookClick = (side: Side, price: number) => {
    setTicketSide(side);
    setPrefillLimit({ side, price, seq: Date.now() });
  };

  const handleDownloadSnapshot = () => {
    try {
      const payload = {
        exported_at: new Date().toISOString(),
        title: resolvedEvent ? resolvedEvent.title[locale] : market.title[locale],
        market_id: market.id,
        category: market.category,
        source: market.source,
        volume_contracts: totalEventVolume,
        outcomes: outcomeRows.map((o) => ({
          id: o.id,
          label: o.shortLabel ? o.shortLabel[locale] : o.title[locale],
          chance_pct: getMarketPrices(state, o).chancePct,
          volume_contracts: o.humanVolumeContracts ?? o.volumeContracts,
        })),
        book: governance?.fullBook ?? governance?.book ?? book,
        recent_trades: recentTrades,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `esekoko-market-${market.id}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onNotify?.('Exported market snapshot');
    } catch {
      onNotify?.('Could not export snapshot');
    }
  };

  const orderedOutcomeRows = useMemo(() => {
    if (!sortAsc) return outcomeRows;
    return [...outcomeRows].sort((a, b) => {
      const pa = (a.id === market.id ? marketPrices : getMarketPrices(state, a)).chancePct ?? -1;
      const pb = (b.id === market.id ? marketPrices : getMarketPrices(state, b)).chancePct ?? -1;
      return pb - pa;
    });
  }, [outcomeRows, sortAsc, market.id, marketPrices, state]);

  const activeTicketMarket =
    outcomeRows.find((o) => o.id === (expandedMarketId ?? rulesMarketId)) ?? market;

  const isSportsLive = gameMeta?.status === 'live';

  const headerLogo = entityLogo ? (
    <SportsLogo
      src={entityLogo.src}
      alt={market.source}
      fallbackCode={entityLogo.code}
      color={entityLogo.color}
      pad={entityLogo.pad}
      size="lg"
      rounded="square"
    />
  ) : (
    <CategoryIcon category={market.category} size="lg" />
  );

  const legendItems = useMemo(
    () =>
      chartSeries.map((s) => {
        const lastVal = s.points[s.points.length - 1]?.yes;
        const firstVal = s.points[0]?.yes;
        const sDelta =
          lastVal !== undefined && firstVal !== undefined
            ? Math.round(lastVal - firstVal)
            : 0;
        return {
          id: s.id,
          label: s.label,
          value: lastVal ?? null,
          delta: sDelta,
          color: s.color,
        };
      }),
    [chartSeries]
  );

  const awayClubMeta = gameMeta ? getClubLogoMeta(gameMeta.homeTeamName) : null;
  const homeClubMeta = gameMeta ? getClubLogoMeta(gameMeta.awayTeamName) : null;
  const gameStartMs =
    gameMeta?.startTime != null
      ? typeof gameMeta.startTime === 'number'
        ? gameMeta.startTime * (gameMeta.startTime < 1e12 ? 1000 : 1)
        : Date.parse(String(gameMeta.startTime))
      : null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className="pb-24 md:pb-12"
    >
      {/* Collapsed sticky mobile header on scroll down */}
      <div
        className={`glass-bar fixed left-0 right-0 top-0 z-30 flex h-[54px] items-center justify-between gap-2 border-b border-[var(--line)] px-3 pt-safe transition-transform duration-200 md:hidden ${
          isCollapsedDetail ? 'translate-y-0' : '-translate-y-full pointer-events-none'
        }`}
        aria-hidden={!isCollapsedDetail}
      >
        <button
          type="button"
          onClick={onBack}
          aria-label={translate(locale, 'nav.back')}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--text)] active:bg-[var(--field)]"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <span className="min-w-0 flex-1 truncate text-center text-sm font-extrabold text-[var(--text)]">
          {resolvedEvent ? resolvedEvent.title[locale] : market.title[locale]}
        </span>
        {onShare ? (
          <button
            type="button"
            onClick={onShare}
            aria-label="Share"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--text)] active:bg-[var(--field)]"
          >
            <Share2 className="h-[18px] w-[18px]" />
          </button>
        ) : (
          <span className="h-11 w-11 shrink-0" />
        )}
      </div>

      {/* Sibling games ticker strip on mobile Sports detail */}
      {market.category === 'Sports' && siblingMarkets.length > 1 && (
        <MatchupTickerStrip
          state={state}
          markets={siblingMarkets}
          activeMarketId={activeTicketMarket.id}
          locale={locale}
          onSelectMarket={(m) => onSelectMarket(m.id)}
        />
      )}

      {/* MOBILE FOCUSED ACTION BAR + TITLE (no global header, no category strip) */}
      <div className="mb-3 space-y-2 md:hidden">
        <div className="flex items-center justify-between pt-safe">
          <button
            type="button"
            onClick={onBack}
            aria-label={translate(locale, 'nav.back')}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--text)] active:bg-[var(--field)]"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleWatch(market.id)}
              aria-label={
                isWatched ? translate(locale, 'kalshi.unwatch') : translate(locale, 'kalshi.watch')
              }
              className={`flex h-10 w-10 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface-subtle)] active:bg-[var(--field)] ${
                isWatched ? 'text-[var(--primary)]' : 'text-[var(--text)]'
              }`}
            >
              <Star className={`h-4 w-4 ${isWatched ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onShare}
              aria-label="Share"
              className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--text)] active:bg-[var(--field)]"
            >
              <Share2 className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="text-center">
          <div className="text-[11px] font-extrabold uppercase tracking-[0.08em] text-[var(--muted)]">
            {translate(locale, catKey)}
          </div>
          <h1 className="mt-0.5 text-[22px] font-extrabold leading-tight tracking-[-0.025em] text-[var(--text)]">
            {resolvedEvent ? resolvedEvent.title[locale] : market.title[locale]}
          </h1>
        </div>
      </div>

      {/* Desktop 2-column split matching Kalshi / NBA Market Detail */}
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* LEFT COLUMN */}
        <div className="min-w-0 space-y-6">
          {/* Desktop Unified Kalshi/NBA Header */}
          <div className="hidden md:block">
          <UnifiedMarketHeader
            logo={headerLogo}
            backLabel={translate(locale, catKey)}
            backTitle={translate(locale, 'nav.back')}
            title={resolvedEvent ? resolvedEvent.title[locale] : market.title[locale]}
            subtitle={
              <span className="truncate max-w-[180px] sm:max-w-none">{market.source}</span>
            }
            metaLine={
              <>
                {market.period && <span>{market.period}</span>}
                {market.period && <span aria-hidden="true">·</span>}
                <span>
                  {translate(locale, 'market.closes', {
                    date: formatKigaliDate(market.closesAt, locale),
                  })}
                </span>
                {gameMeta?.venue && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{gameMeta.venue}</span>
                  </>
                )}
              </>
            }
            onBack={onBack}
            onCalendarClick={() => {
              setTimelineOpen(true);
              timelineRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }}
            calendarTitle={translate(locale, 'kalshi.timelinePayout')}
            onChatClick={() =>
              socialRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
            }
            chatTitle="Community discussion"
            onDownloadClick={handleDownloadSnapshot}
            downloadTitle="Download snapshot"
            onAlertClick={onOpenAlertModal ? () => onOpenAlertModal(market) : undefined}
            alertLabel={translate(locale, 'alerts.setAlert')}
            activeAlertCount={activeAlertCount}
            isWatched={isWatched}
            onToggleWatch={() => onToggleWatch(market.id)}
            watchLabel={
              isWatched ? translate(locale, 'kalshi.unwatch') : translate(locale, 'kalshi.watch')
            }
            onLiveChatClick={() => setLiveChatOpen(true)}
            isLive={isSportsLive}
          />
          </div>

          {/* Unified Centered Matchup Strip for sports head-to-head fixtures (matches NBA/Kalshi EPL) */}
          {gameMeta && awayClubMeta && homeClubMeta && (
            <UnifiedMatchupStrip
              status={gameMeta.status}
              away={{
                code: awayClubMeta.code,
                badge: (
                  <SportsLogo
                    src={awayClubMeta.src}
                    alt={gameMeta.homeTeamName}
                    fallbackCode={awayClubMeta.code}
                    color={awayClubMeta.color}
                    pad={awayClubMeta.pad}
                    size="lg"
                    rounded="full"
                  />
                ),
                score: gameMeta.homeScore,
              }}
              home={{
                code: homeClubMeta.code,
                badge: (
                  <SportsLogo
                    src={homeClubMeta.src}
                    alt={gameMeta.awayTeamName}
                    fallbackCode={homeClubMeta.code}
                    color={homeClubMeta.color}
                    pad={homeClubMeta.pad}
                    size="lg"
                    rounded="full"
                  />
                ),
                score: gameMeta.awayScore,
              }}
              heading={
                gameMeta.matchweek ? `Matchweek ${gameMeta.matchweek}` : gameMeta.status
              }
              timeLabel={
                gameStartMs && Number.isFinite(gameStartMs)
                  ? formatKigaliDate(gameStartMs, locale)
                  : 'Scheduled'
              }
              subLabel={
                gameStartMs && Number.isFinite(gameStartMs)
                  ? `${formatKigaliTime(gameStartMs)} ${getTimeZoneShortLabel(gameStartMs, 'Africa/Kigali')}`
                  : undefined
              }
              finalDateLabel={
                gameStartMs && Number.isFinite(gameStartMs)
                  ? formatKigaliDate(gameStartMs, locale)
                  : undefined
              }
            />
          )}

          {/* Unified NBA-style Multi-Line Step Chart (all series stay bright & crisp) */}
          <UnifiedMarketChart
            series={chartSeries}
            legendItems={legendItems}
            locale={locale}
            timeframe={timeframe}
            timeframes={
              isSportsLive
                ? (['LIVE', '1D', '1W', '1M', 'ALL'] as const)
                : (['1D', '1W', '1M', 'ALL'] as const)
            }
            onChangeTimeframe={setTimeframe}
            volumeContent={
              <>
                {formatVolumeContracts(
                  siblingMarkets.length > 1
                    ? totalEventVolume
                    : (market.humanVolumeContracts ?? market.volumeContracts),
                  locale
                )}
                {typeof market.botVolumeContracts === 'number' && market.botVolumeContracts > 0 && (
                  <span className="ml-1.5 text-[11px] opacity-80">
                    ({formatNumber(market.botVolumeContracts, locale)} bot)
                  </span>
                )}
              </>
            }
          />

          {/* Mobile inline comment trigger bar */}
          <button
            type="button"
            onClick={() => socialRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            className="flex w-full items-center justify-between gap-3 rounded-[16px] border border-[var(--line)] bg-[var(--surface-subtle)] px-4 py-3 text-left transition-colors active:bg-[var(--field)] md:hidden"
            data-testid="market-mobile-comment-bar"
          >
            <span className="truncate text-xs font-semibold text-[var(--muted)]">
              Get the conversation started
            </span>
            <MessageCircle className="h-4 w-4 shrink-0 text-[var(--muted)]" />
          </button>

          {/* Mobile compact Kalshi Markets rows (opens OutcomeDetailSheet popover — NO inline accordion!) */}
          <section className="space-y-2 md:hidden" data-testid="market-mobile-markets-list">
            <div className="flex items-center justify-between">
              <h2 className="text-[20px] font-extrabold tracking-[-0.02em] text-[var(--text)]">
                Markets
              </h2>
              <button
                type="button"
                onClick={() => setOutcomeSheetState({ open: true, tab: 'rules', marketId: activeTicketMarket.id })}
                className="text-xs font-bold text-[var(--muted)] underline decoration-dotted underline-offset-4"
              >
                {locale === 'fr' ? 'Règles' : locale === 'rw' ? 'Amategeko' : 'Rules'}
              </button>
            </div>
            <div className="divide-y divide-[var(--line)]/50">
              {orderedOutcomeRows.map((m, idx) => {
                const rowPrices = getMarketPrices(state, m);
                const rowChance = rowPrices.chancePct ?? 50;
                const rowNoChance = Math.max(1, Math.min(99, 100 - rowChance));
                const rowOpen = isMarketOpenForTrading(m);
                const rowLabel =
                  resolvedEvent && m.shortLabel ? m.shortLabel[locale] : m.title[locale];
                const rowBadge = getOutcomeRowLogoMeta(m, rowLabel, Boolean(gameMeta));
                const barColor =
                  resolvedEvent && outcomeRows.length > 1
                    ? m.seriesColor ?? (idx === 0 ? 'var(--series-1)' : idx === 1 ? 'var(--series-2)' : 'var(--primary)')
                    : 'var(--yes)';

                return (
                  <div
                    key={`mob-${m.id}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setRulesMarketId(m.id);
                      setOutcomeSheetState({ open: true, tab: 'book', marketId: m.id });
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setRulesMarketId(m.id);
                        setOutcomeSheetState({ open: true, tab: 'book', marketId: m.id });
                      }
                    }}
                    className="flex cursor-pointer items-center justify-between gap-3 py-3.5 transition-colors active:bg-[var(--field)]/40"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      {rowBadge ? (
                        <SportsLogo
                          src={rowBadge.src}
                          alt={rowLabel}
                          fallbackCode={rowBadge.code}
                          color={rowBadge.color}
                          pad={rowBadge.pad}
                          size="md"
                          rounded="full"
                        />
                      ) : (
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: barColor }}
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[15px] font-bold text-[var(--text)]">
                          {rowLabel}
                        </div>
                        <div className="mt-1.5 h-[3px] w-full max-w-[140px] overflow-hidden rounded-full bg-[var(--field)]">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.max(4, rowChance)}%`,
                              backgroundColor: barColor,
                            }}
                          />
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        disabled={!rowOpen}
                        aria-label={`${rowLabel} ${yesWord} ${rowChance}%`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setRulesMarketId(m.id);
                          setTicketSide('yes');
                          onOpenMobileTicket(m, 'yes', 'buy');
                        }}
                        className="flex h-10 min-w-[60px] items-center justify-center rounded-full border border-[#00A870]/45 bg-[#00A870]/12 px-3 text-[13px] font-extrabold tabular-nums text-[#00A870] disabled:opacity-45 dark:text-[#2EE6A6]"
                      >
                        {rowPrices.chancePct !== null ? `${rowChance}%` : '—'}
                      </button>
                      <button
                        type="button"
                        disabled={!rowOpen}
                        aria-label={`${rowLabel} ${noWord} ${rowNoChance}%`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setRulesMarketId(m.id);
                          setTicketSide('no');
                          onOpenMobileTicket(m, 'no', 'buy');
                        }}
                        className="flex h-10 min-w-[60px] items-center justify-center rounded-full border border-[#D92D20]/40 bg-[#D92D20]/10 px-3 text-[13px] font-extrabold tabular-nums text-[#D92D20] disabled:opacity-45 dark:text-[#F87171]"
                      >
                        {rowPrices.chancePct !== null ? `${rowNoChance}%` : '—'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Desktop Expandable Outcome Rows Table (Clicking expands/collapses Kalshi Order book / Graph inline) */}
          <section className="hidden border-t border-[var(--line)]/70 md:block">
            <div className="flex items-center justify-between gap-2 pt-2.5 lg:hidden">
              <button
                type="button"
                onClick={() => setComboBuilderOpen(true)}
                aria-label={
                  comboLegs.length > 0
                    ? `Open Combo builder (${comboLegs.length} legs selected)`
                    : 'Open Combo builder'
                }
                className="glass-control inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[11px] font-extrabold uppercase tracking-[0.06em] text-[var(--text)] hover:border-[var(--primary)]/60"
              >
                <ComboDiamondIcon className="h-3.5 w-3.5 shrink-0" />
                <span>Combo</span>
                {comboLegs.length > 0 && (
                  <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--primary)] px-1 text-[10px] font-extrabold tabular-nums text-[var(--on-primary)]">
                    {comboLegs.length}
                  </span>
                )}
              </button>
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-4 border-b border-[var(--line)]/60 py-2.5 text-xs font-semibold text-[var(--muted)]">
              <span className="truncate">
                {resolvedEvent ? resolvedEvent.description[locale] : translate(locale, 'kalshi.outcome')}
              </span>
              <span className="min-w-[84px] text-center">{translate(locale, 'chart.chance')}</span>
              <div className="hidden min-w-[172px] items-center justify-end gap-2 sm:flex">
                <button
                  type="button"
                  onClick={() => onNotify?.('Showing active outcome contracts')}
                  aria-label="Filter outcomes"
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
              {orderedOutcomeRows.map((m, idx) => {
                const isExpanded = expandedMarketId === m.id;
                const rowDetail = detailByMarketId[m.id] ?? (m.id === market.id ? governance : undefined);
                const rowBook =
                  isBackendMode && rowDetail?.book
                    ? rowDetail.book
                    : getOrderBook(state, m.id);
                const rowFullBook =
                  isBackendMode && rowDetail?.fullBook ? rowDetail.fullBook : rowBook;
                const rowPrices = getMarketPrices(
                  state,
                  m,
                  undefined,
                  rowDetail?.book
                    ? {
                        bestYesBid: rowBook.yes[0]?.[0] ?? null,
                        bestNoBid: rowBook.no[0]?.[0] ?? null,
                      }
                    : undefined
                );
                const rowOpen = isMarketOpenForTrading(m);
                const yAsk = rowPrices.bestYesAsk;
                const nAsk = rowPrices.bestNoAsk;
                const rowChance = rowPrices.chancePct;
                const rawRowHistory =
                  isBackendMode && rowDetail?.history && rowDetail.history.length > 0
                    ? rowDetail.history
                    : m.history;
                const mHistory = filterHistoryByTimeframe(rawRowHistory, timeframe, {
                  anchorStartMs,
                  anchorEndMs,
                  currentPrice: rowChance,
                });
                const mFirst = mHistory[0]?.yes;
                const mLast = mHistory[mHistory.length - 1]?.yes;
                const mDelta =
                  mFirst !== undefined && mLast !== undefined
                    ? Math.round(mLast - mFirst)
                    : 0;
                const rowTrades =
                  isBackendMode && rowDetail?.recentTrades
                    ? rowDetail.recentTrades.slice(0, 20)
                    : state.trades.filter((t) => t.marketId === m.id).slice(0, 20);
                const rowPos = getPosition(state, m.id);
                const dotColor =
                  resolvedEvent && outcomeRows.length > 1
                    ? m.seriesColor ??
                      (idx === 0
                        ? 'var(--series-1)'
                        : idx === 1
                          ? 'var(--series-2)'
                          : idx === 2
                            ? 'var(--series-3)'
                            : 'var(--primary)')
                    : 'var(--yes)';
                const rowLabel =
                  resolvedEvent && m.shortLabel ? m.shortLabel[locale] : m.title[locale];
                const rowBadge = getOutcomeRowLogoMeta(m, rowLabel, Boolean(gameMeta));

                return (
                  <div key={m.id}>
                    <div
                      role="button"
                      tabIndex={0}
                      aria-expanded={isExpanded}
                      onClick={() => {
                        setExpandedMarketId((prev) => (prev === m.id ? null : m.id));
                        setRulesMarketId(m.id);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setExpandedMarketId((prev) => (prev === m.id ? null : m.id));
                          setRulesMarketId(m.id);
                        }
                      }}
                      className={`flex cursor-pointer flex-wrap items-center justify-between gap-3 py-3.5 transition-colors sm:grid sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:gap-4 ${
                        isExpanded
                          ? 'bg-[var(--field)]/30 -mx-2 px-2 rounded-[8px]'
                          : 'hover:bg-[var(--field)]/20 -mx-2 px-2 rounded-[8px]'
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        {rowBadge ? (
                          <span
                            className="inline-flex shrink-0 rounded-full"
                            style={
                              resolvedEvent && outcomeRows.length > 1
                                ? { boxShadow: `0 0 0 1.5px ${dotColor}` }
                                : undefined
                            }
                          >
                            <SportsLogo
                              src={rowBadge.src}
                              alt={rowLabel}
                              fallbackCode={rowBadge.code}
                              color={rowBadge.color}
                              pad={rowBadge.pad}
                              size="md"
                              rounded="full"
                            />
                          </span>
                        ) : (
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: dotColor }}
                          />
                        )}
                        <span className="min-w-0 break-words text-sm font-extrabold leading-snug text-[var(--text)] sm:truncate">
                          {rowLabel}
                        </span>
                      </div>

                      <div className="flex shrink-0 items-baseline justify-end gap-1.5 tabular-nums sm:min-w-[84px] sm:justify-center">
                        <span className="text-base font-extrabold text-[var(--text)] sm:text-lg">
                          {rowChance !== null ? `${rowChance}%` : '—'}
                        </span>
                        {mDelta !== 0 && (
                          <span
                            className={`text-[11px] font-bold ${
                              mDelta > 0
                                ? 'text-[#00875F] dark:text-[#2EE6A6]'
                                : 'text-[#D92D20] dark:text-[#F87171]'
                            }`}
                          >
                            {mDelta > 0 ? `▲ ${mDelta}` : `▼ ${Math.abs(mDelta)}`}
                          </span>
                        )}
                      </div>

                      <div className="grid w-full grid-cols-2 items-center gap-2 sm:flex sm:w-auto sm:min-w-[172px] sm:justify-end">
                        <button
                          type="button"
                          disabled={!rowOpen}
                          onClick={(e) => {
                            e.stopPropagation();
                            setRulesMarketId(m.id);
                            setTicketSide('yes');
                            if (window.innerWidth < 1024) onOpenMobileTicket(m, 'yes', 'buy');
                          }}
                          className="h-9 w-full rounded-[8px] border border-[#00875F]/35 bg-[#00875F]/10 px-3 text-xs font-extrabold tabular-nums text-[#007A52] transition-colors hover:border-[#00875F] hover:bg-[#00875F]/18 disabled:opacity-45 sm:h-8 sm:w-auto sm:min-w-[82px] dark:border-[#00A870]/45 dark:bg-[#00A870]/12 dark:text-[#2EE6A6] dark:hover:border-[#00A870] dark:hover:bg-[#00A870]/22 whitespace-nowrap"
                        >
                          {yesWord} {yAsk !== null ? formatPrice(yAsk, locale) : '—'}
                        </button>
                        <button
                          type="button"
                          disabled={!rowOpen}
                          onClick={(e) => {
                            e.stopPropagation();
                            setRulesMarketId(m.id);
                            setTicketSide('no');
                            if (window.innerWidth < 1024) onOpenMobileTicket(m, 'no', 'buy');
                          }}
                          className="h-9 w-full rounded-[8px] border border-[#D92D20]/30 bg-[#D92D20]/8 px-3 text-xs font-extrabold tabular-nums text-[#B42318] transition-colors hover:border-[#D92D20] hover:bg-[#D92D20]/15 disabled:opacity-45 sm:h-8 sm:w-auto sm:min-w-[82px] dark:border-[#EF4444]/40 dark:bg-[#EF4444]/10 dark:text-[#F87171] dark:hover:border-[#EF4444] dark:hover:bg-[#EF4444]/20 whitespace-nowrap"
                        >
                          {noWord} {nAsk !== null ? formatPrice(nAsk, locale) : '—'}
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <KalshiOrderBookDrawer
                        outcomeLabel={rowLabel}
                        locale={locale}
                        book={rowBook}
                        fullBook={rowFullBook}
                        history={rawRowHistory}
                        currentProb={rowChance}
                        lastTradedPrice={rowTrades[0]?.yesPrice ?? m.lastYesPrice ?? rowChance}
                        volumeContracts={m.volumeContracts ?? m.humanVolumeContracts}
                        openInterest={rowDetail?.openInterest}
                        recentTrades={rowTrades}
                        userYesQty={rowPos.yes}
                        userNoQty={rowPos.no}
                        isLive={isSportsLive}
                        anchorStartMs={anchorStartMs}
                        anchorEndMs={anchorEndMs}
                        yesWord={yesWord}
                        noWord={noWord}
                        loading={isBackendMode && !rowDetail}
                        onSelectPrice={(side, price) => {
                          setExpandedMarketId(m.id);
                          setRulesMarketId(m.id);
                          handleBookClick(side, price);
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {importantNotice && (
            <div className="flex items-start gap-3 rounded-[10px] border border-[var(--primary)]/25 bg-[var(--primary)]/8 px-4 py-3 text-xs leading-relaxed text-[var(--text)]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary)]" />
              <div>
                <strong className="font-extrabold">Important information: </strong>
                <span className="text-[var(--text)]/90">{importantNotice}</span>
              </div>
            </div>
          )}

          {/* User holding banner (if any) */}
          {(pos.yes > 0 || pos.no > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface-subtle)] px-4 py-3.5">
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <span className="font-medium text-[var(--muted)]">
                  {translate(locale, 'trade.holding')}:
                </span>
                {pos.yes > 0 && (
                  <span className="font-bold tabular-nums text-[var(--yes)]">
                    {formatNumber(pos.yes, locale)} {yesWord}
                  </span>
                )}
                {pos.no > 0 && (
                  <span className="font-bold tabular-nums text-[var(--no)]">
                    {formatNumber(pos.no, locale)} {noWord}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() =>
                  onOpenMobileTicket(market, pos.yes > 0 ? 'yes' : 'no', 'cashout')
                }
                className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3.5 text-xs font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)]"
              >
                {translate(locale, 'trade.cashOut')}
              </button>
            </div>
          )}

          {/* Kalshi-style Accordions: Market Rules & Timeline and Payout */}
          <div ref={timelineRef} className="surface-crystal-static divide-y divide-[var(--line)] overflow-hidden rounded-[12px]">
            <div>
              <button
                type="button"
                onClick={() => setRulesOpen((o) => !o)}
                className="flex w-full items-center justify-between px-4 py-3.5 text-left"
              >
                <span className="flex items-center gap-2 text-sm font-extrabold text-[var(--text)]">
                  <ShieldCheck className="h-4 w-4 text-[var(--primary)]" />
                  <span>{translate(locale, 'market.rules')}</span>
                </span>
                <ChevronDown
                  className={`h-4 w-4 text-[var(--muted)] transition-transform ${
                    rulesOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
              <AnimatePresence initial={false}>
                {rulesOpen && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.16 }}
                    className="overflow-hidden"
                  >
                    <div className="space-y-3 border-t border-[var(--line)]/60 px-4 pb-4 pt-3 text-sm">
                      {outcomeRows.length > 1 && (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label
                            htmlFor="rules-outcome-select"
                            className="text-xs font-bold text-[var(--muted)]"
                          >
                            {translate(locale, 'kalshi.outcome')}
                          </label>
                          <select
                            id="rules-outcome-select"
                            value={rulesTargetMarket.id}
                            onChange={(e) => {
                              setRulesMarketId(e.target.value);
                              onSelectMarket(e.target.value);
                            }}
                            className="h-8 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-2.5 text-xs font-bold text-[var(--text)] focus:outline-none"
                          >
                            {outcomeRows.map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.shortLabel ? o.shortLabel[locale] : o.title[locale]}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                      <p className="leading-relaxed text-[var(--text)]">
                        {rulesTargetMarket.rules[locale]}
                      </p>
                      <p className="text-xs leading-relaxed text-[var(--muted)]">
                        {translate(locale, 'market.rulesAuthNote')}
                      </p>
                      <dl className="grid grid-cols-1 gap-3 border-t border-[var(--line)]/60 pt-3 text-xs sm:grid-cols-2">
                        <div>
                          <dt className="font-medium text-[var(--muted)]">
                            {translate(locale, 'market.source')}
                          </dt>
                          <dd className="mt-0.5 font-bold text-[var(--text)]">{rulesTargetMarket.source}</dd>
                        </div>
                        {rulesTargetMarket.period && (
                          <div>
                            <dt className="font-medium text-[var(--muted)]">Reporting period</dt>
                            <dd className="mt-0.5 font-bold text-[var(--text)]">{rulesTargetMarket.period}</dd>
                          </div>
                        )}
                        <div>
                          <dt className="font-medium text-[var(--muted)]">
                            {translate(locale, 'market.revisionPolicy')}
                          </dt>
                          <dd className="mt-0.5 text-[var(--text)]">{rulesTargetMarket.revisionPolicy}</dd>
                        </div>
                        <div className="sm:col-span-2">
                          <dt className="font-medium text-[var(--muted)]">
                            {translate(locale, 'market.cancelPolicy')}
                          </dt>
                          <dd className="mt-0.5 text-[var(--text)]">{rulesTargetMarket.cancellationPolicy}</dd>
                        </div>
                      </dl>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div>
              <button
                type="button"
                onClick={() => setTimelineOpen((o) => !o)}
                className="flex w-full items-center justify-between px-4 py-3.5 text-left"
              >
                <span className="flex items-center gap-2 text-sm font-extrabold text-[var(--text)]">
                  <Clock className="h-4 w-4 text-[var(--muted)]" />
                  <span>{translate(locale, 'kalshi.timelinePayout')}</span>
                </span>
                <ChevronDown
                  className={`h-4 w-4 text-[var(--muted)] transition-transform ${
                    timelineOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
              <AnimatePresence initial={false}>
                {timelineOpen && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.16 }}
                    className="overflow-hidden"
                  >
                    <div className="space-y-4 border-t border-[var(--line)]/60 px-4 pb-4 pt-3">
                      {/* 3-step milestone stepper (Kalshi parity) */}
                      <ol className="space-y-0">
                        <li className="relative flex gap-3 pb-4">
                          <span
                            aria-hidden="true"
                            className="absolute bottom-0 left-[9px] top-5 w-[2px] bg-[var(--primary)]"
                          />
                          <span className="relative mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary)] text-[var(--on-primary)]">
                            <Check className="h-3 w-3" strokeWidth={3} />
                          </span>
                          <div className="text-xs">
                            <div className="font-extrabold text-[var(--text)]">
                              {market.openAt ?? governance?.openAt
                                ? 'Market open'
                                : 'Market created (open time unset)'}
                            </div>
                            <div className="text-[var(--muted)]">
                              {(() => {
                                const openedTs = market.openAt ?? governance?.openAt;
                                if (openedTs) {
                                  return `${formatKigaliDate(openedTs, locale)} · ${formatKigaliTime(openedTs)} ${getTimeZoneShortLabel(openedTs, 'Africa/Kigali')}`;
                                }
                                const createdTs = market.createdAt ?? governance?.createdAt;
                                return createdTs
                                  ? `${formatKigaliDate(createdTs, locale)} · ${formatKigaliTime(createdTs)} ${getTimeZoneShortLabel(createdTs, 'Africa/Kigali')}`
                                  : 'Open time not recorded';
                              })()}
                            </div>
                          </div>
                        </li>
                        <li className="relative flex gap-3 pb-4">
                          <span
                            aria-hidden="true"
                            className={`absolute bottom-0 left-[9px] top-5 w-[2px] ${
                              activeStepIdx >= 1 ? 'bg-[var(--primary)]' : 'bg-[var(--line)]'
                            }`}
                          />
                          <span
                            className={`relative mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                              activeStepIdx >= 1
                                ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--on-primary)]'
                                : 'border-[var(--line)] bg-[var(--surface)]'
                            }`}
                          >
                            {activeStepIdx >= 1 ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
                          </span>
                          <div className="text-xs">
                            <div className="font-extrabold text-[var(--text)]">Market closes</div>
                            <div className="text-[var(--muted)]">
                              {formatKigaliDate(market.closesAt, locale)} · {formatKigaliTime(market.closesAt)} {getTimeZoneShortLabel(market.closesAt, 'Africa/Kigali')}
                              {market.period ? ` · Period: ${market.period}` : ''}
                            </div>
                          </div>
                        </li>
                        {market.expectedPublicationAt ? (
                          <li className="relative flex gap-3 pb-4">
                            <span
                              aria-hidden="true"
                              className={`absolute bottom-0 left-[9px] top-5 w-[2px] ${
                                activeStepIdx >= 2 ? 'bg-[var(--primary)]' : 'bg-[var(--line)]'
                              }`}
                            />
                            <span
                              className={`relative mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                                activeStepIdx >= 2
                                  ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--on-primary)]'
                                  : 'border-[var(--line)] bg-[var(--surface)]'
                              }`}
                            >
                              {activeStepIdx >= 2 ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
                            </span>
                            <div className="text-xs">
                              <div className="font-extrabold text-[var(--text)]">
                                Expected result publication
                              </div>
                              <div className="text-[var(--muted)]">
                                {formatKigaliDate(market.expectedPublicationAt, locale)} · {formatKigaliTime(market.expectedPublicationAt)} {getTimeZoneShortLabel(market.expectedPublicationAt, 'Africa/Kigali')}
                              </div>
                            </div>
                          </li>
                        ) : null}
                        <li className="relative flex gap-3">
                          <span
                            className={`relative mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                              activeStepIdx >= 4
                                ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--on-primary)]'
                                : 'border-[var(--line)] bg-[var(--surface)]'
                            }`}
                          >
                            {activeStepIdx >= 4 ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
                          </span>
                          <div className="text-xs">
                            <div className="font-extrabold text-[var(--text)]">
                              Latest determination deadline
                            </div>
                            <div className="text-[var(--muted)]">
                              {formatKigaliDate(market.latestDeterminationAt, locale)} · {formatPrice(PAYOUT, locale)} per winning contract after settlement
                            </div>
                          </div>
                        </li>
                      </ol>

                      <div className="border-t border-[var(--line)]/60 pt-3">
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                          {LIFECYCLE_STEPS.map((key, idx) => {
                            const active = idx === activeStepIdx;
                            const done = idx < activeStepIdx;
                            return (
                              <div key={key} className="space-y-1.5">
                                <div
                                  className={`h-1.5 rounded-full ${
                                    active || done ? 'bg-[var(--primary)]' : 'bg-[var(--line)]'
                                  }`}
                                />
                                <div
                                  className={`text-[11px] leading-tight ${
                                    active
                                      ? 'font-bold text-[var(--text)]'
                                      : 'font-medium text-[var(--muted)]'
                                  }`}
                                >
                                  {translate(locale, key)}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[var(--line)]/60 pt-3 text-[11px] text-[var(--muted)]">
                        {market.seriesCode && (
                          <span>
                            Series <strong className="text-[var(--text)]">{market.seriesCode}</strong>
                          </span>
                        )}
                        {resolvedEvent && (
                          <span>
                            Event <strong className="text-[var(--text)]">#{resolvedEvent.id}</strong>
                          </span>
                        )}
                        <span>
                          Contract <strong className="text-[var(--text)]">#{market.id}</strong>
                        </span>
                      </div>

                      {governance?.determination && (
                        <div className="space-y-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--field)]/50 p-3 text-xs">
                          <div className="font-bold text-[var(--text)]">
                            Determination ({governance.determination.outcome.toUpperCase()} ·{' '}
                            {governance.determination.status})
                          </div>
                          <div className="text-[var(--muted)]">
                            {governance.determination.observed_value}
                          </div>
                          {governance.determination.source_url && (
                            <div className="truncate text-[var(--primary)]">
                              {governance.determination.source_url}
                            </div>
                          )}
                        </div>
                      )}

                      {services &&
                        governance &&
                        (governance.status === 'determined' || governance.status === 'disputed') &&
                        (governance.canDispute === false ? (
                          <p className="pt-1 text-xs text-[var(--muted)]">
                            {governance.viewerDisputed
                              ? 'You have already filed a dispute for this market.'
                              : 'Only accounts that traded in this market can file a dispute during the dispute window.'}
                          </p>
                        ) : (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              void services.core.fileDispute(market.id, disputeReason).then((res) => {
                                if (!res.ok) {
                                  onNotify?.(res.error ?? 'Could not file dispute');
                                  return;
                                }
                                setDisputeReason('');
                                onNotify?.('Dispute filed for review.');
                                void services.core.getMarketDetail(market.id).then((d) => {
                                  if (d.ok && d.data) setGovernance(d.data);
                                });
                              });
                            }}
                            className="flex gap-2 pt-1"
                          >
                            <input
                              type="text"
                              value={disputeReason}
                              onChange={(e) => setDisputeReason(e.target.value)}
                              placeholder="Dispute reason (min 10 chars)..."
                              className="h-9 flex-1 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs text-[var(--text)]"
                            />
                            <button
                              type="submit"
                              className="h-9 rounded-[8px] border border-[var(--line)] px-3 text-xs font-bold text-[var(--no-text)] hover:bg-[var(--field)]"
                            >
                              Dispute
                            </button>
                          </form>
                        ))}

                      {governance && governance.audit.length > 0 && (
                        <div className="space-y-1 border-t border-[var(--line)] pt-3 text-[11px] text-[var(--muted)]">
                          <div className="font-bold text-[var(--text)]">Audit history</div>
                          {governance.audit.slice(0, 5).map((entry) => (
                            <div key={entry.id} className="flex items-center justify-between gap-2">
                              <span className="truncate">{entry.action}</span>
                              <span className="shrink-0 tabular-nums">
                                {formatKigaliDate(entry.created, locale)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* People are also trading (related events, deduplicated) */}
          {relatedGroups.length > 0 && (
            <section className="space-y-3">
              <h2 className="heading-tight text-base text-[var(--text)]">
                {translate(locale, 'kalshi.relatedMarkets')}
              </h2>
              <div className="surface-crystal-static divide-y divide-[var(--line)] overflow-hidden rounded-[12px]">
                {relatedGroups.map((grp) => {
                  const rm = grp.primaryMarket;
                  const rmLogo = getMarketEntityLogo(rm);
                  const displayTitle =
                    grp.markets.length > 1 && grp.event
                      ? grp.event.title[locale]
                      : rm.title[locale];
                  return (
                    <button
                      key={grp.key}
                      type="button"
                      onClick={() => onOpenRelatedMarket(rm)}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--field)]/45"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        {rmLogo ? (
                          <SportsLogo
                            src={rmLogo.src}
                            alt={rm.source}
                            fallbackCode={rmLogo.code}
                            color={rmLogo.color}
                            pad={rmLogo.pad}
                            size="sm"
                            rounded="square"
                          />
                        ) : (
                          <CategoryIcon category={rm.category} size="sm" />
                        )}
                        <div className="min-w-0">
                          <div className="truncate text-sm font-bold text-[var(--text)]">
                            {displayTitle}
                          </div>
                          <div className="text-[11px] text-[var(--muted)]">
                            {rm.source} · {formatVolumeContracts(grp.totalVolume, locale)}
                            {grp.markets.length > 1 ? ` · ${grp.markets.length} ${translate(locale, 'home.outcomes')}` : ''}
                          </div>
                        </div>
                      </div>
                      <span className="heading-tight shrink-0 text-sm tabular-nums text-[var(--text)]">
                        {(() => {
                          const relChance = getMarketPrices(state, rm).chancePct;
                          return relChance !== null ? `${relChance}%` : '—';
                        })()}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Bidirectional Discovery Context Panel (Stage 3 — preserves open trade ticket) */}
          {services && onOpenStory && (
            <section
              className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4"
              data-testid="market-context-tab"
            >
              <h3 className="mb-3 text-xs font-extrabold uppercase tracking-[0.06em] text-[var(--muted)]">
                {getDiscoveryCopy(locale).contextTab}
              </h3>
              <ContextStoriesPanel
                services={services}
                locale={locale}
                marketId={market.id}
                eventId={resolvedEvent?.id}
                onOpenStory={onOpenStory}
              />
            </section>
          )}

          {/* Shared Reusable Social & Activity Feed (Matches Kalshi Screenshot 7) */}
          <div ref={socialRef}>
            <SocialFeed
              targetType={resolvedEvent ? 'event' : 'market'}
              targetId={resolvedEvent ? resolvedEvent.id : market.id}
              targetTitle={resolvedEvent ? resolvedEvent.title[locale] : market.title[locale]}
              viewerId={state.user.id || 'guest'}
              viewerHandle={state.user.name || 'trader'}
              isSignedIn={state.user.signedIn}
              locale={locale}
              liveChatOpenExternal={liveChatOpen}
              onLiveChatOpenChange={setLiveChatOpen}
              positions={state.markets
                .map((m): AttachablePositionOption | null => {
                  const pos = getPosition(state, m.id);
                  if (pos.yes <= 0 && pos.no <= 0) return null;
                  const side: 'yes' | 'no' = pos.yes > 0 ? 'yes' : 'no';
                  return {
                    marketId: m.id,
                    title: m.title[locale],
                    side,
                    contracts: side === 'yes' ? pos.yes : pos.no,
                    costRwf: (side === 'yes' ? pos.yesCostTotal : pos.noCostTotal) ?? undefined,
                    status: m.status === 'voided' || m.status === 'determined' || m.status === 'closed' ? 'closed' : 'open',
                  };
                })
                .filter((p): p is AttachablePositionOption => Boolean(p))}
              activityItems={state.trades
                .filter((t) => (resolvedEvent ? t.marketId === market.id || resolvedEvent.marketIds.includes(t.marketId) : t.marketId === market.id))
                .slice(0, 30)
                .map((t): SocialActivityItem => ({
                  id: t.id,
                  marketId: t.marketId,
                  title: market.title[locale],
                  side: t.takerSide,
                  contracts: t.qty,
                  priceRwf: t.takerSide === 'yes' ? t.yesPrice : PAYOUT - t.yesPrice,
                  amountRwf: t.qty * (t.takerSide === 'yes' ? t.yesPrice : PAYOUT - t.yesPrice),
                  createdAt: t.createdAt,
                }))}
              onNotify={onNotify}
              onRequestMarket={onRequestMarket}
              onOpenMarket={(mid) => {
                const found = state.markets.find((x) => x.id === mid);
                if (found) onOpenRelatedMarket(found);
              }}
              onOpenSocialHub={onOpenSocialHub}
            />
          </div>
        </div>

        {/* RIGHT COLUMN: Sticky Bet Ticket (Desktop only) */}
        <aside className="hidden min-w-0 w-full lg:sticky lg:top-[84px] lg:block lg:max-h-[calc(100vh-100px)] lg:overflow-x-hidden lg:overflow-y-auto lg:overscroll-contain lg:pr-1 lg:pb-2">
          <div className="space-y-3">
            <ComboLaunchButton
              legCount={comboLegs.length}
              onClick={() => setComboBuilderOpen(true)}
            />
            <BetTicket
              state={state}
              market={activeTicketMarket}
              locale={locale}
              initialSide={ticketSide}
              prefillLimit={prefillLimit}
              onTrade={onTrade}
            />
          </div>
          <p className="mt-3 px-1 text-xs leading-relaxed text-[var(--muted)]">
            {translate(locale, 'footer.rulesNote')}
          </p>
        </aside>
      </div>

      {/* MOBILE STICKY BOTTOM DUAL CTA BAR (+ Combo on Sports only; reveals on scroll up, hides on scroll down) */}
      {(() => {
        const yPct = marketPrices.chancePct ?? 50;
        const nPct = Math.max(1, Math.min(99, 100 - yPct));
        const yMult = yPct > 0 ? `${(PAYOUT / yPct).toFixed(PAYOUT / yPct >= 10 ? 1 : 2)}x` : '—';
        const nMult = nPct > 0 ? `${(PAYOUT / nPct).toFixed(PAYOUT / nPct >= 10 ? 1 : 2)}x` : '—';
        const canTrade = isMarketOpenForTrading(activeTicketMarket);
        return (
          <div
            aria-hidden={!chromeVisible}
            className={`glass-dock fixed bottom-0 left-0 right-0 z-40 border-t border-[var(--line)] px-4 pt-2.5 pb-safe transition-all duration-200 ease-out md:hidden ${
              chromeVisible
                ? 'translate-y-0 opacity-100 pointer-events-auto'
                : 'translate-y-full opacity-0 pointer-events-none'
            }`}
            data-testid="market-mobile-sticky-trade-bar"
          >
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={!canTrade}
                onClick={() => onOpenMobileTicket(activeTicketMarket, 'yes', 'buy')}
                className="flex flex-col items-center gap-1 transition-transform active:scale-[0.98] disabled:opacity-45"
              >
                <span className="flex h-12 w-full items-center justify-center rounded-full bg-[var(--yes)] px-3 text-[15px] font-extrabold tabular-nums text-white shadow-sm">
                  {yesWord} · {yPct}%
                </span>
                <span className="text-xs font-bold tabular-nums text-[var(--muted)]">
                  {yMult}
                </span>
              </button>
              <button
                type="button"
                disabled={!canTrade}
                onClick={() => onOpenMobileTicket(activeTicketMarket, 'no', 'buy')}
                className="flex flex-col items-center gap-1 transition-transform active:scale-[0.98] disabled:opacity-45"
              >
                <span className="flex h-12 w-full items-center justify-center rounded-full bg-[var(--no-solid)] px-3 text-[15px] font-extrabold tabular-nums text-white shadow-sm">
                  {noWord} · {nPct}%
                </span>
                <span className="text-xs font-bold tabular-nums text-[var(--muted)]">
                  {nMult}
                </span>
              </button>
            </div>
            {market.category === 'Sports' && (
              <button
                type="button"
                onClick={() => setComboBuilderOpen(true)}
                className="mt-1 flex h-10 w-full items-center justify-center gap-2 border-t border-[var(--line)]/60 text-sm font-extrabold text-[var(--text)] active:opacity-75"
              >
                <ComboDiamondIcon className="h-4 w-4" />
                <span>Combo</span>
              </button>
            )}
          </div>
        );
      })()}

      <OutcomeDetailSheet
        open={outcomeSheetState.open}
        onClose={() => setOutcomeSheetState((prev) => ({ ...prev, open: false }))}
        state={state}
        market={
          (outcomeSheetState.marketId
            ? outcomeRows.find((o) => o.id === outcomeSheetState.marketId)
            : null) ?? activeTicketMarket
        }
        locale={locale}
        initialTab={outcomeSheetState.tab}
        onReadFullRules={() => {
          setRulesOpen(true);
          timelineRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }}
        onTrade={(side, action) => {
          const target =
            (outcomeSheetState.marketId
              ? outcomeRows.find((o) => o.id === outcomeSheetState.marketId)
              : null) ?? activeTicketMarket;
          onOpenMobileTicket(target, side, action === 'sell' ? 'cashout' : 'buy');
        }}
      />

      <ComboBuilderModal
        open={comboBuilderOpen}
        onClose={() => setComboBuilderOpen(false)}
        state={state}
        locale={locale}
        comboLegs={comboLegs}
        onChangeComboLegs={setComboLegs}
        onNotify={onNotify}
      />
    </motion.div>
  );
};
