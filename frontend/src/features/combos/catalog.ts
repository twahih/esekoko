import { COMPANIES_MARKETS } from '../../hubs/companiesData';
import { FINANCE_MARKETS } from '../../hubs/financeData';
import { WEATHER_MARKETS } from '../../hubs/weatherData';
import type { Locale } from '../../i18n';
import { getBestAsk } from '../../shared/stateSelectors';
import { LEAGUE_BY_ID, LEAGUE_MARKETS } from '../../sports/leaguesData';
import { NBA_GAMES, NBA_TEAMS } from '../../sports/nbaMockData';
import type { NbaComboLeg, NbaGame } from '../../sports/nbaTypes';
import type { ExchangeState, Market } from '../../types';
import {
  SECTION_ORDER,
  SECTION_TITLES,
  type BuilderCategoryId,
  type BuilderEventCard,
  type BuilderOutcomeRow,
  type ComboSectionGroup,
  type FeaturedComboIdea,
} from './types';

export interface BuildCatalogParams {
  backendNbaGames: NbaGame[];
  state: ExchangeState;
  locale: Locale;
  isBackendMode: boolean;
}

export function buildComboEventCards({
  backendNbaGames,
  state,
  locale,
  isBackendMode,
}: BuildCatalogParams): BuilderEventCard[] {
  const cards: BuilderEventCard[] = [];

  // 1. Live Backend NBA games (never inject sample NBA games in backend mode)
  const nbaSource = isBackendMode
    ? backendNbaGames
    : backendNbaGames.length > 0
      ? backendNbaGames
      : NBA_GAMES.slice(0, 6);
  for (const g of nbaSource) {
    const away = NBA_TEAMS[g.awayTeam] ?? {
      code: g.awayTeam,
      shortName: g.awayTeam,
      primaryColor: '#475569',
    };
    const home = NBA_TEAMS[g.homeTeam] ?? {
      code: g.homeTeam,
      shortName: g.homeTeam,
      primaryColor: '#00875F',
    };
    const isLiveBackend = Boolean(g.backendMarketId);
    const marketKey = g.backendMarketId ? `be:${g.backendMarketId}` : `sample:nba:${g.id}`;
    const eventTitle = `${away.shortName} vs ${home.shortName}`;

    cards.push({
      id: `nba-${g.id}`,
      sectionId: 'nba',
      sectionLabel: 'NBA',
      title: eventTitle,
      meta: `${g.status === 'live' && g.livePeriod ? `${g.livePeriod} · ` : ''}${g.dateTimeLabel} · NBA`,
      isLiveNow: isLiveBackend && g.status === 'live',
      isSampleData: !isLiveBackend,
      volumeContracts: g.volumeContracts ?? 0,
      rows: [
        {
          selectionId: `${g.id}:${home.code}`,
          marketKey,
          backendMarketId: g.backendMarketId,
          eventTitle,
          outcomeLabel: home.shortName,
          teamCode: home.code,
          logoSrc: `/assets/sports/nba/${home.code}.png`,
          color: home.primaryColor,
          yesProb: Math.max(1, Math.min(99, g.homeProb)),
          noProb: Math.max(1, Math.min(99, 100 - g.homeProb)),
          subtitle: `${g.dateTimeLabel} · NBA`,
          contractType: 'moneyline',
          isLiveBackend,
          yesSide: 'yes',
          noSide: 'no',
        },
        {
          selectionId: `${g.id}:${away.code}`,
          marketKey,
          backendMarketId: g.backendMarketId,
          eventTitle,
          outcomeLabel: away.shortName,
          teamCode: away.code,
          logoSrc: `/assets/sports/nba/${away.code}.png`,
          color: away.primaryColor,
          yesProb: Math.max(1, Math.min(99, g.awayProb)),
          noProb: Math.max(1, Math.min(99, 100 - g.awayProb)),
          subtitle: `${g.dateTimeLabel} · NBA`,
          contractType: 'moneyline',
          isLiveBackend,
          // Away win = NO on the home binary market (matches Round 1 invariant!)
          yesSide: isLiveBackend ? 'no' : 'yes',
          noSide: isLiveBackend ? 'yes' : 'no',
        },
      ],
    });
  }

  // 2. Active Exchange Markets from state.markets (grouped by category)
  const openMarkets = state.markets.filter((m) => m.status === 'open');
  const grouped = new Map<string, Market[]>();
  for (const m of openMarkets) {
    const cat = m.category || 'Economy';
    const arr = grouped.get(cat) ?? [];
    arr.push(m);
    grouped.set(cat, arr);
  }

  for (const [cat, markets] of grouped.entries()) {
    const sectionId: Exclude<BuilderCategoryId, 'all'> =
      cat === 'Sports'
        ? 'soccer'
        : cat === 'Finance'
          ? 'finance'
          : cat === 'Weather & farming'
            ? 'weather'
            : cat === 'Companies'
              ? 'companies'
              : 'economy';

    for (const m of markets) {
      const yAsk = Math.max(1, Math.min(99, getBestAsk(state, m.id, 'yes')));
      const nAsk = Math.max(1, Math.min(99, getBestAsk(state, m.id, 'no')));
      const title = m.title[locale] || m.title.en;
      const canTradeLive = !isBackendMode || /^\d+$/.test(String(m.id));
      cards.push({
        id: `mkt-${m.id}`,
        sectionId,
        sectionLabel: cat,
        title,
        meta: `${m.source} · ${cat}`,
        isLiveNow: false,
        isSampleData: !canTradeLive,
        volumeContracts: m.volumeContracts ?? 0,
        rows: [
          {
            selectionId: `mkt:${m.id}`,
            marketKey: `mkt:${m.id}`,
            backendMarketId: canTradeLive ? String(m.id) : undefined,
            eventTitle: title,
            outcomeLabel: title,
            teamCode: cat.slice(0, 3).toUpperCase(),
            color: '#00875F',
            yesProb: yAsk,
            noProb: nAsk,
            subtitle: `${m.source} · ${cat}`,
            contractType: 'binary',
            isLiveBackend: canTradeLive,
            yesSide: 'yes',
            noSide: 'no',
          },
        ],
      });
    }
  }

  // 3 & 4. Sample preview cards (mock/preview mode only; backend mode shows live markets strictly)
  if (!isBackendMode) {
    appendSampleHubCards(cards);
  }

  return cards;
}

