import { describe, expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { createInitialState } from '../engine';
import { MockAdapter, MOCK_ADAPTER_SENTINEL } from '../api/adapters/mockAdapter';
import { MockAdapter as MockAdapterStub } from '../api/adapters/mockStub';
import { mapBackendMarket } from '../api/adapters/backendAdapter';
import { extractBackendStandings } from '../sports/nbaBackendBridge';
import { MarketDetailView } from '../components/MarketDetailView';
import { AuthView } from '../components/AuthView';
import { createExchangeServices } from '../api/services';
import type { BackendNbaStandingsResponse } from '../api/contracts';

describe('Part 2 pilot fixes', () => {
  it('parses flat and nested NBA standings tables with stats arrays and record strings', () => {
    const nestedPayload = {
      tables: [
        {
          name: 'NBA 2026 Standings',
          tables: [
            {
              conference: 'Eastern Conference',
              rows: [
                {
                  team: { name: 'Boston Celtics', abbreviation: 'BOS' },
                  stats: [
                    { name: 'wins', value: '22' },
                    { name: 'losses', value: '6' },
                    { name: 'streak', value: 'W4' },
                    { name: 'last_10', value: '8-2' },
                  ],
                },
                {
                  team: { short_name: 'New York Knicks', code: 'NYK' },
                  record: '18-10',
                  form: 'L1',
                  l10: '6-4',
                },
              ],
            },
            {
              conference: 'Western Conference',
              standings: [
                {
                  team: { name: 'Denver Nuggets', abbreviation: 'DEN' },
                  w: 20,
                  l: 8,
                  strk: 'W2',
                },
              ],
            },
          ],
        },
      ],
      last_updated: 1700000000,
      attribution: { text: 'Powered by SportScore', link: 'https://sportscore.com/', required: true },
    } as unknown as BackendNbaStandingsResponse;

    const east = extractBackendStandings(nestedPayload, 'East');
    expect(east.length).toBe(2);
    expect(east[0].code).toBe('BOS');
    expect(east[0].wins).toBe(22);
    expect(east[0].losses).toBe(6);
    expect(east[0].streak).toBe('W4');
    expect(east[0].last10).toBe('8-2');
    expect(east[1].code).toBe('NYK');
    expect(east[1].wins).toBe(18);
    expect(east[1].losses).toBe(10);

    const west = extractBackendStandings(nestedPayload, 'West');
    expect(west.length).toBe(1);
    expect(west[0].code).toBe('DEN');
    expect(west[0].wins).toBe(20);
    expect(west[0].losses).toBe(8);
    expect(west[0].streak).toBe('W2');
  });

  it('parses data.tables wrapped standings payloads cleanly', () => {
    const wrappedPayload = {
      data: {
        tables: [
          {
            name: 'Western Conference',
            teams: [{ team: { name: 'LA Lakers', abbreviation: 'LAL' }, wins: 17, losses: 11 }],
          },
        ],
      },
    } as unknown as BackendNbaStandingsResponse;

    const west = extractBackendStandings(wrappedPayload, 'West');
    expect(west.length).toBe(1);
    expect(west[0].code).toBe('LAL');
    expect(west[0].wins).toBe(17);
  });

  it('maps and displays human vs bot contract volume separately', () => {
    const mapped = mapBackendMarket({
      id: 42,
      event_id: null,
      category: 'Sports',
      title: 'Will APR FC win the league?',
      rules: 'Official league table',
      source: 'FERWAFA',
      closes_at: Math.floor(Date.now() / 1000) + 86400,
      open_at: Math.floor(Date.now() / 1000) - 86400,
      expected_publication_at: null,
      latest_determination_at: null,
      delay_policy: 'Follow official rules',
      revision_policy: 'First publication',
      cancellation_policy: 'Void if cancelled',
      void_due: 0,
      outcome: null,
      evidence: null,
      event_title: null,
      event_mutually_exclusive: false,
      status: 'open',
      volume: 1000,
      human_volume: 650,
      bot_volume: 350,
      last: 55,
      ask_yes: 56,
      ask_no: 45,
    });

    expect(mapped.volumeContracts).toBe(1000);
    expect(mapped.humanVolumeContracts).toBe(650);
    expect(mapped.botVolumeContracts).toBe(350);

    const state = createInitialState();
    const html = renderToStaticMarkup(
      <MarketDetailView
        market={mapped}
        state={state}
        locale="en"
        isWatched={false}
        onToggleWatch={() => {}}
        onShare={() => {}}
        onSelectMarket={() => {}}
        onOpenRelatedMarket={() => {}}
        onBack={() => {}}
        onTrade={() => {}}
        onOpenMobileTicket={() => {}}
      />
    );
    expect(html).toContain('650');
    expect(html).toContain('350 bot');
  });

  it('keeps KYC unverified until an Admin approves and audits rejections with reason', async () => {
    let state = createInitialState();
    const trader = state.accounts.find((a) => !a.isAdmin)!;
    const admin = state.accounts.find((a) => a.isAdmin)!;
    const adapter = new MockAdapter(() => state, (next) => {
      state = next;
    });

    // Sign in as trader
    state = { ...state, user: { ...state.user, ...trader, signedIn: true } };
    const initialMe = await adapter.getMe();
    expect(initialMe.data?.kyc_status).toBe('none');

    // Submit valid Rwandan National ID -> MUST be pending, never auto-verified
    const submitRes = await adapter.submitKyc({
      nationalId: '1199580012345678',
      birthDate: '1995-04-12',
    });
    expect(submitRes.ok).toBe(true);
    expect(submitRes.data?.status).toBe('pending');

    const pendingMe = await adapter.getMe();
    expect(pendingMe.data?.kyc_status).toBe('pending');

    // Switch to admin and inspect manual review queue
    state = { ...state, user: { ...state.user, ...admin, signedIn: true } };
    const overview = await adapter.adminOverview();
    const queued = overview.data?.kyc.find((k) => k.phone === trader.phone);
    expect(Boolean(queued)).toBe(true);

    // Reject first with reason and verify audit record & reset to none
    const rejectRes = await adapter.adminDecideKyc(queued!.id, 'reject', 'Blurry ID scan');
    expect(rejectRes.ok).toBe(true);
    const audit = await adapter.adminGetAudit();
    expect(
      Boolean(
        audit.data?.admin.some(
          (entry) =>
            entry.action === 'kyc-reject' && String(entry.details ?? '').includes('Blurry ID scan')
        )
      )
    ).toBe(true);

    state = { ...state, user: { ...state.user, ...trader, signedIn: true } };
    expect((await adapter.getMe()).data?.kyc_status).toBe('none');

    // Resubmit and approve via admin -> now verified
    await adapter.submitKyc({ nationalId: '1199580012345678', birthDate: '1995-04-12' });
    state = { ...state, user: { ...state.user, ...admin, signedIn: true } };
    const queuedAgain = (await adapter.adminOverview()).data?.kyc.find(
      (k) => k.phone === trader.phone
    );
    expect((await adapter.adminDecideKyc(queuedAgain!.id, 'approve')).ok).toBe(true);

    state = { ...state, user: { ...state.user, ...trader, signedIn: true } };
    expect((await adapter.getMe()).data?.kyc_status).toBe('verified');
  });

  it('defaults SportScore daily cap to 3000 and marks mock SMS responses as simulated', async () => {
    let state = createInitialState();
    const trader = state.accounts.find((a) => !a.isAdmin)!;
    state = { ...state, user: { ...state.user, ...trader, signedIn: true } };
    const adapter = new MockAdapter(() => state, (next) => {
      state = next;
    });

    expect(adapter.sentinel).toBe(MOCK_ADAPTER_SENTINEL);
    const smsRes = await adapter.startPhoneVerification();
    expect(smsRes.ok).toBe(true);
    expect(smsRes.data?.simulated).toBe(true);
    expect(smsRes.data?.provider).toBe('fake');

    const resetRes = await adapter.requestPasswordReset(trader.phone);
    expect(resetRes.ok).toBe(true);
    expect(resetRes.data?.simulated).toBe(true);

    const admin = state.accounts.find((a) => a.isAdmin)!;
    state = { ...state, user: { ...state.user, ...admin, signedIn: true } };
    const sources = await adapter.adminGetDataSources();
    const sportscore = sources.data?.instances.find((d) => d.source_key === 'sportscore');
    expect(sportscore?.request_limit).toBe(3000);
    expect(sources.data?.registry.sportscore.request_limits.requests_per_day).toBe(3000);
  });

  it('throws if the release-build mock stub is ever constructed', () => {
    let threw = false;
    try {
      new MockAdapterStub();
    } catch (err) {
      threw = /excluded from backend release builds/i.test(String(err));
    }
    expect(threw).toBe(true);
  });

  it('renders AuthView with mobile overflow protection classes', () => {
    const state = createInitialState();
    const services = createExchangeServices({ getState: () => state });
    const html = renderToStaticMarkup(
      <AuthView
        mode="signin"
        state={state}
        services={services}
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
    expect(html).toContain('overflow-x-hidden');
    expect(html).toContain('min-w-0');
  });
});
