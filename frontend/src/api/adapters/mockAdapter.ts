import {
  cancelUserOrder,
  depositPlayFunds,
  getAvailableCash,
  placeOrder as enginePlaceOrder,
  quoteBuy as engineQuoteBuy,
  quoteCashout as engineQuoteCashout,
  registerAccount,
  signInAccount,
  signOutAccount,
  withdrawPlayFunds,
} from '../../engine';
import type {
  AppNotification,
  Category,
  ExchangeState,
  Market,
  MarketEvent,
  MarketSuggestion,
  PaymentMethod,
  Side,
  SuggestionCategory,
  SuggestionStatus,
  TimeInForce,
} from '../../types';
import { groupMarketsToDisplayItems } from '../../utils/eventGrouping';
import { inferMarketFrequency, sortDisplayGroups } from '../../utils/marketDiscovery';
import { isMarketOpenForTrading } from '../../utils/marketPricing';
import type { MockScenario } from '../config/apiConfig';
import type {
  AdminRole,
  ApiResult,
  BackendAdjustment,
  BackendAdminAccount,
  BackendAutomationGate,
  BackendAutomationGatesResponse,
  BackendRplMatchesResponse,
  RwandaSourceRunResponse,
  BackendAdminAudit,
  BackendAdminDashboard,
  BackendAdminFinance,
  BackendAdminNbaMarket,
  BackendAdminOverview,
  BackendAdminRisk,
  BackendAdminSettings,
  BackendAdminUser,
  BackendAdminUserDetail,
  BackendApiKeyRecord,
  BackendAuditEntry,
  BackendClarification,
  BackendConfigResponse,
  BackendConnectorDefinition,
  BackendConnectorInstance,
  BackendConnectorProposal,
  BackendConnectorRun,
  BackendDataSourceDefinition,
  BackendDataSourceInstance,
  BackendDataSourceRun,
  BackendDataSourceSaveInput,
  BackendDetermination,
  BackendDispute,
  BackendEvidenceCaptureResult,
  BackendHealthResponse,
  BrowseMarketsPage,
  BrowseMarketsParams,
  BackendLiquidityMarket,
  BackendLiquidityStatus,
  BackendMarketSummary,
  BackendMeResponse,
  BackendNbaGameDetail,
  BackendNbaGamesResponse,
  BackendNbaStandingsResponse,
  BackendObservation,
  BackendPendingDetermination,
  BackendPortfolioResponse,
  BackendPublicationCalendarResponse,
  BackendWebhookRecord,
  BulkDeterminationApprovalItem,
  BulkGamePublishInput,
  BulkGamePublishResult,
  ConfigureLiquidityInput,
  CreateEventInput,
  CreateMarketDraftInput,
  ExchangeApiAdapter,
  ExtendedMarketStatus,
  ManualObservationCreateInput,
  MarketGovernanceDetail,
  NisrCpiRunInput,
  NisrCpiRunResult,
  PaginatedResult,
  PaginationParams,
  ProposeDeterminationInput,
  ProposeDeterminationResponse,
} from '../contracts';

interface MockOpsStore {
  kycStatusByUser: Record<string, 'none' | 'pending' | 'verified'>;
  kycQueue: Array<{ id: number; userId: string; name: string; phone: string; nid_last4: string }>;
  phoneVerifiedByUser: Record<string, boolean>;
  resetTokens: Record<string, { phone: string; expiresAt: number }>;
  excludedUntilByUser: Record<string, number>;
  adminRolesByUser: Record<string, AdminRole>;
  adminTotpEnabledByUser: Record<string, boolean>;
  adminSessionAccountId: string | null;
  pendingPayments: Array<{
    id: number;
    userId: string;
    direction: 'deposit' | 'withdrawal';
    amount: number;
    status: 'pending' | 'success' | 'failed';
  }>;
  marketStatuses: Record<string, ExtendedMarketStatus>;
  draftMarkets: BackendMarketSummary[];
  determinations: BackendDetermination[];
  disputes: BackendDispute[];
  adjustments: BackendAdjustment[];
  clarifications: BackendClarification[];
  audit: Record<string, BackendAuditEntry[]>;
  adminAudit: BackendAdminAudit['admin'];
  liquidityEnabled: boolean;
  liquidityBalance: number;
  liquidityMarkets: BackendLiquidityMarket[];
  emergencyStop: boolean;
  riskLimits: Array<{
    user_id: number;
    market_id: number;
    position_limit: number;
    reason: string;
    user_name: string;
    market_title: string;
  }>;
  connectorRegistry: BackendConnectorDefinition[];
  connectorInstances: BackendConnectorInstance[];
  connectorRuns: BackendConnectorRun[];
  connectorProposals: BackendConnectorProposal[];
  webhooks: BackendWebhookRecord[];
  apiKeys: BackendApiKeyRecord[];
  logosEnabled: boolean;
  nbaLivePositionLimit: number;
  dataSourceRegistry: Record<string, BackendDataSourceDefinition>;
  dataSources: BackendDataSourceInstance[];
  dataSourceRuns: BackendDataSourceRun[];
  nbaMarkets: BackendAdminNbaMarket[];
  evidencePayloads: Record<number, BackendEvidenceCaptureResult>;
  observations: BackendObservation[];
  automationGates: BackendAutomationGate[];
  nextId: number;
}

function numericIdFromString(s: string, fallback: number): number {
  const digits = s.replace(/\D/g, '');
  if (digits) return Number(digits.slice(-6)) || fallback;
  let hash = 0;
  for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) % 100_000;
  return hash || fallback;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const MOCK_ADAPTER_SENTINEL = '__ESEKOKO_MOCK_ADAPTER__';

export class MockAdapter implements ExchangeApiAdapter {
  readonly kind = 'mock' as const;
  readonly sentinel = MOCK_ADAPTER_SENTINEL;
  private getState: () => ExchangeState;
  private setState?: (next: ExchangeState) => void;
  private scenario: MockScenario = 'normal';
  private ops: MockOpsStore;

  constructor(getState: () => ExchangeState, setState?: (next: ExchangeState) => void) {
    this.getState = getState;
    this.setState = setState;
    const nowSec = Math.floor(Date.now() / 1000);
    this.ops = {
      kycStatusByUser: {
        demo_trader: 'none',
        admin_reviewer: 'none',
      },
      kycQueue: [
        {
          id: 901,
          userId: 'sample_applicant_1',
          name: 'Claire Mukamana (Demo)',
          phone: '250788111222',
          nid_last4: '4821',
        },
      ],
      phoneVerifiedByUser: {
        demo_trader: true,
        admin_reviewer: true,
      },
      resetTokens: {},
      excludedUntilByUser: {},
      adminRolesByUser: {
        admin_reviewer: 'owner',
      },
      adminTotpEnabledByUser: {
        admin_reviewer: false,
      },
      adminSessionAccountId: null,
      pendingPayments: [
        {
          id: 701,
          userId: 'demo_trader',
          direction: 'deposit',
          amount: 2500,
          status: 'pending',
        },
      ],
      marketStatuses: {},
      draftMarkets: [],
      determinations: [],
      disputes: [],
      adjustments: [],
      clarifications: [],
      audit: {},
      adminAudit: [
        {
          id: 1,
          actor_id: 2,
          action: 'system-boot',
          target_type: 'exchange',
          target_id: null,
          details: '{"mode":"play"}',
          created: nowSec - 86400 * 7,
          actor_name: 'System (simulated)',
        },
      ],
      liquidityEnabled: false,
      liquidityBalance: 2_500_000,
      liquidityMarkets: [],
      emergencyStop: false,
      riskLimits: [],
      connectorRegistry: [
        {
          id: 'generic_http_json',
          category: 'Data feed',
          name: 'Generic HTTP JSON Oracle',
          description: 'Fetches public official statistics JSON and extracts a numeric or boolean value via JSONPath.',
          status: 'verified',
          schema: [
            { key: 'url', label: 'Endpoint URL', type: 'url', required: true },
            { key: 'json_path', label: 'JSON path', type: 'text', required: true },
            { key: 'market_id', label: 'Target Market ID', type: 'number', required: true },
            { key: 'threshold', label: 'YES threshold', type: 'number', required: true },
          ],
          secret_fields: [],
        },
        {
          id: 'nisr_cpi',
          category: 'Official Rwanda stats',
          name: 'NISR CPI Feed',
          description: 'Tracks monthly urban Consumer Price Index publications from NISR.',
          status: 'unverified',
          schema: [
            { key: 'url', label: 'Feed URL', type: 'url', required: true },
            { key: 'api_key', label: 'Optional API key', type: 'secret', required: false },
          ],
          secret_fields: ['api_key'],
        },
        {
          id: 'mtn_momo_sandbox',
          category: 'Payments',
          name: 'MTN MoMo Collection',
          description: 'Play-money reference stub for MTN MoMo sandbox collection & disbursement.',
          status: 'planned',
          schema: [
            { key: 'environment', label: 'Environment', type: 'select', required: true, options: ['sandbox'] },
            { key: 'subscription_key', label: 'Subscription key', type: 'secret', required: false },
          ],
          secret_fields: ['subscription_key'],
        },
      ],
      connectorInstances: [
        {
          id: 501,
          type: 'generic_http_json',
          name: 'BNR FX Reference Poll (Demo)',
          enabled: true,
          config: {
            url: 'https://www.bnr.rw/api/exchange-rates/latest.json',
            json_path: 'rates.USD',
            market_id: 1,
            threshold: 1450,
          },
          last_run_at: nowSec - 1800,
          last_error: null,
          next_run_at: nowSec + 1800,
          created: nowSec - 86400 * 3,
          updated: nowSec - 1800,
        },
      ],
      connectorRuns: [
        {
          id: 601,
          connector_id: 501,
          status: 'success',
          started_at: nowSec - 1800,
          completed_at: nowSec - 1799,
          last_error: null,
          result: '{"observed":"1,428.50","proposed":"no"}',
        },
      ],
      connectorProposals: [],
      webhooks: [
        {
          id: 801,
          url: 'https://status.example.rw/hooks/esekoko',
          event_types: 'market.settled,determination.approved',
          enabled: true,
          created: nowSec - 86400 * 5,
        },
      ],
      apiKeys: [
        {
          id: 901,
          name: 'Kigali Research Read-Only (Demo)',
          prefix: 'esekoko_demo',
          scopes: 'markets:read',
          rate_limit: 60,
          enabled: true,
          created: nowSec - 86400 * 4,
          last_used_at: nowSec - 300,
        },
      ],
      logosEnabled: true,
      nbaLivePositionLimit: 100,
      dataSourceRegistry: {
        dummy: {
          key: 'dummy',
          name: 'Dummy source',
          version: '1',
          category: 'other',
          capabilities: ['observation'],
          schema: [
            { key: 'label', label: 'Label', type: 'text', required: true },
            { key: 'api_token', label: 'Demo secret', type: 'secret', required: false },
          ],
          secret_fields: ['api_token'],
          attribution: { text: '', link: '', required: false },
          request_limits: { requests_per_day: 1000, burst: 10 },
          default_refresh_seconds: 3600,
        },
        sportscore: {
          key: 'sportscore',
          name: 'SportScore Basketball',
          version: '1',
          category: 'sports',
          capabilities: ['fixtures', 'live', 'detail', 'standings'],
          schema: [
            {
              key: 'competition_slug',
              label: 'Competition slug',
              type: 'text',
              required: true,
            },
          ],
          secret_fields: [],
          attribution: {
            text: 'Powered by SportScore',
            link: 'https://sportscore.com/',
            required: true,
          },
          request_limits: { requests_per_day: 3000, burst: 10 },
          default_refresh_seconds: 21600,
        },
        nisr_cpi: {
          key: 'nisr_cpi',
          name: 'NISR Consumer Price Index (Urban YoY)',
          version: '1',
          category: 'macro',
          capabilities: ['observation', 'manual_trigger'],
          schema: [],
          secret_fields: [],
          attribution: { text: '', link: '', required: false },
          request_limits: { requests_per_day: 20, burst: 2 },
          default_refresh_seconds: 0,
        },
        rpl_official: {
          key: 'rpl_official',
          name: 'Rwanda Premier League Official (rwandapremierleague.rw)',
          version: '1',
          category: 'sports',
          capabilities: ['fixtures', 'standings', 'observation', 'manual_trigger'],
          schema: [],
          secret_fields: [],
          attribution: { text: '', link: '', required: false },
          request_limits: { requests_per_day: 60, burst: 2 },
          default_refresh_seconds: 0,
        },
        api_football: {
          key: 'api_football',
          name: 'API-Football Secondary Cross-Check (Flagged)',
          version: '1',
          category: 'sports',
          capabilities: ['fixtures'],
          schema: [],
          secret_fields: ['api_key'],
          attribution: { text: '', link: '', required: false },
          request_limits: { requests_per_day: 100, burst: 2 },
          default_refresh_seconds: 0,
        },
        bnr_fx: {
          key: 'bnr_fx',
          name: 'BNR Official Exchange Rate (Average USD/RWF)',
          version: '1',
          category: 'finance',
          capabilities: ['observation', 'manual_trigger'],
          schema: [],
          secret_fields: ['api_key'],
          attribution: { text: '', link: '', required: false },
          request_limits: { requests_per_day: 20, burst: 2 },
          default_refresh_seconds: 0,
        },
        bnr_cbr: {
          key: 'bnr_cbr',
          name: 'BNR Monetary Policy Committee (Central Bank Rate)',
          version: '1',
          category: 'finance',
          capabilities: ['observation', 'manual_trigger'],
          schema: [],
          secret_fields: [],
          attribution: { text: '', link: '', required: false },
          request_limits: { requests_per_day: 10, burst: 1 },
          default_refresh_seconds: 0,
        },
        open_meteo: {
          key: 'open_meteo',
          name: 'Open-Meteo Kigali & Meteo Rwanda Rainfall',
          version: '1',
          category: 'weather',
          capabilities: ['observation', 'manual_trigger'],
          schema: [],
          secret_fields: [],
          attribution: { text: 'Weather data by Open-Meteo.com', link: 'https://open-meteo.com/', required: false },
          request_limits: { requests_per_day: 120, burst: 4 },
          default_refresh_seconds: 0,
        },
        rse: {
          key: 'rse',
          name: 'Rwanda Stock Exchange (rse.rw)',
          version: '1',
          category: 'companies',
          capabilities: ['observation', 'manual_trigger'],
          schema: [],
          secret_fields: [],
          attribution: { text: '', link: '', required: false },
          request_limits: { requests_per_day: 30, burst: 2 },
          default_refresh_seconds: 0,
        },
        rdb: {
          key: 'rdb',
          name: 'Rwanda Development Board (Manual Investment Reports)',
          version: '1',
          category: 'companies',
          capabilities: ['observation', 'manual_trigger'],
          schema: [],
          secret_fields: [],
          attribution: { text: '', link: '', required: false },
          request_limits: { requests_per_day: 10, burst: 1 },
          default_refresh_seconds: 0,
        },
        worldbank: {
          key: 'worldbank',
          name: 'World Bank Open Data (Rwanda Annual Macro)',
          version: '1',
          category: 'macro',
          capabilities: ['observation', 'manual_trigger'],
          schema: [],
          secret_fields: [],
          attribution: {
            text: 'World Bank Open Data (CC BY 4.0)',
            link: 'https://data.worldbank.org/country/rwanda',
            required: true,
          },
          request_limits: { requests_per_day: 30, burst: 2 },
          default_refresh_seconds: 0,
        },
      },
      automationGates: [
        { source_key: 'nisr_cpi', auto_propose_enabled: false, manual_confirmations_count: 0, required_confirmations: 6, shadow_parity_days: 0, always_manual: false, consecutive_errors: 0, last_error: null, updated: nowSec, eligible_for_auto: false },
        { source_key: 'rpl_official', auto_propose_enabled: false, manual_confirmations_count: 0, required_confirmations: 20, shadow_parity_days: 0, always_manual: false, consecutive_errors: 0, last_error: null, updated: nowSec, eligible_for_auto: false },
        { source_key: 'bnr_fx', auto_propose_enabled: false, manual_confirmations_count: 0, required_confirmations: 10, shadow_parity_days: 0, always_manual: false, consecutive_errors: 0, last_error: null, updated: nowSec, eligible_for_auto: false },
        { source_key: 'open_meteo', auto_propose_enabled: false, manual_confirmations_count: 0, required_confirmations: 6, shadow_parity_days: 0, always_manual: false, consecutive_errors: 0, last_error: null, updated: nowSec, eligible_for_auto: false },
        { source_key: 'rse', auto_propose_enabled: false, manual_confirmations_count: 0, required_confirmations: 6, shadow_parity_days: 0, always_manual: false, consecutive_errors: 0, last_error: null, updated: nowSec, eligible_for_auto: false },
        { source_key: 'worldbank', auto_propose_enabled: false, manual_confirmations_count: 0, required_confirmations: 6, shadow_parity_days: 0, always_manual: false, consecutive_errors: 0, last_error: null, updated: nowSec, eligible_for_auto: false },
        { source_key: 'bnr_cbr', auto_propose_enabled: false, manual_confirmations_count: 0, required_confirmations: 999, shadow_parity_days: 0, always_manual: true, consecutive_errors: 0, last_error: null, updated: nowSec, eligible_for_auto: false },
        { source_key: 'rpl_champion', auto_propose_enabled: false, manual_confirmations_count: 0, required_confirmations: 999, shadow_parity_days: 0, always_manual: true, consecutive_errors: 0, last_error: null, updated: nowSec, eligible_for_auto: false },
      ],
      dataSources: [
        {
          id: 301,
          source_key: 'sportscore',
          name: 'SportScore NBA (Demo)',
          enabled: true,
          config: { competition_slug: 'national-basketball-association' },
          health: 'healthy',
          last_success: nowSec - 120,
          last_error: null,
          requests_used_today: 42,
          request_limit: 3000,
          next_run: nowSec + 20,
        },
      ],
      dataSourceRuns: [
        {
          id: 401,
          source_id: 301,
          job_type: 'live',
          started: nowSec - 120,
          ended: nowSec - 119,
          outcome: 'success',
          http_status: 200,
          requests_used: 1,
          records_changed: 3,
          error: null,
        },
      ],
      nbaMarkets: [
        {
          game_id: 1001,
          provider_ref: 'nba-lal-bos-demo',
          home_team_name: 'Boston Celtics',
          away_team_name: 'Los Angeles Lakers',
          home_score: 0,
          away_score: 0,
          status: 'upcoming',
          status_text: 'Scheduled',
          live_minute: null,
          start_time: nowSec + 3600 * 6,
          last_updated: nowSec - 120,
          market_id: 5001,
          market_status: 'draft',
          market_title: 'Will Boston Celtics defeat Los Angeles Lakers?',
          fair_price: null,
          publish_reason: 'Draft is ready to publish.',
          result_status: null,
          result_mismatch: false,
          rules_locked_for_review: false,
          void_due: false,
        },
        {
          game_id: 1002,
          provider_ref: 'nba-gsw-den-demo',
          home_team_name: 'Denver Nuggets',
          away_team_name: 'Golden State Warriors',
          home_score: 84,
          away_score: 79,
          status: 'live',
          status_text: 'Q3',
          live_minute: '04:12',
          start_time: nowSec - 3600,
          last_updated: nowSec - 15,
          market_id: 5002,
          market_status: 'open',
          market_title: 'Will Denver Nuggets defeat Golden State Warriors?',
          fair_price: 62,
          publish_reason: 'Published; the fair price can be changed.',
          result_status: null,
          result_mismatch: false,
          rules_locked_for_review: false,
          void_due: false,
        },
      ],
      evidencePayloads: {},
      observations: [],
      nextId: 1200,
    };

    const initial = getState();
    for (const m of initial.markets) {
      this.ops.marketStatuses[m.id] = m.status;
      this.ops.audit[m.id] = [
        {
          id: this.next(),
          action: 'created',
          from_status: null,
          to_status: m.status,
          actor_name: 'System (simulated)',
          created: nowSec - 86400 * 14,
          details: '{}',
        },
      ];
    }
    if (initial.markets[0]) {
      const m0 = initial.markets[0];
      this.ops.liquidityMarkets.push({
        market_id: numericIdFromString(m0.id, 1),
        user_id: 999,
        title: m0.title.en,
        fair_price: m0.lastYesPrice,
        spread: 6,
        size: 40,
        inventory_cap: 500,
        max_loss: 25_000,
        loss_used: 1_200,
        remaining_headroom: 23_800,
      });
    }
  }

