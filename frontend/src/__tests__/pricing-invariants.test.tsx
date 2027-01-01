import { describe, expect, it } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PositionEmbedCard } from '../components/social/PositionEmbedCard';
import { findNbaGameForMarket, mapBackendNbaGame } from '../sports/nbaBackendBridge';
import type { NbaGame } from '../sports/nbaTypes';
import type { Market } from '../types';
import { normalizeGroupChances } from '../utils/marketPricing';

describe('Pricing & Round 2 invariants', () => {
  it('normalizes complete mutually exclusive chances to sum to exactly 100%', () => {
    expect(normalizeGroupChances([38, 28, 34]).reduce((a, b) => (a ?? 0) + (b ?? 0), 0)).toBe(100);
    expect(normalizeGroupChances([53, 53])).toEqual([50, 50]);
    expect(normalizeGroupChances([34, 34, 34]).reduce((a, b) => (a ?? 0) + (b ?? 0), 0)).toBe(100);
    // Does not invent values when any outcome is unquoted
    expect(normalizeGroupChances([40, null, 35])).toEqual([40, null, 35]);
  });

  it('never invents 60/40 chance on PositionEmbedCard when chancePct is missing', () => {
    const html = renderToStaticMarkup(
      <PositionEmbedCard
        position={{
          marketId: '1',
          label: 'Home win',
          side: 'yes',
          contracts: 5,
          costRwf: 250,
          chancePct: null,
        }}
      />
    );
    expect(html.includes('60%')).toBe(false);
    expect(html.includes('40%')).toBe(false);
    expect(html.includes('— chance')).toBe(true);

    const liveHtml = renderToStaticMarkup(
      <PositionEmbedCard
        position={{
          marketId: '1',
          label: 'Home win',
          side: 'yes',
          contracts: 5,
          costRwf: 250,
          chancePct: 72,
        }}
      />
    );
    expect(liveHtml.includes('72% chance')).toBe(true);
  });

  it('never matches a swapped home/away game in findNbaGameForMarket', () => {
    const game: NbaGame = {
      id: 'be-10',
      backendGameId: 10,
      backendMarketId: '100',
      dayKey: 'today',
      dayLabel: 'Today',
      dateTimeLabel: 'Today',
      status: 'upcoming',
      awayTeam: 'LAL',
      homeTeam: 'BOS',
      awayProb: 45,
      homeProb: 55,
      volumeContracts: 0,
    };
    const swappedMarket: Market = {
      id: '999',
      category: 'Sports',
      title: {
        en: 'Who will win: Boston Celtics vs Los Angeles Lakers?',
        fr: 'Qui gagnera : Boston Celtics vs Los Angeles Lakers ?',
        rw: 'Ninde uzatsinda: Boston Celtics vs Los Angeles Lakers?',
      },
      rules: { en: '', fr: '', rw: '' },
      source: 'SportScore',
      closesAt: Date.now() + 86400_000,
      latestDeterminationAt: Date.now() + 172800_000,
      delayPolicy: '',
      revisionPolicy: '',
      cancellationPolicy: '',
      status: 'open',
      volumeContracts: 0,
      history: [],
      clarifications: [],
      lastYesPrice: 50,
    };
    const matched = findNbaGameForMarket(swappedMarket, [game]);
    // Must NOT match game 'be-10' (which has LAL away, BOS home)
    expect(matched?.id === 'be-10').toBe(false);
  });

  it('maps real SportScore two-sided 47/47 book to 50/50 chance and 53/53 executable asks', () => {
    const mapped = mapBackendNbaGame({
      id: 14,
      provider_id: 'sp-14',
      provider_ref: 'pelicans-pistons',
      status: 'upcoming',
      status_text: 'Not started',
      start_time: new Date(Date.now() + 3600_000).toISOString(),
      home_score: null,
      away_score: null,
      live_minute: null,
      periods: null,
      home_team_name: 'Detroit Pistons',
      away_team_name: 'New Orleans Pelicans',
      venue: 'Little Caesars Arena',
      last_updated: Math.floor(Date.now() / 1000),
      freshness: 'fresh',
      market: {
        id: 1,
        event_id: null,
        event_title: null,
        event_mutually_exclusive: false,
        category: 'Sports',
        title: 'Who will win: New Orleans Pelicans vs Detroit Pistons?',
        rules: 'Official NBA score',
        source: 'SportScore',
        open_at: Math.floor(Date.now() / 1000) - 600,
        closes_at: Math.floor(Date.now() / 1000) + 3600,
        expected_publication_at: null,
        latest_determination_at: null,
        delay_policy: '',
        revision_policy: '',
        cancellation_policy: '',
        status: 'open',
        outcome: null,
        evidence: null,
        ask_yes: 53,
        ask_no: 53,
        best_yes_bid: 47,
        best_no_bid: 47,
        midpoint_yes: 50,
        last: null,
        volume: 0,
        void_due: 0,
      },
      market_draft: false,
    });
    expect(mapped.homeProb).toBe(50);
    expect(mapped.awayProb).toBe(50);
    expect(mapped.homeProb + mapped.awayProb).toBe(100);
    expect(mapped.askYes).toBe(53);
    expect(mapped.askNo).toBe(53);
    expect(mapped.bestYesBid).toBe(47);
    expect(mapped.bestNoBid).toBe(47);
  });
});
