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
  TrendingUp,
  Upload,
} from 'lucide-react';
import { formatNumber, type Locale } from '../../i18n';
import {
  getNbaGameDetail,
  NBA_DAY_SECTIONS,
  NBA_GAMES,
  NBA_TEAMS,
} from '../../sports/nbaMockData';
import type {
  NbaPropCategoryId,
  NbaScheduleDayKey,
  NbaSocialComment,
  NbaTicketSelection,
} from '../../sports/nbaTypes';
import { StepLineChart } from '../StepLineChart';
import { SportsLogo } from '../sports/SportsLogo';
import { NbaTeamBadge } from './NbaTeamBadge';

interface NbaGameDetailViewProps {
  gameId: string;
  locale: Locale;
  traderHandle: string;
  selectedSelectionId: string;
  onSelectOutcome: (selection: NbaTicketSelection, openMobileSheet?: boolean) => void;
  onOpenGame: (gameId: string) => void;
  onBack: () => void;
  onNotify?: (msg: string) => void;
}

const PROP_ACCORDION_CATEGORIES: Array<{ id: NbaPropCategoryId | 'steals-blocks'; label: string }> = [
  { id: 'assists', label: 'Player Assists' },
  { id: 'rebounds', label: 'Player Rebounds' },
  { id: 'threes', label: 'Player Threes' },
  { id: 'steals', label: 'Player Steals' },
  { id: 'blocks', label: 'Player Blocks' },
  { id: 'double-double', label: 'Double Double' },
  { id: 'triple-double', label: 'Triple Double' },
  { id: 'points-leader', label: 'Points Leader' },
  { id: 'pra', label: 'Pts + Reb + Ast' },
  { id: 'steals-blocks', label: 'Steals + Blocks' },
];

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

function buildTicker(gameId: string, awayCode: string, homeCode: string) {
  const suffix = gameId.replace(/^nba-/i, '').toUpperCase().replace(/-/g, '');
  const eventCode = `KXNBAGAME-26DEC27${awayCode}${homeCode}`;
  return {
    series: 'KXNBAGAME',
    event: eventCode,
    market: `${eventCode}-${homeCode || suffix}`,
  };
}

