import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { getBestAsk, PAYOUT } from '../engine';
import {
  CATEGORY_LABELS,
  formatKigaliDate,
  formatNumber,
  translate,
  type Locale,
} from '../i18n';
import type { ExchangeState, Market, MarketEvent, Side } from '../types';
import { CategoryIcon } from './CategoryIcon';
import { StepLineChart } from './StepLineChart';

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

export const FeaturedCarousel: React.FC<FeaturedCarouselProps> = ({
  state,
  slides,
  locale,
  onOpenMarket,
  onQuickTrade,
}) => {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  useEffect(() => {
    setIndex(0);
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
  const slide = slides[safeIdx];
  const { event, markets, primaryMarket } = slide;
  const isEvent = Boolean(event && markets.length > 1);
  const title = isEvent ? event!.title[locale] : primaryMarket.title[locale];
  const catKey = CATEGORY_LABELS[primaryMarket.category] ?? 'category.all';
  const yesWord = translate(locale, 'answer.yes');
  const noWord = translate(locale, 'answer.no');
  const totalVol = markets.reduce((sum, m) => sum + m.volumeContracts, 0);

  const chartSeries = isEvent
    ? markets.map((m, idx) => ({
        id: m.id,
        label: m.shortLabel ? m.shortLabel[locale] : m.title[locale],
        color:
          m.seriesColor ??
          (idx === 0
            ? 'var(--series-1)'
            : idx === 1
              ? 'var(--series-2)'
              : 'var(--series-3)'),
        points: m.history,
      }))
    : [
        {
          id: `${primaryMarket.id}_yes`,
          label: yesWord,
          color: 'var(--yes)',
          points: primaryMarket.history,
        },
        {
          id: `${primaryMarket.id}_no`,
          label: noWord,
          color: 'var(--no)',
          points: primaryMarket.history.map((p) => ({ ts: p.ts, yes: PAYOUT - p.yes })),
        },
      ];

  return (
    <section
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={() => setHovered(false)}
      className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5 lg:p-6"
    >
      {/* Top Row: Category kicker + Carousel pager */}
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <CategoryIcon category={primaryMarket.category} size="sm" />
          <div className="truncate text-xs font-bold text-[var(--muted)]">
            {isEvent ? event!.kicker[locale] : `${translate(locale, catKey)} · ${primaryMarket.source}`}
          </div>
        </div>

        {slides.length > 1 && (
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              aria-label={paused ? 'Resume' : 'Pause'}
              className="flex h-7 w-7 items-center justify-center rounded-full border border-[var(--line)] text-[var(--muted)] transition-colors hover:bg-[var(--field)] hover:text-[var(--text)]"
            >
              {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
            </button>
            <button
              type="button"
              onClick={() => setIndex((i) => (i - 1 + slides.length) % slides.length)}
              aria-label="Previous featured market"
              className="flex h-7 w-7 items-center justify-center rounded-full border border-[var(--line)] text-[var(--muted)] transition-colors hover:bg-[var(--field)] hover:text-[var(--text)]"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span className="px-1 text-xs font-bold tabular-nums text-[var(--muted)]">
              {safeIdx + 1} / {slides.length}
            </span>
            <button
              type="button"
              onClick={() => setIndex((i) => (i + 1) % slides.length)}
              aria-label="Next featured market"
              className="flex h-7 w-7 items-center justify-center rounded-full border border-[var(--line)] text-[var(--muted)] transition-colors hover:bg-[var(--field)] hover:text-[var(--text)]"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Main 2-column content matching Kalshi hero */}
      <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.12fr)]">
        {/* Left: Headline + outcome table + summary */}
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => onOpenMarket(primaryMarket)}
            className="heading-tight text-left text-2xl leading-tight text-[var(--text)] hover:underline lg:text-[28px]"
            style={{ textWrap: 'balance' }}
          >
            {title}
          </button>

          {/* Mini table headers */}
          <div className="mt-4 flex items-center justify-between text-[11px] font-bold text-[var(--muted)]">
            <span>{translate(locale, 'kalshi.outcome')}</span>
            <div className="flex items-center gap-3">
              <span className="hidden sm:inline">{translate(locale, 'kalshi.paysOut')}</span>
              <span className="min-w-[66px] text-right">{translate(locale, 'kalshi.odds')}</span>
            </div>
          </div>

          <div className="mt-2 space-y-2.5">
            {isEvent ? (
              markets.map((m, idx) => {
                const yAsk = getBestAsk(state, m.id, 'yes');
                const barColor =
                  m.seriesColor ??
                  (idx === 0
                    ? 'var(--series-1)'
                    : idx === 1
                      ? 'var(--series-2)'
                      : 'var(--series-3)');
                return (
                  <div
                    key={m.id}
                    onMouseEnter={() => setHoveredId(m.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    onClick={() => onOpenMarket(m)}
                    className="flex cursor-pointer items-center justify-between gap-3 rounded-[8px] px-1 py-1 transition-colors hover:bg-[var(--field)]/60"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: barColor }}
                        />
                        <span className="truncate text-sm font-bold text-[var(--text)]">
                          {m.shortLabel ? m.shortLabel[locale] : m.title[locale]}
                        </span>
                      </div>
                      <div className="mt-1 h-[3px] w-full overflow-hidden rounded-full bg-[var(--field)]">
                        <div
                          className="h-full rounded-full transition-all duration-200"
                          style={{
                            width: `${Math.max(4, m.lastYesPrice)}%`,
                            backgroundColor: barColor,
                          }}
                        />
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <span className="hidden text-xs font-medium tabular-nums text-[var(--muted)] sm:inline">
                        {formatMult(yAsk)}
                      </span>
                      <motion.button
                        whileTap={{ scale: 0.96 }}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onQuickTrade(m, 'yes');
                        }}
                        className="flex h-8 min-w-[66px] items-center justify-center gap-1 rounded-[7px] bg-[var(--yes-bg)] px-2.5 text-xs font-extrabold tabular-nums text-[var(--yes)] transition-colors hover:bg-[var(--yes-bg-hover)] whitespace-nowrap"
                      >
                        <span>{m.lastYesPrice}%</span>
                      </motion.button>
                    </div>
                  </div>
                );
              })
            ) : (
              <>
                {/* Binary YES row */}
                <div
                  onMouseEnter={() => setHoveredId(`${primaryMarket.id}_yes`)}
                  onMouseLeave={() => setHoveredId(null)}
                  className="flex items-center justify-between gap-3 rounded-[8px] px-1 py-1"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-[var(--yes)]" />
                      <span className="text-sm font-bold text-[var(--yes)]">{yesWord}</span>
                    </div>
                    <div className="mt-1 h-[3px] w-full overflow-hidden rounded-full bg-[var(--field)]">
                      <div
                        className="h-full rounded-full bg-[var(--yes)]"
                        style={{ width: `${Math.max(4, primaryMarket.lastYesPrice)}%` }}
                      />
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="hidden text-xs font-medium tabular-nums text-[var(--muted)] sm:inline">
                      {formatMult(getBestAsk(state, primaryMarket.id, 'yes'))}
                    </span>
                    <motion.button
                      whileTap={{ scale: 0.96 }}
                      type="button"
                      onClick={() => onQuickTrade(primaryMarket, 'yes')}
                      className="flex h-8 min-w-[78px] items-center justify-center gap-1 rounded-[7px] bg-[var(--yes-bg)] px-2.5 text-xs font-extrabold tabular-nums text-[var(--yes)] transition-colors hover:bg-[var(--yes-bg-hover)] whitespace-nowrap"
                    >
                      <span>{yesWord}</span>
                      <span>{primaryMarket.lastYesPrice}%</span>
                    </motion.button>
                  </div>
                </div>

                {/* Binary NO row */}
                <div
                  onMouseEnter={() => setHoveredId(`${primaryMarket.id}_no`)}
                  onMouseLeave={() => setHoveredId(null)}
                  className="flex items-center justify-between gap-3 rounded-[8px] px-1 py-1"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-[var(--no)]" />
                      <span className="text-sm font-bold text-[var(--no)]">{noWord}</span>
                    </div>
                    <div className="mt-1 h-[3px] w-full overflow-hidden rounded-full bg-[var(--field)]">
                      <div
                        className="h-full rounded-full bg-[var(--no)]"
                        style={{ width: `${Math.max(4, PAYOUT - primaryMarket.lastYesPrice)}%` }}
                      />
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="hidden text-xs font-medium tabular-nums text-[var(--muted)] sm:inline">
                      {formatMult(getBestAsk(state, primaryMarket.id, 'no'))}
                    </span>
                    <motion.button
                      whileTap={{ scale: 0.96 }}
                      type="button"
                      onClick={() => onQuickTrade(primaryMarket, 'no')}
                      className="flex h-8 min-w-[78px] items-center justify-center gap-1 rounded-[7px] bg-[var(--no-bg)] px-2.5 text-xs font-extrabold tabular-nums text-[var(--no)] transition-colors hover:bg-[var(--no-bg-hover)] whitespace-nowrap"
                    >
                      <span>{noWord}</span>
                      <span>{PAYOUT - primaryMarket.lastYesPrice}%</span>
                    </motion.button>
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)]">
            <span className="tabular-nums">
              {formatNumber(totalVol, locale)} {translate(locale, 'kalshi.volShort')}
            </span>
            <span>
              {translate(locale, 'market.closes', {
                date: formatKigaliDate(primaryMarket.closesAt, locale),
              })}
            </span>
          </div>

          <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-[var(--muted)]">
            <strong className="font-bold text-[var(--text)]">{translate(locale, 'market.rules')}: </strong>
            {primaryMarket.rules[locale]}
          </p>
        </div>

        {/* Right: Legend + Step-line Chart (compact on mobile!) */}
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {chartSeries.map((s) => {
                const lastVal = s.points[s.points.length - 1]?.yes ?? 50;
                return (
                  <div key={s.id} className="flex items-center gap-1.5 text-xs">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: s.color }}
                    />
                    <span className="text-[var(--muted)]">{s.label}</span>
                    <span className="font-extrabold tabular-nums text-[var(--text)]">
                      {lastVal}%
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="hidden sm:block">
            <StepLineChart
              series={chartSeries}
              height={210}
              locale={locale}
              showAxes
              activeSeriesId={hoveredId ?? undefined}
            />
          </div>
          <div className="sm:hidden">
            <StepLineChart
              series={chartSeries}
              height={130}
              locale={locale}
              showAxes={false}
              compact
              activeSeriesId={hoveredId ?? undefined}
            />
          </div>
        </div>
      </div>
    </section>
  );
};
