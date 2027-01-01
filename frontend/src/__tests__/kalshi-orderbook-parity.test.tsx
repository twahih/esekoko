import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { KalshiOrderBookDrawer } from '../components/market/KalshiOrderBookDrawer';
import { UnifiedMarketChart } from '../components/market/UnifiedMarketChart';
import { UnifiedMarketHeader } from '../components/market/UnifiedMarketHeader';
import { UnifiedMatchupStrip } from '../components/market/UnifiedMatchupStrip';

const TEST_DIR = dirname(fileURLToPath(import.meta.url));

describe('Kalshi order book & unified market detail parity', () => {
  it('UnifiedMarketHeader shows Notification Bell + NBA action cluster and omits Share/Star', () => {
    const html = renderToStaticMarkup(
      <UnifiedMarketHeader
        logo={<div data-testid="logo">RPL</div>}
        backLabel="Rwanda Premier League"
        title="BUGESERA FC vs APR FC"
        subtitle="Rwanda Premier League"
        onBack={() => {}}
        onCalendarClick={() => {}}
        onChatClick={() => {}}
        onDownloadClick={() => {}}
        onAlertClick={() => {}}
        activeAlertCount={2}
        isWatched={false}
        onToggleWatch={() => {}}
        onLiveChatClick={() => {}}
      />
    );

    expect(html).toContain('BUGESERA FC vs APR FC');
    expect(html).toContain('Set price alert');
    expect(html).toContain('2');
    expect(html).toContain('Live chat');
    expect(html).toContain('Download snapshot');
    expect(html).toContain('Schedule &amp; timeline');
    expect(html).toContain('Community discussion');
    expect(/aria-label="Share|title="Share/i.test(html)).toBe(false);
    expect(/lucide-star|lucide-share-2|lucide-upload/i.test(html)).toBe(false);
  });

  it('KalshiOrderBookDrawer renders Order book | Graph | Recent trades tabs and Taker ladder math', () => {
    // YES bids at [42, 120] => Buy No ask = 58 RWF (qty 120)
    // NO bids at [55, 80] => Buy Yes ask = 45 RWF (qty 80)
    const html = renderToStaticMarkup(
      <KalshiOrderBookDrawer
        outcomeLabel="APR FC"
        locale="en"
        book={{
          yes: [
            [42, 120],
            [40, 200],
          ],
          no: [
            [55, 80],
            [52, 150],
          ],
        }}
        fullBook={{
          yes: [
            [42, 120],
            [40, 200],
            [35, 50],
          ],
          no: [
            [55, 80],
            [52, 150],
            [48, 70],
          ],
        }}
        history={[
          { ts: Date.UTC(2026, 11, 29, 10, 0), yes: 44 },
          { ts: Date.UTC(2026, 11, 29, 12, 0), yes: 45 },
        ]}
        currentProb={45}
        lastTradedPrice={45}
        volumeContracts={1234}
        openInterest={567}
        recentTrades={[
          {
            id: 't1',
            marketId: '1',
            createdAt: Date.UTC(2026, 11, 29, 12, 0),
            takerSide: 'yes',
            yesPrice: 45,
            qty: 10,
          },
        ]}
      />
    );

    expect(html).toContain('Order book');
    expect(html).toContain('Graph');
    expect(html).toContain('Recent trades (1)');
    expect(html).toContain('Buy Yes');
    expect(html).toContain('Taker');
    expect(html).toContain('Buy No');
    expect(html).toContain('45');
    expect(html).toContain('58');
    expect(html).toContain('120');
    expect(html).toContain('80');
    expect(html).toContain('Order book basics');
    expect(html).toContain('Order book settings');
  });

  it('KalshiOrderBookDrawer Graph tab displays last traded price, real Vol., Open int., and timeframe pills', () => {
    const html = renderToStaticMarkup(
      <KalshiOrderBookDrawer
        outcomeLabel="APR FC"
        locale="en"
        initialTab="graph"
        isLive
        book={{ yes: [[42, 120]], no: [[55, 80]] }}
        history={[
          { ts: Date.UTC(2026, 11, 29, 10, 0), yes: 44 },
          { ts: Date.UTC(2026, 11, 29, 12, 0), yes: 46 },
        ]}
        currentProb={46}
        lastTradedPrice={46}
        volumeContracts={1420}
        openInterest={610}
      />
    );

    expect(html).toContain('last traded');
    expect(html).toContain('1,420');
    expect(html).toContain('610');
    expect(html).toContain('LIVE');
    expect(html).toContain('1H');
    expect(html).toContain('3H');
    expect(html).toContain('6H');
    expect(html).toContain('1D');
    expect(html).toContain('1W');
    expect(html).toContain('1M');
    expect(html).toContain('ALL');
  });

  it('UnifiedMarketChart renders dot-legend and esekoko watermark without oversized midpoint block', () => {
    const html = renderToStaticMarkup(
      <UnifiedMarketChart
        locale="en"
        legendItems={[
          { id: 'apr', label: 'APR FC', value: 52, delta: 4, color: '#00A870' },
          { id: 'bugesera', label: 'BUGESERA FC', value: 48, delta: -4, color: '#3B82F6' },
        ]}
        series={[
          {
            id: 'apr',
            label: 'APR FC',
            color: '#00A870',
            points: [
              { ts: Date.UTC(2026, 11, 28, 10, 0), yes: 48 },
              { ts: Date.UTC(2026, 11, 29, 10, 0), yes: 52 },
            ],
          },
          {
            id: 'bugesera',
            label: 'BUGESERA FC',
            color: '#3B82F6',
            points: [
              { ts: Date.UTC(2026, 11, 28, 10, 0), yes: 52 },
              { ts: Date.UTC(2026, 11, 29, 10, 0), yes: 48 },
            ],
          },
        ]}
        timeframe="ALL"
        timeframes={['1D', '1W', '1M', 'ALL']}
        onChangeTimeframe={() => {}}
        volumeContent={<span>RWF 25,000 vol</span>}
      />
    );

    expect(html).toContain('APR FC');
    expect(html).toContain('BUGESERA FC');
    expect(html).toContain('52%');
    expect(html).toContain('48%');
    expect(html).toContain('esekoko');
    expect(html).toContain('RWF 25,000 vol');
    expect(html.includes('(midpoint)')).toBe(false);
  });

  it('UnifiedMatchupStrip supports both numeric (NBA) and string (RPL) scores', () => {
    const html = renderToStaticMarkup(
      <UnifiedMatchupStrip
        status="final"
        away={{ code: 'BUG', badge: <span>BUG</span>, score: '1' }}
        home={{ code: 'APR', badge: <span>APR</span>, score: 2 }}
        finalDateLabel="30 Dec 2026"
      />
    );
    expect(html).toContain('BUG');
    expect(html).toContain('APR');
    expect(html).toContain('1');
    expect(html).toContain('2');
    expect(html).toContain('FINAL');
  });

  it('NbaGameDetailView and MarketDetailView wire inline KalshiOrderBookDrawer and never dim chart lines via activeSeriesId', () => {
    const nbaSrc = readFileSync(
      resolve(TEST_DIR, '../components/nba/NbaGameDetailView.tsx'),
      'utf8'
    );
    const mdSrc = readFileSync(
      resolve(TEST_DIR, '../components/MarketDetailView.tsx'),
      'utf8'
    );

    expect(nbaSrc).toContain('UnifiedMarketHeader');
    expect(nbaSrc).toContain('UnifiedMatchupStrip');
    expect(nbaSrc).toContain('UnifiedMarketChart');
    expect(nbaSrc).toContain('KalshiOrderBookDrawer');
    expect(nbaSrc).toContain("useState<'away' | 'home' | null>(null)");
    expect(nbaSrc.includes('activeSeriesId=')).toBe(false);

    expect(mdSrc).toContain('UnifiedMarketHeader');
    expect(mdSrc).toContain('UnifiedMatchupStrip');
    expect(mdSrc).toContain('UnifiedMarketChart');
    expect(mdSrc).toContain('KalshiOrderBookDrawer');
    expect(mdSrc).toContain('useState<string | null>(null)');
    expect(mdSrc).toContain('getOutcomeRowLogoMeta');
    expect(mdSrc).toContain('size="md"');
    expect(mdSrc.includes('activeSeriesId=')).toBe(false);
  });
});
