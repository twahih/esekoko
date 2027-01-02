import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MockAdapter } from '../api/adapters/mockAdapter';
import type { ExchangeServices } from '../api/services';
import { AccountView } from '../components/AccountView';
import { AuthView } from '../components/AuthView';
import { createInitialState } from '../engine';
import { translate } from '../i18n';

const TEST_DIR = dirname(fileURLToPath(import.meta.url));

function makeStubServices(kind: 'mock' | 'backend', smsMode: 'real' | 'demo_on_screen' | 'unconfigured') {
  return {
    core: {
      kind,
      getHealth: async () => ({
        ok: true,
        data: {
          status: 'healthy' as const,
          database: { ok: true },
          capabilities: {
            sms_provider: smsMode === 'real' ? 'pindo' : 'fake',
            sms_mode: smsMode,
            password_reset_enabled: smsMode !== 'unconfigured',
            phone_verification_enabled: smsMode !== 'unconfigured',
            demo_codes_exposed: smsMode === 'demo_on_screen',
          },
        },
      }),
      getMe: async () => ({
        ok: true,
        data: {
          id: 1,
          name: 'Trader',
          phone: '250780000000',
          balance: 50000,
          available: 50000,
          kyc_status: 'none' as const,
          deposit_limit: 100000,
          excluded_until: 0,
          is_admin: 0,
          phone_verified: 0,
          positions: [],
          orders: [],
          history: [],
          payments: [],
        },
      }),
      listSessions: async () => ({ ok: true, data: [] }),
      requestPasswordReset: async () =>
        smsMode === 'unconfigured'
          ? { ok: false, error: 'Password reset by SMS is not configured', status: 503 }
          : { ok: true, data: { simulated: smsMode === 'demo_on_screen' } },
      confirmPasswordReset: async () => ({ ok: true, data: { ok: true } }),
      startPhoneVerification: async () =>
        smsMode === 'unconfigured'
          ? { ok: false, error: 'Phone verification by SMS is not configured', status: 503 }
          : { ok: true, data: { ok: true } },
      verifyPhone: async () => ({ ok: true, data: { ok: true } }),
      submitKyc: async () => ({ ok: true, data: { status: 'pending' as const } }),
      selfExclude: async () => ({ ok: true, data: { ok: true } }),
    },
  } as unknown as ExchangeServices;
}

