import { describe, expect, it } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { BackendMeResponse } from '../api/contracts';
import { applyBackendAccountSnapshot } from '../api/syncBackendState';
import { PortfolioView } from '../components/PortfolioView';
import { WalletView } from '../components/WalletView';
import { createInitialState } from '../engine';
import type { ExchangeState } from '../types';

describe('Portfolio & Wallet maturity audit', () => {
  it('hydrates depositedToday, kycStatus, and real payment rails from /api/me', () => {
    const base = createInitialState();
    const me = {
      id: 88,
      name: 'Audit Trader',
      phone: '250780000088',
      balance: 95_000,
      available: 90_000,
      kyc_status: 'pending',
      deposit_limit: 100_000,
      deposited_today: 25_000,
      excluded_until: 0,
      is_admin: 0,
      phone_verified: 1,
      positions: [],
      orders: [],
      history: [
        {
          id: 901,
          kind: 'deposit',
          amount: 25_000,
          created: 1_798_583_600,
        },
      ],
      payments: [
        {
          id: 1,
          direction: 'deposit',
          amount: 25_000,
          status: 'success',
          rail: 'airtel',
          account_hint: '250730000088',
          created: 1_798_583_600,
        },
      ],
    } as unknown as BackendMeResponse;

    const hydrated = applyBackendAccountSnapshot(base, me);
    expect(hydrated.user.depositedToday).toBe(25_000);
    expect(hydrated.user.kycStatus).toBe('pending');
    const dep = hydrated.ledger.find((e) => e.kind === 'deposit');
    expect(dep?.method).toBe('airtel');
    expect(dep?.accountHint).toBe('250730000088');
  });

  it('PortfolioView prevents equity double-counting, promotes Open orders, and avoids raw select controls', () => {
    const base = createInitialState();
    const market = {
      ...base.markets[0],
      id: '55',
      lastYesPrice: 60,
      askYes: 61,
      askNo: 42,
      closesAt: Date.now() + 7200_000,
      status: 'open' as const,
    };
    const state: ExchangeState = {
      ...base,
      markets: [market],
      user: {
        ...base.user,
        signedIn: true,
        balance: 90_000,
        kycStatus: 'verified',
      },
      positions: {
        '55': {
          marketId: '55',
          yes: 10,
          no: 0,
          yesCostTotal: 500,
          noCostTotal: 0,
        },
      },
      orders: [
        {
          id: 'ord-1',
          userId: base.user.id,
          marketId: '55',
          side: 'yes',
          price: 45,
          qty: 20,
          remaining: 20,
          status: 'open',
          createdAt: Date.now() - 30_000,
        },
      ],
      ledger: [
        {
          id: 'led-dep-1',
          kind: 'deposit',
          amount: 50_000,
          ref: 'deposit',
          createdAt: Date.now() - 60_000,
          method: 'momo',
        },
      ],
    };

    const htmlOpen = renderToStaticMarkup(
      <PortfolioView
        state={state}
        locale="en"
        initialTab="open"
        onOpenMarket={() => {}}
        onCancelOrder={() => {}}
        onCashout={() => {}}
        onBrowseMarkets={() => {}}
      />
    );

    // Positions = 10 * 60 = RWF 600; reserved = 20 * 46 = RWF 920; available = 90000 - 920 = RWF 89,080; total equity = RWF 90,600
    expect(htmlOpen).toContain('RWF 90,600');
    expect(htmlOpen).toContain('RWF 600');
    expect(htmlOpen).toContain('Open orders');
    expect(htmlOpen.includes('<select')).toBe(false);

    const htmlOrders = renderToStaticMarkup(
      <PortfolioView
        state={state}
        locale="en"
        initialTab="orders"
        onOpenMarket={() => {}}
        onCancelOrder={() => {}}
        onCashout={() => {}}
        onBrowseMarkets={() => {}}
      />
    );
    expect(htmlOrders).toContain('RWF 920');
    expect(htmlOrders).toContain('>Cancel<');
    expect(htmlOrders).toContain('RWF 89,080');

    const htmlActivity = renderToStaticMarkup(
      <PortfolioView
        state={state}
        locale="en"
        initialTab="history"
        onOpenMarket={() => {}}
        onCancelOrder={() => {}}
        onCashout={() => {}}
        onBrowseMarkets={() => {}}
      />
    );
    expect(htmlActivity).toContain('Export CSV');
    expect(htmlActivity).toContain('RWF 50,000');
  });

  it('PortfolioView disables cash-out when all contracts are locked in orders or market has closed', () => {
    const base = createInitialState();
    const openMarket = {
      ...base.markets[0],
      id: '71',
      lastYesPrice: 55,
      askNo: 46,
      closesAt: Date.now() + 7200_000,
      status: 'open' as const,
    };
    const expiredMarket = {
      ...base.markets[0],
      id: '72',
      lastYesPrice: 55,
      askNo: 46,
      closesAt: Date.now() - 3600_000,
      status: 'open' as const,
    };
    const state: ExchangeState = {
      ...base,
      markets: [openMarket, expiredMarket],
      user: { ...base.user, signedIn: true, balance: 50_000 },
      positions: {
        '71': { marketId: '71', yes: 10, no: 0, yesCostTotal: 500, noCostTotal: 0 },
        '72': { marketId: '72', yes: 10, no: 0, yesCostTotal: 500, noCostTotal: 0 },
      },
      // Lock all 10 YES shares of market 71 in resting opposite NO bids
      orders: [
        {
          id: 'ord-lock-all',
          userId: base.user.id,
          marketId: '71',
          side: 'no',
          price: 60,
          qty: 10,
          remaining: 10,
          status: 'open',
          createdAt: Date.now(),
        },
      ],
    };

    const html = renderToStaticMarkup(
      <PortfolioView
        state={state}
        locale="en"
        initialTab="open"
        onOpenMarket={() => {}}
        onCancelOrder={() => {}}
        onCashout={() => {}}
        onBrowseMarkets={() => {}}
      />
    );
    expect(html).toContain('0 ready to sell');
    expect(html).toContain('Locked in orders');
    expect(html).toContain('disabled=""');
  });

  it('WalletView renders 4-pillar cash overview, unified transfer history with real rails, and custom Bank popover', () => {
    const base = createInitialState();
    const state: ExchangeState = {
      ...base,
      user: {
        ...base.user,
        signedIn: true,
        balance: 40_000,
        depositedToday: 15_000,
        dailyDepositLimit: 100_000,
        kycStatus: 'pending',
      },
    };

    const html = renderToStaticMarkup(
      <WalletView
        state={state}
        locale="en"
        isBackendMode={true}
        payments={[
          {
            id: 12,
            direction: 'deposit',
            amount: 15_000,
            status: 'pending',
            rail: 'bank',
            account_hint: 'BK · ••1234',
            created: 1_798_583_600,
          },
          {
            id: 13,
            direction: 'withdrawal',
            amount: 5_000,
            status: 'success',
            rail: 'airtel',
            account_hint: '250730111222',
            created: 1_798_583_700,
          },
        ]}
        onRefreshPayment={async () => {}}
        onDeposit={() => {}}
        onWithdraw={() => {}}
        onUpdateLimit={() => {}}
        onToggleBreak={() => {}}
        onResetDemo={() => {}}
      />
    );

    expect(html).toContain('Total cash');
    expect(html).toContain('24h deposit limit');
    expect(html).toContain('BK · ••1234');
    expect(html).toContain('Airtel Money');
    expect(html).toContain('Pending');
    expect(html).toContain('Completed');
    expect(html).toContain('Refresh');
    expect(html.includes('<select')).toBe(false);
  });
});
