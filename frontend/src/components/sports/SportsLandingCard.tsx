import React from 'react';
import { Users } from 'lucide-react';
import { PAYOUT } from '../../shared/stateSelectors';
import { formatKigaliDate, formatVolumeContracts, type Locale } from '../../i18n';
import {
  findNbaGameForMarket,
  getTeamDisplayMeta,
  isNbaGameMarket,
  isRplMarket,
  parseNbaTeamsFromTitle,
} from '../../sports/nbaBackendBridge';
import { formatNbaMultiplier } from '../../sports/nbaMockData';
import type { NbaGame } from '../../sports/nbaTypes';
import type { ExchangeState, Market, Side } from '../../types';
import {
  getClubLogoMeta,
  getMarketEntityLogo,
  getTicketOutcomeLogo,
  isDrawOutcome,
  type EntityLogoMeta,
} from '../../utils/entityLogos';
import type { DisplayEventGroup } from '../../utils/eventGrouping';
import { getMarketPrices, normalizeGroupChances } from '../../utils/marketPricing';
import { getOutcomeLabel } from '../../utils/marketWording';
import { NbaTeamBadge } from '../nba/NbaTeamBadge';
import { SportsLogo } from './SportsLogo';

interface SportsLandingCardProps {
  group: DisplayEventGroup;
  state: ExchangeState;
  locale: Locale;
  activeNbaGames: NbaGame[];
  selectedMarketId?: string | null;
  selectedSide?: Side;
  onOpenMarket: (market: Market) => void;
  onOpenNbaGame?: (gameId: string) => void;
  onSelectOutcome: (market: Market, side: Side, openMobileSheet: boolean) => void;
}

interface SportsRowModel {
  key: string;
  market: Market;
  side: Side;
  label: string;
  nbaTeamCode?: string;
  clubLogo?: EntityLogoMeta | null;
  barColor: string;
  prob: number | null;
  multLabel: string | null;
  score?: number;
}

function formatAskMultiplier(ask: number | null, prob: number | null): string | null {
  if (prob !== null && prob > 0) {
    return formatNbaMultiplier(prob);
  }
  if (ask !== null && ask > 0) {
    const m = PAYOUT / ask;
    return `${m >= 10 ? m.toFixed(1) : m.toFixed(2)}x`;
  }
  return null;
}

function formatSportTimestampLabel(
  startTime: string | number | undefined,
  closesAt: number,
  locale: Locale
): string {
  let ts: number | null = null;
  if (typeof startTime === 'number' && Number.isFinite(startTime)) {
    ts = startTime < 1e12 ? startTime * 1000 : startTime;
  } else if (typeof startTime === 'string' && startTime.trim()) {
    const parsed = Date.parse(startTime);
    if (Number.isFinite(parsed)) ts = parsed;
  }
  if (ts !== null && Number.isFinite(ts)) {
    const d = new Date(ts);
    const dateStr = d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: 'Africa/Kigali',
    });
    const timeStr = d.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: 'Africa/Kigali',
    });
    return `${dateStr} @ ${timeStr}`;
  }
  return formatKigaliDate(closesAt, locale);
}

