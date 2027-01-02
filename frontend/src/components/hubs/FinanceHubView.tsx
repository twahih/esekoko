import React, { useMemo, useState } from 'react';
import { BarChart3, Coins, Landmark, LineChart, Star } from 'lucide-react';
import { formatKigaliDate, formatNumber, formatVolumeContracts, translate, type Locale } from '../../i18n';
import {
  FINANCE_FREQUENCIES,
  FINANCE_MARKETS,
  FINANCE_TOPICS,
} from '../../hubs/financeData';
import { formatNbaMultiplier } from '../../sports/nbaMockData';
import type { NbaTicketSelection } from '../../sports/nbaTypes';
import type { ExchangeState, Market, Side } from '../../types';
import { SportsLogo } from '../sports/SportsLogo';
import { getBestAsk } from '../../shared/stateSelectors';

interface FinanceHubViewProps {
  state: ExchangeState;
  locale: Locale;
  liveMarkets: Market[];
  selectedSelectionId: string;
  activeLiveMarketId: string | null;
  watchlistCount: number;
  onSelectPreviewOutcome: (
    selection: NbaTicketSelection,
    openMobileSheet?: boolean
  ) => void;
  onSelectLiveMarket: (market: Market, side: Side, openMobile?: boolean) => void;
  onOpenMarket: (market: Market) => void;
  onSelectWatchlist: () => void;
}

const TOPIC_ICON: Record<string, React.ElementType> = {
  all: BarChart3,
  indices: LineChart,
  fx: Coins,
  rates: Landmark,
  momo: Coins,
};

