import { describe, expect, it } from 'bun:test';
import { HttpClient } from '../api/client/httpClient';
import { loadApiConfig } from '../api/config/apiConfig';
import { ControlApi } from '../control/controlApi';
import { parseControlRoute } from '../control/routes';

describe('M4 — Control Centre Users, Trading Supervision & Moderation contracts', () => {
  it('parses all M4 users, trading, and moderation sub-routes cleanly', () => {
    const usersHome = parseControlRoute('/control/users');
    expect(usersHome.domain).toBe('users');
    expect(usersHome.section).toBe(null);
    expect(usersHome.entityId).toBe(null);

    const usersKyc = parseControlRoute('/control/users/kyc');
    expect(usersKyc.domain).toBe('users');
    expect(usersKyc.section).toBe('kyc');
    expect(usersKyc.entityId).toBe(null);

    const userDossier = parseControlRoute('/control/users/19');
    expect(userDossier.domain).toBe('users');
    expect(userDossier.section).toBe(null);
    expect(userDossier.entityId).toBe('19');

    const tradingRisk = parseControlRoute('/control/trading', '?tab=risk');
    expect(tradingRisk.domain).toBe('trading');
    expect(tradingRisk.query.get('tab')).toBe('risk');

    const modQueue = parseControlRoute('/control/moderation');
    expect(modQueue.domain).toBe('moderation');
    expect(modQueue.section).toBe(null);

    const modSupport = parseControlRoute('/control/moderation/support');
    expect(modSupport.domain).toBe('moderation');
    expect(modSupport.section).toBe('support');

    const modAudit = parseControlRoute('/control/moderation/audit');
    expect(modAudit.domain).toBe('moderation');
    expect(modAudit.section).toBe('audit');
  });

  it('binds all M4 Users, KYC, Trading, Risk, Liquidity, Moderation, and Support endpoints with CSRF', async () => {
    const seen: Array<{ method: string; url: string; csrf: string | null }> = [];
    const mockFetch = async (input: string, init?: RequestInit): Promise<Response> => {
      const headers = new Headers(init?.headers);
      seen.push({
        method: init?.method ?? 'GET',
        url: input,
        csrf: headers.get('X-CSRF-Token'),
      });
      if (input.endsWith('/api/csrf')) {
        return new Response(JSON.stringify({ token: 'm4-csrf' }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          ok: true,
          items: [],
          page: { mode: 'cursor', limit: 25, returned: 0, has_more: false, next_cursor: null },
        }),
        { status: 200 }
      );
    };

    const api = new ControlApi(
      new HttpClient(loadApiConfig({ mode: 'backend', csrfEnabled: true }), mockFetch)
    );

    // Users & KYC
    await api.listUsersV2({ kyc_status: 'pending', limit: 25, include_total: true });
    await api.getUserDetail(19);
    await api.decideKyc(19, 'approve', 'ID verified');
    await api.setUserDepositLimit(19, { deposit_limit: 500_000, reason: 'Verified tier upgrade' });
    await api.suspendUser(19, { days: 7, reason: 'Temporary fraud investigation' });
    await api.assignAdminRole(19, { role: 'support', reason: 'Onboarding support lead' });

    // Trading, Risk & Liquidity
    await api.listOrders({ market_id: 42, status: 'open', is_bot: 0, limit: 25 });
    await api.listTrades({ market_id: 42, bot_only: false, limit: 25 });
    await api.getRiskOverview();
    await api.setRiskLimit({
      user_id: 19,
      market_id: 42,
      position_limit: 150,
      reason: 'Exposure cap enforcement',
    });
    await api.setEmergencyStop({ enabled: true, reason: 'Investigating abnormal fills' });
    await api.getLiquidityStatus();
    await api.configureLiquidityMarket({
      market_id: 42,
      fair_price: 50,
      spread: 6,
      size: 20,
      inventory_cap: 200,
      max_loss: 10_000,
    });
    await api.setLiquidityEnabled(false);

    // Moderation & Support
    await api.listModerationQueue();
    await api.hideSocialPost(7, 'Abusive language');
    await api.restoreSocialPost(7, 'Reviewed and cleared');
    await api.dismissSocialReport(3, 'No violation found');
    await api.suspendSocialUser(19, { reason: 'Repeated harassment', days: 7 });
    await api.listSupportMessages();
    await api.resolveSupportMessage(11, { status: 'resolved', admin_note: 'Account issue resolved' });
    await api.listModerationAudit({ limit: 25 });

    const pairs = seen.map((s) => `${s.method} ${s.url.split('?')[0]}`);
    expect(pairs).toContain('GET /api/admin/v2/users');
    expect(pairs).toContain('GET /api/admin/users/19');
    expect(pairs).toContain('POST /api/admin/kyc/19/approve');
    expect(pairs).toContain('POST /api/admin/users/19/limits');
    expect(pairs).toContain('POST /api/admin/users/19/suspend');
    expect(pairs).toContain('POST /api/admin/users/19/role');
    expect(pairs).toContain('GET /api/admin/orders');
    expect(pairs).toContain('GET /api/admin/trades');
    expect(pairs).toContain('GET /api/admin/risk');
    expect(pairs).toContain('POST /api/admin/risk/limits');
    expect(pairs).toContain('POST /api/admin/risk/emergency-stop');
    expect(pairs).toContain('GET /api/admin/liquidity');
    expect(pairs).toContain('POST /api/admin/liquidity/markets');
    expect(pairs).toContain('POST /api/admin/liquidity/enabled');
    expect(pairs).toContain('GET /api/admin/moderation/queue');
    expect(pairs).toContain('POST /api/admin/moderation/posts/7/hide');
    expect(pairs).toContain('POST /api/admin/moderation/posts/7/restore');
    expect(pairs).toContain('POST /api/admin/moderation/reports/3/dismiss');
    expect(pairs).toContain('POST /api/admin/moderation/users/19/suspend');
    expect(pairs).toContain('GET /api/admin/support/messages');
    expect(pairs).toContain('POST /api/admin/support/messages/11/resolve');
    expect(pairs).toContain('GET /api/admin/moderation/audit');

    const mutations = seen.filter((s) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(s.method));
    expect(mutations.length).toBe(13);
    for (const mut of mutations) {
      expect(mut.csrf).toBe('m4-csrf');
    }
  });
});