export const NbaGameDetailView: React.FC<NbaGameDetailViewProps> = ({
  gameId,
  locale,
  traderHandle,
  selectedSelectionId,
  onSelectOutcome,
  onOpenGame,
  onBack,
  onNotify,
}) => {
  const detail = useMemo(() => getNbaGameDetail(gameId), [gameId]);
  const { game } = detail;
  const away = NBA_TEAMS[game.awayTeam];
  const home = NBA_TEAMS[game.homeTeam];

  const isLive = game.status === 'live';
  const [timeframe, setTimeframe] = useState<'LIVE' | '1D' | '1W' | '1M' | 'ALL'>(
    isLive ? 'LIVE' : 'ALL'
  );
  const [spreadIdx, setSpreadIdx] = useState(detail.defaultSpreadIdx);
  const [totalIdx, setTotalIdx] = useState(detail.defaultTotalIdx);
  const [awayTotalIdx, setAwayTotalIdx] = useState(2);
  const [homeTotalIdx, setHomeTotalIdx] = useState(2);
  const [selectedRangeId, setSelectedRangeId] = useState(detail.totalRangeOptions[2]?.id ?? 'r-mid');
  const [sortAsc, setSortAsc] = useState(false);

  const [propsTab, setPropsTab] = useState<'player-props' | 'game-lines' | 'game-props'>('player-props');
  const [propQuery, setPropQuery] = useState('');
  const [escalatorOnly, setEscalatorOnly] = useState(false);
  const [showAllPointProps, setShowAllPointProps] = useState(false);
  const [selectedMilestones, setSelectedMilestones] = useState<Record<string, number>>({});
  const [openAccordions, setOpenAccordions] = useState<Record<string, boolean>>({
    points: false,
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

  const [socialTab, setSocialTab] = useState<'social' | 'activity'>('social');
  const [socialScope, setSocialScope] = useState<'event' | 'all'>('event');
  const [commentDraft, setCommentDraft] = useState('');
  const [attachPosition, setAttachPosition] = useState(false);
  const [comments, setComments] = useState<NbaSocialComment[]>(detail.socialComments);
  const [likedIds, setLikedIds] = useState<Record<string, boolean>>({});
  const [savedIds, setSavedIds] = useState<Record<string, boolean>>({});

  const socialRef = useRef<HTMLDivElement>(null);
  const commentInputRef = useRef<HTMLInputElement>(null);
  const scheduleRef = useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    setSpreadIdx(detail.defaultSpreadIdx);
    setTotalIdx(detail.defaultTotalIdx);
    setAwayTotalIdx(2);
    setHomeTotalIdx(2);
    setSelectedRangeId(detail.totalRangeOptions[2]?.id ?? 'r-mid');
    setComments(detail.socialComments);
    setSelectedMilestones({});
    setPropQuery('');
    setScheduleDay(detail.game.dayKey);
    setTimeframe(detail.game.status === 'live' ? 'LIVE' : 'ALL');
  }, [detail]);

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

  const scheduleDayIndex = Math.max(
    0,
    NBA_DAY_SECTIONS.findIndex((d) => d.key === scheduleDay)
  );
  const formatDayHeading = (dayKey: NbaScheduleDayKey): string => {
    if (dayKey === 'today') return 'Sun, Dec 27';
    if (dayKey === 'tomorrow') return 'Mon, Dec 28';
    return NBA_DAY_SECTIONS.find((d) => d.key === dayKey)?.label ?? 'Sun, Dec 27';
  };
  const scheduleGames = useMemo(() => {
    const q = scheduleQuery.trim().toLowerCase();
    return NBA_GAMES.filter((g) => {
      if (g.dayKey !== scheduleDay) return false;
      if (scheduleStatus !== 'all' && g.status !== scheduleStatus) return false;
      if (!q) return true;
      const aw = NBA_TEAMS[g.awayTeam];
      const hm = NBA_TEAMS[g.homeTeam];
      return (
        aw?.name.toLowerCase().includes(q) ||
        aw?.city.toLowerCase().includes(q) ||
        aw?.code.toLowerCase().includes(q) ||
        hm?.name.toLowerCase().includes(q) ||
        hm?.city.toLowerCase().includes(q) ||
        hm?.code.toLowerCase().includes(q)
      );
    });
  }, [scheduleDay, scheduleQuery, scheduleStatus]);

  if (!away || !home) return null;

  const [awayColor, homeColor] = getPairChartColors(away.code, home.code);
  const spreadTeam = NBA_TEAMS[detail.spreadTeamCode] ?? home;
  const ticker = buildTicker(game.id, away.code, home.code);

  const sliceCount =
    timeframe === 'LIVE'
      ? Math.max(12, detail.awayHistory.length)
      : timeframe === '1D'
        ? 10
        : timeframe === '1W'
          ? 18
          : timeframe === '1M'
            ? 26
            : detail.awayHistory.length;

  const chartSeries = [
    {
      id: `${game.id}-away-series`,
      label: away.code,
      color: awayColor,
      points: detail.awayHistory.slice(-sliceCount),
    },
    {
      id: `${game.id}-home-series`,
      label: home.code,
      color: homeColor,
      points: detail.homeHistory.slice(-sliceCount),
    },
  ];

  const selectContract = (
    id: string,
    outcomeLabel: string,
    yesProb: number,
    side: 'yes' | 'no',
    teamCode?: string,
    color?: string,
    openSheetOnMobile = true
  ) => {
    onSelectOutcome(
      {
        id,
        kind: 'market',
        eventTitle: `${away.shortName} vs ${home.shortName}`,
        outcomeLabel,
        teamCode: teamCode ?? home.code,
        logoSrc: teamCode ? `/assets/sports/nba/${teamCode}.png` : undefined,
        color: color ?? home.primaryColor,
        yesProb: Math.max(1, Math.min(99, yesProb)),
        subtitle: isLive && game.livePeriod ? `LIVE ${game.livePeriod} · NBA` : `${game.dateTimeLabel} · NBA`,
        side,
      },
      openSheetOnMobile && window.innerWidth < 1024
    );
  };

  const toggleAcc = (key: string) => {
    setOpenAccordions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const activeSpread = detail.spreadOptions[spreadIdx] ?? detail.spreadOptions[0];
  const activeTotal = detail.totalOptions[totalIdx] ?? detail.totalOptions[0];
  const activeAwayTotal = detail.awayTeamTotals[awayTotalIdx] ?? detail.awayTeamTotals[0];
  const activeHomeTotal = detail.homeTeamTotals[homeTotalIdx] ?? detail.homeTeamTotals[0];
  const activeRange =
    detail.totalRangeOptions.find((r) => r.id === selectedRangeId) ?? detail.totalRangeOptions[0];

  const pointPropsAll = detail.playerProps.filter((p) => {
    if (p.category !== 'points') return false;
    if (propQuery.trim() && !p.player.toLowerCase().includes(propQuery.trim().toLowerCase())) {
      return false;
    }
    if (escalatorOnly && !p.milestones.some((m) => m.escalator)) return false;
    return true;
  });
  const visiblePointProps = showAllPointProps ? pointPropsAll : pointPropsAll.slice(0, 3);

  const relatedGames = NBA_GAMES.filter((g) => g.id !== game.id).slice(
    0,
    showAllRelated ? 6 : 3
  );

  const moneylineRows = [
    { team: away, prob: game.awayProb, delta: game.awayDelta },
    { team: home, prob: game.homeProb, delta: game.homeDelta },
  ];
  const orderedMoneyline = sortAsc
    ? [...moneylineRows].sort((a, b) => b.prob - a.prob)
    : moneylineRows;

  const handlePostComment = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = commentDraft.trim();
    if (!trimmed) return;
    const newComment: NbaSocialComment = {
      id: `user-${Date.now()}`,
      author: traderHandle.replace(/\s+/g, '') || 'EsekokoTrader',
      timeLabel: 'just now',
      positionTag: attachPosition
        ? {
            side: 'yes',
            label: `Yes · ${home.shortName}`,
          }
        : undefined,
      body: trimmed,
      likes: 0,
    };
    setComments((prev) => [newComment, ...prev]);
    setCommentDraft('');
    onNotify?.('Comment posted to live feed');
  };

  const renderInlineStepper = (
    options: Array<{ line: number; prob: number; delta?: number }>,
    activeIdx: number,
    setIdx: React.Dispatch<React.SetStateAction<number>>,
    ariaLabel: string
  ) => (
    <div className="mt-1.5 inline-flex items-center gap-0.5 rounded-[8px] border border-[var(--line)]/80 bg-[var(--surface-subtle)] px-1 py-0.5">
      <button
        type="button"
        onClick={() => setIdx((i) => Math.max(0, i - 1))}
        disabled={activeIdx === 0}
        aria-label={`Previous ${ariaLabel}`}
        className="flex h-5 w-5 items-center justify-center rounded text-[var(--muted)] hover:text-[var(--text)] disabled:opacity-30"
      >
        <ChevronLeft className="h-3 w-3" />
      </button>
      {options.map((opt, idx) => {
        const dist = Math.abs(idx - activeIdx);
        return (
          <button
            key={opt.line}
            type="button"
            onClick={() => setIdx(idx)}
            className={`rounded px-2 py-0.5 text-[11px] tabular-nums transition-colors ${
              idx === activeIdx
                ? 'font-extrabold text-[var(--text)]'
                : dist === 1
                  ? 'font-semibold text-[var(--muted)] hover:text-[var(--text)]'
                  : 'font-medium text-[var(--muted)]/50 hover:text-[var(--muted)]'
            }`}
          >
            {opt.line}
          </button>
        );
      })}
      <button
        type="button"
        onClick={() => setIdx((i) => Math.min(options.length - 1, i + 1))}
        disabled={activeIdx === options.length - 1}
        aria-label={`Next ${ariaLabel}`}
        className="flex h-5 w-5 items-center justify-center rounded text-[var(--muted)] hover:text-[var(--text)] disabled:opacity-30"
      >
        <ChevronRight className="h-3 w-3" />
      </button>
    </div>
  );

  return (
    <div className="min-w-0 space-y-6">
      {/* Kalshi Single-Row Matchup Header */}
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3.5">
          <button
            type="button"
            onClick={onBack}
            title="Back to NBA games"
            className="shrink-0 transition-opacity hover:opacity-80"
          >
            <SportsLogo
              src="/assets/sports/leagues/nba.png"
              alt="NBA"
              fallbackCode="NBA"
              color="#1D428A"
              size="lg"
              rounded="square"
            />
          </button>
          <div className="min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-[0.05em] text-[var(--muted)] transition-colors hover:text-[var(--text)]"
            >
              <ArrowLeft className="h-3 w-3" />
              <span>NBA</span>
            </button>
            <h1 className="heading-tight truncate text-2xl leading-tight text-[var(--text)] sm:text-[30px]">
              {away.shortName} vs {home.shortName}
            </h1>
            <div className="mt-0.5 text-xs font-medium text-[var(--muted)]">
              {game.venue ?? `${home.city} Arena`}
            </div>
          </div>
        </div>

        {/* Right-aligned toolbar icons + Live chat pill */}
        <div ref={scheduleRef} className="relative flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setScheduleOpen((open) => !open)}
            aria-expanded={scheduleOpen}
            aria-haspopup="dialog"
            className={`relative flex h-8 w-8 items-center justify-center rounded-[8px] transition-colors ${
              scheduleOpen
                ? 'bg-[var(--field)] text-[var(--text)]'
                : 'text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]'
            }`}
            title="Schedule & games"
          >
            <Calendar className="h-4 w-4" />
            <span className="absolute -right-0.5 -top-0.5 rounded-full bg-[#00A870] px-1 text-[9px] font-extrabold tabular-nums text-white">
              {game.propCountLabel ?? '36'}
            </span>
          </button>

          {scheduleOpen && (
            <div
              role="dialog"
              aria-label="NBA schedule"
              className="fixed inset-x-3 top-[120px] z-50 overflow-hidden rounded-[16px] border border-[var(--line)] bg-[var(--surface)] shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[368px]"
            >
              {/* Month & Today header */}
              <div className="relative flex items-center justify-center border-b border-[var(--line)]/60 px-4 py-3">
                <span className="inline-flex items-center gap-1 text-sm font-extrabold text-[var(--text)]">
                  <span>December 2026</span>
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
                      setScheduleDay(NBA_DAY_SECTIONS[Math.max(0, scheduleDayIndex - 1)].key)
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
                      {NBA_DAY_SECTIONS.map((d) => (
                        <option key={d.key} value={d.key}>
                          {formatDayHeading(d.key)}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
                  </div>
                  <button
                    type="button"
                    disabled={scheduleDayIndex >= NBA_DAY_SECTIONS.length - 1}
                    onClick={() =>
                      setScheduleDay(
                        NBA_DAY_SECTIONS[
                          Math.min(NBA_DAY_SECTIONS.length - 1, scheduleDayIndex + 1)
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
                    const aw = NBA_TEAMS[g.awayTeam];
                    const hm = NBA_TEAMS[g.homeTeam];
                    if (!aw || !hm) return null;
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
          )}
          <button
            type="button"
            onClick={() => {
              socialRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              setSocialTab('social');
            }}
            className="relative flex h-8 w-8 items-center justify-center rounded-[8px] text-[var(--muted)] transition-colors hover:bg-[var(--field)] hover:text-[var(--text)]"
            title="Community discussion"
          >
            <MessageCircle className="h-4 w-4" />
            <span className="absolute -right-1.5 -top-0.5 rounded-full bg-[#00A870] px-1 text-[9px] font-extrabold tabular-nums text-white">
              {game.commentsLabel ?? '5.9K'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => onNotify?.('Matchup link copied')}
            aria-label="Share matchup"
            className="flex h-8 w-8 items-center justify-center rounded-[8px] text-[var(--muted)] transition-colors hover:bg-[var(--field)] hover:text-[var(--text)]"
          >
            <Upload className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onNotify?.('Exported NBA matchup snapshot')}
            aria-label="Download snapshot"
            className="flex h-8 w-8 items-center justify-center rounded-[8px] text-[var(--muted)] transition-colors hover:bg-[var(--field)] hover:text-[var(--text)]"
          >
            <Download className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setWatched((w) => !w);
              onNotify?.(watched ? 'Removed from watchlist' : 'Added to watchlist');
            }}
            aria-label="Watch game"
            className={`flex h-7 w-7 items-center justify-center rounded-full border transition-colors ${
              watched
                ? 'border-[var(--primary)] bg-[var(--primary)]/15 text-[var(--primary)]'
                : 'border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setSocialTab('social');
              socialRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              window.setTimeout(() => commentInputRef.current?.focus(), 250);
            }}
            className="inline-flex h-8 items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] transition-colors hover:border-[#EF4444]/45"
          >
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#EF4444] opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-[#EF4444]" />
            </span>
            <span className="whitespace-nowrap">Live chat</span>
            <span className="tabular-nums text-[var(--muted)]">
              {game.liveChatLabel ?? game.tradersLabel ?? '5.3K'}
            </span>
          </button>
        </div>
      </header>

      {/* Seamless Borderless Scoreboard + Chart Block (Matches Kalshi Images 2 & 3) */}
      <section className="space-y-0">
        {/* Live or Tipoff Scoreboard */}
        <div
          className={`pb-4 pt-3 ${isLive ? 'pb-3' : 'pb-6'}`}
          style={
            isLive
              ? {
                  backgroundImage:
                    'radial-gradient(420px 140px at 50% 0%, rgba(239, 68, 68, 0.08), transparent 78%)',
                }
              : undefined
          }
        >
          {isLive && (
            <div className="mb-2.5 flex items-center justify-center gap-2 text-[11px] font-extrabold tracking-[0.04em]">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#EF4444] opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-[#EF4444]" />
              </span>
              <span className="text-[#EF4444]">LIVE</span>
              <span className="tabular-nums text-[var(--muted)]">{game.livePeriod}</span>
            </div>
          )}

          <div className="mx-auto flex max-w-[380px] items-center justify-center gap-8 sm:gap-12">
            <div className="flex flex-col items-center gap-1.5 text-center">
              <NbaTeamBadge teamCode={away.code} size="lg" />
              <span className="text-[11px] font-extrabold tracking-[0.05em] text-[var(--text)]">
                {away.code}
              </span>
            </div>

            {isLive ? (
              <div className="flex items-center gap-3 text-4xl font-extrabold tabular-nums tracking-tight text-[var(--text)] sm:text-[42px]">
                <span>{game.awayScore ?? 0}</span>
                <span className="text-2xl text-[var(--muted)]">-</span>
                <span>{game.homeScore ?? 0}</span>
              </div>
            ) : (
              <div className="text-center">
                <div className="text-xs font-bold text-[var(--text)]">
                  {game.tipoffHeading ?? 'Sun, Dec 27'}
                </div>
                <div className="mt-1 text-2xl font-extrabold tabular-nums tracking-tight text-[var(--text)] sm:text-[26px]">
                  {game.tipoffTimeLabel ?? game.dateTimeLabel}
                </div>
              </div>
            )}

            <div className="flex flex-col items-center gap-1.5 text-center">
              <NbaTeamBadge teamCode={home.code} size="lg" />
              <span className="text-[11px] font-extrabold tracking-[0.05em] text-[var(--text)]">
                {home.code}
              </span>
            </div>
          </div>

          {isLive && game.lastPlay && (
            <div className="mt-3 text-xs text-[var(--muted)]">
              <strong className="font-bold text-[var(--text)]">Last play</strong> · {game.lastPlay}
            </div>
          )}
        </div>

        {/* Chart Area directly beneath thin divider */}
        <div className="border-t border-[var(--line)]/80 pt-3.5">
          <div className="mb-1 flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--text)]">
              <BarChart2 className="h-3.5 w-3.5 text-[var(--muted)]" />
              <span>Stats</span>
            </span>
            <span className="text-base font-extrabold tracking-[-0.03em] text-[var(--muted)]/80">
              esekoko
            </span>
          </div>

          <StepLineChart
            series={chartSeries}
            height={220}
            locale={locale}
            showAxes
            showEndLabels
            xAxisFormat={isLive && timeframe === 'LIVE' ? 'time' : 'date'}
            strokeWidth={2}
          />

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pb-1">
            <span className="text-xs font-semibold tabular-nums text-[var(--muted)]">
              ${formatNumber(game.volumeContracts, 'en')} vol
            </span>
            <div className="flex items-center gap-1">
              {(isLive
                ? (['LIVE', '1D', '1W', '1M', 'ALL'] as const)
                : (['1D', '1W', '1M', 'ALL'] as const)
              ).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setTimeframe(tf)}
                  className={`rounded-[6px] px-2.5 py-1 text-[11px] font-extrabold transition-colors ${
                    timeframe === tf
                      ? 'text-[var(--text)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Flat Moneyline Table (Matches Kalshi Image 2) */}
      <section className="border-t border-[var(--line)]/70">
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
          {orderedMoneyline.map(({ team, prob, delta }) => {
            const selId = `${game.id}:${team.code}`;
            const active = selectedSelectionId === selId;
            return (
              <div
                key={team.code}
                className={`flex flex-wrap items-center justify-between gap-3 py-3.5 transition-colors sm:grid sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:gap-4 ${
                  active ? 'bg-[var(--field)]/30 -mx-2 px-2 rounded-[8px]' : ''
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <NbaTeamBadge teamCode={team.code} size="md" />
                  <span className="truncate text-sm font-extrabold text-[var(--text)]">
                    {team.shortName}
                  </span>
                </div>

                <div className="flex min-w-[84px] items-baseline justify-center gap-1.5 tabular-nums">
                  <span className="text-lg font-extrabold text-[var(--text)]">{prob}%</span>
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

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      selectContract(selId, team.shortName, prob, 'yes', team.code, team.primaryColor)
                    }
                    className={YES_BTN_CLASS}
                  >
                    Yes {prob}¢
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      selectContract(selId, team.shortName, prob, 'no', team.code, team.primaryColor)
                    }
                    className={NO_BTN_CLASS}
                  >
                    No {100 - prob}¢
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Spread and Total — Flat Kalshi layout */}
      <section className="space-y-2 pt-2">
        <h2 className="heading-tight text-[17px] text-[var(--text)]">Spread and Total</h2>
        <div className="divide-y divide-[var(--line)]/60">
          {/* Spread row */}
          <div className="flex flex-wrap items-center justify-between gap-3 py-3.5 sm:grid sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:gap-4">
            <div className="min-w-0">
              <div className="text-sm font-bold text-[var(--text)]">
                {spreadTeam.shortName} win by over{' '}
                <span className="font-extrabold text-[#00875F] dark:text-[#2EE6A6]">{activeSpread.line}</span> points
              </div>
              {renderInlineStepper(detail.spreadOptions, spreadIdx, setSpreadIdx, 'spread')}
            </div>

            <div className="flex min-w-[84px] items-baseline justify-center gap-1.5 tabular-nums">
              <span className="text-lg font-extrabold text-[var(--text)]">{activeSpread.prob}%</span>
              {activeSpread.delta && (
                <span
                  className={`text-[11px] font-bold ${
                    activeSpread.delta > 0 ? 'text-[#00875F] dark:text-[#2EE6A6]' : 'text-[#D92D20] dark:text-[#F87171]'
                  }`}
                >
                  {activeSpread.delta > 0 ? `▲ ${activeSpread.delta}` : `▼ ${Math.abs(activeSpread.delta)}`}
                </span>
              )}
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() =>
                  selectContract(
                    `${game.id}:spread:${activeSpread.line}`,
                    `${spreadTeam.shortName} -${activeSpread.line}`,
                    activeSpread.prob,
                    'yes',
                    spreadTeam.code,
                    spreadTeam.primaryColor
                  )
                }
                className={YES_BTN_CLASS}
              >
                Yes {activeSpread.prob}¢
              </button>
              <button
                type="button"
                onClick={() =>
                  selectContract(
                    `${game.id}:spread:${activeSpread.line}`,
                    `${spreadTeam.shortName} -${activeSpread.line}`,
                    activeSpread.prob,
                    'no',
                    spreadTeam.code,
                    spreadTeam.primaryColor
                  )
                }
                className={NO_BTN_CLASS}
              >
                No {100 - activeSpread.prob}¢
              </button>
            </div>
          </div>

          {/* Total points row */}
          <div className="flex flex-wrap items-center justify-between gap-3 py-3.5 sm:grid sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:gap-4">
            <div className="min-w-0">
              <div className="text-sm font-bold text-[var(--text)]">
                Over <span className="font-extrabold text-[#00875F] dark:text-[#2EE6A6]">{activeTotal.line}</span> points
              </div>
              {renderInlineStepper(detail.totalOptions, totalIdx, setTotalIdx, 'total')}
            </div>

            <div className="flex min-w-[84px] items-baseline justify-center gap-1.5 tabular-nums">
              <span className="text-lg font-extrabold text-[var(--text)]">{activeTotal.prob}%</span>
              {activeTotal.delta && (
                <span
                  className={`text-[11px] font-bold ${
                    activeTotal.delta > 0 ? 'text-[#00875F] dark:text-[#2EE6A6]' : 'text-[#D92D20] dark:text-[#F87171]'
                  }`}
                >
                  {activeTotal.delta > 0 ? `▲ ${activeTotal.delta}` : `▼ ${Math.abs(activeTotal.delta)}`}
                </span>
              )}
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() =>
                  selectContract(
                    `${game.id}:total:${activeTotal.line}`,
                    `Over ${activeTotal.line} points`,
                    activeTotal.prob,
                    'yes',
                    home.code,
                    home.primaryColor
                  )
                }
                className={YES_BTN_CLASS}
              >
                Yes {activeTotal.prob}¢
              </button>
              <button
                type="button"
                onClick={() =>
                  selectContract(
                    `${game.id}:total:${activeTotal.line}`,
                    `Over ${activeTotal.line} points`,
                    activeTotal.prob,
                    'no',
                    home.code,
                    home.primaryColor
                  )
                }
                className={NO_BTN_CLASS}
              >
                No {100 - activeTotal.prob}¢
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Ranges — Flat Kalshi layout */}
      <section className="space-y-2 border-t border-[var(--line)]/60 pt-5">
        <div>
          <h2 className="heading-tight text-[17px] text-[var(--text)]">Ranges</h2>
          <p className="mt-0.5 text-xs text-[var(--muted)]">
            Choose your range ·{' '}
            <button
              type="button"
              onClick={() => onNotify?.('Pick a point band — settles Yes if final total falls inside the band.')}
              className="underline decoration-[var(--muted)]/50 underline-offset-2 hover:text-[var(--text)]"
            >
              How ranges work
            </button>
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <span className="text-sm font-bold text-[var(--text)]">Total Points</span>
          <div className="flex items-center gap-3">
            <select
              aria-label="Total points range"
              value={selectedRangeId}
              onChange={(e) => setSelectedRangeId(e.target.value)}
              className="h-8 cursor-pointer bg-transparent pr-2 text-xs font-extrabold text-[#00875F] dark:text-[#2EE6A6] focus:outline-none"
            >
              {detail.totalRangeOptions.map((r) => (
                <option key={r.id} value={r.id} className="bg-[var(--surface)] text-[var(--text)]">
                  {r.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() =>
                selectContract(
                  `${game.id}:range:${activeRange.id}`,
                  `Total Points: ${activeRange.label}`,
                  activeRange.prob,
                  'yes',
                  home.code,
                  home.primaryColor
                )
              }
              className="h-8 rounded-full border border-[#00A870]/45 bg-[#00A870]/10 px-4 text-xs font-extrabold text-[#00875F] dark:text-[#2EE6A6] transition-colors hover:border-[#00A870] hover:bg-[#00A870]/20 whitespace-nowrap"
            >
              Trade
            </button>
          </div>
        </div>
      </section>

      {/* Team Totals — Flat Kalshi layout */}
      <section className="space-y-2 border-t border-[var(--line)]/60 pt-5">
        <h2 className="heading-tight text-[17px] text-[var(--text)]">Team Totals</h2>
        <div className="divide-y divide-[var(--line)]/60">
          {(
            [
              {
                team: away,
                options: detail.awayTeamTotals,
                idx: awayTotalIdx,
                setIdx: setAwayTotalIdx,
                active: activeAwayTotal,
              },
              {
                team: home,
                options: detail.homeTeamTotals,
                idx: homeTotalIdx,
                setIdx: setHomeTotalIdx,
                active: activeHomeTotal,
              },
            ] as const
          ).map(({ team, options, idx, setIdx, active }) => (
            <div
              key={team.code}
              className="flex flex-wrap items-center justify-between gap-3 py-3.5 sm:grid sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:gap-4"
            >
              <div className="min-w-0">
                <div className="text-sm font-bold text-[var(--text)]">
                  {team.shortName} over{' '}
                  <span className="font-extrabold text-[#00875F] dark:text-[#2EE6A6]">{active.line}</span> points
                </div>
                {renderInlineStepper(options, idx, setIdx, `${team.code} team total`)}
              </div>

              <div className="flex min-w-[84px] items-baseline justify-center gap-1.5 tabular-nums">
                <span className="text-lg font-extrabold text-[var(--text)]">{active.prob}%</span>
                {active.delta && (
                  <span
                    className={`text-[11px] font-bold ${
                      active.delta > 0 ? 'text-[#00875F] dark:text-[#2EE6A6]' : 'text-[#D92D20] dark:text-[#F87171]'
                    }`}
                  >
                    {active.delta > 0 ? `▲ ${active.delta}` : `▼ ${Math.abs(active.delta)}`}
                  </span>
                )}
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() =>
                    selectContract(
                      `${game.id}:tt:${team.code}:${active.line}`,
                      `${team.shortName} over ${active.line} pts`,
                      active.prob,
                      'yes',
                      team.code,
                      team.primaryColor
                    )
                  }
                  className={YES_BTN_CLASS}
                >
                  Yes {active.prob}¢
                </button>
                <button
                  type="button"
                  onClick={() =>
                    selectContract(
                      `${game.id}:tt:${team.code}:${active.line}`,
                      `${team.shortName} over ${active.line} pts`,
                      active.prob,
                      'no',
                      team.code,
                      team.primaryColor
                    )
                  }
                  className={NO_BTN_CLASS}
                >
                  No {100 - active.prob}¢
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Player Props / Game Lines / Game Props — Flat Accordions */}
      <section className="space-y-2 pt-3">
        <div className="flex items-center gap-6 border-b border-[var(--line)]">
          {(
            [
              { id: 'player-props', label: 'Player Props' },
              { id: 'game-lines', label: 'Game Lines' },
              { id: 'game-props', label: 'Game Props' },
            ] as const
          ).map((t) => {
            const active = propsTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setPropsTab(t.id)}
                className={`relative pb-2.5 text-sm font-extrabold transition-colors whitespace-nowrap ${
                  active ? 'text-[var(--text)]' : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                {t.label}
                {active && (
                  <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--text)]" />
                )}
              </button>
            );
          })}
        </div>

        {propsTab === 'player-props' && (
          <div className="divide-y divide-[var(--line)]/60 border-b border-[var(--line)]/60">
            {/* Player Points Accordion */}
            <div>
              <button
                type="button"
                onClick={() => toggleAcc('points')}
                className="flex w-full items-center justify-between py-3.5 text-left text-sm font-bold text-[var(--text)] transition-colors hover:text-[var(--primary)]"
              >
                <span>Player Points</span>
                <ChevronDown
                  className={`h-4 w-4 text-[var(--muted)] transition-transform ${
                    openAccordions.points ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {openAccordions.points && (
                <div className="space-y-3 pb-4 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative min-w-[180px] max-w-[260px] flex-1">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
                      <input
                        type="search"
                        value={propQuery}
                        onChange={(e) => setPropQuery(e.target.value)}
                        placeholder="Search player"
                        className="h-8 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] pl-8 pr-3 text-xs text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setEscalatorOnly((v) => !v)}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-[8px] border px-3 text-xs font-bold transition-colors ${
                        escalatorOnly
                          ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)]'
                          : 'border-[var(--line)] bg-transparent text-[var(--text)] hover:bg-[var(--field)]'
                      }`}
                    >
                      <TrendingUp className="h-3.5 w-3.5" />
                      <span>Escalator</span>
                    </button>
                  </div>

                  {visiblePointProps.length === 0 ? (
                    <p className="py-3 text-xs text-[var(--muted)]">No matching player props.</p>
                  ) : (
                    <div className="divide-y divide-[var(--line)]/50">
                      {visiblePointProps.map((prop) => {
                        const mIdx = selectedMilestones[prop.id] ?? 0;
                        const activeM = prop.milestones[mIdx] ?? prop.milestones[0];
                        const pTeam = NBA_TEAMS[prop.teamCode] ?? home;
                        return (
                          <div
                            key={prop.id}
                            className="flex flex-wrap items-center justify-between gap-3 py-3"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <NbaTeamBadge teamCode={pTeam.code} size="xs" />
                                <span className="text-sm font-extrabold text-[var(--text)]">
                                  {prop.player}:
                                </span>
                                <span className="text-sm font-extrabold text-[#00875F] dark:text-[#2EE6A6]">
                                  {activeM.threshold}
                                </span>
                              </div>
                              <div className="mt-1.5 inline-flex items-center gap-1 rounded-[8px] border border-[var(--line)]/80 bg-[var(--surface-subtle)] p-0.5">
                                {prop.milestones.map((m, idx) => (
                                  <button
                                    key={m.threshold}
                                    type="button"
                                    onClick={() =>
                                      setSelectedMilestones((prev) => ({ ...prev, [prop.id]: idx }))
                                    }
                                    className={`rounded px-2 py-0.5 text-[11px] font-extrabold tabular-nums transition-colors ${
                                      idx === mIdx
                                        ? 'bg-[var(--surface)] text-[var(--text)]'
                                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                                    }`}
                                  >
                                    {m.threshold}
                                  </button>
                                ))}
                              </div>
                            </div>

                            <div className="flex items-center gap-4">
                              <div className="flex items-baseline gap-1.5 tabular-nums">
                                <span className="text-base font-extrabold text-[var(--text)]">
                                  {activeM.prob}%
                                </span>
                                {typeof activeM.delta === 'number' && activeM.delta !== 0 && (
                                  <span
                                    className={`text-[11px] font-bold ${
                                      activeM.delta > 0 ? 'text-[#00875F] dark:text-[#2EE6A6]' : 'text-[#D92D20] dark:text-[#F87171]'
                                    }`}
                                  >
                                    {activeM.delta > 0 ? `▲ ${activeM.delta}` : `▼ ${Math.abs(activeM.delta)}`}
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  selectContract(
                                    `${game.id}:${prop.id}:${activeM.threshold}`,
                                    `${prop.player}: ${activeM.threshold} points`,
                                    activeM.prob,
                                    'yes',
                                    pTeam.code,
                                    pTeam.primaryColor
                                  )
                                }
                                className={YES_BTN_CLASS}
                              >
                                Yes {activeM.prob}¢
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {pointPropsAll.length > 3 && (
                    <button
                      type="button"
                      onClick={() => setShowAllPointProps((v) => !v)}
                      className="rounded-[8px] border border-[var(--line)] bg-transparent px-3 py-1.5 text-xs font-bold text-[var(--text)] hover:bg-[var(--field)]"
                    >
                      {showAllPointProps ? 'Show less' : `Show more (${pointPropsAll.length - 3})`}
                    </button>
                  )}
                </div>
              )}
            </div>

            {PROP_ACCORDION_CATEGORIES.map((cat) => {
              const rows =
                cat.id === 'steals-blocks'
                  ? []
                  : detail.playerProps.filter((p) => p.category === cat.id);
              const open = Boolean(openAccordions[cat.id]);
              return (
                <div key={cat.id}>
                  <button
                    type="button"
                    onClick={() => toggleAcc(cat.id)}
                    className="flex w-full items-center justify-between py-3.5 text-left text-sm font-bold text-[var(--text)] transition-colors hover:text-[var(--primary)]"
                  >
                    <span>{cat.label}</span>
                    <ChevronDown
                      className={`h-4 w-4 text-[var(--muted)] transition-transform ${
                        open ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {open && (
                    <div className="space-y-2 pb-4 pt-1">
                      {rows.length === 0 ? (
                        <p className="text-xs text-[var(--muted)]">
                          Lines open closer to tipoff for {cat.label.toLowerCase()}.
                        </p>
                      ) : (
                        rows.map((prop) => {
                          const m = prop.milestones[0];
                          const pTeam = NBA_TEAMS[prop.teamCode] ?? home;
                          return (
                            <div
                              key={prop.id}
                              className="flex items-center justify-between gap-3 py-1.5"
                            >
                              <div className="flex min-w-0 items-center gap-2">
                                <NbaTeamBadge teamCode={pTeam.code} size="xs" />
                                <span className="truncate text-xs font-extrabold text-[var(--text)]">
                                  {prop.player} · {m.threshold} {cat.label.replace('Player ', '')}
                                </span>
                              </div>
                              <div className="flex shrink-0 items-center gap-3">
                                <span className="text-xs font-extrabold tabular-nums text-[var(--text)]">
                                  {m.prob}%
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    selectContract(
                                      `${game.id}:${prop.id}:${m.threshold}`,
                                      `${prop.player}: ${m.threshold} ${cat.label.replace('Player ', '')}`,
                                      m.prob,
                                      'yes',
                                      pTeam.code,
                                      pTeam.primaryColor
                                    )
                                  }
                                  className={YES_BTN_CLASS}
                                >
                                  Yes {m.prob}¢
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {propsTab === 'game-lines' && (
          <div className="divide-y divide-[var(--line)]/60 border-b border-[var(--line)]/60">
            {detail.gameLinesExtra.map((gl) => (
              <div key={gl.id} className="flex items-center justify-between gap-3 py-3.5">
                <span className="text-sm font-bold text-[var(--text)]">{gl.label}</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      selectContract(`${game.id}:${gl.id}`, gl.label, gl.prob, 'yes', home.code, home.primaryColor)
                    }
                    className={YES_BTN_CLASS}
                  >
                    Yes {gl.prob}¢
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      selectContract(`${game.id}:${gl.id}`, gl.label, gl.prob, 'no', home.code, home.primaryColor)
                    }
                    className={NO_BTN_CLASS}
                  >
                    No {100 - gl.prob}¢
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {propsTab === 'game-props' && (
          <div className="divide-y divide-[var(--line)]/60 border-b border-[var(--line)]/60">
            {detail.gamePropsExtra.map((gp) => (
              <div key={gp.id} className="flex items-center justify-between gap-3 py-3.5">
                <span className="text-sm font-bold text-[var(--text)]">{gp.label}</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      selectContract(`${game.id}:${gp.id}`, gp.label, gp.prob, 'yes', home.code, home.primaryColor)
                    }
                    className={YES_BTN_CLASS}
                  >
                    Yes {gp.prob}¢
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      selectContract(`${game.id}:${gp.id}`, gp.label, gp.prob, 'no', home.code, home.primaryColor)
                    }
                    className={NO_BTN_CLASS}
                  >
                    No {100 - gp.prob}¢
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Editorial Odds Summary */}
      <section className="space-y-1.5 pt-4">
        <h2 className="heading-tight text-[17px] text-[var(--text)]">
          {away.name} vs. {home.name} Odds
        </h2>
        <p className="text-xs leading-relaxed text-[var(--muted)] sm:text-[13px]">
          {detail.oddsSummary}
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
              <p className="leading-relaxed text-[var(--muted)]">{detail.rulesText}</p>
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
                  onClick={() => onNotify?.('Help center opened')}
                  className="rounded-full border border-[var(--line)] bg-transparent px-3.5 py-1.5 text-[11px] font-bold text-[var(--text)] hover:bg-[var(--field)]"
                >
                  Help center
                </button>
                <button
                  type="button"
                  onClick={() => onNotify?.('Flagged for market ops review')}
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
                  <div className="font-bold text-[var(--text)]">Market open</div>
                  <div className="text-[11px] text-[var(--muted)]">Dec 23, 2026 · 12:05pm EST</div>
                </div>

                <div className="relative">
                  <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border border-[var(--muted)] bg-[var(--bg)]" />
                  <div className="font-bold text-[var(--text)]">Market closes</div>
                  <div className="text-[11px] text-[var(--muted)]">After the outcome occurs</div>
                </div>

                <div className="relative">
                  <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border border-[var(--muted)] bg-[var(--bg)]" />
                  <div className="font-bold text-[var(--text)]">Projected payout</div>
                  <div className="text-[11px] text-[var(--muted)]">1 minute after closing</div>
                </div>
              </div>

              <div className="space-y-2 text-[11px] leading-relaxed text-[var(--muted)]">
                <p>
                  This market will close and expire after a winner is declared. Otherwise, it closes by Dec 29, 2026 at 6:00pm EST.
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
            const relAway = NBA_TEAMS[rel.awayTeam];
            const relHome = NBA_TEAMS[rel.homeTeam];
            if (!relAway || !relHome) return null;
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

      {/* Social / Activity Feed (Matches Kalshi Image 2) */}
      <section ref={socialRef} className="space-y-4 pt-3">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] pb-2.5">
          <div className="flex items-center gap-5">
            {(['social', 'activity'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setSocialTab(tab)}
                className={`relative -mb-[11px] pb-2.5 text-[15px] font-extrabold capitalize transition-colors ${
                  socialTab === tab ? 'text-[var(--text)]' : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                {tab}
                {socialTab === tab && (
                  <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--text)]" />
                )}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-transparent p-0.5 text-xs font-bold">
            <button
              type="button"
              onClick={() => setSocialScope('event')}
              className={`rounded-full px-3 py-1 transition-colors ${
                socialScope === 'event'
                  ? 'bg-[var(--field)] text-[var(--text)]'
                  : 'text-[var(--muted)]'
              }`}
            >
              This event
            </button>
            <button
              type="button"
              onClick={() => setSocialScope('all')}
              className={`rounded-full px-3 py-1 transition-colors ${
                socialScope === 'all' ? 'bg-[var(--field)] text-[var(--text)]' : 'text-[var(--muted)]'
              }`}
            >
              All
            </button>
          </div>
        </div>

        {socialTab === 'social' ? (
          <div className="space-y-4">
            {/* Composer */}
            <form
              onSubmit={handlePostComment}
              className="rounded-[12px] border border-[var(--line)] bg-transparent p-4"
            >
              <input
                ref={commentInputRef}
                type="text"
                value={commentDraft}
                onChange={(e) => setCommentDraft(e.target.value)}
                placeholder="What's on your mind?"
                className="w-full bg-transparent text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
              />
              <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => onNotify?.('GIF picker coming soon')}
                  className="px-2.5 py-1 text-[11px] font-extrabold text-[var(--muted)] hover:text-[var(--text)]"
                >
                  GIF
                </button>
                <button
                  type="button"
                  onClick={() => setAttachPosition((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition-colors ${
                    attachPosition
                      ? 'border-[#00A870] bg-[#00A870]/12 text-[#00875F] dark:text-[#2EE6A6]'
                      : 'border-[var(--line)] text-[var(--text)] hover:bg-[var(--field)]'
                  }`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{attachPosition ? `Position: Yes · ${home.code}` : 'Add a position'}</span>
                </button>
                <button
                  type="submit"
                  disabled={!commentDraft.trim()}
                  className="h-8 rounded-full bg-[var(--field)] px-4 text-xs font-extrabold text-[var(--text)] transition-colors hover:bg-[var(--primary)] hover:text-[var(--on-primary)] disabled:opacity-45"
                >
                  Post
                </button>
              </div>
            </form>

            {/* Comments List */}
            <div className="divide-y divide-[var(--line)]/50">
              {comments.map((c) => {
                const isLiked = Boolean(likedIds[c.id]);
                const isSaved = Boolean(savedIds[c.id]);
                return (
                  <div key={c.id} className="space-y-2 py-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--field)] text-[10px] font-extrabold text-[var(--text)]">
                          {c.author.slice(0, 2).toUpperCase()}
                        </span>
                        <span className="font-extrabold text-[var(--text)]">{c.author}</span>
                        <span className="text-[var(--muted)]">{c.timeLabel}</span>
                        {c.positionTag && (
                          <span
                            className={`max-w-[260px] truncate rounded-[6px] px-2 py-0.5 text-[10px] font-extrabold ${
                              c.positionTag.side === 'yes'
                                ? 'bg-[#00A870]/15 text-[#00875F] dark:text-[#2EE6A6]'
                                : 'bg-[#EF4444]/15 text-[#D92D20] dark:text-[#F87171]'
                            }`}
                          >
                            {c.positionTag.label}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        aria-label="More options"
                        className="shrink-0 p-1 text-[var(--muted)] hover:text-[var(--text)]"
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </button>
                    </div>
                    <p className="pl-9 text-xs leading-relaxed text-[var(--text)]/90 sm:text-[13px]">
                      {c.body}
                    </p>
                    <div className="flex items-center gap-4 pl-9 text-[11px] text-[var(--muted)]">
                      <button
                        type="button"
                        onClick={() =>
                          setLikedIds((prev) => ({ ...prev, [c.id]: !prev[c.id] }))
                        }
                        className={`inline-flex items-center gap-1 font-bold transition-colors ${
                          isLiked ? 'text-[#EF4444]' : 'hover:text-[var(--text)]'
                        }`}
                      >
                        <Heart className="h-3.5 w-3.5" />
                        <span className="tabular-nums">{c.likes + (isLiked ? 1 : 0)}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => commentInputRef.current?.focus()}
                        className="inline-flex items-center gap-1 font-bold hover:text-[var(--text)]"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSavedIds((prev) => ({ ...prev, [c.id]: !prev[c.id] }))
                        }
                        className={`inline-flex items-center gap-1 font-bold ${
                          isSaved ? 'text-[var(--primary)]' : 'hover:text-[var(--text)]'
                        }`}
                      >
                        <Bookmark className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onNotify?.('Comment link copied')}
                        aria-label="Share comment"
                        className="inline-flex items-center gap-1 font-bold hover:text-[var(--text)]"
                      >
                        <Share2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {c.replies && c.replies.length > 0 && (
                      <div className="ml-12 space-y-2 border-l border-[var(--line)] pl-3 pt-1">
                        {c.replies.map((rep) => (
                          <div key={rep.id} className="space-y-0.5">
                            <div className="flex items-center gap-2 text-[11px]">
                              <span className="font-extrabold text-[var(--text)]">{rep.author}</span>
                              <span className="text-[var(--muted)]">{rep.timeLabel}</span>
                            </div>
                            <p className="text-xs text-[var(--text)]/85">{rep.body}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="divide-y divide-[var(--line)]/50">
            {detail.activityTape.map((act) => (
              <div key={act.id} className="flex items-center justify-between gap-3 py-3 text-xs">
                <div className="min-w-0">
                  <span className="font-extrabold text-[var(--text)]">{act.trader}</span>{' '}
                  <span className="text-[var(--muted)]">bought</span>{' '}
                  <span
                    className={`font-extrabold ${
                      act.side === 'yes' ? 'text-[#00875F] dark:text-[#2EE6A6]' : 'text-[#D92D20] dark:text-[#F87171]'
                    }`}
                  >
                    {act.contracts} {act.side.toUpperCase()}
                  </span>{' '}
                  <span className="text-[var(--text)]">· {act.outcomeLabel}</span>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <span className="font-bold text-[var(--text)]">{act.priceCents}¢</span>{' '}
                  <span className="text-[var(--muted)]">· {act.timeLabel}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