function appendSampleHubCards(cards: BuilderEventCard[]): void {
  const leagueToSection: Record<string, Exclude<BuilderCategoryId, 'all'>> = {
    nfl: 'football',
    ncaaf: 'football',
    epl: 'soccer',
    ucl: 'soccer',
    laliga: 'soccer',
    nhl: 'hockey',
  };
  for (const lm of LEAGUE_MARKETS) {
    const sec = leagueToSection[lm.leagueId];
    if (!sec) continue;
    const league = LEAGUE_BY_ID[lm.leagueId];
    cards.push({
      id: `league-${lm.id}`,
      sectionId: sec,
      sectionLabel: league?.label ?? lm.leagueId.toUpperCase(),
      title: lm.title,
      meta: `${lm.closesLabel} · ${league?.label ?? lm.leagueId.toUpperCase()}`,
      isLiveNow: false,
      isSampleData: true,
      volumeContracts: lm.volumeContracts ?? 0,
      rows: lm.outcomes.map((o) => ({
        selectionId: `sample:lg:${lm.id}:${o.id}`,
        marketKey: `sample:lg:${lm.id}`,
        eventTitle: lm.title,
        outcomeLabel: o.label,
        teamCode: o.fallbackCode,
        logoSrc: o.logoSrc,
        logoPad: o.logoPad,
        color: o.color,
        yesProb: Math.max(1, Math.min(99, o.prob)),
        noProb: Math.max(1, Math.min(99, 100 - o.prob)),
        subtitle: `${lm.closesLabel} · ${league?.label ?? ''}`,
        contractType: 'moneyline',
        isLiveBackend: false,
        yesSide: 'yes',
        noSide: 'no',
      })),
    });
  }

  for (const wm of WEATHER_MARKETS.slice(0, 3)) {
    cards.push({
      id: `wx-${wm.id}`,
      sectionId: 'weather',
      sectionLabel: 'Weather',
      title: wm.title,
      meta: `${wm.cityLabel} · ${wm.closesLabel}`,
      isLiveNow: false,
      isSampleData: true,
      volumeContracts: wm.volumeContracts ?? 0,
      rows: wm.outcomes.map((o) => ({
        selectionId: `sample:wx:${wm.id}:${o.id}`,
        marketKey: `sample:wx:${wm.id}`,
        eventTitle: wm.title,
        outcomeLabel: o.label,
        teamCode: wm.fallbackCode,
        logoSrc: wm.logoSrc,
        logoPad: wm.logoPad,
        color: o.color,
        yesProb: o.prob,
        noProb: Math.max(1, Math.min(99, 100 - o.prob)),
        subtitle: `${wm.cityLabel} · Weather`,
        contractType: 'range',
        isLiveBackend: false,
        yesSide: 'yes',
        noSide: 'no',
      })),
    });
  }

  for (const fm of FINANCE_MARKETS.slice(0, 3)) {
    cards.push({
      id: `fin-${fm.id}`,
      sectionId: 'finance',
      sectionLabel: 'Finance',
      title: fm.title,
      meta: `${fm.subtitle} · ${fm.closesLabel}`,
      isLiveNow: false,
      isSampleData: true,
      volumeContracts: fm.volumeContracts ?? 0,
      rows: fm.outcomes.map((o) => ({
        selectionId: `sample:fin:${fm.id}:${o.id}`,
        marketKey: `sample:fin:${fm.id}`,
        eventTitle: fm.title,
        outcomeLabel: o.label,
        teamCode: fm.fallbackCode,
        logoSrc: fm.logoSrc,
        logoPad: fm.logoPad,
        color: o.color,
        yesProb: o.prob,
        noProb: Math.max(1, Math.min(99, 100 - o.prob)),
        subtitle: `${fm.subtitle} · Finance`,
        contractType: 'range',
        isLiveBackend: false,
        yesSide: 'yes',
        noSide: 'no',
      })),
    });
  }

  for (const cm of COMPANIES_MARKETS.slice(0, 3)) {
    cards.push({
      id: `co-${cm.id}`,
      sectionId: 'companies',
      sectionLabel: 'Companies',
      title: cm.title,
      meta: `${cm.companyName} · ${cm.closesLabel}`,
      isLiveNow: false,
      isSampleData: true,
      volumeContracts: cm.volumeContracts ?? 0,
      rows: cm.outcomes.map((o) => ({
        selectionId: `sample:co:${cm.id}:${o.id}`,
        marketKey: `sample:co:${cm.id}`,
        eventTitle: cm.title,
        outcomeLabel: o.label,
        teamCode: cm.fallbackCode,
        logoSrc: cm.logoSrc,
        logoPad: cm.logoPad,
        color: o.color,
        yesProb: o.prob,
        noProb: Math.max(1, Math.min(99, 100 - o.prob)),
        subtitle: `${cm.companyName} · Companies`,
        contractType: 'binary',
        isLiveBackend: false,
        yesSide: 'yes',
        noSide: 'no',
      })),
    });
  }
}

