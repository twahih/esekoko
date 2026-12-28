import React, { useMemo, useState } from 'react';
import {
  Building2,
  Cpu,
  Factory,
  GraduationCap,
  Landmark,
  Plane,
  Smartphone,
  Star,
  Zap,
} from 'lucide-react';
import { formatKigaliDate, formatNumber, translate, type Locale } from '../../i18n';
import {
  COMPANIES_MARKETS,
  COMPANY_SECTORS,
  makeCompanySelection,
  type CompanySectorId,
} from '../../hubs/companiesData';
import { formatNbaMultiplier } from '../../sports/nbaMockData';
import type { NbaTicketSelection } from '../../sports/nbaTypes';
import type { ExchangeState, Market, Side } from '../../types';
import { SportsLogo } from '../sports/SportsLogo';
import { getBestAsk } from '../../engine';

interface CompaniesHubViewProps {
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

const SECTOR_ICON: Record<CompanySectorId, React.ElementType> = {
  all: Building2,
  energy: Zap,
  education: GraduationCap,
  banking: Landmark,
  telecom: Smartphone,
  transport: Plane,
  industry: Factory,
  tech: Cpu,
};

export const CompaniesHubView: React.FC<CompaniesHubViewProps> = ({
  state,
  locale,
  liveMarkets,
  selectedSelectionId,
  activeLiveMarketId,
  watchlistCount,
  onSelectPreviewOutcome,
  onSelectLiveMarket,
  onOpenMarket,
  onSelectWatchlist,
}) => {
  const [sector, setSector] = useState<CompanySectorId>('all');
  const [frequency, setFrequency] = useState<'all' | 'monthly' | 'quarterly' | 'annual'>('all');
  const [sortBy, setSortBy] = useState<'trending' | 'volume' | 'closing'>('trending');

  const cards = useMemo(() => {
    const list = COMPANIES_MARKETS.filter((c) => {
      if (sector !== 'all' && c.sector !== sector) return false;
      if (frequency !== 'all' && c.frequency !== frequency) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'volume') return b.volumeContracts - a.volumeContracts;
      if (sortBy === 'closing') return a.closesLabel.localeCompare(b.closesLabel);
      return b.volumeContracts - a.volumeContracts;
    });
  }, [sector, frequency, sortBy]);

  const activeHeading =
    COMPANY_SECTORS.find((s) => s.id === sector)?.label ?? translate(locale, 'category.companies');