  private next(): number {
    return ++this.ops.nextId;
  }

  setScenario(scenario: MockScenario): void {
    this.scenario = scenario;
  }

  getScenario(): MockScenario {
    return this.scenario;
  }

  private async gate<T>(): Promise<ApiResult<T> | null> {
    if (this.scenario === 'slow') {
      await delay(650);
    }
    if (this.scenario === 'error') {
      return {
        ok: false,
        error: 'Simulated mock API error (scenario: error). Switch scenario back to normal.',
        status: 503,
        source: 'mock',
        simulated: true,
      };
    }
    return null;
  }

  private ok<T>(data: T): ApiResult<T> {
    return { ok: true, data, source: 'mock', simulated: true };
  }

  private fail<T = never>(error: string, status = 400): ApiResult<T> {
    return { ok: false, error, status, source: 'mock', simulated: true };
  }

  private appendAudit(
    marketKey: string,
    action: string,
    fromStatus: string | null,
    toStatus: string | null,
    details: Record<string, unknown> = {}
  ) {
    const user = this.getState().user;
    if (!this.ops.audit[marketKey]) this.ops.audit[marketKey] = [];
    this.ops.audit[marketKey].unshift({
      id: this.next(),
      action,
      from_status: fromStatus,
      to_status: toStatus,
      actor_name: user.name,
      created: Math.floor(Date.now() / 1000),
      details: JSON.stringify(details),
    });
  }

  private appendAdminAudit(
    action: string,
    targetType: string,
    targetId: number | null,
    details: Record<string, unknown> = {}
  ) {
    const user = this.getState().user;
    this.ops.adminAudit.unshift({
      id: this.next(),
      actor_id: numericIdFromString(user.id, 1),
      action,
      target_type: targetType,
      target_id: targetId,
      details: JSON.stringify(details),
      created: Math.floor(Date.now() / 1000),
      actor_name: user.name,
    });
  }

  private resolveMarketKey(id: string | number): string {
    const str = String(id);
    const state = this.getState();
    const direct = state.markets.find((m) => m.id === str);
    if (direct) return direct.id;
    const byNum = state.markets.find((m) => String(numericIdFromString(m.id, -1)) === str);
    if (byNum) return byNum.id;
    return str;
  }

  private requireAdmin(): string | null {
    const user = this.getState().user;
    if (!user.signedIn || !user.isAdmin) return 'Admins only';
    return null;
  }

  syncStateSnapshot(): ExchangeState {
    return this.getState();
  }

  async getConfig(): Promise<ApiResult<BackendConfigResponse>> {
    const blocked = await this.gate<BackendConfigResponse>();
    if (blocked) return blocked;
    return this.ok({
      mode: 'play',
      fee: this.getState().feePerContract,
      licence: '',
      brand: {
        name: 'Esekoko',
        default_locale: 'rw',
        locales: ['rw', 'en', 'fr'],
        logo: { light: '/logo/lockup-light.svg', dark: '/logo/lockup-dark.svg' },
      },
      logos_enabled: this.ops.logosEnabled,
    });
  }

  async getHealth(): Promise<ApiResult<BackendHealthResponse>> {
    const blocked = await this.gate<BackendHealthResponse>();
    if (blocked) return blocked;
    return this.ok({
      status: 'healthy',
      database: { ok: true, mode: 'simulated-mock', markets: this.getState().markets.length },
      capabilities: {
        sms_provider: 'fake',
        sms_mode: 'demo_on_screen',
        password_reset_enabled: true,
        phone_verification_enabled: true,
        demo_codes_exposed: true,
      },
    });
  }

  async listMarkets(): Promise<ApiResult<Market[]>> {
    const blocked = await this.gate<Market[]>();
    if (blocked) return blocked;
    if (this.scenario === 'empty') return this.ok([]);
    return this.ok(this.getState().markets);
  }

