import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { PAYOUT } from '../shared/stateSelectors';
import {
  CATEGORY_LABELS,
  formatKigaliDate,
  formatVolumeContracts,
  translate,
  type Locale,
} from '../i18n';
import type { ExchangeState, Market, MarketEvent, Side } from '../types';
import { getMarketEntityLogo, getTicketOutcomeLogo } from '../utils/entityLogos';
import { getMarketPrices, isMarketOpenForTrading } from '../utils/marketPricing';
import { CategoryIcon } from './CategoryIcon';
import { SportsLogo } from './sports/SportsLogo';
import { filterHistoryByTimeframe, StepLineChart } from './StepLineChart';

export { getMarketEntityLogo };

export interface FeaturedSlide {
  id: string;
  event?: MarketEvent;
  markets: Market[];
  primaryMarket: Market;
}

interface FeaturedCarouselProps {
  state: ExchangeState;
  slides: FeaturedSlide[];
  locale: Locale;
  onOpenMarket: (market: Market) => void;
  onQuickTrade: (market: Market, side: Side) => void;
}

function formatMult(ask: number): string {
  if (ask <= 0) return '—';
  const m = PAYOUT / ask;
  return `${m >= 10 ? m.toFixed(1) : m.toFixed(2)}x`;
}

function getSlideGlowColor(market: Market, logoColor?: string): string {
  if (logoColor) return logoColor;
  if (market.seriesColor) return market.seriesColor;
  switch (market.category) {
    case 'Economy':
    case 'Finance':
      return '#1763D6';
    case 'Weather & farming':
      return '#D97706';
    case 'Culture':
      return '#7C3AED';
    case 'Companies':
    case 'Tech & business':
      return '#0EA5E9';
    case 'Sports':
    default:
      return '#00875F';
  }
}