export const SportsLandingCard: React.FC<SportsLandingCardProps> = ({
  group,
  state,
  locale,
  activeNbaGames,
  selectedMarketId,
  selectedSide,
  onOpenMarket,
  onOpenNbaGame,
  onSelectOutcome,
}) => {
  const { event: groupEvent, markets: groupMarkets, primaryMarket: firstMarket, totalVolume } = group;
  const gameMeta = firstMarket.game;
  const isNbaCard = isNbaGameMarket(firstMarket);
  const isRplCard = isRplMarket(firstMarket);
  const matchedNba = isNbaCard ? findNbaGameForMarket(firstMarket, activeNbaGames) : null;

  const isLive = matchedNba ? matchedNba.status === 'live' : gameMeta?.status === 'live';
  const isFinal = matchedNba ? matchedNba.status === 'final' : gameMeta?.status === 'final';

  const hasGameScore =
    gameMeta &&
    gameMeta.homeScore !== undefined &&
    gameMeta.homeScore !== null &&
    gameMeta.awayScore !== undefined &&
    gameMeta.awayScore !== null;

  // League crest + league text
  const nonGenericLogo =
    !isNbaCard && !isRplCard ? getMarketEntityLogo(firstMarket) : null;
  const headerLogo: EntityLogoMeta = isNbaCard
    ? {
        src: '/assets/sports/leagues/nba.png',
        pad: false,
        rounded: 'square',
        code: 'NBA',
        color: '#1D428A',
      }
    : isRplCard
      ? {
          src: '/assets/sports/leagues/ferwafa.jpg',
          pad: true,
          rounded: 'square',
          code: 'RPL',
          color: '#00875F',
        }
      : {
          src: nonGenericLogo?.src,
          pad: nonGenericLogo?.pad,
          rounded: 'square',
          code: nonGenericLogo?.code || 'SPT',
          color: nonGenericLogo?.color || '#00875F',
        };

  const cardLeagueText = isNbaCard
    ? 'NBA'
    : isRplCard
      ? 'FERWAFA'
      : firstMarket.source || 'Sports';

  // Resolve NBA teams reliably even before NBA fixture detail loads
  let awayMeta = matchedNba ? getTeamDisplayMeta(matchedNba.awayTeam) : null;
  let homeMeta = matchedNba ? getTeamDisplayMeta(matchedNba.homeTeam) : null;
  if (isNbaCard && (!awayMeta || !homeMeta)) {
    const parsed =
      parseNbaTeamsFromTitle(firstMarket.title.en) ??
      parseNbaTeamsFromTitle(firstMarket.title[locale]);
    const awayRaw = parsed?.awayName || firstMarket.noLabel?.[locale] || firstMarket.noLabel?.en || 'Away';
    const homeRaw = parsed?.homeName || firstMarket.yesLabel?.[locale] || firstMarket.yesLabel?.en || 'Home';
    awayMeta = getTeamDisplayMeta(awayRaw);
    homeMeta = getTeamDisplayMeta(homeRaw);
  }

  const cardTitle =
    isNbaCard && awayMeta && homeMeta
      ? `${awayMeta.shortName} vs ${homeMeta.shortName}`
      : (groupEvent ? groupEvent.title[locale] : firstMarket.title[locale]).replace(
          /^Rwanda Premier League\s*:\s*/i,
          ''
        );

  const safeStartTime = gameMeta?.startTime ?? undefined;
  const dateTimeText = isNbaCard
    ? matchedNba?.dateTimeLabel && matchedNba.dateTimeLabel !== 'Schedule TBD'
      ? matchedNba.dateTimeLabel
      : formatSportTimestampLabel(safeStartTime, firstMarket.closesAt, locale)
    : formatSportTimestampLabel(safeStartTime, firstMarket.closesAt, locale);

  const linesPropsLabel =
    locale === 'fr' ? 'Lignes & cotes →' : locale === 'rw' ? 'Imikino n’ibindi →' : 'Lines & props →';

  const statusText =
    firstMarket.status === 'determined'
      ? locale === 'fr'
        ? 'Déterminé'
        : locale === 'rw'
          ? 'Byemejwe'
          : 'Determined'
      : firstMarket.status === 'disputed'
        ? locale === 'fr'
          ? 'Contesté'
          : locale === 'rw'
            ? 'Birimo impaka'
            : 'Disputed'
        : firstMarket.status === 'settled'
          ? locale === 'fr'
            ? 'Réglé'
            : locale === 'rw'
              ? 'Byishyuwe'
              : 'Settled'
          : firstMarket.status === 'voided'
            ? locale === 'fr'
              ? 'Annulé'
              : locale === 'rw'
                ? 'Byahagaritswe'
                : 'Voided'
            : firstMarket.status === 'closed'
              ? locale === 'fr'
                ? 'Fermé'
                : locale === 'rw'
                  ? 'Ryafunzwe'
                  : 'Closed'
              : '';

  // Build unified outcome rows (same structure for 2-way NBA, 3-way Soccer, and Futures)
  const rows: SportsRowModel[] = [];

  if (isNbaCard && awayMeta && homeMeta) {
    const snap = getMarketPrices(state, firstMarket);
    const hasLiveQuote =
      snap.chancePct !== null ||
      snap.bestYesAsk !== null ||
      snap.bestNoAsk !== null ||
      Boolean(matchedNba?.hasLiveQuote);
    const homeProb =
      snap.chancePct ?? (hasLiveQuote && matchedNba ? matchedNba.homeProb : null);
    const awayProb =
      homeProb !== null ? Math.max(1, Math.min(99, 100 - homeProb)) : null;

    const awayNumericScore =
      matchedNba?.awayScore ?? (typeof gameMeta?.awayScore === 'number' ? gameMeta.awayScore : undefined);
    const homeNumericScore =
      matchedNba?.homeScore ?? (typeof gameMeta?.homeScore === 'number' ? gameMeta.homeScore : undefined);

    rows.push(
      {
        key: `${firstMarket.id}:away`,
        market: firstMarket,
        side: 'no',
        label: awayMeta.shortName,
        nbaTeamCode: awayMeta.code,
        barColor: awayMeta.primaryColor,
        prob: awayProb,
        multLabel: formatAskMultiplier(snap.bestNoAsk, awayProb),
        score: awayNumericScore,
      },
      {
        key: `${firstMarket.id}:home`,
        market: firstMarket,
        side: 'yes',
        label: homeMeta.shortName,
        nbaTeamCode: homeMeta.code,
        barColor: homeMeta.primaryColor,
        prob: homeProb,
        multLabel: formatAskMultiplier(snap.bestYesAsk, homeProb),
        score: homeNumericScore,
      }
    );
  } else if (groupMarkets.length > 1) {
    const snapshots = groupMarkets.map((m) => getMarketPrices(state, m));
    const rawChances = snapshots.map((s) => s.chancePct);
    const normChances = groupEvent?.mutuallyExclusive
      ? normalizeGroupChances(rawChances)
      : rawChances;

    groupMarkets.forEach((m, idx) => {
      const snap = snapshots[idx];
      const rowLabel = m.shortLabel ? m.shortLabel[locale] : m.title[locale];
      const clubLogo = getTicketOutcomeLogo(m, rowLabel) ?? getClubLogoMeta(rowLabel);
      const isDraw = isDrawOutcome(rowLabel);
      const barColor =
        m.seriesColor ??
        (isDraw
          ? '#9CA3AF'
          : idx === 0
            ? 'var(--series-1)'
            : idx === 1
              ? 'var(--series-2)'
              : 'var(--series-3)');
      const prob = normChances[idx];
      const rowScore =
        gameMeta && idx === 0 && typeof gameMeta.homeScore === 'number'
          ? gameMeta.homeScore
          : gameMeta && idx === groupMarkets.length - 1 && typeof gameMeta.awayScore === 'number'
            ? gameMeta.awayScore
            : undefined;

      rows.push({
        key: m.id,
        market: m,
        side: 'yes',
        label: rowLabel,
        clubLogo,
        barColor,
        prob,
        multLabel: formatAskMultiplier(snap.bestYesAsk, prob),
        score: rowScore,
      });
    });
  } else {
    const snap = getMarketPrices(state, firstMarket);
    const yesProb = snap.chancePct;
    const noProb =
      yesProb !== null ? Math.max(1, Math.min(99, 100 - yesProb)) : null;

    const yesLabel = getOutcomeLabel(firstMarket, 'yes', locale);
    const noLabel = getOutcomeLabel(firstMarket, 'no', locale);

    const yesLogo = getTicketOutcomeLogo(firstMarket, yesLabel) ?? getClubLogoMeta(yesLabel);
    const noLogo = getTicketOutcomeLogo(firstMarket, noLabel) ?? getClubLogoMeta(noLabel);

    rows.push(
      {
        key: `${firstMarket.id}:yes`,
        market: firstMarket,
        side: 'yes',
        label: yesLabel,
        clubLogo: yesLogo,
        barColor: firstMarket.seriesColor ?? yesLogo?.color ?? 'var(--series-1)',
        prob: yesProb,
        multLabel: formatAskMultiplier(snap.bestYesAsk, yesProb),
        score: typeof gameMeta?.homeScore === 'number' ? gameMeta.homeScore : undefined,
      },
      {
        key: `${firstMarket.id}:no`,
        market: firstMarket,
        side: 'no',
        label: noLabel,
        clubLogo: noLogo,
        barColor: noLogo?.color ?? 'var(--series-2)',
        prob: noProb,
        multLabel: formatAskMultiplier(snap.bestNoAsk, noProb),
        score: typeof gameMeta?.awayScore === 'number' ? gameMeta.awayScore : undefined,
      }
    );
  }

  const hasAnyQuote = rows.some((r) => r.prob !== null);

  const handleOpenHeader = () => {
    if (isNbaCard && matchedNba && onOpenNbaGame) {
      onOpenNbaGame(matchedNba.id);
      return;
    }
    onOpenMarket(firstMarket);
  };

  return (
    <article
      data-testid={`sports-landing-card-${group.key}`}
      style={
        isLive && !isFinal
          ? {
              backgroundImage:
                'radial-gradient(280px 130px at 0% 0%, rgba(239, 68, 68, 0.14), transparent 72%)',
            }
          : undefined
      }
      className={`overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)] transition-colors ${
        isLive && !isFinal ? 'hover:border-[#EF4444]/40' : 'hover:border-[var(--muted)]/50'
      }`}
    >
      {/* Card Header: League badge + Matchup title + Timing · League + Lines & props link */}
      <div
        onClick={handleOpenHeader}
        className="group/hdr flex cursor-pointer items-center justify-between gap-3 px-4 pt-3.5 pb-2.5"
      >
        <div className="flex min-w-0 items-center gap-3">
          <SportsLogo
            src={headerLogo.src}
            alt={cardLeagueText}
            fallbackCode={headerLogo.code}
            color={headerLogo.color}
            pad={headerLogo.pad}
            size="md"
            rounded="square"
          />
          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleOpenHeader();
              }}
              className="line-clamp-2 w-full break-words text-left text-sm font-extrabold leading-snug text-[var(--text)] group-hover/hdr:underline"
            >
              {cardTitle}
            </button>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-[var(--muted)]">
              {isLive ? (
                <>
                  <span className="relative flex h-2 w-2 shrink-0">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#EF4444] opacity-75" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-[#EF4444]" />
                  </span>
                  <span className="whitespace-nowrap font-extrabold tabular-nums text-[#EF4444]">
                    {matchedNba?.livePeriod ||
                      (hasGameScore ? `LIVE ${gameMeta!.homeScore}-${gameMeta!.awayScore}` : 'LIVE')}
                  </span>
                  <span aria-hidden="true">·</span>
                </>
              ) : isFinal && (matchedNba?.awayScore !== undefined || hasGameScore) ? (
                <>
                  <span className="whitespace-nowrap font-bold text-[var(--text)]">
                    FINAL{' '}
                    {matchedNba
                      ? `${matchedNba.awayScore ?? 0}-${matchedNba.homeScore ?? 0}`
                      : `${gameMeta!.homeScore}-${gameMeta!.awayScore}`}
                  </span>
                  <span aria-hidden="true">·</span>
                </>
              ) : (
                <>
                  <span className="whitespace-nowrap">{dateTimeText}</span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <span className="truncate">{cardLeagueText}</span>
            </div>
          </div>
        </div>

        <span className="shrink-0 whitespace-nowrap text-[11px] font-bold text-[var(--primary)] opacity-85 group-hover/hdr:underline">
          {linesPropsLabel}
        </span>
      </div>

      {/* Outcome Rows: Emblem + Team/Outcome + Probability bar + Multiplier/Score + Circular % Pill */}
      <div className="space-y-1 px-4 pb-3">
        {rows.map((row) => {
          const isRowSelected =
            selectedMarketId === row.market.id && selectedSide === row.side;

          return (
            <div
              key={row.key}
              onClick={() => onSelectOutcome(row.market, row.side, false)}
              className={`flex cursor-pointer items-center gap-3 rounded-[10px] px-2 py-2 transition-colors ${
                isRowSelected ? 'bg-[var(--field)]/80' : 'hover:bg-[var(--field)]/45'
              }`}
            >
              {row.nbaTeamCode ? (
                <NbaTeamBadge teamCode={row.nbaTeamCode} size="md" />
              ) : (
                <SportsLogo
                  src={row.clubLogo?.src}
                  alt={row.label}
                  fallbackCode={row.clubLogo?.code || row.label.slice(0, 3).toUpperCase()}
                  color={row.clubLogo?.color ?? row.barColor}
                  pad={row.clubLogo?.pad}
                  size="md"
                  rounded={row.clubLogo?.rounded ?? 'full'}
                />
              )}

              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-extrabold text-[var(--text)] sm:text-[13px]">
                  {row.label}
                </div>
                <div className="mt-1.5 h-[3px] w-full max-w-[340px] overflow-hidden rounded-full bg-[var(--field)]">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${row.prob !== null ? Math.max(4, row.prob) : 0}%`,
                      backgroundColor: row.barColor,
                    }}
                  />
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
                {isLive && row.score !== undefined ? (
                  <span className="min-w-[24px] text-right text-sm font-extrabold tabular-nums text-[var(--text)]">
                    {row.score}
                  </span>
                ) : row.multLabel ? (
                  <span className="hidden text-xs font-medium tabular-nums text-[var(--muted)] sm:inline">
                    {row.multLabel}
                  </span>
                ) : statusText ? (
                  <span className="hidden text-[11px] font-medium capitalize text-[var(--muted)] sm:inline">
                    {statusText}
                  </span>
                ) : null}

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectOutcome(row.market, row.side, window.innerWidth < 1024);
                  }}
                  aria-label={`${row.label} ${row.prob !== null ? `${row.prob}%` : 'Quote'}`}
                  className={`flex h-9 min-w-[66px] items-center justify-center whitespace-nowrap rounded-full border px-3 text-xs font-extrabold tabular-nums transition-colors ${
                    isRowSelected
                      ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--on-primary)]'
                      : row.prob !== null
                        ? 'border-[var(--primary)]/50 bg-[var(--primary)]/8 text-[var(--primary)] hover:bg-[var(--primary)]/18'
                        : 'border-[var(--line)] bg-[var(--field)]/60 text-[var(--muted)] hover:border-[var(--primary)]/50 hover:text-[var(--text)]'
                  }`}
                >
                  {row.prob !== null ? `${row.prob}%` : 'Quote'}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Footer: Volume or NEW + Live book / status */}
      <div className="flex items-center justify-between border-t border-[var(--line)]/60 px-4 py-2 text-[11px] font-medium text-[var(--muted)]">
        {totalVolume > 0 ? (
          <span className="tabular-nums">
            {formatVolumeContracts(totalVolume, locale)}
          </span>
        ) : (
          <span className="font-extrabold uppercase tracking-[0.04em] text-[var(--text)]/70">
            NEW
          </span>
        )}
        <span className="inline-flex items-center gap-1 tabular-nums">
          <Users className="h-3 w-3" />
          <span>
            {statusText
              ? statusText
              : hasAnyQuote || totalVolume > 0
                ? 'Live book'
                : cardLeagueText}
          </span>
        </span>
      </div>
    </article>
  );
};