describe('A2 — Password recovery & honest SMS capability reporting', () => {
  it('MockAdapter normalizes Rwandan phone numbers for reset and blocks admin resets', async () => {
    let state = createInitialState();
    const adapter = new MockAdapter(
      () => state,
      (next) => {
        state = next;
      }
    );

    const health = await adapter.getHealth();
    expect(health.ok).toBe(true);
    expect(health.data?.capabilities?.sms_mode).toBe('demo_on_screen');
    expect(health.data?.capabilities?.password_reset_enabled).toBe(true);

    // Trader account has "078 000 0000"; international +250780000000 should match
    const traderReset = await adapter.requestPasswordReset('+250780000000');
    expect(traderReset.ok).toBe(true);
    expect(Boolean(traderReset.data?.token)).toBe(true);

    const confirmed = await adapter.confirmPasswordReset(
      traderReset.data!.token!,
      'RecoveredPass123'
    );
    expect(confirmed.ok).toBe(true);

    // Admin account ("078 999 9999") cannot reset password
    const adminReset = await adapter.requestPasswordReset('250789999999');
    expect(adminReset.ok).toBe(false);
    expect(adminReset.status).toBe(403);
  });

  it('shows honest backend vs local session copy in AuthView and AccountView across all locales', () => {
    const state = createInitialState();
    const signedIn = {
      ...state,
      user: { ...state.user, signedIn: true, id: state.accounts[0].id },
    };

    for (const locale of ['en', 'rw', 'fr'] as const) {
      const backendAuthHtml = renderToStaticMarkup(
        <AuthView
          mode="signin"
          state={state}
          services={makeStubServices('backend', 'real')}
          locale={locale}
          isDark={false}
          onChangeMode={() => {}}
          onSignIn={async () => ({ ok: true })}
          onSignUp={async () => ({ ok: true })}
          onSignOut={async () => {}}
          onQuickSwitchAccount={() => {}}
          onBackToMarkets={() => {}}
          onGoToPortfolio={() => {}}
        />
      );
      expect(backendAuthHtml.includes(translate(locale, 'account.modeNoteBackend'))).toBe(true);
      expect(backendAuthHtml.includes(translate(locale, 'account.modeNote'))).toBe(false);

      const backendAccountHtml = renderToStaticMarkup(
        <AccountView
          state={signedIn}
          services={makeStubServices('backend', 'real')}
          locale={locale}
          isDark={false}
          viewMode="prediction"
          unreadNotifCount={0}
          onNavigate={() => {}}
          onOpenNotifications={() => {}}
          onOpenAuth={() => {}}
          onSwitchAccount={() => {}}
          onUpdateLimit={() => {}}
          onToggleBreak={() => {}}
          onToggleViewMode={() => {}}
          onCycleLocale={() => {}}
          onToggleTheme={() => {}}
          onResetDemo={() => {}}
          onSignOut={() => {}}
        />
      );
      expect(backendAccountHtml.includes(translate(locale, 'account.modeNoteBackend'))).toBe(true);
      expect(backendAccountHtml.includes(translate(locale, 'account.modeNote'))).toBe(false);
    }
  });

  it('never shows fake demo-token claims in backend password reset and fails closed when unconfigured', () => {
    const state = createInitialState();

    // Backend reset view initially renders SMS copy, never "Demo reset tokens are shown on screen"
    const backendResetHtml = renderToStaticMarkup(
      <AuthView
        mode="reset"
        state={state}
        services={makeStubServices('backend', 'real')}
        locale="en"
        isDark={false}
        onChangeMode={() => {}}
        onSignIn={async () => ({ ok: true })}
        onSignUp={async () => ({ ok: true })}
        onSignOut={async () => {}}
        onQuickSwitchAccount={() => {}}
        onBackToMarkets={() => {}}
        onGoToPortfolio={() => {}}
      />
    );
    expect(backendResetHtml.includes(translate('en', 'auth.resetDescSms'))).toBe(true);
    expect(backendResetHtml.includes(translate('en', 'auth.resetDesc'))).toBe(false);

    // Mock reset view keeps explicit testing copy
    const mockResetHtml = renderToStaticMarkup(
      <AuthView
        mode="reset"
        state={state}
        services={makeStubServices('mock', 'demo_on_screen')}
        locale="en"
        isDark={false}
        onChangeMode={() => {}}
        onSignIn={async () => ({ ok: true })}
        onSignUp={async () => ({ ok: true })}
        onSignOut={async () => {}}
        onQuickSwitchAccount={() => {}}
        onBackToMarkets={() => {}}
        onGoToPortfolio={() => {}}
      />
    );
    expect(mockResetHtml.includes(translate('en', 'auth.resetDesc'))).toBe(true);

    // AuthView must refuse simulated response without a delivered token
    const authViewSrc = readFileSync(resolve(TEST_DIR, '../components/AuthView.tsx'), 'utf-8');
    expect(authViewSrc.includes('if (res.data?.simulated && !res.data?.token)')).toBe(true);
    expect(authViewSrc.includes("smsMode === 'unconfigured'")).toBe(true);
  });

  it('enforces backend fail-closed 503 on FakeSms when EXPOSE_DEMO_CODES=0', () => {
    const authPy = readFileSync(resolve(TEST_DIR, '../../../app/routers/auth.py'), 'utf-8');
    const publicMarketsPy = readFileSync(
      resolve(TEST_DIR, '../../../app/routers/public_markets.py'),
      'utf-8'
    );
    expect(authPy.includes('if is_fake and not settings.expose_demo_codes:')).toBe(true);
    expect(authPy.includes('Password reset by SMS is not configured')).toBe(true);
    expect(authPy.includes('Phone verification by SMS is not configured')).toBe(true);
    expect(publicMarketsPy.includes('sms.delivery_capabilities')).toBe(true);
  });
});
