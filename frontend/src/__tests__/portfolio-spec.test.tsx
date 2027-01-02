import React from 'react';
import { describe, expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { createInitialState } from '../engine';
import { PortfolioView } from '../components/PortfolioView';
import { SharePositionSheet } from '../components/portfolio/SharePositionSheet';
import { getPortfolioCopy } from '../components/portfolio/portfolioCopy';
import {
  buildActivityCsv,
  formatAvgPrice,
  formatCompactSigned,
  formatSignedPct,
  formatSignedRwf,
} from '../components/portfolio/portfolioMath';
import type { PortfolioActivityEntry, PortfolioPositionRow } from '../components/portfolio/portfolioTypes';

describe('Esekoko Portfolio & Positions spec', () => {
  it('formats average contract prices to 1 decimal place without rounding away .6', () => {
    expect(formatAvgPrice(21440 / 400)).toBe('53.6');
    expect(formatAvgPrice(54)).toBe('54');
    expect(formatAvgPrice(53.44)).toBe('53.4');
    expect(formatAvgPrice(null)).toBe('—');
  });

  it('includes buy fees in P/L arithmetic (Pistons spec example: 20,800 - 21,840 = -1,040)', () => {
    const qty = 400;
    const costExFee = 21440;
    const fee = 400;
    const totalCost = costExFee + fee; // 21,840
    const marketValue = qty * 52; // 20,800
    const unrealizedPnl = marketValue - totalCost; // -1,040

    expect(formatAvgPrice(costExFee / qty)).toBe('53.6');
    expect(unrealizedPnl).toBe(-1040);
    expect(formatSignedRwf(unrealizedPnl, 'en')).toContain('1,040');
    expect(formatSignedPct((unrealizedPnl / totalCost) * 100, 1)).toBe('−4.8%');
  });

  it('builds valid RFC-4180 escaped CSV exports from compact activity entries', () => {
    const entries: PortfolioActivityEntry[] = [
      {
        key: 'act-1',
        kind: 'buy',
        category: 'trade',
        ts: Date.UTC(2027, 0, 2, 3, 17, 0),
        title: 'Bought 76ers',
        detail: '20 at 54 · fee 20',
        amount: -1100,
        amountLabel: formatCompactSigned(-1100),
        positive: false,
        referenceId: 'ORD-101',
        marketTitle: '76ers vs Bucks, "Game 4"',
        qty: 20,
        price: 54,
        fee: 20,
        status: 'completed',
      },
    ];
    const csv = buildActivityCsv(entries);
    const lines = csv.split('\n');
    expect(lines.length).toBe(2);
    expect(lines[0]).toContain('Date,Reference,Kind,Title,Market,Qty,Price,Fee,Amount (RWF)');
    expect(lines[1]).toContain('"76ers vs Bucks, ""Game 4"""');
    expect(lines[1]).toContain('-1100');
  });

  it('keeps SharePositionSheet free of private info and defaults Show amounts switch to OFF', () => {
    const base = createInitialState();
    const market = base.markets[0];
    const row: PortfolioPositionRow = {
      key: `${market.id}:yes`,
      eventKey: market.id,
      eventName: 'Pelicans vs Pistons',
      outcomeName: 'Pistons',
      market,
      side: 'yes',
      qty: 400,
      availableToSell: 400,
      reservedSell: 0,
      avgPrice: 53.6,
      costExFee: 21440,
      feesPaid: 400,
      totalCost: 21840,
      markPrice: 52,
      marketValue: 20800,
      unrealizedPnl: -1040,
      unrealizedPnlPct: (-1040 / 21840) * 100,
      bestBid: 51,
      cashoutEstimate: 20000,
      cashoutFee: 400,
      cashoutContracts: 400,
      cashoutPartial: false,
      cashoutPnl: -1840,
      cashoutPnlPct: -8.4,
      payoutIfRight: 40000,
      profitIfRight: 18160,
      mostYouCanLose: 21840,
      isOpenForTrading: true,
      statusLabel: 'Open',
      closesAt: Date.now() + 3600_000,
      newestTs: Date.now(),
    };

    const html = renderToStaticMarkup(
      <SharePositionSheet
        open={true}
        onClose={() => {}}
        locale="en"
        copy={getPortfolioCopy('en')}
        row={row}
      />
    );

    expect(html).toContain('aria-checked="false"');
    expect(html).toContain('Show amounts');
    expect(html).toContain('esekoko');
    expect(html.includes('RWF 21,840')).toBe(false);
    expect(html.includes('1,040')).toBe(false);
    expect(html.includes(base.user.phone)).toBe(false);
    expect(html.includes(base.user.id)).toBe(false);
  });

  it('renders PortfolioView cleanly across en, fr, and rw with header balance and fee-inclusive cost', () => {
    const base = createInitialState();
    const openMarket = base.markets.find((m) => m.status === 'open') ?? base.markets[0];
    const stateWithPos = {
      ...base,
      positions: {
        [openMarket.id]: {
          marketId: openMarket.id,
          yes: 400,
          no: 0,
          yesCostTotal: 21440,
          noCostTotal: 0,
          yesFeeTotal: 400,
          noFeeTotal: 0,
          yesCostInclFee: 21840,
          noCostInclFee: 0,
        },
      },
    };

    const enHtml = renderToStaticMarkup(
      <PortfolioView
        state={stateWithPos}
        locale="en"
        onOpenMarket={() => {}}
        onCancelOrder={() => {}}
        onCashout={() => {}}
        onBrowseMarkets={() => {}}
      />
    );
    expect(enHtml).toContain('Portfolio');
    expect(enHtml).toContain('53.6');
    expect(enHtml).toContain('21,840');
    expect(enHtml).toContain('400');

    const frHtml = renderToStaticMarkup(
      <PortfolioView
        state={stateWithPos}
        locale="fr"
        onOpenMarket={() => {}}
        onCancelOrder={() => {}}
        onCashout={() => {}}
        onBrowseMarkets={() => {}}
      />
    );
    expect(frHtml).toContain('Portefeuille');
    expect(frHtml).toContain('En attente');

    const rwHtml = renderToStaticMarkup(
      <PortfolioView
        state={stateWithPos}
        locale="rw"
        onOpenMarket={() => {}}
        onCancelOrder={() => {}}
        onCashout={() => {}}
        onBrowseMarkets={() => {}}
      />
    );
    expect(rwHtml).toContain('Porotofoli');
    expect(rwHtml).toContain('Bitegereje');
  });
});
