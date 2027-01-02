import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AccountDrawer } from '../components/AccountDrawer';
import { AuthView } from '../components/AuthView';
import { DepositModal } from '../components/DepositModal';
import { MarketDetailView } from '../components/MarketDetailView';
import { WalletView } from '../components/WalletView';
import { createInitialState } from '../engine';
import type { ExchangeServices } from '../api/services';

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const INITIAL_STATE = createInitialState();
const SIGNED_IN_STATE = {
  ...INITIAL_STATE,
  user: {
    ...INITIAL_STATE.user,
    signedIn: true,
    id: 'u-resp-1',
    name: 'Aline Uwimana',
    phone: '+250788000111',
  },
};

const STUB_SERVICES = {
  core: {
    kind: 'mock',
    requestPasswordReset: async () => ({ ok: true, data: { simulated: true } }),
    confirmPasswordReset: async () => ({ ok: true }),
  },
} as unknown as ExchangeServices;

describe('A3 — Mobile and tablet responsiveness (360 / 390 / 414 / 768 / 1024 / 1280px)', () => {
  it('collapses the inline header nav to xl:flex and guards header/shell against horizontal overflow', () => {
    const appSrc = readFileSync(resolve(TEST_DIR, '../App.tsx'), 'utf-8');

    // Shell and header prevent horizontal blowout from children/tickers
    expect(appSrc.includes('flex min-h-screen min-w-0 flex-col overflow-x-clip')).toBe(true);
    expect(appSrc.includes('sticky top-0 z-40 overflow-x-clip')).toBe(true);

    // Inline desktop nav is hidden below xl (1280px) so 768px & 1024px headers do not overflow
    expect(appSrc.includes('hidden items-center gap-3.5 xl:flex xl:gap-4')).toBe(true);
    expect(appSrc.includes('<nav className="hidden items-center gap-5 md:flex">')).toBe(false);

    // Language & theme buttons move into the drawer below lg (1024px) when signed in
    expect(appSrc.includes("state.user.signedIn ? 'hidden lg:flex' : 'flex'")).toBe(true);

    // Footer stacks cleanly to 2 columns on tablet (768px) and 4 on lg+
    expect(appSrc.includes('grid grid-cols-2 gap-6 lg:grid-cols-4 lg:gap-8')).toBe(true);
    expect(appSrc.includes('grid grid-cols-4 gap-8')).toBe(false);

    // AccountDrawer social target is wired in App.tsx
    expect(appSrc.includes("else if (view === 'social')")).toBe(true);
  });

  it('exposes Markets and Social inside the tablet AccountDrawer popover below xl', () => {
    const html = renderToStaticMarkup(
      <AccountDrawer
        state={SIGNED_IN_STATE}
        availableCash={25000}
        unreadNotifCount={0}
        viewMode="prediction"
        locale="en"
        isDark
        onClose={() => {}}
        onNavigate={() => {}}
        onOpenDeposit={() => {}}
        onOpenNotifications={() => {}}
        onOpenAuth={() => {}}
        onToggleViewMode={() => {}}
        onSignOut={() => {}}
        onCycleLocale={() => {}}
        onToggleTheme={() => {}}
      />
    );

    expect(html.includes('xl:hidden')).toBe(true);
    expect(html.includes('Markets')).toBe(true);
    expect(html.includes('Social')).toBe(true);
  });

  it('uses 2-column quick-amount grids on narrow phones in WalletView and DepositModal', () => {
    const walletHtml = renderToStaticMarkup(
      <WalletView
        state={SIGNED_IN_STATE}
        locale="en"
        onDeposit={() => {}}
        onWithdraw={() => {}}
        onUpdateLimit={() => {}}
        onToggleBreak={() => {}}
        onResetDemo={() => {}}
      />
    );
    expect(walletHtml.includes('grid-cols-2 gap-2 sm:grid-cols-4')).toBe(true);

    // DepositModal renders the amount grid on step 2 after selecting a payment rail
    const depositSrc = readFileSync(
      resolve(TEST_DIR, '../components/DepositModal.tsx'),
      'utf-8'
    );
    expect(depositSrc.includes('grid grid-cols-2 gap-1.5 sm:grid-cols-4')).toBe(true);
    expect(typeof DepositModal).toBe('function');
  });

  it('uses responsive lifecycle step columns in MarketDetailView and overflow-safe AuthView', () => {
    const detailSrc = readFileSync(
      resolve(TEST_DIR, '../features/markets/detail/MarketRulesAccordions.tsx'),
      'utf-8'
    );
    expect(detailSrc.includes('grid grid-cols-2 gap-2 sm:grid-cols-5')).toBe(true);

    const authHtml = renderToStaticMarkup(
      <AuthView
        mode="signin"
        state={INITIAL_STATE}
        services={STUB_SERVICES}
        locale="en"
        isDark
        onChangeMode={() => {}}
        onSignIn={async () => ({ ok: true })}
        onSignUp={async () => ({ ok: true })}
        onSignOut={async () => {}}
        onQuickSwitchAccount={() => {}}
        onBackToMarkets={() => {}}
        onGoToPortfolio={() => {}}
      />
    );
    expect(authHtml.includes('overflow-x-hidden')).toBe(true);
    expect(authHtml.includes('min-w-0')).toBe(true);
    expect(authHtml.includes('flex-wrap')).toBe(true);

    // Ensure MarketDetailView remains importable without unused warning issues
    expect(typeof MarketDetailView).toBe('function');
  });
});
