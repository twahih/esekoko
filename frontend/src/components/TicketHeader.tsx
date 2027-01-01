import React from 'react';
import type { Locale } from '../i18n';
import type { Market, MarketEvent } from '../types';

export function cleanFixtureEventTitle(raw: string): string {
  return (raw || '')
    .replace(/^Rwanda Premier League\s*:\s*/i, '')
    .replace(/\s*\(\d{1,2}\s+[A-Za-z]+\s+\d{4}\)\s*$/i, '')
    .trim();
}

export function resolveMarketTicketHeader(args: {
  market: Market;
  event?: MarketEvent;
  eventMarkets?: Market[];
  locale: Locale;
}): {
  eventTitle: string;
  outcomeTitle: string;
  isBinaryQuestion: boolean;
} {
  const { market, event, eventMarkets = [market], locale } = args;
  const isFixture =
    Boolean(market.game) ||
    market.eventKind === 'fixture' ||
    event?.eventKind === 'fixture';
  const isGrouped =
    Boolean(event && eventMarkets.length > 1) ||
    isFixture ||
    Boolean(market.eventTitle);

  if (isGrouped) {
    const rawEventTitle =
      event?.title[locale] ||
      market.eventTitle?.[locale] ||
      (market.game
        ? `${market.game.homeTeamName} vs ${market.game.awayTeamName}`
        : market.source);
    const shouldCleanFixture =
      isFixture ||
      /^Rwanda Premier League\s*:/i.test(rawEventTitle) ||
      (/\bvs\b/i.test(rawEventTitle) && market.category === 'Sports');
    const eventTitle = shouldCleanFixture ? cleanFixtureEventTitle(rawEventTitle) : rawEventTitle;
    const outcomeTitle =
      market.shortLabel?.[locale]?.trim() ||
      market.yesLabel?.[locale]?.trim() ||
      market.title[locale];
    return {
      eventTitle,
      outcomeTitle,
      isBinaryQuestion: false,
    };
  }

  return {
    eventTitle: market.source,
    outcomeTitle: market.title[locale],
    isBinaryQuestion: true,
  };
}

interface TicketHeaderProps {
  eventTitle: string;
  outcomeTitle: string;
  logo: React.ReactNode;
  isBinaryQuestion?: boolean;
}

export const TicketHeader: React.FC<TicketHeaderProps> = ({
  eventTitle,
  outcomeTitle,
  logo,
  isBinaryQuestion = false,
}) => (
  <div data-ticket-header="true" className="min-w-0 space-y-1.5">
    <div className="line-clamp-2 text-[12px] font-medium leading-snug text-[var(--muted)]">
      {eventTitle}
    </div>
    <div className="flex items-center gap-2.5">
      {logo}
      <div
        className={`heading-tight min-w-0 text-[var(--text)] ${
          isBinaryQuestion
            ? 'line-clamp-2 text-[15px] font-extrabold leading-snug sm:text-[16px]'
            : 'truncate text-[17px] leading-tight'
        }`}
      >
        {outcomeTitle}
      </div>
    </div>
  </div>
);
