import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BetTicket } from '../components/BetTicket';
import { describe, expect, it } from 'bun:test';
import {
  formatHistorySentence,
  formatMarketStateNotice,
  formatNotificationSentence,
  formatPositionPickSentence,
  formatPositionStatusLine,
  formatShareSentence,
  formatTicketSummarySentence,
  getOutcomeLabel,
  getWinCondition,
  isUsingFallbackCondition,
} from '../utils/marketWording';
import { createInitialState } from '../engine';
import { getMarketPrices } from '../utils/marketPricing';
import type { Market } from '../types';

const ECONOMY_THRESHOLD_MARKET = {
  title: {
    en: 'Will headline inflation exceed 10% in Q4?',
    fr: 'L’inflation dépassera-t-elle 10 % au T4 ?',
    rw: 'Ibiciro bizarenga 10% muri Q4?',
  },
  yesLabel: { en: 'Above 10%', fr: 'Au-dessus de 10 %', rw: 'Hejuru ya 10%' },
  noLabel: { en: '10% or below', fr: '10 % ou moins', rw: '10% cyangwa hasi' },
  yesCondition: {
    en: 'if headline CPI is above 10% for Q4',
    fr: 'si l’IPC global dépasse 10 % au T4',
    rw: 'niba CPI irenze 10% muri Q4',
  },
  noCondition: {
    en: 'if headline CPI is 10% or below for Q4',
    fr: 'si l’IPC global est de 10 % ou moins au T4',
    rw: 'niba CPI ari 10% cyangwa hasi muri Q4',
  },
};

