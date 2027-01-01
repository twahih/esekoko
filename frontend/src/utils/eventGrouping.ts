import type { Market, MarketEvent } from '../types';

export type DisplayEventKind = 'fixture_3way' | 'fixture_binary' | 'event_multi' | 'single';

export interface DisplayEventGroup {
  key: string;
  eventId?: string;
  kind: DisplayEventKind;
  event?: MarketEvent;
  primaryMarket: Market;
  markets: Market[];
  totalVolume: number;
}

const THREE_WAY_ORDER: Record<string, number> = {
  home: 0,
  home_win: 0,
  moneyline: 0,
  draw: 1,
  away: 2,
  away_win: 2,
};

export function sortEventMarkets(markets: Market[]): Market[] {
  return [...markets].sort((a, b) => {
    const ka = (a.outcomeKey || a.contractType || '').toLowerCase();
    const kb = (b.outcomeKey || b.contractType || '').toLowerCase();
    const oa = THREE_WAY_ORDER[ka];
    const ob = THREE_WAY_ORDER[kb];
    if (oa !== undefined && ob !== undefined && oa !== ob) return oa - ob;
    if (oa !== undefined && ob === undefined) return -1;
    if (oa === undefined && ob !== undefined) return 1;

    if (
      a.thresholdValue !== undefined &&
      a.thresholdValue !== null &&
      b.thresholdValue !== undefined &&
      b.thresholdValue !== null &&
      a.thresholdValue !== b.thresholdValue
    ) {
      return a.thresholdValue - b.thresholdValue;
    }
    return Number(a.id) - Number(b.id);
  });
}

export function getGroupKeyForMarket(market: Market): string {
  if (market.eventId) return `event:${market.eventId}`;
  if (market.gameId) return `game:${market.gameId}`;
  return `single:${market.id}`;
}

function synthesizeEventFromMarkets(groupKey: string, markets: Market[]): MarketEvent | undefined {
  const first = markets[0];
  if (!first) return undefined;
  const fallbackTitle = first.eventTitle
    ? first.eventTitle
    : first.game
      ? {
          en: `${first.game.homeTeamName} vs ${first.game.awayTeamName}`,
          rw: `${first.game.homeTeamName} na ${first.game.awayTeamName}`,
          fr: `${first.game.homeTeamName} vs ${first.game.awayTeamName}`,
        }
      : first.title;
  const desc = first.period
    ? `${first.source} · ${first.period}`
    : first.game?.league === 'rwanda-premier-league'
      ? `Rwanda Premier League${first.game.matchweek ? ` · Matchweek ${first.game.matchweek}` : ''}`
      : first.source;
  return {
    id: first.eventId ?? groupKey,
    category: first.category,
    title: fallbackTitle,
    kicker: { en: first.category, rw: first.category, fr: first.category },
    description: { en: desc, rw: desc, fr: desc },
    mutuallyExclusive: Boolean(first.eventMutuallyExclusive),
    marketIds: markets.map((m) => m.id),
    eventKind: first.eventKind ?? (first.gameId ? 'fixture' : 'group'),
    startsAt: first.eventStartsAt ?? null,
    sourceKey: first.eventSourceKey ?? null,
    metadata: first.eventMetadata,
  };
}

export function resolveEventForMarket(
  market: Market,
  events: MarketEvent[],
  allMarkets: Market[]
): { event?: MarketEvent; eventMarkets: Market[] } {
  const existingEvent = market.eventId
    ? events.find((e) => e.id === market.eventId)
    : undefined;

  let siblings: Market[] = [];
  if (market.eventId) {
    siblings = allMarkets.filter((m) => m.eventId === market.eventId);
  } else if (market.gameId) {
    siblings = allMarkets.filter((m) => m.gameId === market.gameId);
  } else if (existingEvent) {
    siblings = existingEvent.marketIds
      .map((id) => allMarkets.find((m) => m.id === id))
      .filter((m): m is Market => Boolean(m));
  } else {
    siblings = [market];
  }

  const ordered = sortEventMarkets(siblings.length > 0 ? siblings : [market]);
  if (existingEvent) {
    return {
      event: {
        ...existingEvent,
        marketIds: ordered.map((m) => m.id),
      },
      eventMarkets: ordered,
    };
  }
  if (ordered.length > 1 || market.eventId || market.gameId) {
    return {
      event: synthesizeEventFromMarkets(getGroupKeyForMarket(market), ordered),
      eventMarkets: ordered,
    };
  }
  return { event: undefined, eventMarkets: ordered };
}

export function groupMarketsToDisplayItems(
  markets: Market[],
  events: MarketEvent[]
): DisplayEventGroup[] {
  const grouped = new Map<string, Market[]>();
  const orderedKeys: string[] = [];

  for (const m of markets) {
    const key = getGroupKeyForMarket(m);
    const bucket = grouped.get(key);
    if (bucket) {
      bucket.push(m);
    } else {
      grouped.set(key, [m]);
      orderedKeys.push(key);
    }
  }

  const results: DisplayEventGroup[] = [];
  for (const key of orderedKeys) {
    const rawList = grouped.get(key) ?? [];
    const sorted = sortEventMarkets(rawList);
    const primary = sorted[0];
    if (!primary) continue;

    const ev = primary.eventId
      ? events.find((e) => e.id === primary.eventId)
      : undefined;
    const resolvedEvent =
      ev ?? (sorted.length > 1 || primary.eventId || primary.gameId
        ? synthesizeEventFromMarkets(key, sorted)
        : undefined);

    const hasThreeWay =
      sorted.length >= 3 &&
      sorted.some((m) => (m.outcomeKey || '').toLowerCase() === 'draw');
    const kind: DisplayEventKind = hasThreeWay
      ? 'fixture_3way'
      : sorted.length > 1
        ? 'event_multi'
        : primary.gameId
          ? 'fixture_binary'
          : 'single';

    results.push({
      key,
      eventId: resolvedEvent?.id,
      kind,
      event: resolvedEvent,
      primaryMarket: primary,
      markets: sorted,
      totalVolume: sorted.reduce((acc, m) => acc + m.volumeContracts, 0),
    });
  }
  return results;
}

export function countGroupedEvents(markets: Market[], events: MarketEvent[]): number {
  return groupMarketsToDisplayItems(markets, events).length;
}
