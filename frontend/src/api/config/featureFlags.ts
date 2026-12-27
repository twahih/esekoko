import type { ApiAdapterMode } from './apiConfig';

export interface FeatureFlags {
  /** Use live FastAPI endpoints for core exchange domains when VITE_API_MODE=backend. */
  liveCoreExchange: boolean;
  /** Community Suggest a Market API (planned backend endpoint; mock today). */
  liveSuggestions: boolean;
  /** Notifications feed API (planned backend endpoint; mock today). */
  liveNotifications: boolean;
  /** Additional payment rails beyond MTN MoMo (planned backend endpoint; mock today). */
  liveMultiRailPayments: boolean;
  /** Server-synced watchlist preferences (planned; localStorage today). */
  liveWatchlist: boolean;
  /** Backend real-time WS/SSE endpoint availability. */
  liveRealtimeStream: boolean;
  /** UI visibility flags for backend-only capabilities integrated into redesigned UI. */
  enableKycWorkflow: boolean;
  enableSelfExclusion: boolean;
  enableDisputes: boolean;
  enableExchangeAdminOps: boolean;
  enableLiquidityBotControls: boolean;
  enableSuggestions: boolean;
  /** Safety guard: always false until regulatory & licensing sign-off. */
  realMoneyEnabled: false;
}

export function resolveFeatureFlags(
  mode: ApiAdapterMode,
  overrides: Partial<FeatureFlags> = {}
): FeatureFlags {
  const isBackend = mode === 'backend';
  return {
    liveCoreExchange: isBackend,
    liveSuggestions: false, // Not yet implemented in GitHub backend
    liveNotifications: false, // Not yet implemented in GitHub backend
    liveMultiRailPayments: false, // GitHub backend supports Fake + MTN MoMo only
    liveWatchlist: false, // Stored locally in browser until backend adds endpoint
    liveRealtimeStream: isBackend,
    enableKycWorkflow: true,
    enableSelfExclusion: true,
    enableDisputes: true,
    enableExchangeAdminOps: true,
    enableLiquidityBotControls: true,
    enableSuggestions: true,
    realMoneyEnabled: false,
    ...overrides,
  };
}