describe('Part B wording system (EN/FR/RW, category-agnostic)', () => {
  it('returns plain fallback conditions when authored wording is missing', () => {
    const empty = {};
    expect(isUsingFallbackCondition(empty, 'yes', 'en')).toBe(true);
    expect(isUsingFallbackCondition(empty, 'yes', 'fr')).toBe(true);
    expect(isUsingFallbackCondition(empty, 'yes', 'rw')).toBe(true);
    expect(getWinCondition(empty, 'yes', 'en')).toBe('if the answer is Yes');
    expect(getWinCondition(empty, 'yes', 'fr')).toBe('si la réponse est Oui');
    expect(getWinCondition(empty, 'yes', 'rw')).toBe('niba igisubizo ari Yego');
    expect(getWinCondition(empty, 'no', 'en')).toBe('if the answer is No');
    expect(getOutcomeLabel(empty, 'yes', 'fr')).toBe('Oui');
    expect(getOutcomeLabel(empty, 'no', 'rw')).toBe('Oya');
  });

  it('builds complete EN/FR/RW sentences for threshold (non-sports) markets', () => {
    expect(isUsingFallbackCondition(ECONOMY_THRESHOLD_MARKET, 'yes', 'en')).toBe(false);
    expect(
      formatTicketSummarySentence({
        market: ECONOMY_THRESHOLD_MARKET,
        side: 'yes',
        action: 'buy',
        payRwf: 620,
        getRwf: 1000,
        contracts: 10,
        locale: 'en',
      }),
    ).toBe('You pay RWF 620 to get RWF 1,000 if headline CPI is above 10% for Q4.');

    const frSummary = formatTicketSummarySentence({
      market: ECONOMY_THRESHOLD_MARKET,
      side: 'no',
      action: 'buy',
      payRwf: 380,
      getRwf: 1000,
      contracts: 10,
      locale: 'fr',
    });
    expect(frSummary).toContain('Vous payez');
    expect(frSummary).toContain('si l’IPC global est de 10 % ou moins au T4');

    const rwPick = formatPositionPickSentence(ECONOMY_THRESHOLD_MARKET, 'yes', 5, 'rw');
    expect(rwPick).toBe('5 kuri « Hejuru ya 10% » — utsinda niba CPI irenze 10% muri Q4.');

    const hist = formatHistorySentence({
      kind: 'buy',
      market: ECONOMY_THRESHOLD_MARKET,
      side: 'yes',
      contracts: 10,
      amountRwf: 620,
      locale: 'en',
    });
    expect(hist).toContain('You bought 10 Above 10%');

    const share = formatShareSentence({
      market: ECONOMY_THRESHOLD_MARKET,
      side: 'yes',
      chancePct: 62,
      locale: 'fr',
    });
    expect(share).toContain('62 %');
    expect(share).toContain('si l’IPC global dépasse 10 % au T4');

    const notif = formatNotificationSentence({
      market: ECONOMY_THRESHOLD_MARKET,
      event: 'settled_win',
      side: 'yes',
      amountRwf: 1000,
      locale: 'en',
    });
    expect(notif).toContain('Your Above 10% position won.');
  });

  it('explains empty, one-sided, closed, settled, and voided markets in plain words', () => {
    const oneSidedEn = formatMarketStateNotice('one_sided', 'en', 'yes', ECONOMY_THRESHOLD_MARKET);
    expect(oneSidedEn.title).toBe('Only one side has an instant price');
    expect(oneSidedEn.body).toContain('Above 10%');
    expect(oneSidedEn.body).toContain('10% or below');
    expect(oneSidedEn.body).toContain('Advanced');

    const emptyFr = formatMarketStateNotice('empty', 'fr');
    expect(emptyFr.body).toContain('Avancé');

    const settledRw = formatMarketStateNotice('settled', 'rw');
    expect(settledRw.title).toBe('Iri soko ryarishyuwe');
  });

  it('formats category-appropriate position status lines', () => {
    const base = createInitialState().markets[0];
    const dataMarket: Market = {
      ...base,
      status: 'open',
      game: undefined,
      expectedPublicationAt: Date.UTC(2027, 0, 15, 9, 0, 0),
    };
    expect(formatPositionStatusLine(dataMarket, 'en')).toContain('Next release');
    expect(formatPositionStatusLine({ ...dataMarket, status: 'closed' }, 'en')).toBe(
      'Trading closed — awaiting result',
    );
    expect(formatPositionStatusLine({ ...dataMarket, status: 'settled' }, 'fr')).toBe(
      'Marché réglé',
    );
  });

  it('prices complementary No on Market A identically to Yes on Market B', () => {
    const base = createInitialState();
    const mA: Market = {
      ...base.markets[0],
      id: 'sym-a',
      askYes: 38,
      askNo: 62,
      lastYesPrice: 38,
    };
    const mB: Market = {
      ...base.markets[0],
      id: 'sym-b',
      askYes: 62,
      askNo: 38,
      lastYesPrice: 62,
    };
    const state = { ...base, markets: [mA, mB], orders: [] };
    const pA = getMarketPrices(state, mA);
    const pB = getMarketPrices(state, mB);
    expect(pA.bestNoAsk).toBe(pB.bestYesAsk);
    expect(pA.bestNoBid).toBe(pB.bestYesBid);
  });

  it('BetTicket shows selected side wording + Yes/No price on unselected side and full dynamic message below', () => {
    const base = createInitialState();
    const market: Market = {
      ...base.markets[0],
      id: '19',
      askYes: 74,
      askNo: 44,
      lastYesPrice: 65,
      yesLabel: { en: 'Kiyovu Sports', fr: 'Kiyovu Sports', rw: 'Kiyovu Sports' },
      noLabel: { en: 'Draw or Mukura VS', fr: 'Nul ou Mukura VS', rw: 'Kunganya cyangwa Mukura VS' },
      yesCondition: {
        en: 'if Kiyovu Sports wins in 90 minutes plus stoppage time',
        fr: 'si Kiyovu Sports gagne',
        rw: 'niba Kiyovu Sports itsinze',
      },
      noCondition: {
        en: 'if the match ends in a draw or Mukura VS wins',
        fr: 'si nul ou Mukura VS gagne',
        rw: 'niba binganya cyangwa Mukura VS itsinze',
      },
    };
    const state = { ...base, markets: [market] };

    const noSelectedHtml = renderToStaticMarkup(
      React.createElement(BetTicket, {
        state,
        market,
        locale: 'en',
        initialSide: 'no',
        onTrade: () => {},
      }),
    );
    // Pills default to simple localized Yes / No with executable prices
    expect(noSelectedHtml).toContain('<span>Yes</span><span>74 RWF</span>');
    expect(noSelectedHtml).toContain('<span>No</span><span>44 RWF</span>');
    // Custom authored wording and win condition display inside the summary box
    expect(noSelectedHtml).toContain('Draw or Mukura VS');
    expect(noSelectedHtml).toContain('if the match ends in a draw or Mukura VS wins.');

    const yesSelectedHtml = renderToStaticMarkup(
      React.createElement(BetTicket, {
        state,
        market,
        locale: 'en',
        initialSide: 'yes',
        onTrade: () => {},
      }),
    );
    expect(yesSelectedHtml).toContain('<span>Yes</span><span>74 RWF</span>');
    expect(yesSelectedHtml).toContain('<span>No</span><span>44 RWF</span>');
    expect(yesSelectedHtml).toContain('Kiyovu Sports');
    expect(yesSelectedHtml).toContain('if Kiyovu Sports wins in 90 minutes plus stoppage time.');
    // Both pills share equal flexible width (flex-1) so labels never truncate awkwardly
    expect(noSelectedHtml).toContain('min-w-0 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-full px-3');
    expect(yesSelectedHtml).toContain('bg-[#00A870] text-white shadow-sm');
    expect(noSelectedHtml).toContain('bg-[#D92D20] text-white shadow-sm');

    // Limit order expiration renders custom popover menu (no raw OS <select> popup)
    const limitModeHtml = renderToStaticMarkup(
      React.createElement(BetTicket, {
        state,
        market,
        locale: 'en',
        initialSide: 'yes',
        initialOrderMode: 'limit',
        onTrade: () => {},
      }),
    );
    expect(limitModeHtml).toContain('aria-label="Limit order expiration"');
    expect(limitModeHtml).toContain('Stays open until filled or canceled');
    expect(limitModeHtml).toContain('FOK');
    expect(limitModeHtml.includes('<select')).toBe(false);
  });
});