export const FeaturedCarousel: React.FC<FeaturedCarouselProps> = ({
  state,
  slides,
  locale,
  onOpenMarket,
  onQuickTrade,
}) => {
  const [index, setIndex] = useState(0);
  const [mobileIndex, setMobileIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const mobileTrackRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setIndex(0);
    setMobileIndex(0);
    if (mobileTrackRef.current) {
      mobileTrackRef.current.scrollLeft = 0;
    }
  }, [slides.length]);

  useEffect(() => {
    if (paused || hovered || slides.length <= 1) return;
    const timer = window.setInterval(() => {
      setIndex((i) => (i + 1) % slides.length);
    }, 8000);
    return () => window.clearInterval(timer);
  }, [paused, hovered, slides.length]);

  if (slides.length === 0) return null;

  const safeIdx = index % slides.length;
  const safeMobileIdx = mobileIndex % slides.length;
  const slide = slides[safeIdx];
  const { event, markets, primaryMarket } = slide;
  const isEvent = Boolean(event && markets.length > 1);
  const title = isEvent ? event!.title[locale] : primaryMarket.title[locale];
  const catKey = CATEGORY_LABELS[primaryMarket.category] ?? 'category.all';
  const yesWord = translate(locale, 'answer.yes');
  const noWord = translate(locale, 'answer.no');
  const totalVol = markets.reduce((sum, m) => sum + m.volumeContracts, 0);
  const primaryLogo = getMarketEntityLogo(primaryMarket);
  const primaryPrices = getMarketPrices(state, primaryMarket);
  const primaryOpen = isMarketOpenForTrading(primaryMarket);
  const primaryYesChance = primaryPrices.chancePct;
  const primaryNoChance = primaryYesChance !== null ? PAYOUT - primaryYesChance : null;

  const anchorEndMs = Date.now();
  const startCandidates = markets
    .flatMap((m) => [m.openAt ?? null, m.createdAt ?? null, m.history[0]?.ts ?? null])
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0);
  const anchorStartMs = startCandidates.length > 0 ? Math.min(...startCandidates) : undefined;

  const binaryYesSeriesPoints = !isEvent
    ? filterHistoryByTimeframe(primaryMarket.history, 'ALL', {
        anchorStartMs,
        anchorEndMs,
        currentPrice: primaryYesChance,
      })
    : [];

  const chartSeries = isEvent
    ? markets.map((m, idx) => {
        const rowPrices = getMarketPrices(state, m);
        return {
          id: m.id,
          label: m.shortLabel ? m.shortLabel[locale] : m.title[locale],
          color: m.seriesColor ?? (idx === 0 ? '#00875F' : idx === 1 ? '#1763D6' : '#D97706'),
          points: filterHistoryByTimeframe(m.history, 'ALL', {
            anchorStartMs,
            anchorEndMs,
            currentPrice: rowPrices.chancePct,
          }),
        };
      })
    : [
        {
          id: `${primaryMarket.id}_yes`,
          label: yesWord,
          color: '#00875F',
          points: binaryYesSeriesPoints,
        },
        {
          id: `${primaryMarket.id}_no`,
          label: noWord,
          color: '#EF4444',
          points: binaryYesSeriesPoints.map((p) => ({ ts: p.ts, yes: PAYOUT - p.yes })),
        },
      ];

  const handleMobileScroll = () => {
    const track = mobileTrackRef.current;
    if (!track) return;
    const children = Array.from(track.children) as HTMLElement[];
    if (children.length === 0) return;
    const targetLeft = track.scrollLeft + 16;
    let closest = 0;
    let minDist = Infinity;
    for (let i = 0; i < children.length; i++) {
      const dist = Math.abs(children[i].offsetLeft - targetLeft);
      if (dist < minDist) {
        minDist = dist;
        closest = i;
      }
    }
    if (closest !== mobileIndex) {
      setMobileIndex(closest);
    }
  };

  const scrollToMobileSlide = (targetIdx: number) => {
    setMobileIndex(targetIdx);
    const track = mobileTrackRef.current;
    if (!track) return;
    const card = track.children[targetIdx] as HTMLElement | undefined;
    if (!card) return;
    track.scrollTo({
      left: Math.max(0, card.offsetLeft - 16),
      behavior: 'smooth',
    });
  };

  return (
    <section
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={() => setHovered(false)}
    >
      {/* MOBILE (<768px): Horizontal peeking card carousel without chart */}
      <div className="md:hidden" data-testid="mobile-featured-carousel">
        <div
          ref={mobileTrackRef}
          onScroll={handleMobileScroll}
          className="no-scrollbar -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-1"
        >
          {slides.map((s) => {
            const sIsEvent = Boolean(s.event && s.markets.length > 1);
            const sTitle = sIsEvent ? s.event!.title[locale] : s.primaryMarket.title[locale];
            const sCatKey = CATEGORY_LABELS[s.primaryMarket.category] ?? 'category.all';
            const sLogo = getMarketEntityLogo(s.primaryMarket);
            const sGlow = getSlideGlowColor(s.primaryMarket, sLogo?.color);
            const sTotalVol = s.markets.reduce((sum, m) => sum + m.volumeContracts, 0);
            const sPrimaryPrices = getMarketPrices(state, s.primaryMarket);
            const sPrimaryOpen = isMarketOpenForTrading(s.primaryMarket);
            const sYesChance = sPrimaryPrices.chancePct;
            const sNoChance = sYesChance !== null ? PAYOUT - sYesChance : null;
            const sKicker = sIsEvent
              ? s.event!.kicker[locale]
              : translate(locale, sCatKey);

            return (
              <article
                key={s.id}
                onClick={() => onOpenMarket(s.primaryMarket)}
                className="relative flex w-[85vw] max-w-[332px] shrink-0 snap-start cursor-pointer flex-col justify-between overflow-hidden rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4 transition-colors active:bg-[var(--surface-subtle)]"
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background: `radial-gradient(ellipse 78% 54% at 14% 0%, color-mix(in srgb, ${sGlow} 18%, transparent), transparent 72%)`,
                  }}
                />

                <div className="relative z-10 flex h-full flex-col justify-between">
                  <div>
                    {/* Top row: Icon + compact kicker */}
                    <div className="flex items-center gap-2.5">
                      {sLogo ? (
                        <SportsLogo
                          src={sLogo.src}
                          alt={s.primaryMarket.source}
                          fallbackCode={sLogo.code}
                          color={sLogo.color}
                          pad={sLogo.pad}
                          size="md"
                          rounded="square"
                        />
                      ) : (
                        <CategoryIcon category={s.primaryMarket.category} size="md" />
                      )}
                      <span className="truncate text-xs font-bold tracking-[0.01em] text-[var(--muted)]">
                        {sKicker}
                      </span>
                    </div>

                    {/* 2-line bold headline */}
                    <h2 className="mt-3 line-clamp-2 min-h-[44px] text-left text-[17px] font-extrabold leading-[1.26] tracking-[-0.015em] text-[var(--text)]">
                      {sTitle}
                    </h2>

                    {/* 2 clean outcome rows */}
                    <div className="mt-3.5 space-y-2.5">
                      {sIsEvent ? (
                        s.markets.slice(0, 2).map((m, idx) => {
                          const rowPrices = getMarketPrices(state, m);
                          const rowOpen = isMarketOpenForTrading(m);
                          const yAsk = rowPrices.bestYesAsk;
                          const rowChance = rowPrices.chancePct;
                          const barColor =
                            m.seriesColor ??
                            (idx === 0 ? '#00875F' : idx === 1 ? '#1763D6' : '#D97706');
                          const rowLogo = getTicketOutcomeLogo(m);
                          const rowLabel = m.shortLabel ? m.shortLabel[locale] : m.title[locale];

                          return (
                            <div
                              key={m.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenMarket(m);
                              }}
                              className="flex items-center justify-between gap-2.5"
                            >
                              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                {rowLogo ? (
                                  <SportsLogo
                                    src={rowLogo.src}
                                    alt={rowLabel}
                                    fallbackCode={rowLogo.code}
                                    color={barColor}
                                    pad={rowLogo.pad}
                                    size="sm"
                                    rounded={rowLogo.rounded ?? 'full'}
                                  />
                                ) : (
                                  <span
                                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[9px] font-extrabold text-white"
                                    style={{ backgroundColor: barColor }}
                                  >
                                    {(m.shortLabel?.en ?? m.title.en).slice(0, 2).toUpperCase()}
                                  </span>
                                )}
                                <div className="min-w-0 flex-1">
                                  <div className="truncate text-[14px] font-semibold text-[var(--text)]">
                                    {rowLabel}
                                  </div>
                                  <div className="mt-1 h-[2.5px] w-16 overflow-hidden rounded-full bg-[var(--field)]">
                                    <div
                                      className="h-full rounded-full"
                                      style={{
                                        width: `${rowChance !== null ? Math.max(10, rowChance) : 0}%`,
                                        backgroundColor: barColor,
                                      }}
                                    />
                                  </div>
                                </div>
                              </div>

                              <div className="flex shrink-0 items-center gap-2.5">
                                <span className="text-xs font-medium tabular-nums text-[var(--muted)]">
                                  {yAsk !== null ? formatMult(yAsk) : '—'}
                                </span>
                                <button
                                  type="button"
                                  disabled={!rowOpen}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (yAsk !== null) onQuickTrade(m, 'yes');
                                    else onOpenMarket(m);
                                  }}
                                  className="flex h-9 min-w-[66px] items-center justify-center rounded-full border border-[var(--primary)]/45 bg-[var(--primary)]/8 px-3 text-[13px] font-extrabold tabular-nums text-[var(--primary)] transition-transform active:scale-95 disabled:opacity-45 whitespace-nowrap"
                                >
                                  {rowChance !== null ? `${rowChance}%` : '—'}
                                </button>
                              </div>
                            </div>
                          );
                        })
                      ) : (
                        <>
                          {/* Binary Yes Row */}
                          <div className="flex items-center justify-between gap-2.5">
                            <div className="flex min-w-0 flex-1 items-center gap-2.5">
                              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#00875F]/15 text-[10px] font-extrabold text-[#00875F]">
                                {yesWord.slice(0, 1).toUpperCase()}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-[14px] font-semibold text-[var(--text)]">
                                  {yesWord}
                                </div>
                                <div className="mt-1 h-[2.5px] w-16 overflow-hidden rounded-full bg-[var(--field)]">
                                  <div
                                    className="h-full rounded-full bg-[#00875F]"
                                    style={{
                                      width: `${sYesChance !== null ? Math.max(10, sYesChance) : 0}%`,
                                    }}
                                  />
                                </div>
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-2.5">
                              <span className="text-xs font-medium tabular-nums text-[var(--muted)]">
                                {sPrimaryPrices.bestYesAsk !== null
                                  ? formatMult(sPrimaryPrices.bestYesAsk)
                                  : '—'}
                              </span>
                              <button
                                type="button"
                                disabled={!sPrimaryOpen}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (sPrimaryPrices.bestYesAsk !== null) {
                                    onQuickTrade(s.primaryMarket, 'yes');
                                  } else {
                                    onOpenMarket(s.primaryMarket);
                                  }
                                }}
                                className="flex h-9 min-w-[66px] items-center justify-center rounded-full border border-[var(--primary)]/45 bg-[var(--primary)]/8 px-3 text-[13px] font-extrabold tabular-nums text-[var(--primary)] transition-transform active:scale-95 disabled:opacity-45 whitespace-nowrap"
                              >
                                {sYesChance !== null ? `${sYesChance}%` : '—'}
                              </button>
                            </div>
                          </div>

                          {/* Binary No Row */}
                          <div className="flex items-center justify-between gap-2.5">
                            <div className="flex min-w-0 flex-1 items-center gap-2.5">
                              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--no)]/15 text-[10px] font-extrabold text-[var(--no)]">
                                {noWord.slice(0, 1).toUpperCase()}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-[14px] font-semibold text-[var(--text)]">
                                  {noWord}
                                </div>
                                <div className="mt-1 h-[2.5px] w-16 overflow-hidden rounded-full bg-[var(--field)]">
                                  <div
                                    className="h-full rounded-full bg-[#EF4444]"
                                    style={{
                                      width: `${sNoChance !== null ? Math.max(10, sNoChance) : 0}%`,
                                    }}
                                  />
                                </div>
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-2.5">
                              <span className="text-xs font-medium tabular-nums text-[var(--muted)]">
                                {sPrimaryPrices.bestNoAsk !== null
                                  ? formatMult(sPrimaryPrices.bestNoAsk)
                                  : '—'}
                              </span>
                              <button
                                type="button"
                                disabled={!sPrimaryOpen}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (sPrimaryPrices.bestNoAsk !== null) {
                                    onQuickTrade(s.primaryMarket, 'no');
                                  } else {
                                    onOpenMarket(s.primaryMarket);
                                  }
                                }}
                                className="flex h-9 min-w-[66px] items-center justify-center rounded-full border border-[var(--no)]/45 bg-[var(--no)]/8 px-3 text-[13px] font-extrabold tabular-nums text-[var(--no)] transition-transform active:scale-95 disabled:opacity-45 whitespace-nowrap"
                              >
                                {sNoChance !== null ? `${sNoChance}%` : '—'}
                              </button>
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Clean volume footer */}
                  <div className="mt-4 pt-1 text-xs font-medium tabular-nums text-[var(--muted)]">
                    {formatVolumeContracts(sTotalVol, locale)}
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        {/* Centered pagination dots */}
        {slides.length > 1 && (
          <div
            className="mt-2.5 flex items-center justify-center gap-1"
            data-testid="mobile-carousel-dots"
          >
            {slides.map((s, sIdx) => {
              const active = sIdx === safeMobileIdx;
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-label={`Featured market ${sIdx + 1}`}
                  aria-current={active ? 'true' : undefined}
                  onClick={() => scrollToMobileSlide(sIdx)}
                  className="flex h-5 items-center justify-center px-0.5"
                >
                  <span
                    className={
                      active
                        ? 'h-1.5 w-5 rounded-full bg-[var(--text)] transition-all duration-200'
                        : 'h-1.5 w-1.5 rounded-full bg-[var(--muted)]/40 transition-all duration-200'
                    }
                  />
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* DESKTOP (>=768px): Original 2-column featured card with chart & controls */}
      <div className="hidden rounded-[14px] border border-[var(--line)] bg-[var(--surface)] p-5 md:block lg:p-6">
        {/* 1. Top Row: Category kicker + Carousel controls ("1 of N") */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            {primaryLogo ? (
              <SportsLogo
                src={primaryLogo.src}
                alt={primaryMarket.source}
                fallbackCode={primaryLogo.code}
                color={primaryLogo.color}
                pad={primaryLogo.pad}
                size="sm"
                rounded="square"
              />
            ) : (
              <CategoryIcon category={primaryMarket.category} size="sm" />
            )}
            <div className="truncate text-[11px] font-extrabold uppercase tracking-[0.06em] text-[var(--muted)]">
              {isEvent
                ? event!.kicker[locale]
                : `${translate(locale, catKey)} · ${primaryMarket.source}`}
            </div>
          </div>

          {slides.length > 1 && (
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                aria-label={paused ? 'Resume' : 'Pause'}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--line)] text-[var(--muted)] transition-colors hover:bg-[var(--field)] hover:text-[var(--text)]"
              >
                {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => setIndex((i) => (i - 1 + slides.length) % slides.length)}
                aria-label="Previous featured market"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--line)] text-[var(--muted)] transition-colors hover:bg-[var(--field)] hover:text-[var(--text)]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="px-1.5 text-xs font-bold tabular-nums text-[var(--muted)]">
                {safeIdx + 1} of {slides.length}
              </span>
              <button
                type="button"
                onClick={() => setIndex((i) => (i + 1) % slides.length)}
                aria-label="Next featured market"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--line)] text-[var(--muted)] transition-colors hover:bg-[var(--field)] hover:text-[var(--text)]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>

        {/* 2. Full-width Headline above the 2-column split */}
        <button
          type="button"
          onClick={() => onOpenMarket(primaryMarket)}
          className="heading-tight mt-2.5 block text-left text-[22px] leading-[1.2] text-[var(--text)] hover:underline sm:text-[26px]"
          style={{ textWrap: 'balance' }}
        >
          {title}
        </button>

        {/* 3. Balanced 2-Column Split below headline */}
        <div className="mt-3 grid grid-cols-1 items-start gap-7 lg:grid-cols-[minmax(0,0.88fr)_minmax(0,1.22fr)]">
          {/* Left: Status + compact outcome rows + volume + hairline rules */}
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-bold text-[var(--muted)]">
              <span className={`inline-flex items-center gap-1.5 ${primaryOpen ? 'text-[var(--primary)]' : 'text-[var(--muted)]'}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${primaryOpen ? 'bg-[var(--primary)]' : 'bg-[var(--muted)]'}`} />
                {primaryOpen
                  ? (primaryPrices.isOneSided ? 'One-sided book' : 'Open')
                  : primaryMarket.status}
              </span>
              <span>·</span>
              <span>
                {translate(locale, 'market.closes', {
                  date: formatKigaliDate(primaryMarket.closesAt, locale),
                })}
              </span>
            </div>

            <div className="mt-3.5 space-y-2.5">
              {isEvent ? (
                <>
                  <div className="flex items-center justify-between gap-3 px-0.5 text-[11px] font-semibold text-[var(--muted)]">
                    <span>{translate(locale, 'explorer.marketCol')}</span>
                    <div className="flex shrink-0 items-center gap-4">
                      <span className="hidden sm:inline">{translate(locale, 'explorer.paysOutCol')}</span>
                      <span className="min-w-[74px] text-center">{translate(locale, 'explorer.oddsCol')}</span>
                    </div>
                  </div>
                  {markets.map((m, idx) => {
                    const rowPrices = getMarketPrices(state, m);
                    const rowOpen = isMarketOpenForTrading(m);
                    const yAsk = rowPrices.bestYesAsk;
                    const rowChance = rowPrices.chancePct;
                    const barColor =
                      m.seriesColor ??
                      (idx === 0 ? '#00875F' : idx === 1 ? '#1763D6' : '#D97706');
                    const rowLogo = getTicketOutcomeLogo(m);
                    return (
                      <div
                        key={m.id}
                        onMouseEnter={() => setHoveredId(m.id)}
                        onMouseLeave={() => setHoveredId(null)}
                        onClick={() => onOpenMarket(m)}
                        className="-mx-1.5 flex cursor-pointer items-center justify-between gap-3 rounded-[10px] px-1.5 py-1 transition-colors hover:bg-[var(--field)]/55"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          {rowLogo ? (
                            <SportsLogo
                              src={rowLogo.src}
                              alt={m.shortLabel ? m.shortLabel[locale] : m.title[locale]}
                              fallbackCode={rowLogo.code}
                              color={barColor}
                              pad={rowLogo.pad}
                              size="sm"
                              rounded={rowLogo.rounded ?? 'full'}
                            />
                          ) : (
                            <span
                              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[9px] font-extrabold text-white"
                              style={{ backgroundColor: barColor }}
                            >
                              {(m.shortLabel?.en ?? m.title.en).slice(0, 2).toUpperCase()}
                            </span>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-bold text-[var(--text)]">
                              {m.shortLabel ? m.shortLabel[locale] : m.title[locale]}
                            </div>
                            <div className="mt-1 h-[2.5px] w-full max-w-[155px] overflow-hidden rounded-full bg-[var(--field)]">
                              <div
                                className="h-full rounded-full transition-all duration-200"
                                style={{
                                  width: `${rowChance !== null ? Math.max(4, rowChance) : 0}%`,
                                  backgroundColor: barColor,
                                }}
                              />
                            </div>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2.5">
                          <span className="hidden text-xs font-medium tabular-nums text-[var(--muted)] sm:inline">
                            {yAsk !== null ? formatMult(yAsk) : '—'}
                          </span>
                          <motion.button
                            whileTap={{ scale: 0.96 }}
                            type="button"
                            disabled={!rowOpen}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (yAsk !== null) onQuickTrade(m, 'yes');
                              else onOpenMarket(m);
                            }}
                            className="flex h-9 min-w-[74px] items-center justify-center rounded-full border border-[var(--primary)]/50 bg-[var(--primary)]/6 px-3.5 text-sm font-extrabold tabular-nums text-[var(--primary)] transition-colors hover:bg-[var(--primary)]/16 disabled:opacity-45 whitespace-nowrap"
                          >
                            {rowChance !== null ? `${rowChance}%` : '—'}
                          </motion.button>
                        </div>
                      </div>
                    );
                  })}
                </>
              ) : (
                <>
                  {/* Binary YES row */}
                  <div
                    onMouseEnter={() => setHoveredId(`${primaryMarket.id}_yes`)}
                    onMouseLeave={() => setHoveredId(null)}
                    className="-mx-1.5 flex items-center justify-between gap-3 rounded-[10px] px-1.5 py-1"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-full bg-[#00875F]" />
                        <span className="text-sm font-bold text-[var(--text)]">{yesWord}</span>
                      </div>
                      <div className="mt-1.5 h-[2.5px] w-full max-w-[165px] overflow-hidden rounded-full bg-[var(--field)]">
                        <div
                          className="h-full rounded-full bg-[#00875F]"
                          style={{ width: `${primaryYesChance !== null ? Math.max(4, primaryYesChance) : 0}%` }}
                        />
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2.5">
                      <span className="hidden text-xs font-medium tabular-nums text-[var(--muted)] sm:inline">
                        {primaryPrices.bestYesAsk !== null ? formatMult(primaryPrices.bestYesAsk) : '—'}
                      </span>
                      <motion.button
                        whileTap={{ scale: 0.96 }}
                        type="button"
                        disabled={!primaryOpen}
                        onClick={() => {
                          if (primaryPrices.bestYesAsk !== null) onQuickTrade(primaryMarket, 'yes');
                          else onOpenMarket(primaryMarket);
                        }}
                        className="flex h-9 min-w-[82px] items-center justify-center gap-1 rounded-full border border-[var(--primary)]/50 bg-[var(--primary)]/6 px-3.5 text-sm font-extrabold tabular-nums text-[var(--primary)] transition-colors hover:bg-[var(--primary)]/16 disabled:opacity-45 whitespace-nowrap"
                      >
                        <span>{yesWord}</span>
                        <span>{primaryYesChance !== null ? `${primaryYesChance}%` : '—'}</span>
                      </motion.button>
                    </div>
                  </div>

                  {/* Binary NO row */}
                  <div
                    onMouseEnter={() => setHoveredId(`${primaryMarket.id}_no`)}
                    onMouseLeave={() => setHoveredId(null)}
                    className="-mx-1.5 flex items-center justify-between gap-3 rounded-[10px] px-1.5 py-1"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-full bg-[#EF4444]" />
                        <span className="text-sm font-bold text-[var(--text)]">{noWord}</span>
                      </div>
                      <div className="mt-1.5 h-[2.5px] w-full max-w-[165px] overflow-hidden rounded-full bg-[var(--field)]">
                        <div
                          className="h-full rounded-full bg-[#EF4444]"
                          style={{ width: `${primaryNoChance !== null ? Math.max(4, primaryNoChance) : 0}%` }}
                        />
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2.5">
                      <span className="hidden text-xs font-medium tabular-nums text-[var(--muted)] sm:inline">
                        {primaryPrices.bestNoAsk !== null ? formatMult(primaryPrices.bestNoAsk) : '—'}
                      </span>
                      <motion.button
                        whileTap={{ scale: 0.96 }}
                        type="button"
                        disabled={!primaryOpen}
                        onClick={() => {
                          if (primaryPrices.bestNoAsk !== null) onQuickTrade(primaryMarket, 'no');
                          else onOpenMarket(primaryMarket);
                        }}
                        className="flex h-9 min-w-[82px] items-center justify-center gap-1 rounded-full border border-[var(--no)]/45 bg-[var(--no)]/6 px-3.5 text-sm font-extrabold tabular-nums text-[var(--no)] transition-colors hover:bg-[var(--no)]/14 disabled:opacity-45 whitespace-nowrap"
                      >
                        <span>{noWord}</span>
                        <span>{primaryNoChance !== null ? `${primaryNoChance}%` : '—'}</span>
                      </motion.button>
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="mt-3.5 flex items-center justify-between gap-2 text-xs text-[var(--muted)]">
              <span className="font-medium tabular-nums">
                {formatVolumeContracts(totalVol, locale)}
              </span>
              <button
                type="button"
                onClick={() => onOpenMarket(primaryMarket)}
                className="font-bold text-[var(--text)]/80 hover:text-[var(--text)] hover:underline"
              >
                {translate(locale, 'kalshi.timelinePayout')}
              </button>
            </div>

            <div className="mt-2.5 border-t border-[var(--line)]/70 pt-2.5">
              <p className="line-clamp-2 text-xs leading-relaxed text-[var(--muted)]">
                <strong className="font-bold text-[var(--text)]">
                  {translate(locale, 'market.rules')} ·{' '}
                </strong>
                {primaryMarket.rules[locale]}
              </p>
            </div>
          </div>

          {/* Right: Legend + Esekoko wordmark + Chart aligned at top with Status line */}
          <div className="min-w-0">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                {chartSeries.map((s) => {
                  const lastVal = s.points[s.points.length - 1]?.yes;
                  return (
                    <div key={s.id} className="flex items-center gap-1.5 text-xs">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: s.color }}
                      />
                      <span className="text-[var(--muted)]">{s.label}</span>
                      <span className="font-extrabold tabular-nums text-[var(--text)]">
                        {lastVal !== undefined ? `${lastVal}%` : '—'}
                      </span>
                    </div>
                  );
                })}
              </div>
              <span className="hidden text-sm font-extrabold tracking-[-0.03em] text-[var(--primary)] sm:inline">
                esekoko
              </span>
            </div>

            <StepLineChart
              series={chartSeries}
              height={224}
              locale={locale}
              showAxes
              activeSeriesId={hoveredId ?? undefined}
            />
          </div>
        </div>
      </div>
    </section>
  );
};