  async browseMarkets(params: BrowseMarketsParams): Promise<ApiResult<BrowseMarketsPage>> {
    const blocked = await this.gate<BrowseMarketsPage>();
    if (blocked) return blocked;
    const limit = Math.max(1, Math.min(60, params.limit ?? 12));
    const offset = Math.max(0, params.offset ?? 0);
    if (this.scenario === 'empty') {
      return this.ok({ items: [], total: 0, limit, offset, hasMore: false });
    }
    const st = this.getState();
    const q = (params.q ?? '').trim().toLowerCase();
    const status = params.status ?? 'open';
    const category = params.category?.trim();
    const frequency = params.frequency ?? 'all';
    const filtered = st.markets.filter((m) => {
      if (category && category.toLowerCase() !== 'all' && m.category.toLowerCase() !== category.toLowerCase()) {
        return false;
      }
      if (params.hideSports && m.category.toLowerCase() === 'sports') return false;
      if (status === 'open' && !isMarketOpenForTrading(m)) return false;
      if (status === 'closed' && isMarketOpenForTrading(m)) return false;
      if (frequency !== 'all' && inferMarketFrequency(m) !== frequency) return false;
      if (!q) return true;
      const evTitle = m.eventTitle
        ? `${m.eventTitle.en} ${m.eventTitle.rw} ${m.eventTitle.fr}`.toLowerCase()
        : '';
      return (
        m.title.en.toLowerCase().includes(q) ||
        m.title.rw.toLowerCase().includes(q) ||
        m.title.fr.toLowerCase().includes(q) ||
        evTitle.includes(q) ||
        m.source.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q)
      );
    });
    const grouped = sortDisplayGroups(
      groupMarketsToDisplayItems(filtered, st.events),
      params.sort ?? 'trending',
      Boolean(params.reverse),
    );
    const slice = grouped.slice(offset, offset + limit);
    return this.ok({
      items: slice.map((g) => ({
        groupKey: g.key,
        event: g.event,
        markets: g.markets,
        primaryMarketId: g.primaryMarket.id,
        totalVolume: g.totalVolume,
      })),
      total: grouped.length,
      limit,
      offset,
      hasMore: offset + slice.length < grouped.length,
    });
  }

  async listEvents(): Promise<ApiResult<MarketEvent[]>> {
    const blocked = await this.gate<MarketEvent[]>();
    if (blocked) return blocked;
    if (this.scenario === 'empty') return this.ok([]);
    return this.ok(this.getState().events);
  }

  async getMarketDetail(marketId: string): Promise<ApiResult<MarketGovernanceDetail>> {
    const blocked = await this.gate<MarketGovernanceDetail>();
    if (blocked) return blocked;
    const key = this.resolveMarketKey(marketId);
    const m = this.getState().markets.find((item) => item.id === key);
    if (!m) {
      const draft = this.ops.draftMarkets.find((d) => String(d.id) === String(marketId));
      if (!draft) return this.fail('No such market', 404);
      return this.ok({
        marketId: String(draft.id),
        status: draft.status,
        outcome: draft.outcome,
        evidence: draft.evidence,
        voidDue: false,
        openAt: draft.open_at || null,
        expectedPublicationAt: draft.expected_publication_at,
        latestDeterminationAt: draft.latest_determination_at,
        delayPolicy: draft.delay_policy,
        revisionPolicy: draft.revision_policy,
        cancellationPolicy: draft.cancellation_policy,
        determination: null,
        disputes: [],
        adjustments: [],
        clarifications: [],
        audit: this.ops.audit[String(draft.id)] ?? [],
      });
    }
    const numId = numericIdFromString(key, 1);
    const status = this.ops.marketStatuses[key] ?? m.status;
    const det =
      this.ops.determinations
        .filter((d) => d.market_id === numId)
        .sort((a, b) => b.id - a.id)[0] ?? null;
    return this.ok({
      marketId: key,
      status,
      outcome: det?.status === 'settled' ? det.outcome : null,
      evidence: det?.evidence_copy ?? null,
      voidDue: false,
      openAt: null,
      expectedPublicationAt: m.closesAt + 2 * 86400_000,
      latestDeterminationAt: m.latestDeterminationAt,
      delayPolicy: m.delayPolicy,
      revisionPolicy: m.revisionPolicy,
      cancellationPolicy: m.cancellationPolicy,
      determination: det,
      viewerHasTraded: true,
      viewerDisputed: this.ops.disputes.some(
        (d) =>
          d.market_id === numId &&
          d.user_id === numericIdFromString(this.getState().user.id, 1)
      ),
      canDispute:
        this.getState().user.signedIn &&
        (status === 'determined' || status === 'disputed') &&
        Boolean(det && (det.status === 'approved' || det.status === 'disputed')),
      disputes: this.ops.disputes.filter((d) => d.market_id === numId),
      adjustments: this.ops.adjustments.filter((a) => a.market_id === numId),
      clarifications: this.ops.clarifications.filter((c) => c.market_id === numId),
      audit: this.ops.audit[key] ?? [],
    });
  }

  async register(input: { name: string; phone: string; password: string; adult: boolean }) {
    const blocked = await this.gate<{ ok: true }>();
    if (blocked) return blocked;
    if (!input.adult) return this.fail('You must be 18 or older');
    if (input.password.length < 8) return this.fail('Password must be at least 8 characters');
    const res = registerAccount(this.getState(), input.name, input.phone, input.password);
    if (!res.ok) return this.fail(res.error ?? 'Registration failed');
    this.setState?.(res.state);
    return this.ok({ ok: true as const });
  }

  async login(input: { phone: string; password: string }) {
    const blocked = await this.gate<{ ok: true }>();
    if (blocked) return blocked;
    const normalized = input.phone.replace(/\s+/g, '');
    const targetAcct = this.getState().accounts.find(
      (a) => a.phone.replace(/\s+/g, '') === normalized
    );
    if (targetAcct?.isAdmin && targetAcct.password === input.password) {
      return this.fail('Admin accounts must use the admin login', 403);
    }
    const res = signInAccount(this.getState(), input.phone, input.password);
    if (!res.ok) return this.fail(res.error ?? 'Invalid credentials', 401);
    this.setState?.(res.state);
    return this.ok({ ok: true as const });
  }

  async logout() {
    const blocked = await this.gate<{ ok: true }>();
    if (blocked) return blocked;
    this.ops.adminSessionAccountId = null;
    this.setState?.(signOutAccount(this.getState()));
    return this.ok({ ok: true as const });
  }

  async getMe(): Promise<ApiResult<BackendMeResponse>> {
    const blocked = await this.gate<BackendMeResponse>();
    if (blocked) return blocked;
    const s = this.getState();
    if (!s.user.signedIn) return this.fail('Authentication required', 401);
    const uidNum = numericIdFromString(s.user.id, 1);
    return this.ok({
      id: uidNum,
      name: s.user.name,
      phone: s.user.phone,
      balance: s.user.balance,
      available: getAvailableCash(s),
      kyc_status: this.ops.kycStatusByUser[s.user.id] ?? 'none',
      deposit_limit: s.user.dailyDepositLimit,
      excluded_until: this.ops.excludedUntilByUser[s.user.id] ?? 0,
      is_admin: s.user.isAdmin,
      admin_role: s.user.isAdmin ? (this.ops.adminRolesByUser[s.user.id] ?? 'owner') : undefined,
      phone_verified: Boolean(this.ops.phoneVerifiedByUser[s.user.id]),
      positions: Object.values(s.positions).map((p) => ({
        user_id: uidNum,
        market_id: numericIdFromString(p.marketId, 1),
        yes: p.yes,
        no: p.no,
        title: s.markets.find((m) => m.id === p.marketId)?.title.en ?? p.marketId,
      })),
      orders: s.orders
        .filter((o) => o.userId === s.user.id && o.status === 'open')
        .map((o) => ({
          id: numericIdFromString(o.id, 1),
          market_id: numericIdFromString(o.marketId, 1),
          side: o.side,
          price: o.price,
          remaining: o.remaining,
          title: s.markets.find((m) => m.id === o.marketId)?.title.en ?? o.marketId,
        })),
      history: s.ledger.slice(0, 40).map((l) => ({
        amount: l.amount,
        kind: l.kind,
        created: Math.floor(l.createdAt / 1000),
      })),
      payments: this.ops.pendingPayments
        .filter((p) => p.userId === s.user.id)
        .map(({ id, direction, amount, status }) => ({ id, direction, amount, status })),
    });
  }

  async getPortfolio(): Promise<ApiResult<BackendPortfolioResponse>> {
    const blocked = await this.gate<BackendPortfolioResponse>();
    if (blocked) return blocked;
    const s = this.getState();
    if (!s.user.signedIn) return this.fail('Authentication required', 401);
    const available = getAvailableCash(s);
    let markTotal = 0;
    const positions = Object.values(s.positions)
      .filter((p) => p.yes > 0 || p.no > 0)
      .map((p) => {
        const m = s.markets.find((item) => item.id === p.marketId);
        const last = m?.lastYesPrice ?? 50;
        const markValue = p.yes * last + p.no * (100 - last);
        markTotal += markValue;
        const numId = numericIdFromString(p.marketId, 1);
        return {
          id: numId,
          event_id: m?.eventId ? numericIdFromString(m.eventId, 1) : null,
          category: m?.category ?? ('Economy' as Category),
          title: m?.title.en ?? p.marketId,
          rules: m?.rules.en ?? '',
          source: m?.source ?? '',
          closes_at: Math.floor((m?.closesAt ?? Date.now()) / 1000),
          open_at: 0,
          expected_publication_at: null,
          latest_determination_at: Math.floor((m?.latestDeterminationAt ?? Date.now()) / 1000),
          delay_policy: m?.delayPolicy ?? '',
          revision_policy: m?.revisionPolicy ?? '',
          cancellation_policy: m?.cancellationPolicy ?? '',
          void_due: 0,
          outcome: null,
          evidence: null,
          event_title: null,
          event_mutually_exclusive: false,
          status: m?.status ?? ('open' as ExtendedMarketStatus),
          volume: m?.volumeContracts ?? 0,
          last,
          ask_yes: last,
          ask_no: 100 - last,
          yes: p.yes,
          no: p.no,
          chance: last,
          mark_value: markValue,
          cashout:
            p.yes > 0 || p.no > 0
              ? {
                  contracts: Math.max(p.yes, p.no),
                  receive: Math.max(0, markValue - Math.max(p.yes, p.no)),
                }
              : null,
        };
      });

    const orders = s.orders
      .filter((o) => o.userId === s.user.id && o.status === 'open')
      .map((o) => {
        const m = s.markets.find((item) => item.id === o.marketId);
        return {
          id: numericIdFromString(o.id, 1),
          market_id: numericIdFromString(o.marketId, 1),
          side: o.side,
          price: o.price,
          remaining: o.remaining,
          created: Math.floor(o.createdAt / 1000),
          title: m?.title.en ?? o.marketId,
          market_status: m?.status ?? 'open',
        };
      });

    return this.ok({
      balance: s.user.balance,
      available,
      value: s.user.balance + markTotal,
      profit_loss: 0,
      positions,
      orders,
      settled: [],
    });
  }

  async startPhoneVerification() {
    const blocked = await this.gate<{
      ok: boolean;
      code?: string;
      provider?: string;
      simulated?: boolean;
    }>();
    if (blocked) return blocked;
    if (!this.getState().user.signedIn) return this.fail('Authentication required', 401);
    return this.ok({ ok: true, code: '123456', provider: 'fake', simulated: true });
  }

  async verifyPhone(code: string) {
    const blocked = await this.gate<{ ok: boolean }>();
    if (blocked) return blocked;
    const s = this.getState();
    if (!s.user.signedIn) return this.fail('Authentication required', 401);
    if (code.trim() !== '123456') {
      return this.fail('Invalid verification code (demo uses 123456)', 400);
    }
    this.ops.phoneVerifiedByUser[s.user.id] = true;
    return this.ok({ ok: true });
  }

  async requestPasswordReset(phone: string) {
    const blocked = await this.gate<{
      ok: boolean;
      token?: string;
      provider?: string;
      simulated?: boolean;
    }>();
    if (blocked) return blocked;
    const toDigits = (raw: string) => {
      let digits = raw.replace(/\D/g, '');
      if (digits.startsWith('0')) digits = `25${digits}`;
      return digits;
    };
    const targetDigits = toDigits(phone);
    const match = this.getState().accounts.find(
      (a) =>
        a.phone.replace(/\s+/g, '') === phone.replace(/\s+/g, '') ||
        (targetDigits.length >= 9 && toDigits(a.phone) === targetDigits)
    );
    if (!match) return this.fail('No account found for that phone number', 404);
    if (match.isAdmin) return this.fail('Admin accounts cannot use password reset', 403);
    const randA = Math.floor(10000000 + Math.random() * 89999999);
    const randB = Math.floor(10000000 + Math.random() * 89999999);
    const token = `RST-${randA}-${randB}`;
    this.ops.resetTokens[token] = {
      phone: match.phone,
      expiresAt: Date.now() + 15 * 60_000,
    };
    return this.ok({ ok: true, token, provider: 'fake', simulated: true });
  }

  async confirmPasswordReset(token: string, password: string) {
    const blocked = await this.gate<{ ok: boolean }>();
    if (blocked) return blocked;
    if (password.length < 8) return this.fail('Password must be at least 8 characters');
    const record = this.ops.resetTokens[token.trim()];
    if (!record || record.expiresAt < Date.now()) {
      return this.fail('Reset token invalid or expired', 400);
    }
    delete this.ops.resetTokens[token.trim()];
    const s = this.getState();
    const updatedAccounts = s.accounts.map((a) =>
      a.phone === record.phone ? { ...a, password } : a
    );
    this.setState?.({ ...s, accounts: updatedAccounts });
    return this.ok({ ok: true });
  }

  async submitKyc(input: { nationalId: string; birthDate: string }) {
    const blocked = await this.gate<{ status: 'pending' | 'verified' }>();
    if (blocked) return blocked;
    const nid = input.nationalId.replace(/\s+/g, '');
    if (!/^\d{16}$/.test(nid)) {
      return this.fail('Enter a valid 16-digit Rwandan National ID');
    }
    const birthYear = Number(input.birthDate.slice(0, 4));
    if (!birthYear || Number(nid.slice(1, 5)) !== birthYear) {
      return this.fail('ID number and birth date do not match');
    }
    const s = this.getState();
    this.ops.kycStatusByUser[s.user.id] = 'pending';
    this.ops.kycQueue.push({
      id: this.next(),
      userId: s.user.id,
      name: s.user.name,
      phone: s.user.phone,
      nid_last4: nid.slice(-4),
    });
    return this.ok({ status: 'pending' as const });
  }

  async setDepositLimit(amount: number) {
    const blocked = await this.gate<{ ok: true }>();
    if (blocked) return blocked;
    const s = this.getState();
    if (amount > s.user.dailyDepositLimit) {
      return this.fail('You can lower your limit here. Ask support to raise it.');
    }
    this.setState?.({ ...s, user: { ...s.user, dailyDepositLimit: amount } });
    return this.ok({ ok: true as const });
  }

  async selfExclude(days: number) {
    const blocked = await this.gate<{ ok: true }>();
    if (blocked) return blocked;
    if (days < 1 || days > 3650) return this.fail('Choose between 1 and 3650 days');
    const s = this.getState();
    const until = Math.floor(Date.now() / 1000) + days * 86400;
    this.ops.excludedUntilByUser[s.user.id] = Math.max(
      this.ops.excludedUntilByUser[s.user.id] ?? 0,
      until
    );
    this.setState?.({ ...s, user: { ...s.user, onBreak: true } });
    return this.ok({ ok: true as const });
  }

  async quoteBuy(input: { marketId: string; side: Side; amount: number; maxPrice: number }) {
    const blocked = await this.gate<ReturnType<typeof engineQuoteBuy>>();
    if (blocked) return blocked;
    return this.ok(
      engineQuoteBuy(this.getState(), input.marketId, input.side, input.amount, input.maxPrice)
    );
  }

  async quoteCashout(input: { marketId: string; side: Side; qty: number }) {
    const blocked = await this.gate<ReturnType<typeof engineQuoteCashout>>();
    if (blocked) return blocked;
    return this.ok(engineQuoteCashout(this.getState(), input.marketId, input.side, input.qty));
  }

  async placeOrder(input: {
    marketId: string;
    side: Side;
    price: number;
    qty: number;
    tif?: TimeInForce | 'fok';
    postOnly?: boolean;
    contractType?: string;
    legs?: unknown[];
  }) {
    const blocked = await this.gate<ReturnType<typeof enginePlaceOrder>>();
    if (blocked) return blocked;
    if (!this.getState().user.signedIn) return this.fail('Authentication required', 401);
    if (input.contractType && !['moneyline', 'binary'].includes(input.contractType.toLowerCase())) {
      return this.fail(
        `Contract type '${input.contractType}' is coming soon; only moneyline contracts are active.`,
        501
      );
    }
    if (input.legs && input.legs.length > 0) {
      return this.fail('Combo orders are coming soon.', 501);
    }
    if (input.postOnly) {
      return this.fail('Post-only orders are coming soon.', 501);
    }
    if (input.tif === 'fok') {
      return this.fail('Fill-or-kill (FOK) orders are coming soon.', 501);
    }
    if (this.ops.emergencyStop) {
      return this.fail('Trading is temporarily halted by emergency risk control', 503);
    }
    const res = enginePlaceOrder(
      this.getState(),
      input.marketId,
      input.side,
      input.price,
      input.qty,
      input.tif ?? 'gtc'
    );
    if (res.ok) this.setState?.(res.state);
    return res.ok ? this.ok(res) : this.fail(res.error ?? 'Order rejected');
  }

  async quickBet(input: { marketId: string; side: Side; amount: number; maxPrice: number }) {
    const blocked = await this.gate<ReturnType<typeof enginePlaceOrder>>();
    if (blocked) return blocked;
    if (!this.getState().user.signedIn) return this.fail('Authentication required', 401);
    if (this.ops.emergencyStop) {
      return this.fail('Trading is temporarily halted by emergency risk control', 503);
    }
    const q = engineQuoteBuy(
      this.getState(),
      input.marketId,
      input.side,
      input.amount,
      input.maxPrice
    );
    if (q.contracts <= 0) return this.fail('No contracts available at or below your max price');
    const res = enginePlaceOrder(
      this.getState(),
      input.marketId,
      input.side,
      input.maxPrice,
      q.contracts,
      'ioc'
    );
    if (res.ok) this.setState?.(res.state);
    return res.ok ? this.ok(res) : this.fail(res.error ?? 'Quick bet failed');
  }

  async cashout(input: { marketId: string; side: Side; qty: number }) {
    const blocked = await this.gate<ReturnType<typeof enginePlaceOrder>>();
    if (blocked) return blocked;
    if (!this.getState().user.signedIn) return this.fail('Authentication required', 401);
    const other: Side = input.side === 'yes' ? 'no' : 'yes';
    const res = enginePlaceOrder(this.getState(), input.marketId, other, 99, input.qty, 'ioc');
    if (res.ok) this.setState?.(res.state);
    return res.ok ? this.ok(res) : this.fail(res.error ?? 'Cashout failed');
  }

  async cancelOrder(orderId: string) {
    const blocked = await this.gate<{ ok: true }>();
    if (blocked) return blocked;
    if (!this.getState().user.signedIn) return this.fail('Authentication required', 401);
    this.setState?.(cancelUserOrder(this.getState(), orderId));
    return this.ok({ ok: true as const });
  }

  async deposit(input: { amount: number; method: PaymentMethod; accountHint?: string }) {
    const blocked = await this.gate<{ id: number; status: 'pending' | 'success' | 'failed' }>();
    if (blocked) return blocked;
    if (input.method !== 'momo') {
      return this.fail(`Payment method '${input.method}' is coming soon; only MTN MoMo is supported.`, 501);
    }
    if (!this.getState().user.signedIn) return this.fail('Authentication required', 401);
    const res = depositPlayFunds(this.getState(), input.amount, input.method, input.accountHint);
    if (!res.ok) return this.fail(res.error ?? 'Deposit failed');
    this.setState?.(res.state);
    return this.ok({ id: this.next(), status: 'success' as const });
  }

  async withdraw(input: { amount: number; method: PaymentMethod; accountHint?: string }) {
    const blocked = await this.gate<{ id: number; status: 'pending' | 'success' | 'failed' }>();
    if (blocked) return blocked;
    if (input.method !== 'momo') {
      return this.fail(`Payment method '${input.method}' is coming soon; only MTN MoMo is supported.`, 501);
    }
    if (!this.getState().user.signedIn) return this.fail('Authentication required', 401);
    const res = withdrawPlayFunds(this.getState(), input.amount, input.method, input.accountHint);
    if (!res.ok) return this.fail(res.error ?? 'Withdraw failed');
    this.setState?.(res.state);
    return this.ok({ id: this.next(), status: 'success' as const });
  }

  async refreshPayment(paymentId: number | string) {
    const blocked = await this.gate<{ status: 'pending' | 'success' | 'failed' }>();
    if (blocked) return blocked;
    if (!this.getState().user.signedIn) return this.fail('Authentication required', 401);
    const p = this.ops.pendingPayments.find((item) => item.id === Number(paymentId));
    if (!p) return this.fail('No such payment', 404);
    p.status = 'success';
    return this.ok({ status: 'success' as const });
  }

  async fileDispute(marketId: string, reason: string) {
    const blocked = await this.gate<{ id: number; status: 'disputed' }>();
    if (blocked) return blocked;
    if (!this.getState().user.signedIn) return this.fail('Authentication required', 401);
    if (reason.trim().length < 10) return this.fail('Please provide at least 10 characters');
    const key = this.resolveMarketKey(marketId);
    const numId = numericIdFromString(key, 1);
    const det = this.ops.determinations.find(
      (d) => d.market_id === numId && (d.status === 'approved' || d.status === 'disputed')
    );
    if (!det) return this.fail('No determination is open for dispute', 409);
    const dispute: BackendDispute = {
      id: this.next(),
      market_id: numId,
      determination_id: det.id,
      user_id: numericIdFromString(this.getState().user.id, 1),
      user_name: this.getState().user.name,
      reason: reason.trim(),
      status: 'open',
      created: Math.floor(Date.now() / 1000),
      resolved_by: null,
      resolved_at: null,
    };
    this.ops.disputes.unshift(dispute);
    det.status = 'disputed';
    this.ops.marketStatuses[key] = 'disputed';
    this.appendAudit(key, 'determination-disputed', 'determined', 'disputed', {
      dispute_id: dispute.id,
    });
    return this.ok({ id: dispute.id, status: 'disputed' as const });
  }

  async adminLogin(input: { phone: string; password: string; totpCode?: string }) {
    const blocked = await this.gate<{ ok: boolean; role: AdminRole }>();
    if (blocked) return blocked;
    const normalized = input.phone.replace(/\s+/g, '');
    const acct = this.getState().accounts.find(
      (a) => a.phone.replace(/\s+/g, '') === normalized && a.isAdmin
    );
    if (!acct || acct.password !== input.password) {
      return this.fail('Invalid admin credentials', 401);
    }
    if (this.ops.adminTotpEnabledByUser[acct.id] && (!input.totpCode || !/^\d{6}$/.test(input.totpCode))) {
      return this.fail('Valid 6-digit TOTP code required', 401);
    }
    const res = signInAccount(this.getState(), input.phone, input.password);
    if (!res.ok) return this.fail(res.error ?? 'Admin sign-in failed', 401);
    this.ops.adminSessionAccountId = acct.id;
    this.setState?.(res.state);
    const role = this.ops.adminRolesByUser[acct.id] ?? 'owner';
    this.appendAdminAudit('admin-login', 'admin', numericIdFromString(acct.id, 1), { role });
    return this.ok({ ok: true, role });
  }

  async getAdminMe(): Promise<ApiResult<BackendAdminAccount>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 401);
    const u = this.getState().user;
    return this.ok({
      id: numericIdFromString(u.id, 1),
      name: u.name,
      phone: u.phone,
      role: this.ops.adminRolesByUser[u.id] ?? 'owner',
      totp_enabled: Boolean(this.ops.adminTotpEnabledByUser[u.id]),
    });
  }

  async adminTotpSetup() {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const u = this.getState().user;
    const secret = 'JBSWY3DPEHPK3PXP';
    return this.ok({
      secret,
      uri: `otpauth://totp/EsekokoAdmin:${encodeURIComponent(u.phone)}?secret=${secret}&issuer=Esekoko`,
    });
  }

  async adminTotpEnable(code: string, replace = false) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    if (!/^\d{6}$/.test(code.trim())) return this.fail('Enter a 6-digit authenticator code', 400);
    const u = this.getState().user;
    if (this.ops.adminTotpEnabledByUser[u.id]) {
      if (!replace) return this.ok({ ok: true, already_enabled: true });
      const secret = 'JBSWY3DPEHPK3PXQ';
      this.appendAdminAudit('totp-replaced', 'admin', numericIdFromString(u.id, 1));
      return this.ok({
        ok: true,
        replacement_required: true,
        secret,
        uri: `otpauth://totp/EsekokoAdmin:${encodeURIComponent(u.phone)}?secret=${secret}&issuer=Esekoko`,
      });
    }
    this.ops.adminTotpEnabledByUser[u.id] = true;
    this.appendAdminAudit('totp-enabled', 'admin', numericIdFromString(u.id, 1));
    return this.ok({ ok: true });
  }

  async adminOverview(): Promise<ApiResult<BackendAdminOverview>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const blocked = await this.gate<BackendAdminOverview>();
    if (blocked) return blocked;
    const s = this.getState();
    const fees = Math.abs(
      s.ledger.filter((l) => l.kind === 'fee').reduce((acc, l) => acc + l.amount, 0)
    );
    const collateral = Object.values(s.positions).reduce(
      (acc, p) => acc + (p.yes + p.no) * 50,
      0
    );
    return this.ok({
      kyc: this.ops.kycQueue.map(({ id, name, phone, nid_last4 }) => ({
        id,
        name,
        phone,
        nid_last4,
      })),
      accounts: { collateral, fees },
      pending_payments: this.ops.pendingPayments.filter((p) => p.status === 'pending').length,
    });
  }

  async adminDashboard(): Promise<ApiResult<BackendAdminDashboard>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const blocked = await this.gate<BackendAdminDashboard>();
    if (blocked) return blocked;
    const s = this.getState();
    const fees = Math.abs(
      s.ledger.filter((l) => l.kind === 'fee').reduce((acc, l) => acc + l.amount, 0)
    );
    const volume = s.markets.reduce((sum, m) => sum + m.volumeContracts, 0);
    const botVolume = s.markets.reduce((sum, m) => sum + (m.botVolumeContracts ?? 0), 0);
    const humanVolume = Math.max(0, volume - botVolume);
    const openInterest = s.orders
      .filter((o) => o.status === 'open')
      .reduce((sum, o) => sum + o.remaining, 0);
    return this.ok({
      active_users: s.accounts.length,
      volume,
      human_volume: humanVolume,
      bot_volume: botVolume,
      open_interest: openInterest,
      fees,
      bot_profit_loss: 12_400,
      pending_tasks: {
        kyc: this.ops.kycQueue.length,
        closed_markets: s.markets.filter(
          (m) => (this.ops.marketStatuses[m.id] ?? m.status) === 'closed'
        ).length,
        open_disputes: this.ops.disputes.filter((d) => d.status === 'open').length,
        adjustments: this.ops.adjustments.filter((a) => a.status === 'proposed').length,
      },
      integrations: {
        payments: { provider: 'mtn_momo (play)', status: 'healthy' },
        sse_stream: { provider: '/api/markets/stream', status: 'simulated' },
        connectors: {
          provider: `${this.ops.connectorInstances.length} configured`,
          status: 'healthy',
        },
      },
      ledger: {
        zero_sum: true,
        balances_match: true,
        user_mismatches: 0,
        system_mismatches: 0,
      },
    });
  }

  async adminDecideKyc(userId: number, decision: 'approve' | 'reject', reason?: string) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const idx = this.ops.kycQueue.findIndex((item) => item.id === userId);
    if (idx < 0) return this.fail('KYC record not found', 404);
    const [item] = this.ops.kycQueue.splice(idx, 1);
    this.ops.kycStatusByUser[item.userId] = decision === 'approve' ? 'verified' : 'none';
    const cleanReason = reason?.trim();
    this.appendAdminAudit(
      `kyc-${decision}`,
      'user',
      userId,
      cleanReason ? { reason: cleanReason } : undefined
    );
    return this.ok({ ok: true as const });
  }

  async adminReconcilePayments() {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const results: string[] = [];
    for (const p of this.ops.pendingPayments) {
      if (p.status === 'pending') {
        p.status = 'success';
        results.push('success');
      }
    }
    this.appendAdminAudit('reconcile-payments', 'payments', null, { count: results.length });
    return this.ok({ results });
  }

  async adminListMarkets(): Promise<ApiResult<BackendMarketSummary[]>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const s = this.getState();
    const mapped: BackendMarketSummary[] = s.markets.map((m) => ({
      id: numericIdFromString(m.id, 1),
      event_id: m.eventId ? numericIdFromString(m.eventId, 1) : null,
      category: m.category,
      title: m.title.en,
      title_rw: m.title.rw,
      title_en: m.title.en,
      title_fr: m.title.fr,
      rules: m.rules.en,
      rules_rw: m.rules.rw,
      rules_en: m.rules.en,
      rules_fr: m.rules.fr,
      source: m.source,
      closes_at: Math.floor(m.closesAt / 1000),
      open_at: 0,
      expected_publication_at: Math.floor((m.closesAt + 2 * 86400_000) / 1000),
      latest_determination_at: Math.floor(m.latestDeterminationAt / 1000),
      delay_policy: m.delayPolicy,
      revision_policy: m.revisionPolicy,
      cancellation_policy: m.cancellationPolicy,
      void_due: 0,
      outcome: null,
      evidence: null,
      event_title: m.eventId ? s.events.find((e) => e.id === m.eventId)?.title.en ?? null : null,
      event_mutually_exclusive: m.eventId
        ? Boolean(s.events.find((e) => e.id === m.eventId)?.mutuallyExclusive)
        : false,
      status: this.ops.marketStatuses[m.id] ?? m.status,
      volume: m.volumeContracts,
      last: m.lastYesPrice,
      ask_yes: m.lastYesPrice,
      ask_no: 100 - m.lastYesPrice,
    }));
    return this.ok([...this.ops.draftMarkets, ...mapped]);
  }

  async adminCreateEvent(input: CreateEventInput) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const id = this.next();
    this.appendAdminAudit('event-created', 'event', id, { title: input.title });
    return this.ok({ id });
  }

  async adminCreateMarket(input: CreateMarketDraftInput) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const id = this.next();
    this.ops.draftMarkets.unshift({
      id,
      event_id: input.eventId ? Number(input.eventId) : null,
      category: input.category,
      title: input.title,
      rules: input.rules,
      source: input.source,
      closes_at: Math.floor(input.closesAtMs / 1000),
      open_at: input.opensAtMs ? Math.floor(input.opensAtMs / 1000) : 0,
      expected_publication_at: null,
      latest_determination_at: Math.floor(input.closesAtMs / 1000) + 60 * 86400,
      delay_policy: input.delayPolicy ?? 'Follow the published market rules.',
      revision_policy: input.revisionPolicy ?? 'Use the first official publication.',
      cancellation_policy: input.cancellationPolicy ?? 'Void if cancelled.',
      void_due: 0,
      outcome: null,
      evidence: null,
      event_title: null,
      event_mutually_exclusive: false,
      status: 'draft',
      volume: 0,
      last: null,
      ask_yes: null,
      ask_no: null,
    });
    this.appendAudit(String(id), 'market-draft-created', null, 'draft', { title: input.title });
    return this.ok({ id, status: 'draft' as const });
  }

  async adminEditMarket(marketId: string | number, input: CreateMarketDraftInput) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const draft = this.ops.draftMarkets.find((m) => m.id === Number(marketId));
    if (draft) {
      draft.category = input.category;
      draft.title = input.title;
      draft.rules = input.rules;
      draft.source = input.source;
      draft.closes_at = Math.floor(input.closesAtMs / 1000);
      this.appendAudit(String(draft.id), 'market-edited', draft.status, draft.status);
      return this.ok({ status: draft.status });
    }
    const key = this.resolveMarketKey(marketId);
    const status = this.ops.marketStatuses[key] ?? 'draft';
    this.appendAudit(key, 'market-edited', status, status);
    return this.ok({ status });
  }

  async adminCloneMarket(marketId: string | number, opensAtMs: number, closesAtMs: number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const listRes = await this.adminListMarkets();
    const src = listRes.data?.find((m) => m.id === Number(marketId));
    if (!src) return this.fail('Source market not found', 404);
    const id = this.next();
    this.ops.draftMarkets.unshift({
      ...src,
      id,
      title: `${src.title} (Copy)`,
      open_at: Math.floor(opensAtMs / 1000),
      closes_at: Math.floor(closesAtMs / 1000),
      status: 'draft',
      volume: 0,
    });
    this.appendAdminAudit('market-cloned', 'market', id, { source_id: src.id });
    return this.ok({ id, status: 'draft' as const });
  }

  async adminImportMarkets(csvText: string) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) return this.fail('CSV must include header row and at least one market');
    const ids: number[] = [];
    for (const line of lines.slice(1)) {
      const [categoryRaw, title, rules, source, closesRaw] = line.split(',').map((c) => c.trim());
      if (!title || !rules) continue;
      const category = (['Economy', 'Sports', 'Weather & farming', 'Finance', 'Companies'].includes(
        categoryRaw
      )
        ? categoryRaw
        : 'Economy') as Category;
      const closesMs = closesRaw ? Date.parse(closesRaw) || Date.now() + 30 * 86400_000 : Date.now() + 30 * 86400_000;
      const created = await this.adminCreateMarket({
        category,
        title,
        rules,
        source: source || 'Official publication',
        closesAtMs: closesMs,
      });
      if (created.ok && created.data) ids.push(created.data.id);
    }
    return this.ok({ ids });
  }

  async adminScheduleMarket(marketId: string | number, opensAtMs: number, closesAtMs: number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const draft = this.ops.draftMarkets.find((m) => m.id === Number(marketId));
    if (draft) {
      draft.status = 'scheduled';
      draft.open_at = Math.floor(opensAtMs / 1000);
      draft.closes_at = Math.floor(closesAtMs / 1000);
    }
    const key = this.resolveMarketKey(marketId);
    const prev = this.ops.marketStatuses[key] ?? 'draft';
    this.ops.marketStatuses[key] = 'scheduled';
    this.appendAudit(key, 'market-scheduled', prev, 'scheduled');
    return this.ok({ status: 'scheduled' as const });
  }

  async adminOpenMarket(marketId: string | number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const draft = this.ops.draftMarkets.find((m) => m.id === Number(marketId));
    if (draft) draft.status = 'open';
    const key = this.resolveMarketKey(marketId);
    const prev = this.ops.marketStatuses[key] ?? 'scheduled';
    this.ops.marketStatuses[key] = 'open';
    this.appendAudit(key, 'market-opened', prev, 'open');
    return this.ok({ status: 'open' as const });
  }

  async adminPauseMarket(marketId: string | number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const draft = this.ops.draftMarkets.find((m) => m.id === Number(marketId));
    if (draft) draft.status = 'paused';
    const key = this.resolveMarketKey(marketId);
    const prev = this.ops.marketStatuses[key] ?? 'open';
    this.ops.marketStatuses[key] = 'paused';
    this.appendAudit(key, 'market-paused', prev, 'paused');
    return this.ok({ status: 'paused' as const });
  }

  async adminResumeMarket(marketId: string | number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const draft = this.ops.draftMarkets.find((m) => m.id === Number(marketId));
    if (draft) draft.status = 'open';
    const key = this.resolveMarketKey(marketId);
    this.ops.marketStatuses[key] = 'open';
    this.appendAudit(key, 'market-resumed', 'paused', 'open');
    return this.ok({ status: 'open' as const });
  }

  async adminCloseMarket(marketId: string | number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const draft = this.ops.draftMarkets.find((m) => m.id === Number(marketId));
    if (draft) draft.status = 'closed';
    const key = this.resolveMarketKey(marketId);
    const prev = this.ops.marketStatuses[key] ?? 'open';
    this.ops.marketStatuses[key] = 'closed';
    this.appendAudit(key, 'market-closed', prev, 'closed');
    return this.ok({ status: 'closed' as const });
  }

  async adminAddClarification(marketId: string | number, text: string) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    if (text.trim().length < 5) return this.fail('Clarification must be at least 5 characters');
    const key = this.resolveMarketKey(marketId);
    const numId = numericIdFromString(key, 1);
    const id = this.next();
    this.ops.clarifications.push({
      id,
      market_id: numId,
      author_id: numericIdFromString(this.getState().user.id, 1),
      author_name: this.getState().user.name,
      text: text.trim(),
      created: Math.floor(Date.now() / 1000),
    });
    this.appendAudit(
      key,
      'clarification-added',
      this.ops.marketStatuses[key] ?? 'open',
      this.ops.marketStatuses[key] ?? 'open'
    );
    return this.ok({ id });
  }

  async adminProposeDetermination(
    marketId: string | number,
    input: ProposeDeterminationInput
  ): Promise<ApiResult<ProposeDeterminationResponse>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    if (!/^https?:\/\//i.test(input.sourceUrl)) {
      return this.fail('Evidence source must be an HTTP(S) URL');
    }
    const primary = input.observedValue.trim();
    const secondary = input.secondaryValue?.trim() || null;
    const mismatch = Boolean(secondary && primary.toLowerCase() !== secondary.toLowerCase());
    if (mismatch && !(input.mismatchOverrideReason ?? '').trim()) {
      return this.fail('Primary and secondary values mismatch; provide a mismatch override reason', 409);
    }
    const crossCheckStatus = secondary ? (mismatch ? 'mismatch' : 'matched') : 'single_source';
    const captured = input.rawPayloadId ? this.ops.evidencePayloads[input.rawPayloadId] : undefined;
    const key = this.resolveMarketKey(marketId);
    const numId = numericIdFromString(key, 1);
    const user = this.getState().user;
    const id = this.next();
    const sha = captured?.sha256 ?? null;
    this.ops.determinations.unshift({
      id,
      market_id: numId,
      outcome: input.outcome,
      observed_value: primary,
      source_url: input.sourceUrl.trim(),
      evidence_copy: input.evidenceCopy.trim(),
      proposer_id: numericIdFromString(user.id, 1),
      proposer_name: user.name,
      approver_id: null,
      approver_name: null,
      status: 'proposed',
      proposed_at: Math.floor(Date.now() / 1000),
      approved_at: null,
      dispute_until: null,
      raw_payload_id: input.rawPayloadId ?? null,
      evidence_sha256: sha,
      evidence_artifact_path: captured?.artifact_path ?? null,
      retrieved_at: captured?.fetched ?? null,
      cross_check_status: crossCheckStatus,
      secondary_source: input.secondarySource?.trim() || null,
      secondary_value: secondary,
      checklist_json: input.checklist ? JSON.stringify(input.checklist) : null,
    });
    this.appendAudit(key, 'determination-proposed', 'closed', 'closed', {
      outcome: input.outcome,
      raw_payload_id: input.rawPayloadId ?? null,
      cross_check_status: crossCheckStatus,
    });
    return this.ok({
      id,
      status: 'proposed' as const,
      provider_mismatch: mismatch,
      raw_payload_id: input.rawPayloadId ?? null,
      evidence_sha256: sha,
      cross_check_status: crossCheckStatus,
    });
  }

  async adminRejectDetermination(
    marketId: string | number,
    determinationId: number,
    reason: string
  ) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const det = this.ops.determinations.find((d) => d.id === determinationId);
    if (!det || det.status !== 'proposed') return this.fail('No proposed determination found', 409);
    const currentId = numericIdFromString(this.getState().user.id, 1);
    if (det.proposer_id === currentId) {
      return this.fail('A different admin must review this determination', 403);
    }
    det.status = 'rejected';
    this.appendAudit(this.resolveMarketKey(marketId), 'determination-rejected', 'closed', 'closed', {
      reason,
    });
    return this.ok({ status: 'rejected' as const });
  }

  async adminApproveDetermination(marketId: string | number, determinationId: number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const det = this.ops.determinations.find((d) => d.id === determinationId);
    if (!det || det.status !== 'proposed') return this.fail('No proposed determination found', 409);
    const user = this.getState().user;
    const currentId = numericIdFromString(user.id, 1);
    if (det.proposer_id === currentId) {
      return this.fail('A different admin must approve this determination', 403);
    }
    const nowSec = Math.floor(Date.now() / 1000);
    const disputeUntil = nowSec + 86400;
    det.status = 'approved';
    det.approver_id = currentId;
    det.approver_name = user.name;
    det.approved_at = nowSec;
    det.dispute_until = disputeUntil;
    const key = this.resolveMarketKey(marketId);
    this.ops.marketStatuses[key] = 'determined';
    this.appendAudit(key, 'determination-approved', 'closed', 'determined', {
      dispute_until: disputeUntil,
    });
    return this.ok({ status: 'determined' as const, dispute_until: disputeUntil });
  }

  async adminDecideDispute(
    marketId: string | number,
    disputeId: number,
    action: 'dismiss' | 'uphold',
    reason: string
  ) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const dispute = this.ops.disputes.find((d) => d.id === disputeId && d.status === 'open');
    if (!dispute) return this.fail('No open dispute found', 409);
    dispute.status = action === 'uphold' ? 'upheld' : 'dismissed';
    dispute.resolved_by = numericIdFromString(this.getState().user.id, 1);
    dispute.resolved_at = Math.floor(Date.now() / 1000);
    const key = this.resolveMarketKey(marketId);
    const det = this.ops.determinations.find((d) => d.id === dispute.determination_id);
    if (action === 'uphold') {
      if (det) det.status = 'rejected';
      this.ops.marketStatuses[key] = 'closed';
      this.appendAudit(key, 'dispute-upheld', 'disputed', 'closed', { reason });
    } else {
      if (det) {
        det.status = 'approved';
        det.dispute_until = Math.floor(Date.now() / 1000) + 86400;
      }
      this.ops.marketStatuses[key] = 'determined';
      this.appendAudit(key, 'dispute-dismissed', 'disputed', 'determined', { reason });
    }
    return this.ok({ status: 'resolved' as const });
  }

  async adminProposeAdjustment(
    marketId: string | number,
    userId: number,
    amount: number,
    reason: string
  ) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    if (amount === 0) return this.fail('Adjustment cannot be zero');
    const key = this.resolveMarketKey(marketId);
    const adj: BackendAdjustment = {
      id: this.next(),
      market_id: numericIdFromString(key, 1),
      user_id: userId,
      amount,
      reason: reason.trim(),
      proposer_id: numericIdFromString(this.getState().user.id, 1),
      approver_id: null,
      status: 'proposed',
      created: Math.floor(Date.now() / 1000),
      approved_at: null,
    };
    this.ops.adjustments.unshift(adj);
    this.appendAudit(key, 'ledger-adjustment-proposed', 'settled', 'settled', { amount, reason });
    return this.ok({ id: adj.id, status: 'proposed' as const });
  }

  async adminApproveAdjustment(marketId: string | number, adjustmentId: number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const adj = this.ops.adjustments.find((a) => a.id === adjustmentId && a.status === 'proposed');
    if (!adj) return this.fail('No proposed adjustment found', 409);
    const currentId = numericIdFromString(this.getState().user.id, 1);
    if (adj.proposer_id === currentId) {
      return this.fail('A different admin must approve the adjustment', 403);
    }
    adj.status = 'approved';
    adj.approver_id = currentId;
    adj.approved_at = Math.floor(Date.now() / 1000);
    this.appendAudit(this.resolveMarketKey(marketId), 'ledger-adjustment-approved', 'settled', 'settled', {
      amount: adj.amount,
    });
    return this.ok({ status: 'approved' as const });
  }

  async adminGetLiquidity(): Promise<ApiResult<BackendLiquidityStatus>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    return this.ok({
      enabled: this.ops.liquidityEnabled,
      balance: this.ops.liquidityBalance,
      markets: [...this.ops.liquidityMarkets],
    });
  }

  async adminConfigureLiquidity(input: ConfigureLiquidityInput) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const yesBid = input.fairPrice - Math.floor(input.spread / 2);
    const noBid = 100 - input.fairPrice - (input.spread - Math.floor(input.spread / 2));
    if (yesBid < 1 || noBid < 1 || yesBid + noBid >= 100) {
      return this.fail('Prices must leave a positive spread');
    }
    const key = this.resolveMarketKey(input.marketId);
    const numId = numericIdFromString(key, 1);
    const market = this.getState().markets.find((m) => m.id === key);
    const existing = this.ops.liquidityMarkets.find((m) => m.market_id === numId);
    if (existing) {
      existing.fair_price = input.fairPrice;
      existing.spread = input.spread;
      existing.size = input.size;
      existing.inventory_cap = input.inventoryCap;
      existing.max_loss = input.maxLoss;
      existing.remaining_headroom = Math.max(0, input.maxLoss - existing.loss_used);
    } else {
      this.ops.liquidityMarkets.push({
        market_id: numId,
        user_id: 999,
        title: market?.title.en ?? key,
        fair_price: input.fairPrice,
        spread: input.spread,
        size: input.size,
        inventory_cap: input.inventoryCap,
        max_loss: input.maxLoss,
        loss_used: 0,
        remaining_headroom: input.maxLoss,
      });
    }
    return this.ok({ ok: true as const });
  }

  async adminSetLiquidityEnabled(enabled: boolean) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    this.ops.liquidityEnabled = enabled;
    this.appendAdminAudit('liquidity-toggle', 'liquidity', null, { enabled });
    return this.ok({ enabled });
  }

  // Phases 4-6 Admin Operations
  async adminListUsers(query = ''): Promise<ApiResult<BackendAdminUser[]>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const s = this.getState();
    const q = query.trim().toLowerCase();
    const users: BackendAdminUser[] = s.accounts
      .filter((a) => !q || a.name.toLowerCase().includes(q) || a.phone.includes(q))
      .map((a) => {
        const snap = s.accountWallets?.[a.id];
        return {
          id: numericIdFromString(a.id, 1),
          phone: a.phone,
          name: a.name,
          is_admin: a.isAdmin,
          admin_role: a.isAdmin ? (this.ops.adminRolesByUser[a.id] ?? 'owner') : 'read_only',
          kyc_status: this.ops.kycStatusByUser[a.id] ?? 'none',
          balance: a.id === s.user.id ? s.user.balance : (snap?.balance ?? 50_000),
          deposit_limit: a.id === s.user.id ? s.user.dailyDepositLimit : (snap?.dailyDepositLimit ?? 50_000),
          excluded_until: this.ops.excludedUntilByUser[a.id] ?? 0,
          created: Math.floor(a.createdAt / 1000),
        };
      });
    return this.ok(users);
  }

  async adminGetUser(userId: number): Promise<ApiResult<BackendAdminUserDetail>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const list = await this.adminListUsers('');
    const user = list.data?.find((u) => u.id === userId);
    if (!user) return this.fail('User not found', 404);
    const s = this.getState();
    return this.ok({
      user,
      positions: Object.values(s.positions).map((p) => ({
        market_id: numericIdFromString(p.marketId, 1),
        yes: p.yes,
        no: p.no,
        title: s.markets.find((m) => m.id === p.marketId)?.title.en ?? p.marketId,
        status: s.markets.find((m) => m.id === p.marketId)?.status ?? 'open',
      })),
      ledger: s.ledger.slice(0, 20).map((l, idx) => ({
        id: idx + 1,
        amount: l.amount,
        kind: l.kind,
        ref: l.ref,
        created: Math.floor(l.createdAt / 1000),
      })),
      orders: s.orders.slice(0, 10).map((o) => ({
        id: numericIdFromString(o.id, 1),
        market_id: numericIdFromString(o.marketId, 1),
        side: o.side,
        price: o.price,
        remaining: o.remaining,
        status: o.status,
        title: s.markets.find((m) => m.id === o.marketId)?.title.en ?? o.marketId,
      })),
    });
  }

  async adminSetUserLimit(userId: number, depositLimit: number, reason: string) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    if (depositLimit < 100) return this.fail('Limit must be at least RWF 100');
    this.appendAdminAudit('user-limit-set', 'user', userId, { depositLimit, reason });
    return this.ok({ deposit_limit: depositLimit });
  }

  async adminSuspendUser(userId: number, days: number, reason: string) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const excludedUntil = days <= 0 ? 0 : Math.floor(Date.now() / 1000) + days * 86400;
    this.appendAdminAudit('user-suspended', 'user', userId, { days, reason });
    return this.ok({ excluded_until: excludedUntil });
  }

  async adminListRoles() {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    return this.ok({
      roles: ['owner', 'market_creator', 'resolver', 'support', 'finance', 'read_only'] as AdminRole[],
    });
  }

  async adminAssignRole(userId: number, role: AdminRole, reason: string) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    this.appendAdminAudit('role-assigned', 'user', userId, { role, reason });
    return this.ok({ role });
  }

  async adminGetFinance(): Promise<ApiResult<BackendAdminFinance>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const s = this.getState();
    const fees = Math.abs(
      s.ledger.filter((l) => l.kind === 'fee').reduce((acc, l) => acc + l.amount, 0)
    );
    const collateral = Object.values(s.positions).reduce(
      (acc, p) => acc + (p.yes + p.no) * 50,
      0
    );
    return this.ok({
      accounts: [
        { name: 'collateral', balance: collateral },
        { name: 'fees', balance: fees },
      ],
      ledger: s.ledger.slice(0, 50).map((l, idx) => ({
        id: idx + 1,
        user_id: numericIdFromString(s.user.id, 1),
        account: s.user.name,
        amount: l.amount,
        kind: l.kind,
        ref: l.ref,
        created: Math.floor(l.createdAt / 1000),
        user_name: s.user.name,
      })),
      payments: this.ops.pendingPayments.map((p) => ({
        id: p.id,
        user_id: numericIdFromString(p.userId, 1),
        direction: p.direction,
        amount: p.amount,
        reference: `MOMO-DEMO-${p.id}`,
        status: p.status,
        created: Math.floor(Date.now() / 1000) - 3600,
        user_name: s.accounts.find((a) => a.id === p.userId)?.name ?? p.userId,
      })),
    });
  }

  async adminGetRisk(): Promise<ApiResult<BackendAdminRisk>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const s = this.getState();
    return this.ok({
      trades: s.trades.slice(0, 30).map((t) => {
        const m = s.markets.find((item) => item.id === t.marketId);
        return {
          id: numericIdFromString(t.id, 1),
          market_id: numericIdFromString(t.marketId, 1),
          yes_price: t.yesPrice,
          qty: t.qty,
          created: Math.floor(t.createdAt / 1000),
          previous_price: m?.history[Math.max(0, m.history.length - 2)]?.yes ?? null,
          title: m?.title.en ?? t.marketId,
          closes_at: Math.floor((m?.closesAt ?? Date.now() + 86400_000) / 1000),
          taker_user: 1,
          maker_user: 2,
          taker_name: 'Demo Trader',
          maker_name: 'Liquidity Pool',
        };
      }),
      limits: [...this.ops.riskLimits],
      positions: Object.values(s.positions).map((p) => ({
        user_id: numericIdFromString(s.user.id, 1),
        market_id: numericIdFromString(p.marketId, 1),
        yes: p.yes,
        no: p.no,
        user_name: s.user.name,
        market_title: s.markets.find((m) => m.id === p.marketId)?.title.en ?? p.marketId,
      })),
      emergency_stop: this.ops.emergencyStop,
    });
  }

  async adminSetRiskLimit(input: {
    userId: number;
    marketId: number;
    positionLimit: number;
    reason: string;
  }) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    this.ops.riskLimits.unshift({
      user_id: input.userId,
      market_id: input.marketId,
      position_limit: input.positionLimit,
      reason: input.reason,
      user_name: `User #${input.userId}`,
      market_title: `Market #${input.marketId}`,
    });
    this.appendAdminAudit('risk-limit-set', 'risk', input.marketId, input);
    return this.ok({ ok: true });
  }

  async adminSetEmergencyStop(enabled: boolean, reason: string) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    this.ops.emergencyStop = enabled;
    this.appendAdminAudit('emergency-stop', 'system', null, { enabled, reason });
    return this.ok({ enabled });
  }

  async adminGetSettings(): Promise<ApiResult<BackendAdminSettings>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    return this.ok({
      mode: 'play',
      fee: this.getState().feePerContract,
      dispute_window_seconds: 86400,
      payment_provider: 'mtn_momo (play-money stub)',
      emergency_stop: this.ops.emergencyStop,
      liquidity_enabled: this.ops.liquidityEnabled,
      logos_enabled: this.ops.logosEnabled,
      nba_live_position_limit: this.ops.nbaLivePositionLimit,
    });
  }

  async adminGetAudit(): Promise<ApiResult<BackendAdminAudit>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const marketEntries = Object.entries(this.ops.audit).flatMap(([key, entries]) =>
      entries.map((entry) => ({
        id: entry.id,
        market_id: numericIdFromString(key, 1),
        action: entry.action,
        from_status: entry.from_status,
        to_status: entry.to_status,
        details: entry.details ?? '{}',
        created: entry.created,
        actor_name: entry.actor_name ?? null,
      }))
    );
    marketEntries.sort((a, b) => b.created - a.created);
    return this.ok({
      admin: [...this.ops.adminAudit],
      market: marketEntries.slice(0, 60),
    });
  }

  async adminGetConnectors() {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    return this.ok({
      registry: [...this.ops.connectorRegistry],
      instances: [...this.ops.connectorInstances],
    });
  }

  async adminCreateConnector(input: {
    type: string;
    name: string;
    enabled: boolean;
    config: Record<string, string | number | boolean>;
  }) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const id = this.next();
    const nowSec = Math.floor(Date.now() / 1000);
    this.ops.connectorInstances.push({
      id,
      type: input.type,
      name: input.name,
      enabled: input.enabled,
      config: { ...input.config },
      last_run_at: null,
      last_error: null,
      next_run_at: nowSec + 3600,
      created: nowSec,
      updated: nowSec,
    });
    this.appendAdminAudit('connector-created', 'connector', id, { type: input.type, name: input.name });
    return this.ok({ id });
  }

  async adminUpdateConnector(
    connectorId: number,
    input: {
      name: string;
      enabled: boolean;
      config: Record<string, string | number | boolean>;
    }
  ) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const existing = this.ops.connectorInstances.find((c) => c.id === connectorId);
    if (!existing) return this.fail('Connector not found', 404);
    existing.name = input.name;
    existing.enabled = input.enabled;
    existing.config = { ...input.config };
    existing.updated = Math.floor(Date.now() / 1000);
    return this.ok({ ok: true });
  }

  async adminTestConnector(connectorId: number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const existing = this.ops.connectorInstances.find((c) => c.id === connectorId);
    if (!existing) return this.fail('Connector not found', 404);
    return this.ok({
      ok: true,
      status: 'connected',
      value: '1428.50 (simulated)',
      proposed_outcome: 'no',
    });
  }

  async adminRunConnector(connectorId: number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const existing = this.ops.connectorInstances.find((c) => c.id === connectorId);
    if (!existing) return this.fail('Connector not found', 404);
    const nowSec = Math.floor(Date.now() / 1000);
    existing.last_run_at = nowSec;
    this.ops.connectorRuns.unshift({
      id: this.next(),
      connector_id: connectorId,
      status: 'success',
      started_at: nowSec,
      completed_at: nowSec,
      last_error: null,
      result: '{"status":"ok","simulated":true}',
    });
    return this.ok({ ok: true, status: 'success' });
  }

  async adminGetConnectorRuns(connectorId: number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    return this.ok(this.ops.connectorRuns.filter((r) => r.connector_id === connectorId));
  }

  async adminGetConnectorProposals() {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    return this.ok([...this.ops.connectorProposals]);
  }

  async adminPromoteConnectorProposal(
    proposalId: number,
    input?: { evidenceCopy?: string; checklist?: Record<string, boolean> }
  ): Promise<ApiResult<ProposeDeterminationResponse>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const proposal = this.ops.connectorProposals.find((p) => p.id === proposalId);
    if (!proposal) return this.fail('Connector proposal not found', 404);
    if (proposal.status !== 'proposed') {
      return this.fail('Connector proposal has already been processed', 409);
    }
    const res = await this.adminProposeDetermination(proposal.market_id, {
      outcome: proposal.proposed_outcome,
      observedValue: proposal.observed_value,
      sourceUrl: proposal.source_url,
      evidenceCopy:
        input?.evidenceCopy?.trim() ||
        `Connector proposal #${proposalId} observed ${proposal.observed_value}`,
      rawPayloadId: proposal.raw_payload_id ?? null,
      checklist: input?.checklist ?? null,
    });
    if (res.ok && res.data) {
      proposal.status = 'promoted';
      proposal.promoted_determination_id = res.data.id;
    }
    return res;
  }

  async adminCaptureEvidence(input: {
    url?: string;
    contentBase64?: string;
    contentType?: string;
    sourceUrl?: string;
  }): Promise<ApiResult<BackendEvidenceCaptureResult>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    if (!input.url && !input.contentBase64) {
      return this.fail('Provide a URL to snapshot or an uploaded artifact', 400);
    }
    const id = this.next();
    const nowSec = Math.floor(Date.now() / 1000);
    const rawHex = `${id.toString(16).padStart(8, '0')}${'a1b2c3d4'.repeat(7)}`.slice(0, 64);
    const payload: BackendEvidenceCaptureResult = {
      id,
      url: input.url?.trim() || input.sourceUrl?.trim() || 'upload://admin',
      sha256: rawHex,
      fetched: nowSec,
      artifact_path: `${rawHex.slice(0, 16)}.pdf`,
      http_status: 200,
      content_type: input.contentType || (input.url ? 'text/html' : 'application/pdf'),
    };
    this.ops.evidencePayloads[id] = payload;
    this.appendAdminAudit('evidence-captured', 'raw_payload', id, { sha256: rawHex });
    return this.ok(payload);
  }

  getEvidenceDownloadUrl(payloadId: number): string {
    return `#evidence-${payloadId}`;
  }

  async adminListObservations(filters?: { source?: string; seriesCode?: string }) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const rows = this.ops.observations.filter((o) => {
      if (filters?.source && o.source !== filters.source) return false;
      if (filters?.seriesCode && o.series_code !== filters.seriesCode) return false;
      return true;
    });
    return this.ok(rows);
  }

  async adminCreateObservation(input: ManualObservationCreateInput) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    if (!this.ops.evidencePayloads[input.rawPayloadId]) {
      return this.fail('Referenced evidence payload not found', 404);
    }
    const id = this.next();
    const nowSec = Math.floor(Date.now() / 1000);
    const obs: BackendObservation = {
      id,
      source: input.source,
      series_code: input.seriesCode,
      period: input.period,
      release_type: 'first_published',
      value: input.value,
      unit: input.unit ?? 'pct_yoy',
      published_at: nowSec,
      retrieved_at: nowSec,
      source_url: input.sourceUrl,
      raw_payload_id: input.rawPayloadId,
      linked_markets: [],
    };
    this.ops.observations.unshift(obs);
    return this.ok({
      id,
      release_type: 'first_published',
      value: String(input.value),
      changed: true,
      revision_detected: false,
    });
  }

  async adminRunNisrCpi(input: NisrCpiRunInput): Promise<ApiResult<NisrCpiRunResult>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const sourceUrl =
      input.url?.trim() ||
      `https://statistics.gov.rw/statistical-publications/price-indices-cpi-ppi/consumer-price-index-cpi-${input.period}`;
    const payloadId = this.next();
    const nowSec = Math.floor(Date.now() / 1000);
    const payload: BackendEvidenceCaptureResult = {
      id: payloadId,
      url: sourceUrl,
      sha256: 'simulated-sha256-' + payloadId,
      fetched: nowSec,
      artifact_path: null,
      http_status: 200,
      content_type: input.pdfBase64 ? 'application/pdf' : 'text/html',
    };
    if (!input.dryRun) {
      this.ops.evidencePayloads[payloadId] = payload;
      this.ops.observations.unshift({
        id: this.next(),
        source: 'nisr_cpi',
        series_code: 'RWA.CPI.URBAN.YOY',
        period: input.period,
        release_type: 'first_published',
        value: 21.5,
        unit: 'pct_yoy',
        published_at: nowSec,
        retrieved_at: nowSec,
        source_url: sourceUrl,
        raw_payload_id: payloadId,
        linked_markets: [],
      });
    }
    return this.ok({
      ok: true,
      dry_run: Boolean(input.dryRun),
      source: 'nisr_cpi',
      period: input.period,
      urban_yoy: '21.5',
      urban_mom: '0.8',
      cross_check: {
        cross_check_status: 'matched',
        mismatch: false,
        detail: 'Simulated NISR CPI parse',
      },
      proposal_blocked: false,
      raw_payload: input.dryRun ? null : payload,
      proposed_determinations: [],
    });
  }

  async getRplMatches(): Promise<ApiResult<BackendRplMatchesResponse>> {
    const nowSec = Math.floor(Date.now() / 1000);
    return this.ok({
      matches: [
        {
          id: 9001,
          provider_ref: 'rpl:442',
          season: '2026-27',
          matchweek: 16,
          status: 'upcoming',
          status_text: 'Scheduled',
          start_time: Math.floor(Date.parse('2027-01-08T16:00:00+02:00') / 1000),
          home_team_name: 'AL HILAL SC',
          away_team_name: 'GORILLA FC',
          home_score: null,
          away_score: null,
          regulation_only: true,
          last_updated: nowSec,
          markets: [],
        },
        {
          id: 9002,
          provider_ref: 'rpl:443',
          season: '2026-27',
          matchweek: 16,
          status: 'upcoming',
          status_text: 'Scheduled',
          start_time: Math.floor(Date.parse('2027-01-08T19:00:00+02:00') / 1000),
          home_team_name: 'KIYOVU SPORTS',
          away_team_name: 'MUKURA VS',
          home_score: null,
          away_score: null,
          regulation_only: true,
          last_updated: nowSec,
          markets: [],
        },
      ],
      last_updated: nowSec,
      attribution: { text: 'Powered by SportScore', link: 'https://sportscore.com/' },
      official_source: 'https://rwandapremierleague.rw/info/fixtures',
    });
  }

  async adminRunRplSource(input: {
    target?: 'fixtures' | 'standings';
    dryRun?: boolean;
  }): Promise<ApiResult<RwandaSourceRunResponse>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    return this.ok({
      ok: true,
      dry_run: Boolean(input.dryRun),
      source: 'rpl_official',
      target: input.target ?? 'fixtures',
      parsed: { count: 16 },
      kickoff_updates: [],
    });
  }

  async adminRunBnrFx(input: {
    period?: string;
    fetchRemote?: boolean;
    dryRun?: boolean;
  }): Promise<ApiResult<RwandaSourceRunResponse>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    if (input.fetchRemote) {
      return this.fail('Remote BNR FX polling is disabled (FEATURE_BNR_FX=0)', 403);
    }
    return this.ok({
      ok: true,
      dry_run: Boolean(input.dryRun),
      source: 'bnr_fx',
      period: input.period || '2026-12-28',
      parsed: { average_rate: '1458.50', currency: 'USD' },
    });
  }

  async adminRunBnrCbr(input: {
    period: string;
    htmlText: string;
    anchorPct?: string;
    dryRun?: boolean;
  }): Promise<ApiResult<RwandaSourceRunResponse>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    return this.ok({
      ok: true,
      dry_run: Boolean(input.dryRun),
      source: 'bnr_cbr',
      period: input.period,
      parsed: { cbr_rate_pct: '9.50', unit: 'pct_pa' },
      three_way_outcome: 'hold',
    });
  }

  async adminRunOpenMeteo(input: {
    period?: string;
    dryRun?: boolean;
  }): Promise<ApiResult<RwandaSourceRunResponse>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    return this.ok({
      ok: true,
      dry_run: Boolean(input.dryRun),
      source: 'open_meteo',
      period: input.period || '2026-12-28..2027-01-03',
      parsed: { total_precipitation_mm: '24.60' },
    });
  }

  async adminRunRse(input: {
    period?: string;
    dryRun?: boolean;
  }): Promise<ApiResult<RwandaSourceRunResponse>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    return this.ok({
      ok: true,
      dry_run: Boolean(input.dryRun),
      source: 'rse',
      period: input.period || '2026-12-28',
      parsed: { equity_count: 10, new_listings_vs_baseline: [] },
    });
  }

  async adminRunWorldBank(input: { dryRun?: boolean }): Promise<ApiResult<RwandaSourceRunResponse>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    return this.ok({
      ok: true,
      dry_run: Boolean(input.dryRun),
      source: 'worldbank',
      period: '2025',
      parsed: { latest: { year: '2025', value_pct: '10.80' } },
    });
  }

  async adminBnrMpcHalt() {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    return this.ok({
      halted: [{ market_id: 2, previous_status: 'draft', status: 'draft', orders_cancelled: 0 }],
    });
  }

  async adminGetAutomationGates(): Promise<ApiResult<BackendAutomationGatesResponse>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    return this.ok({
      gates: this.ops.automationGates.map((g) => ({ ...g })),
      feature_flags: { bnr_fx: false, bnr_cbr: false, api_football: false },
    });
  }

  async adminToggleAutomationGate(sourceKey: string, enabled: boolean) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const gate = this.ops.automationGates.find((g) => g.source_key === sourceKey);
    if (!gate) return this.fail(`Unknown automation gate '${sourceKey}'`, 404);
    if (enabled) {
      if (gate.always_manual) {
        return this.fail(`Source '${sourceKey}' is policy-locked to manual confirmation`, 403);
      }
      if (gate.manual_confirmations_count < gate.required_confirmations) {
        return this.fail(
          `Source '${sourceKey}' requires ${gate.required_confirmations} manual confirmations before enabling auto-propose`,
          409
        );
      }
      if (gate.consecutive_errors >= 3) {
        return this.fail(`Source '${sourceKey}' is paused by circuit breaker`, 409);
      }
    }
    gate.auto_propose_enabled = enabled;
    gate.updated = Math.floor(Date.now() / 1000);
    return this.ok({ source_key: sourceKey, auto_propose_enabled: enabled });
  }

  async adminPromoteObservation(
    obsId: number,
    input: { marketId: number; evidenceCopy?: string; checklist?: Record<string, boolean> }
  ): Promise<ApiResult<ProposeDeterminationResponse>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const obs = this.ops.observations.find((o) => o.id === obsId);
    if (!obs) return this.fail('Observation not found', 404);
    return this.adminProposeDetermination(input.marketId, {
      outcome: 'yes',
      observedValue: String(obs.value),
      sourceUrl: obs.source_url || `https://esekoko.local/observation/${obsId}`,
      evidenceCopy:
        input.evidenceCopy?.trim() ||
        `Observation #${obsId} (${obs.source}/${obs.series_code} ${obs.period}) = ${obs.value}`,
      rawPayloadId: obs.raw_payload_id ?? null,
      checklist: input.checklist ?? null,
    });
  }

  async adminGetPublicationCalendar(): Promise<ApiResult<BackendPublicationCalendarResponse>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const nowSec = Math.floor(Date.now() / 1000);
    const calendar = this.getState()
      .markets.filter((m) => !['settled', 'voided'].includes(this.ops.marketStatuses[m.id] ?? m.status))
      .map((m) => {
        const closesAt = Math.floor(m.closesAt / 1000);
        const expPub = closesAt + 86400;
        return {
          id: numericIdFromString(m.id, 1),
          category: m.category,
          title: m.title.en,
          source: m.source,
          status: (this.ops.marketStatuses[m.id] ?? m.status) as ExtendedMarketStatus,
          closes_at: closesAt,
          expected_publication_at: expPub,
          latest_determination_at: Math.floor(m.latestDeterminationAt / 1000),
          void_due: 0,
          real_money_eligible: false,
          overdue_publication: expPub < nowSec,
        };
      });
    const frozenDisputes = this.ops.determinations
      .filter(
        (d) =>
          d.status === 'disputed' &&
          (d.dispute_until ?? nowSec + 1) <= nowSec &&
          this.ops.disputes.some((sp) => sp.determination_id === d.id && sp.status === 'open')
      )
      .map((d) => ({
        determination_id: d.id,
        market_id: d.market_id,
        outcome: d.outcome,
        dispute_until: d.dispute_until ?? nowSec,
        cross_check_status: d.cross_check_status ?? null,
        evidence_sha256: d.evidence_sha256 ?? null,
        market_title:
          this.getState().markets.find((m) => numericIdFromString(m.id, -1) === d.market_id)?.title.en ??
          `Market #${d.market_id}`,
        open_disputes: this.ops.disputes.filter(
          (sp) => sp.determination_id === d.id && sp.status === 'open'
        ).length,
      }));
    return this.ok({ calendar, frozen_disputes: frozenDisputes });
  }

  async adminGetWebhooks() {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    return this.ok([...this.ops.webhooks]);
  }

  async adminCreateWebhook(input: { url: string; secret: string; eventTypes: string[] }) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    if (!/^https:\/\//i.test(input.url)) return this.fail('Webhook URL must use HTTPS');
    if (input.secret.trim().length < 16) {
      return this.fail('Webhook signing secret must be at least 16 characters');
    }
    const id = this.next();
    this.ops.webhooks.unshift({
      id,
      url: input.url,
      event_types: input.eventTypes.join(','),
      enabled: true,
      created: Math.floor(Date.now() / 1000),
    });
    this.appendAdminAudit('webhook-created', 'webhook', id, { url: input.url });
    return this.ok({ id });
  }

  async adminTestWebhook(webhookId: number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const hook = this.ops.webhooks.find((w) => w.id === webhookId);
    if (!hook) return this.fail('Webhook not found', 404);
    return this.ok({ status: 'delivered (simulated)', attempts: 1, last_error: null });
  }

  async adminGetApiKeys() {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    return this.ok([...this.ops.apiKeys]);
  }

  async adminCreateApiKey(input: { name: string; scopes: string[]; rateLimit: number }) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const id = this.next();
    const rawKey = `esekoko_${Math.random().toString(36).slice(2, 14)}${Math.random().toString(36).slice(2, 14)}`;
    this.ops.apiKeys.unshift({
      id,
      name: input.name,
      prefix: rawKey.slice(0, 12),
      scopes: input.scopes.join(','),
      rate_limit: input.rateLimit,
      enabled: true,
      created: Math.floor(Date.now() / 1000),
      last_used_at: null,
    });
    this.appendAdminAudit('api-key-created', 'api_key', id, { name: input.name });
    return this.ok({ id, key: rawKey });
  }

  async adminRevokeApiKey(keyId: number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const key = this.ops.apiKeys.find((k) => k.id === keyId);
    if (!key) return this.fail('API key not found', 404);
    key.enabled = false;
    this.appendAdminAudit('api-key-revoked', 'api_key', keyId);
    return this.ok({ ok: true });
  }

  // Public NBA & Admin Data Sources / Bulk Determinations / Logos / Live Risk (commit 8da59bb)
  async getNbaGames(): Promise<ApiResult<BackendNbaGamesResponse>> {
    const blocked = await this.gate<BackendNbaGamesResponse>();
    if (blocked) return blocked;
    const nowSec = Math.floor(Date.now() / 1000);
    return this.ok({
      games: this.ops.nbaMarkets.map((g) => ({
        id: g.game_id,
        provider_id: null,
        provider_ref: g.provider_ref,
        status: g.status,
        status_text: g.status_text,
        start_time: g.start_time,
        home_score: g.home_score,
        away_score: g.away_score,
        live_minute: g.live_minute,
        periods: null,
        home_team_name: g.home_team_name,
        away_team_name: g.away_team_name,
        venue: null,
        last_updated: g.last_updated,
        freshness: g.status === 'finished' ? 'final' : 'fresh',
        market: null,
        market_draft: g.market_status === 'draft',
      })),
      last_updated: nowSec,
      attribution: { text: 'Powered by SportScore (simulated)', link: 'https://sportscore.com/' },
    });
  }

  async getNbaGame(gameId: number): Promise<ApiResult<BackendNbaGameDetail>> {
    const blocked = await this.gate<BackendNbaGameDetail>();
    if (blocked) return blocked;
    const g = this.ops.nbaMarkets.find((item) => item.game_id === gameId);
    if (!g) return this.fail('No such NBA game', 404);
    return this.ok({
      id: g.game_id,
      provider_id: null,
      provider_ref: g.provider_ref,
      status: g.status,
      status_text: g.status_text,
      start_time: g.start_time,
      home_score: g.home_score,
      away_score: g.away_score,
      live_minute: g.live_minute,
      periods: null,
      home_team_name: g.home_team_name,
      away_team_name: g.away_team_name,
      venue: null,
      box_score: null,
      last_updated: g.last_updated,
      freshness: g.status === 'finished' ? 'final' : 'fresh',
      market: null,
      market_draft: g.market_status === 'draft',
      attribution: { text: 'Powered by SportScore (simulated)', link: 'https://sportscore.com/' },
    });
  }

  async getNbaStandings(): Promise<ApiResult<BackendNbaStandingsResponse>> {
    const blocked = await this.gate<BackendNbaStandingsResponse>();
    if (blocked) return blocked;
    return this.ok({
      tables: [],
      last_updated: Math.floor(Date.now() / 1000) - 300,
      freshness: 'fresh',
      attribution: { text: 'Powered by SportScore (simulated)', link: 'https://sportscore.com/' },
    });
  }

  async adminGetDataSources() {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    return this.ok({
      registry: { ...this.ops.dataSourceRegistry },
      instances: this.ops.dataSources.map((s) => ({ ...s, config: { ...s.config } })),
    });
  }

  async adminCreateDataSource(input: BackendDataSourceSaveInput) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    if (!this.ops.dataSourceRegistry[input.sourceKey]) {
      return this.fail('Unknown data source type', 400);
    }
    const id = this.next();
    const nowSec = Math.floor(Date.now() / 1000);
    this.ops.dataSources.push({
      id,
      source_key: input.sourceKey,
      name: input.name,
      enabled: input.enabled,
      config: { ...input.config },
      health: 'unknown',
      last_success: null,
      last_error: null,
      requests_used_today: 0,
      request_limit: input.requestLimit ?? 3000,
      next_run: input.enabled ? nowSec + 900 : null,
    });
    this.appendAdminAudit('data-source-created', 'data_source', id, {
      source_key: input.sourceKey,
      enabled: input.enabled,
    });
    return this.ok({ id });
  }

  async adminUpdateDataSource(sourceId: number, input: BackendDataSourceSaveInput) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const existing = this.ops.dataSources.find((s) => s.id === sourceId);
    if (!existing) return this.fail('No such data source', 404);
    existing.name = input.name;
    existing.enabled = input.enabled;
    existing.config = { ...input.config };
    existing.request_limit = input.requestLimit ?? existing.request_limit;
    this.appendAdminAudit('data-source-updated', 'data_source', sourceId, { enabled: input.enabled });
    return this.ok({ ok: true });
  }

  async adminTestDataSource(sourceId: number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const existing = this.ops.dataSources.find((s) => s.id === sourceId);
    if (!existing) return this.fail('No such data source', 404);
    if (existing.source_key !== 'dummy') {
      return this.fail('Provider test is only implemented for dummy source', 501);
    }
    const nowSec = Math.floor(Date.now() / 1000);
    existing.health = 'healthy';
    existing.last_success = nowSec;
    existing.requests_used_today += 1;
    this.ops.dataSourceRuns.unshift({
      id: this.next(),
      source_id: sourceId,
      job_type: 'test',
      started: nowSec,
      ended: nowSec,
      outcome: 'success',
      http_status: 200,
      requests_used: 1,
      records_changed: 0,
      error: null,
    });
    return this.ok({ ok: true, status: 'Dummy source is ready (simulated)' });
  }

  async adminSyncDataSource(sourceId: number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const existing = this.ops.dataSources.find((s) => s.id === sourceId);
    if (!existing) return this.fail('No such data source', 404);
    const cost = existing.source_key === 'sportscore' ? 11 : 1;
    if (existing.requests_used_today + cost > existing.request_limit) {
      return this.fail('Source request budget exhausted', 429);
    }
    const nowSec = Math.floor(Date.now() / 1000);
    existing.health = 'healthy';
    existing.last_success = nowSec;
    existing.last_error = null;
    existing.requests_used_today += cost;
    this.ops.dataSourceRuns.unshift({
      id: this.next(),
      source_id: sourceId,
      job_type: 'manual',
      started: nowSec,
      ended: nowSec,
      outcome: 'success',
      http_status: 200,
      requests_used: cost,
      records_changed: existing.source_key === 'sportscore' ? this.ops.nbaMarkets.length : 0,
      error: null,
    });
    return this.ok({
      ok: true,
      status: `${existing.source_key === 'sportscore' ? 'SportScore' : 'Dummy'} sync completed (simulated)`,
      requests_used: cost,
      records_changed: existing.source_key === 'sportscore' ? this.ops.nbaMarkets.length : 0,
    });
  }

  async adminSyncDataSourceLive(sourceId: number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const existing = this.ops.dataSources.find((s) => s.id === sourceId);
    if (!existing) return this.fail('No such data source', 404);
    if (existing.source_key !== 'sportscore') {
      return this.fail('Live sync is only available for SportScore', 400);
    }
    if (existing.requests_used_today >= existing.request_limit) {
      return this.fail('Source request budget exhausted; live sync stopped', 429);
    }
    const nowSec = Math.floor(Date.now() / 1000);
    existing.health = 'healthy';
    existing.last_success = nowSec;
    existing.requests_used_today += 1;
    this.ops.dataSourceRuns.unshift({
      id: this.next(),
      source_id: sourceId,
      job_type: 'live',
      started: nowSec,
      ended: nowSec,
      outcome: 'success',
      http_status: 200,
      requests_used: 1,
      records_changed: 1,
      error: null,
    });
    return this.ok({ ok: true, requests_used: 1, records_changed: 1 });
  }

  async adminGetDataSourceRuns(sourceId: number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    return this.ok(this.ops.dataSourceRuns.filter((r) => r.source_id === sourceId).slice(0, 20));
  }

  async adminSetLogosEnabled(enabled: boolean) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    this.ops.logosEnabled = enabled;
    this.appendAdminAudit('logo-setting-changed', 'settings', null, { enabled });
    return this.ok({ enabled });
  }

  async adminGetPendingDeterminations(): Promise<ApiResult<BackendPendingDetermination[]>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const markets = this.getState().markets;
    const pending = this.ops.determinations
      .filter((d) => d.status === 'proposed')
      .map((d) => {
        const m = markets.find((item) => numericIdFromString(item.id, -1) === d.market_id);
        return {
          ...d,
          market_title: m?.title.en ?? `Market #${d.market_id}`,
          market_status: (m ? (this.ops.marketStatuses[m.id] ?? m.status) : 'closed') as ExtendedMarketStatus,
        };
      });
    return this.ok(pending);
  }

  async adminApproveDeterminationsBulk(items: BulkDeterminationApprovalItem[]) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const userNumId = numericIdFromString(this.getState().user.id, 1);
    const seen = new Set<number>();
    const toApprove: BackendDetermination[] = [];
    for (const item of items) {
      if (seen.has(item.marketId)) {
        return this.fail('A market can appear only once in a bulk approval', 422);
      }
      seen.add(item.marketId);
      const det = this.ops.determinations.find(
        (d) => d.id === item.determinationId && d.market_id === item.marketId
      );
      if (!det || det.status !== 'proposed') {
        return this.fail('Every item must have a proposed determination', 409);
      }
      if (det.proposer_id === userNumId) {
        return this.fail('A different admin must approve each determination', 403);
      }
      toApprove.push(det);
    }
    const nowSec = Math.floor(Date.now() / 1000);
    const disputeUntil = nowSec + 86400;
    const approved: Array<{ market_id: number; determination_id: number; dispute_until: number }> = [];
    for (const det of toApprove) {
      det.approver_id = userNumId;
      det.approver_name = this.getState().user.name;
      det.approved_at = nowSec;
      det.dispute_until = disputeUntil;
      det.status = 'approved';
      const key = this.resolveMarketKey(det.market_id);
      this.ops.marketStatuses[key] = 'determined';
      this.appendAudit(key, 'determination-approved', 'closed', 'determined', {
        determination_id: det.id,
        bulk: true,
      });
      approved.push({
        market_id: det.market_id,
        determination_id: det.id,
        dispute_until: disputeUntil,
      });
    }
    return this.ok({ approved });
  }

  async adminGetNbaMarkets() {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    return this.ok(this.ops.nbaMarkets.map((g) => ({ ...g })));
  }

  async adminPublishNbaMarkets(input: BulkGamePublishInput): Promise<ApiResult<BulkGamePublishResult>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    if (new Set(input.gameIds).size !== input.gameIds.length) {
      return this.fail('A game can appear only once in a publish batch', 422);
    }
    const published: Array<{ game_id: number; market_id: number }> = [];
    const updated: Array<{ game_id: number; market_id: number }> = [];
    for (const gameId of input.gameIds) {
      const g = this.ops.nbaMarkets.find((item) => item.game_id === gameId);
      if (!g) return this.fail(`NBA game #${gameId} not found`, 404);
      const marketId = g.market_id ?? this.next();
      g.market_id = marketId;
      g.fair_price = input.fairPrice;
      if (g.market_status === 'draft' || !g.market_status) {
        g.market_status = 'open';
        g.publish_reason = 'Published; the fair price can be changed.';
        published.push({ game_id: gameId, market_id: marketId });
      } else {
        updated.push({ game_id: gameId, market_id: marketId });
      }
    }
    this.appendAdminAudit('nba-markets-published', 'nba', null, {
      published: published.length,
      updated: updated.length,
      fair_price: input.fairPrice,
    });
    return this.ok({ published, updated });
  }

  async adminSetNbaLiveRisk(positionLimit: number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    if (positionLimit < 1 || positionLimit > 100_000) {
      return this.fail('Live position limit must be between 1 and 100,000', 422);
    }
    this.ops.nbaLivePositionLimit = positionLimit;
    this.appendAdminAudit('nba-live-position-limit-set', 'settings', null, {
      position_limit: positionLimit,
    });
    return this.ok({ position_limit: positionLimit });
  }

  async listSuggestions(filters?: {
    category?: SuggestionCategory | 'All';
    status?: SuggestionStatus | 'all';
    q?: string;
    pagination?: PaginationParams;
  }): Promise<ApiResult<PaginatedResult<MarketSuggestion>>> {
    const blocked = await this.gate<PaginatedResult<MarketSuggestion>>();
    if (blocked) return blocked;
    if (this.scenario === 'empty') {
      return this.ok({
        items: [],
        total: 0,
        page: 1,
        pageSize: filters?.pagination?.pageSize ?? 20,
      });
    }
    const q = filters?.q?.trim().toLowerCase() ?? '';
    const items = this.getState().suggestions.filter((s) => {
      const catOk =
        !filters?.category || filters.category === 'All' || s.category === filters.category;
      const stOk = !filters?.status || filters.status === 'all' || s.status === filters.status;
      const qOk =
        !q ||
        s.question.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q);
      return catOk && stOk && qOk;
    });
    const page = filters?.pagination?.page ?? 1;
    const pageSize = filters?.pagination?.pageSize ?? 20;
    const start = (page - 1) * pageSize;
    return this.ok({
      items: items.slice(start, start + pageSize),
      total: items.length,
      page,
      pageSize,
    });
  }

  private combos: Array<Record<string, unknown>> = [];

  async quoteCombo(legs: Array<{
    marketId: string;
    side: Side;
    price: number;
    qty: number;
    tif?: TimeInForce | 'fok';
    postOnly?: boolean;
    contractType?: string;
  }>) {
    if (!this.getState().user.signedIn) return this.fail('Authentication required', 401);
    if (legs.length < 2) return this.fail('Combo orders require at least 2 legs', 400);
    if (legs.length > 8) return this.fail('Combo orders support at most 8 legs', 400);
    const seen = new Set<string>();
    const feeRate = this.getState().feePerContract;
    let totalCost = 0;
    let totalFee = 0;
    const legsOut: Array<{
      market_id: number;
      side: string;
      price: number;
      qty: number;
      contract_type: string;
      estimated_cost: number;
      fee: number;
    }> = [];
    for (const l of legs) {
      const key = this.resolveMarketKey(l.marketId);
      if (seen.has(key)) return this.fail('Each combo leg must target a distinct market', 400);
      seen.add(key);
      const estCost = l.price * l.qty;
      const fee = l.qty * feeRate;
      totalCost += estCost;
      totalFee += fee;
      legsOut.push({
        market_id: numericIdFromString(key, 1),
        side: l.side,
        price: l.price,
        qty: l.qty,
        contract_type: l.contractType ?? 'moneyline',
        estimated_cost: estCost,
        fee,
      });
    }
    return this.ok({
      leg_count: legsOut.length,
      total_cost: totalCost,
      total_fee: totalFee,
      max_payout: legsOut.reduce((sum, l) => sum + l.qty * 100, 0),
      legs: legsOut,
    });
  }

  async placeCombo(legs: Array<{
    marketId: string;
    side: Side;
    price: number;
    qty: number;
    tif?: TimeInForce | 'fok';
    postOnly?: boolean;
    contractType?: string;
  }>) {
    if (!this.getState().user.signedIn) return this.fail('Authentication required', 401);
    if (this.ops.emergencyStop) {
      return this.fail('Trading is temporarily paused by emergency stop', 503);
    }
    if (legs.length < 2) return this.fail('Combo orders require at least 2 legs', 400);
    if (legs.length > 8) return this.fail('Combo orders support at most 8 legs', 400);

    const seen = new Set<string>();
    let working = this.getState();
    let totalCost = 0;
    let totalFee = 0;
    const feeRate = working.feePerContract;
    const legRecords: Array<Record<string, unknown>> = [];

    for (const l of legs) {
      const key = this.resolveMarketKey(l.marketId);
      if (seen.has(key)) return this.fail('Each combo leg must target a distinct market', 400);
      seen.add(key);
      const market = working.markets.find((m) => m.id === key);
      if (!market) return this.fail(`Market ${l.marketId} is not available for combo execution`, 400);
      const res = enginePlaceOrder(
        working,
        key,
        l.side,
        l.price,
        l.qty,
        l.tif === 'fok' ? 'ioc' : (l.tif ?? 'gtc')
      );
      if (!res.ok || res.error) return this.fail(res.error ?? 'Order rejected', 400);
      if (l.postOnly && res.filled > 0) {
        return this.fail('Post-only leg would execute immediately against resting liquidity', 400);
      }
      if (l.tif === 'fok' && res.filled < l.qty) {
        return this.fail(
          `Fill-or-kill leg cannot fill all ${l.qty} contracts (available: ${res.filled})`,
          400
        );
      }
      working = res.state;
      const legCost = res.totalSpent;
      const legFee = res.totalFees;
      totalCost += legCost;
      totalFee += legFee;
      legRecords.push({
        market_id: numericIdFromString(key, 1),
        side: l.side,
        price: l.price,
        qty: l.qty,
        filled: res.filled,
        resting: res.resting,
        contract_type: l.contractType ?? 'moneyline',
      });
    }

    this.setState?.(working);
    const comboId = this.next();
    this.combos.unshift({
      id: comboId,
      user_id: numericIdFromString(working.user.id, 1),
      status: 'placed',
      leg_count: legRecords.length,
      total_cost: totalCost,
      total_fee: totalFee,
      created: Math.floor(Date.now() / 1000),
      legs: legRecords,
    });
    return this.ok({
      combo_id: comboId,
      leg_count: legRecords.length,
      total_cost: totalCost,
      total_fee: totalFee,
    });
  }

  async listCombos() {
    if (!this.getState().user.signedIn) return this.fail('Authentication required', 401);
    return this.ok([...this.combos]);
  }

  async listNotifications(): Promise<ApiResult<AppNotification[]>> {
    const blocked = await this.gate<AppNotification[]>();
    if (blocked) return blocked;
    if (this.scenario === 'empty') return this.ok([]);
    const uid = this.getState().user.id;
    return this.ok(this.getState().notifications.filter((n) => n.userId === uid));
  }

  async markNotificationsRead(ids?: string[]): Promise<ApiResult<{ ok: boolean; marked: number }>> {
    const blocked = await this.gate<{ ok: boolean; marked: number }>();
    if (blocked) return blocked;
    const uid = this.getState().user.id;
    const idSet = ids && ids.length > 0 ? new Set(ids) : null;
    const unread = this.getState().notifications.filter(
      (n) => n.userId === uid && !n.read && (!idSet || idSet.has(n.id))
    );
    return this.ok({ ok: true, marked: unread.length });
  }
}