export function buildFeaturedCombos(eventCards: BuilderEventCard[]): FeaturedComboIdea[] {
  const tradableCards = eventCards.filter(
    (c) => !c.isSampleData && c.rows[0]?.backendMarketId
  );
  const ideas: FeaturedComboIdea[] = [];

  const makeLegFromRow = (row: BuilderOutcomeRow): NbaComboLeg => ({
    selectionId: row.selectionId,
    eventTitle: row.eventTitle,
    outcomeLabel: row.outcomeLabel,
    teamCode: row.teamCode,
    logoSrc: row.logoSrc,
    logoPad: row.logoPad,
    color: row.color,
    side: row.yesSide,
    prob: row.yesProb,
    subtitle: row.subtitle,
    contractType: row.contractType,
    backendMarketId: row.backendMarketId,
  });

  if (tradableCards.length >= 2) {
    const pairs = [
      [tradableCards[0], tradableCards[1]],
      ...(tradableCards.length >= 3 ? [[tradableCards[0], tradableCards[2]]] : []),
      ...(tradableCards.length >= 4 ? [[tradableCards[1], tradableCards[3]]] : []),
    ];
    pairs.forEach(([a, b], idx) => {
      const legA = makeLegFromRow(a.rows[0]);
      const legB = makeLegFromRow(b.rows[0]);
      const combinedProb = Math.max(0.01, (legA.prob / 100) * (legB.prob / 100));
      const stakeRwf = 1000;
      ideas.push({
        id: `feat-${idx}`,
        label: `Combo · ${a.sectionLabel === b.sectionLabel ? a.sectionLabel : `${a.sectionLabel} + ${b.sectionLabel}`}`,
        stakeRwf,
        payoutRwf: Math.round(stakeRwf / combinedProb),
        volume: (a.volumeContracts || 0) + (b.volumeContracts || 0),
        legs: [legA, legB],
      });
    });
  }
  return ideas;
}

export function filterComboSections(
  eventCards: BuilderEventCard[],
  activeCategory: BuilderCategoryId,
  searchQuery: string
): ComboSectionGroup[] {
  const q = searchQuery.trim().toLowerCase();
  const matched = eventCards.filter((card) => {
    if (activeCategory !== 'all' && card.sectionId !== activeCategory) return false;
    if (!q) return true;
    return (
      card.title.toLowerCase().includes(q) ||
      card.sectionLabel.toLowerCase().includes(q) ||
      card.rows.some((r) => r.outcomeLabel.toLowerCase().includes(q))
    );
  });

  const grouped = new Map<Exclude<BuilderCategoryId, 'all'>, BuilderEventCard[]>();
  for (const c of matched) {
    const list = grouped.get(c.sectionId) ?? [];
    list.push(c);
    grouped.set(c.sectionId, list);
  }

  return SECTION_ORDER
    .filter((id) => (grouped.get(id)?.length ?? 0) > 0)
    .map((id) => ({
      id,
      title: SECTION_TITLES[id],
      cards: grouped.get(id)!,
    }));
}

export function computeLocalComboQuote(
  comboLegs: NbaComboLeg[],
  qty: number,
  feePerContract: number
) {
  const legCostSum = comboLegs.reduce((sum, l) => sum + l.prob * qty, 0);
  const fees = comboLegs.length * qty * feePerContract;
  const totalCost = legCostSum + fees;
  const maxPayout = comboLegs.length * qty * 100;
  const combinedProb =
    comboLegs.length > 0
      ? comboLegs.reduce((prod, l) => prod * Math.max(0.01, l.prob / 100), 1)
      : 0;
  return {
    totalCost,
    fees,
    maxPayout,
    combinedProbPct: combinedProb * 100,
    multiplier: combinedProb > 0 ? 1 / combinedProb : 0,
  };
}