export const FinanceHubView: React.FC<FinanceHubViewProps> = ({
  state,
  locale,
  liveMarkets,
  watchlistCount,
  onSelectLiveMarket,
  onOpenMarket,
  onSelectWatchlist,
}) => {
  const sampleDataLabel = translate(locale, 'badge.sampleData');
  const sampleNotice = translate(locale, 'notice.sampleDataDisabled');
  const [frequency, setFrequency] = useState<string>('all');
  const [topic, setTopic] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'trending' | 'volume' | 'closing'>('trending');

  const cards = useMemo(() => {
    const list = FINANCE_MARKETS.filter((c) => {
      if (frequency !== 'all' && c.frequency !== frequency) return false;
      if (topic !== 'all' && c.topic !== topic) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'volume') return b.volumeContracts - a.volumeContracts;
      if (sortBy === 'closing') return a.closesLabel.localeCompare(b.closesLabel);
      return b.volumeContracts - a.volumeContracts;
    });
  }, [frequency, topic, sortBy]);

  const activeHeading =
    topic !== 'all'
      ? FINANCE_TOPICS.find((t) => t.id === topic)?.label ?? 'Finance'
      : frequency !== 'all'
        ? `${FINANCE_FREQUENCIES.find((f) => f.id === frequency)?.label ?? ''} Finance`
        : translate(locale, 'category.finance');

  return (
    <div className="space-y-5">
      {/* Mobile frequency + hub pills */}
      <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1 lg:hidden">
        {FINANCE_TOPICS.map((t) => {
          const active = topic === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTopic(t.id)}
              className={`shrink-0 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-bold transition-colors ${
                active
                  ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)]'
                  : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)]'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Left rail + Center grid (matching Kalshi Finance screenshot) */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[216px_minmax(0,1fr)]">
        {/* LEFT RAIL */}
        <aside className="hidden space-y-5 lg:sticky lg:top-[128px] lg:block">
          <div className="space-y-0.5">
            {FINANCE_FREQUENCIES.map((freq) => {
              const count =
                freq.id === 'all'
                  ? FINANCE_MARKETS.length + liveMarkets.length
                  : FINANCE_MARKETS.filter((c) => c.frequency === freq.id).length;
              const active = frequency === freq.id;
              return (
                <button
                  key={freq.id}
                  type="button"
                  onClick={() => setFrequency(freq.id)}
                  className={`flex w-full items-center justify-between rounded-[8px] px-3 py-2 text-left text-xs transition-colors ${
                    active
                      ? 'bg-[var(--field)] font-extrabold text-[var(--primary)]'
                      : 'font-bold text-[var(--text)]/80 hover:bg-[var(--field)]/60 hover:text-[var(--text)]'
                  }`}
                >
                  <span>{freq.label}</span>
                  <span className="tabular-nums text-[11px] text-[var(--muted)]">{count}</span>
                </button>
              );
            })}
          </div>

          <div className="border-t border-[var(--line)] pt-4">
            <div className="px-3 text-[11px] font-extrabold uppercase tracking-[0.05em] text-[var(--muted)]">
              Rwanda Finance Hub
            </div>
            <div className="mt-1.5 space-y-0.5">
              {FINANCE_TOPICS.map((t) => {
                const Icon = TOPIC_ICON[t.id] ?? BarChart3;
                const active = topic === t.id;
                const count =
                  t.id === 'all'
                    ? FINANCE_MARKETS.length
                    : FINANCE_MARKETS.filter((c) => c.topic === t.id).length;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTopic(t.id)}
                    className={`flex w-full items-center justify-between rounded-[8px] px-3 py-2 text-left text-xs transition-colors ${
                      active
                        ? 'bg-[var(--field)] font-extrabold text-[var(--primary)]'
                        : 'font-bold text-[var(--text)]/80 hover:bg-[var(--field)]/60 hover:text-[var(--text)]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{t.label}</span>
                    </span>
                    <span className="tabular-nums text-[11px] text-[var(--muted)]">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-t border-[var(--line)] pt-4">
            <button
              type="button"
              onClick={onSelectWatchlist}
              className="flex w-full items-center justify-between rounded-[8px] px-3 py-2 text-xs font-bold text-[var(--muted)] hover:bg-[var(--field)]/60 hover:text-[var(--text)]"
            >
              <span className="flex items-center gap-2">
                <Star className="h-3.5 w-3.5" />
                <span>{translate(locale, 'kalshi.watchlist')}</span>
              </span>
              <span className="tabular-nums">{watchlistCount}</span>
            </button>
          </div>
        </aside>

        {/* CENTER CONTENT */}
        <div className="min-w-0 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <SportsLogo
                src="/assets/companies/rse.png"
                alt="Rwanda Finance"
                fallbackCode="FIN"
                color="#00875F"
                pad
                size="lg"
                rounded="square"
              />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="heading-tight text-2xl text-[var(--text)] sm:text-[28px]">
                    {activeHeading}
                  </h1>
                  <span className="rounded-[6px] border border-[var(--line)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--muted)]">
                    {sampleDataLabel}
                  </span>
                </div>
                <p className="text-xs font-medium text-[var(--muted)]">
                  BNR FX fixing, Rwanda Stock Exchange, T-Bills &amp; Mobile Money
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Sort finance markets"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'trending' | 'volume' | 'closing')}
                className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] focus:outline-none"
              >
                <option value="trending">{translate(locale, 'home.trendingNow')}</option>
                <option value="volume">{translate(locale, 'kalshi.highestVolume')}</option>
                <option value="closing">{translate(locale, 'kalshi.closingSoon')}</option>
              </select>

              <select
                aria-label="Filter by frequency"
                value={frequency}
                onChange={(e) => setFrequency(e.target.value)}
                className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] focus:outline-none"
              >
                {FINANCE_FREQUENCIES.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.id === 'all' ? 'Frequency: All' : f.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-xs font-semibold text-[var(--muted)]">
            <span className="mr-2 rounded-[5px] border border-[var(--line)] bg-[var(--field)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.04em]">
              {sampleDataLabel}
            </span>
            <span>{sampleNotice}</span>
          </div>

          {/* Active Finance Contracts */}
          {liveMarkets.length > 0 && topic === 'all' && frequency === 'all' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {liveMarkets.map((m) => {
                const yAsk = getBestAsk(state, m.id, 'yes');
                const nAsk = getBestAsk(state, m.id, 'no');
                return (
                  <article
                    key={m.id}
                    className="flex flex-col justify-between rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4 transition-colors hover:border-[var(--muted)]/55"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenMarket(m)}
                      className="flex items-start gap-3 text-left"
                    >
                      <SportsLogo
                        src="/assets/companies/rse.png"
                        alt={m.source}
                        fallbackCode="RSE"
                        color="#00875F"
                        pad
                        size="md"
                        rounded="square"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--primary)]">
                          Active Contract
                        </div>
                        <div className="mt-0.5 line-clamp-2 text-left text-sm font-extrabold text-[var(--text)] hover:underline">
                          {m.title[locale]}
                        </div>
                        <div className="mt-0.5 text-[11px] font-medium text-[var(--muted)]">
                          {m.source} · {formatKigaliDate(m.closesAt, locale)}
                        </div>
                      </div>
                    </button>

                    <div className="mt-4 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium tabular-nums text-[var(--muted)]">
                        {formatVolumeContracts(m.volumeContracts, locale)}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onSelectLiveMarket(m, 'yes', true)}
                          className="h-8 rounded-[7px] bg-[var(--yes-bg)] px-2.5 text-xs font-extrabold tabular-nums text-[var(--yes)] transition-opacity hover:opacity-85"
                        >
                          {translate(locale, 'answer.yes')} {yAsk}%
                        </button>
                        <button
                          type="button"
                          onClick={() => onSelectLiveMarket(m, 'no', true)}
                          className="h-8 rounded-[7px] bg-[var(--no-bg)] px-2.5 text-xs font-extrabold tabular-nums text-[var(--no)] transition-opacity hover:opacity-85"
                        >
                          {translate(locale, 'answer.no')} {nAsk}%
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* 2-Column Finance Cards Grid */}
          {cards.length === 0 ? (
            <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 py-12 text-center text-sm text-[var(--muted)]">
              No finance markets match this filter yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {cards.map((card) => (
                <article
                  key={card.id}
                  className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)] transition-colors hover:border-[var(--muted)]/55"
                >
                  <div className="flex items-start gap-3 border-b border-[var(--line)]/60 px-4 py-3.5">
                    <SportsLogo
                      src={card.logoSrc}
                      alt={card.subtitle}
                      fallbackCode={card.fallbackCode}
                      color={card.fallbackColor}
                      pad={card.logoPad}
                      size="md"
                      rounded="square"
                    />
                    <div className="min-w-0 flex-1">
                      <h3 className="line-clamp-2 text-sm font-extrabold leading-snug text-[var(--text)]">
                        {card.title}
                      </h3>
                      <div className="mt-0.5 text-[11px] font-medium">
                        {card.timeCallout ? (
                          <span className="font-bold text-[var(--primary)]">{card.timeCallout}</span>
                        ) : (
                          <span className="text-[var(--muted)]">{card.subtitle}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="divide-y divide-[var(--line)]/50 px-4">
                    {card.outcomes.map((outcome) => {
                      return (
                        <div
                          key={outcome.id}
                          aria-disabled="true"
                          className="-mx-4 flex items-center justify-between gap-3 px-4 py-2.5 opacity-65"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-extrabold text-[var(--text)]">
                              {outcome.label}
                            </div>
                            <div className="mt-1.5 h-[3px] w-full max-w-[190px] overflow-hidden rounded-full bg-[var(--field)]">
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${Math.max(4, outcome.prob)}%`,
                                  backgroundColor: outcome.color,
                                }}
                              />
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-2.5">
                            <span className="text-xs font-medium tabular-nums text-[var(--muted)]">
                              {formatNbaMultiplier(outcome.prob)}
                            </span>
                            <button
                              type="button"
                              disabled
                              aria-disabled="true"
                              className="flex h-8 min-w-[58px] cursor-not-allowed items-center justify-center rounded-full border border-[var(--line)] bg-[var(--field)] text-xs font-extrabold tabular-nums text-[var(--muted)]"
                            >
                              {outcome.prob}%
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-between border-t border-[var(--line)]/60 px-4 py-2 text-[11px] font-medium text-[var(--muted)]">
                    <span className="tabular-nums">
                      {formatVolumeContracts(card.volumeContracts, locale)}
                    </span>
                    <span>{card.closesLabel} · {sampleDataLabel}</span>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