  return (
    <div className="space-y-5">
      {/* Mobile sector pills */}
      <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1 lg:hidden">
        {COMPANY_SECTORS.map((s) => {
          const active = sector === s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setSector(s.id)}
              className={`shrink-0 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-bold transition-colors ${
                active
                  ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)]'
                  : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)]'
              }`}
            >
              {s.label}
            </button>
          );
        })}
      </div>

      {/* Left rail + Center 2-col grid (matching Kalshi Companies / Energy / Education layout) */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[216px_minmax(0,1fr)]">
        {/* LEFT RAIL */}
        <aside className="hidden space-y-5 lg:sticky lg:top-[128px] lg:block">
          <div>
            <div className="px-3 text-[11px] font-extrabold uppercase tracking-[0.05em] text-[var(--muted)]">
              Rwandan Sectors
            </div>
            <div className="mt-1.5 space-y-0.5">
              {COMPANY_SECTORS.map((s) => {
                const Icon = SECTOR_ICON[s.id] ?? Building2;
                const active = sector === s.id;
                const count =
                  s.id === 'all'
                    ? COMPANIES_MARKETS.length + liveMarkets.length
                    : COMPANIES_MARKETS.filter((c) => c.sector === s.id).length;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSector(s.id)}
                    className={`flex w-full items-center justify-between rounded-[8px] px-3 py-2 text-left text-xs transition-colors ${
                      active
                        ? 'bg-[var(--field)] font-extrabold text-[var(--primary)]'
                        : 'font-bold text-[var(--text)]/80 hover:bg-[var(--field)]/60 hover:text-[var(--text)]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{s.label}</span>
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
                src="/assets/companies/rdb.png"
                alt="Rwandan Companies"
                fallbackCode="RW"
                color="#00875F"
                pad
                size="lg"
                rounded="square"
              />
              <div>
                <h1 className="heading-tight text-2xl text-[var(--text)] sm:text-[28px]">
                  {activeHeading}
                </h1>
                <p className="text-xs font-medium text-[var(--muted)]">
                  Rwandan institutions &amp; enterprises across energy, education, finance &amp; industry
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Sort company markets"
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
                onChange={(e) =>
                  setFrequency(e.target.value as 'all' | 'monthly' | 'quarterly' | 'annual')
                }
                className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] focus:outline-none"
              >
                <option value="all">Frequency: All</option>
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="annual">Annual</option>
              </select>
            </div>
          </div>

          {/* Live Exchange Business Market Card (RDB Investment) */}
          {liveMarkets.length > 0 && sector === 'all' && frequency === 'all' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {liveMarkets.map((m) => {
                const yAsk = getBestAsk(state, m.id, 'yes');
                const nAsk = getBestAsk(state, m.id, 'no');
                const selected = activeLiveMarketId === m.id;
                return (
                  <article
                    key={m.id}
                    onClick={() => onSelectLiveMarket(m, 'yes', false)}
                    className={`flex cursor-pointer flex-col justify-between rounded-[12px] border bg-[var(--surface)] p-4 transition-colors ${
                      selected
                        ? 'border-[var(--primary)]'
                        : 'border-[var(--line)] hover:border-[var(--muted)]/55'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <SportsLogo
                        src="/assets/companies/rdb.png"
                        alt={m.source}
                        fallbackCode="RDB"
                        color="#00875F"
                        pad
                        size="md"
                        rounded="square"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[10px] font-extrabold uppercase tracking-[0.05em] text-[var(--primary)]">
                          Live Exchange Order Book
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenMarket(m);
                          }}
                          className="mt-0.5 line-clamp-2 text-left text-sm font-extrabold text-[var(--text)] hover:underline"
                        >
                          {m.title[locale]}
                        </button>
                        <div className="mt-0.5 text-[11px] font-medium text-[var(--muted)]">
                          {m.source} · {formatKigaliDate(m.closesAt, locale)}
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium tabular-nums text-[var(--muted)]">
                        RWF {formatNumber(m.volumeContracts, locale)} vol
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectLiveMarket(m, 'yes', window.innerWidth < 1024);
                          }}
                          className="h-8 rounded-[7px] bg-[var(--yes-bg)] px-2.5 text-xs font-extrabold tabular-nums text-[var(--yes)] hover:bg-[var(--yes-bg-hover)]"
                        >
                          {translate(locale, 'answer.yes')} {yAsk}%
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectLiveMarket(m, 'no', window.innerWidth < 1024);
                          }}
                          className="h-8 rounded-[7px] bg-[var(--no-bg)] px-2.5 text-xs font-extrabold tabular-nums text-[var(--no)] hover:bg-[var(--no-bg-hover)]"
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

          {/* 2-Column Rwandan Companies Grid */}
          {cards.length === 0 ? (
            <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 py-12 text-center text-sm text-[var(--muted)]">
              No Rwandan company markets match this filter yet.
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
                      alt={card.companyName}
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
                      <div className="mt-0.5 text-[11px] font-medium text-[var(--muted)]">
                        {card.companyName}
                      </div>
                    </div>
                  </div>

                  <div className="divide-y divide-[var(--line)]/50 px-4">
                    {card.outcomes.map((outcome) => {
                      const sel = makeCompanySelection(card, outcome);
                      const active = selectedSelectionId === sel.id;
                      return (
                        <div
                          key={outcome.id}
                          onClick={() => onSelectPreviewOutcome(sel, false)}
                          className={`-mx-4 flex cursor-pointer items-center justify-between gap-3 px-4 py-2.5 transition-colors ${
                            active ? 'bg-[var(--field)]/80' : 'hover:bg-[var(--field)]/45'
                          }`}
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
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectPreviewOutcome(sel, window.innerWidth < 1024);
                              }}
                              className={`flex h-8 min-w-[58px] items-center justify-center rounded-full border text-xs font-extrabold tabular-nums transition-colors ${
                                active
                                  ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--on-primary)]'
                                  : 'border-[var(--primary)]/50 bg-[var(--primary)]/10 text-[var(--primary)] hover:bg-[var(--primary)]/18'
                              }`}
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
                      RWF {formatNumber(card.volumeContracts, locale)} vol
                    </span>
                    <span>{card.closesLabel}</span>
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
