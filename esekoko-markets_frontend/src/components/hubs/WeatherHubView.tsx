import React, { useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, CloudRain, Star, Sun, Users } from 'lucide-react';
import { formatKigaliDate, formatNumber, translate, type Locale } from '../../i18n';
import {
  makeWeatherCitySelection,
  makeWeatherMarketSelection,
  RWANDA_CITIES,
  WEATHER_LEFT_FILTERS,
  WEATHER_MARKETS,
  WEATHER_WEEKEND_SERIES,
  type RwandaCityWeather,
} from '../../hubs/weatherData';
import { formatNbaMultiplier } from '../../sports/nbaMockData';
import type { NbaTicketSelection } from '../../sports/nbaTypes';
import type { ExchangeState, Market, Side } from '../../types';
import { SportsLogo } from '../sports/SportsLogo';
import { getBestAsk } from '../../engine';

interface WeatherHubViewProps {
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

const SKY_ACCENT: Record<RwandaCityWeather['skyTone'], string> = {
  sunny: 'from-[#F59E0B]/20 via-[#F59E0B]/5 to-transparent',
  partly: 'from-[#00875F]/18 via-[#F59E0B]/6 to-transparent',
  rain: 'from-[#1763D6]/20 via-[#1763D6]/6 to-transparent',
  storm: 'from-[#3B82F6]/22 via-[#6366F1]/8 to-transparent',
};

export const WeatherHubView: React.FC<WeatherHubViewProps> = ({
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
  const [cityDay, setCityDay] = useState<'today' | 'tomorrow'>('today');
  const [selectedCityId, setSelectedCityId] = useState<string>('all');
  const [topicFilter, setTopicFilter] = useState<string>('all');
  const [frequencyFilter, setFrequencyFilter] = useState<'all' | 'daily' | 'weekly' | 'monthly' | 'seasonal'>('all');
  const [sortBy, setSortBy] = useState<'trending' | 'volume' | 'closing'>('trending');
  const [activeCityCardId, setActiveCityCardId] = useState<string>('kigali');
  const stripRef = useRef<HTMLDivElement>(null);

  const scrollCities = (dir: -1 | 1) => {
    stripRef.current?.scrollBy({ left: dir * 320, behavior: 'smooth' });
  };

  const filteredCards = useMemo(() => {
    const list = WEATHER_MARKETS.filter((c) => {
      if (selectedCityId !== 'all' && c.cityId !== selectedCityId) return false;
      if (topicFilter !== 'all' && c.topic !== topicFilter) return false;
      if (frequencyFilter !== 'all' && c.frequency !== frequencyFilter) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'volume') return b.volumeContracts - a.volumeContracts;
      if (sortBy === 'closing') return a.closesLabel.localeCompare(b.closesLabel);
      return b.volumeContracts - a.volumeContracts;
    });
  }, [selectedCityId, topicFilter, frequencyFilter, sortBy]);

  const topicHeading =
    WEATHER_LEFT_FILTERS.find((f) => f.id === topicFilter)?.label ?? 'Weather & farming';

  // Mini SVG polyline path for weekend rainfall multi-city chart
  const buildPath = (points: number[]) => {
    const w = 260;
    const h = 88;
    const min = 35;
    const max = 85;
    return points
      .map((p, idx) => {
        const x = (idx / (points.length - 1)) * w;
        const y = h - ((p - min) / (max - min)) * h;
        return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  };

  return (
    <div className="space-y-6">
      {/* TOP RWANDAN CITIES STRIP (matching Kalshi Weather Top cities) */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <h2 className="heading-tight text-sm font-extrabold text-[var(--text)]">
              Top cities in Rwanda
            </h2>
            {selectedCityId !== 'all' && (
              <button
                type="button"
                onClick={() => setSelectedCityId('all')}
                className="text-xs font-bold text-[var(--primary)] hover:underline"
              >
                Show all cities
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-full border border-[var(--line)] bg-[var(--surface)] p-0.5">
              <button
                type="button"
                onClick={() => setCityDay('today')}
                className={`h-7 rounded-full px-3 text-xs font-bold transition-colors ${
                  cityDay === 'today'
                    ? 'bg-[var(--field)] text-[var(--text)]'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => setCityDay('tomorrow')}
                className={`h-7 rounded-full px-3 text-xs font-bold transition-colors ${
                  cityDay === 'tomorrow'
                    ? 'bg-[var(--field)] text-[var(--text)]'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                Tomorrow
              </button>
            </div>

            <div className="hidden items-center gap-1 sm:flex">
              <button
                type="button"
                aria-label="Scroll cities left"
                onClick={() => scrollCities(-1)}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--text)]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Scroll cities right"
                onClick={() => scrollCities(1)}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--text)]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        <div
          ref={stripRef}
          className="no-scrollbar flex gap-3 overflow-x-auto pb-1"
        >
          {RWANDA_CITIES.map((city) => {
            const info = cityDay === 'today' ? city.today : city.tomorrow;
            const isSelected = activeCityCardId === city.id || selectedCityId === city.id;
            return (
              <button
                key={city.id}
                type="button"
                onClick={() => {
                  setActiveCityCardId(city.id);
                  setSelectedCityId((prev) => (prev === city.id ? 'all' : city.id));
                  onSelectPreviewOutcome(makeWeatherCitySelection(city, cityDay), false);
                }}
                className={`relative min-w-[205px] shrink-0 overflow-hidden rounded-[12px] border bg-[var(--surface)] p-3.5 text-left transition-colors ${
                  isSelected
                    ? 'border-[var(--primary)]'
                    : 'border-[var(--line)] hover:border-[var(--muted)]/55'
                }`}
              >
                <div
                  className={`pointer-events-none absolute inset-x-0 top-0 h-14 bg-gradient-to-b ${SKY_ACCENT[city.skyTone]}`}
                />
                <div className="relative flex items-center justify-between gap-2">
                  <span className="text-sm font-extrabold text-[var(--text)]">{city.name}</span>
                  {city.skyTone === 'sunny' ? (
                    <Sun className="h-3.5 w-3.5 text-[#D97706]" />
                  ) : (
                    <CloudRain className="h-3.5 w-3.5 text-[#1763D6]" />
                  )}
                </div>
                <div className="relative mt-2 text-[11px] font-medium text-[var(--muted)]">
                  High
                </div>
                <div className="relative mt-0.5 flex items-center justify-between gap-2">
                  <span className="heading-tight text-[22px] leading-none tabular-nums text-[var(--text)]">
                    {info.highRange}
                  </span>
                  <span className="flex h-8 min-w-[44px] items-center justify-center rounded-full border border-[var(--primary)]/50 bg-[var(--primary)]/10 px-2 text-xs font-extrabold tabular-nums text-[var(--primary)]">
                    {info.targetProb}%
                  </span>
                </div>
                <div className="relative mt-2.5 text-[11px] font-medium tabular-nums text-[var(--muted)]">
                  Low {info.lowRange} · Rain {info.rainProb}%
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Mobile topic + city pills */}
      <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1 lg:hidden">
        {WEATHER_LEFT_FILTERS.map((f) => {
          const active = topicFilter === f.id;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => setTopicFilter(f.id)}
              className={`shrink-0 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-bold transition-colors ${
                active
                  ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)]'
                  : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)]'
              }`}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      {/* 2-COLUMN BODY (Left rail + Main center column; parent provides Right rail ticket) */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[216px_minmax(0,1fr)]">
        {/* LEFT RAIL */}
        <aside className="hidden space-y-5 lg:sticky lg:top-[128px] lg:block">
          <div className="space-y-0.5">
            {WEATHER_LEFT_FILTERS.map((item) => {
              const active = topicFilter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTopicFilter(item.id)}
                  className={`flex w-full items-center justify-between rounded-[8px] px-3 py-2 text-left text-xs transition-colors ${
                    active
                      ? 'bg-[var(--field)] font-extrabold text-[var(--primary)]'
                      : 'font-bold text-[var(--text)]/80 hover:bg-[var(--field)]/60 hover:text-[var(--text)]'
                  }`}
                >
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="border-t border-[var(--line)] pt-4">
            <div className="px-3 text-[11px] font-extrabold uppercase tracking-[0.05em] text-[var(--muted)]">
              Rwandan Cities
            </div>
            <div className="mt-1.5 space-y-0.5">
              <button
                type="button"
                onClick={() => setSelectedCityId('all')}
                className={`flex w-full items-center justify-between rounded-[8px] px-3 py-1.5 text-left text-xs transition-colors ${
                  selectedCityId === 'all'
                    ? 'bg-[var(--field)] font-extrabold text-[var(--primary)]'
                    : 'font-semibold text-[var(--muted)] hover:bg-[var(--field)]/50 hover:text-[var(--text)]'
                }`}
              >
                <span>All cities</span>
                <span className="tabular-nums">{WEATHER_MARKETS.length}</span>
              </button>
              {RWANDA_CITIES.map((c) => {
                const active = selectedCityId === c.id;
                const count = WEATHER_MARKETS.filter((m) => m.cityId === c.id).length;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedCityId(c.id)}
                    className={`flex w-full items-center justify-between rounded-[8px] px-3 py-1.5 text-left text-xs transition-colors ${
                      active
                        ? 'bg-[var(--field)] font-extrabold text-[var(--primary)]'
                        : 'font-semibold text-[var(--muted)] hover:bg-[var(--field)]/50 hover:text-[var(--text)]'
                    }`}
                  >
                    <span className="truncate">{c.name}</span>
                    <span className="tabular-nums">{count}</span>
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
          {/* Header + Filter Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <SportsLogo
                src="/assets/companies/meteo.png"
                alt="Meteo Rwanda"
                fallbackCode="WX"
                color="#00875F"
                pad
                size="lg"
                rounded="square"
              />
              <div>
                <h1 className="heading-tight text-2xl text-[var(--text)] sm:text-[28px]">
                  {topicFilter === 'all' ? translate(locale, 'category.weather') : topicHeading}
                </h1>
                <p className="text-xs font-medium text-[var(--muted)]">
                  Meteo Rwanda stations &amp; eSoko agricultural forecasts
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter by Rwandan city"
                value={selectedCityId}
                onChange={(e) => setSelectedCityId(e.target.value)}
                className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] focus:outline-none"
              >
                <option value="all">All cities</option>
                {RWANDA_CITIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Sort markets"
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
                value={frequencyFilter}
                onChange={(e) =>
                  setFrequencyFilter(
                    e.target.value as 'all' | 'daily' | 'weekly' | 'monthly' | 'seasonal'
                  )
                }
                className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] focus:outline-none"
              >
                <option value="all">Frequency: All</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="seasonal">Seasonal</option>
              </select>
            </div>
          </div>

          {/* Featured Multi-City Chart Card (matching screenshot RAIN card) */}
          {topicFilter === 'all' && selectedCityId === 'all' && (
            <section className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-[7px] bg-[#1763D6]/14 text-[#1763D6]">
                    <CloudRain className="h-4 w-4" />
                  </span>
                  <span className="text-[11px] font-extrabold uppercase tracking-[0.05em] text-[var(--muted)]">
                    Rain · Meteo Rwanda
                  </span>
                </div>
                <span className="text-[11px] font-medium text-[var(--muted)]">
                  Season rainfall probabilities
                </span>
              </div>

              <h2 className="heading-tight mt-2.5 text-xl text-[var(--text)]">
                Where will it rain across Rwanda this weekend?
              </h2>

              <div className="mt-4 grid grid-cols-1 items-center gap-6 md:grid-cols-[minmax(0,1fr)_280px]">
                <div className="divide-y divide-[var(--line)]/60">
                  {WEATHER_WEEKEND_SERIES.map((row) => {
                    const selId = `wx:weekend:${row.id}`;
                    const active = selectedSelectionId === selId;
                    return (
                      <div
                        key={row.id}
                        onClick={() =>
                          onSelectPreviewOutcome(
                            {
                              id: selId,
                              kind: 'market',
                              eventTitle: 'Where will it rain across Rwanda this weekend?',
                              outcomeLabel: `${row.label} ≥ 10 mm`,
                              teamCode: row.label.slice(0, 3).toUpperCase(),
                              logoSrc: '/assets/companies/meteo.png',
                              logoPad: true,
                              color: row.color,
                              yesProb: row.prob,
                              subtitle: 'Meteo Rwanda · Weekend Forecast',
                              side: 'yes',
                            },
                            false
                          )
                        }
                        className={`flex cursor-pointer items-center justify-between gap-3 py-2.5 transition-colors ${
                          active ? 'bg-[var(--field)]/55 -mx-2 rounded-[8px] px-2' : ''
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-extrabold text-[var(--text)]">
                            {row.label}
                          </div>
                          <div className="mt-1.5 h-[3px] w-full max-w-[200px] overflow-hidden rounded-full bg-[var(--field)]">
                            <div
                              className="h-full rounded-full"
                              style={{ width: `${row.prob}%`, backgroundColor: row.color }}
                            />
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-3">
                          <span className="text-xs font-medium tabular-nums text-[var(--muted)]">
                            {row.mult}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectPreviewOutcome(
                                {
                                  id: selId,
                                  kind: 'market',
                                  eventTitle: 'Where will it rain across Rwanda this weekend?',
                                  outcomeLabel: `${row.label} ≥ 10 mm`,
                                  teamCode: row.label.slice(0, 3).toUpperCase(),
                                  logoSrc: '/assets/companies/meteo.png',
                                  logoPad: true,
                                  color: row.color,
                                  yesProb: row.prob,
                                  subtitle: 'Meteo Rwanda · Weekend Forecast',
                                  side: 'yes',
                                },
                                window.innerWidth < 1024
                              );
                            }}
                            className={`flex h-8 min-w-[60px] items-center justify-center rounded-full border text-xs font-extrabold tabular-nums transition-colors ${
                              active
                                ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--on-primary)]'
                                : 'border-[var(--primary)]/50 bg-[var(--primary)]/10 text-[var(--primary)] hover:bg-[var(--primary)]/18'
                            }`}
                          >
                            {row.prob}%
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Crisp inline probability curve */}
                <div className="rounded-[10px] border border-[var(--line)]/70 bg-[var(--surface-subtle)] p-3">
                  <div className="mb-2 flex flex-wrap items-center gap-3 text-[11px] font-bold">
                    {WEATHER_WEEKEND_SERIES.map((s) => (
                      <span key={s.id} className="inline-flex items-center gap-1.5 tabular-nums">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: s.color }}
                        />
                        <span className="text-[var(--muted)]">{s.label}</span>
                        <span className="text-[var(--text)]">{s.prob}%</span>
                      </span>
                    ))}
                  </div>
                  <svg viewBox="0 0 260 92" className="h-24 w-full overflow-visible">
                    <line x1="0" y1="22" x2="260" y2="22" stroke="var(--line)" strokeDasharray="3 3" />
                    <line x1="0" y1="54" x2="260" y2="54" stroke="var(--line)" strokeDasharray="3 3" />
                    {WEATHER_WEEKEND_SERIES.map((s) => (
                      <path
                        key={s.id}
                        d={buildPath(s.points)}
                        fill="none"
                        stroke={s.color}
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    ))}
                  </svg>
                </div>
              </div>
            </section>
          )}

          {/* LIVE RWANDA EXCHANGE WEATHER & FARMING MARKETS */}
          {liveMarkets.length > 0 && selectedCityId === 'all' && topicFilter === 'all' && (
            <div className="space-y-2">
              <div className="text-[11px] font-extrabold uppercase tracking-[0.05em] text-[var(--muted)]">
                Live Exchange Contracts
              </div>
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
                          src="/assets/companies/meteo.png"
                          alt={m.source}
                          fallbackCode="WX"
                          color="#00875F"
                          pad
                          size="md"
                          rounded="square"
                        />
                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenMarket(m);
                            }}
                            className="line-clamp-2 text-left text-sm font-extrabold text-[var(--text)] hover:underline"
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
            </div>
          )}

          {/* RWANDAN CITY & FARMING CARDS GRID */}
          {filteredCards.length === 0 ? (
            <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 py-12 text-center text-sm text-[var(--muted)]">
              No weather or farming markets match this filter yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {filteredCards.map((card) => (
                <article
                  key={card.id}
                  className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)] transition-colors hover:border-[var(--muted)]/55"
                >
                  <div className="flex items-start gap-3 border-b border-[var(--line)]/60 px-4 py-3.5">
                    <SportsLogo
                      src={card.logoSrc}
                      alt={card.cityLabel}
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
                        {card.cityLabel} · {card.closesLabel}
                      </div>
                    </div>
                  </div>

                  <div className="divide-y divide-[var(--line)]/50 px-4">
                    {card.outcomes.map((outcome) => {
                      const sel = makeWeatherMarketSelection(card, outcome);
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
                    <span className="inline-flex items-center gap-1 text-[10px]">
                      <Users className="h-3 w-3" />
                      {card.cityLabel}
                    </span>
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
