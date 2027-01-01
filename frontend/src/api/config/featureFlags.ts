import type { ApiAdapterMode } from './apiConfig';

export interface FeatureFlags {
  /** Use live FastAPI endpoints for core exchange domains when VITE_API_MODE=backend. */
  liveCoreExchange: boolean;
  /** Community Suggest a Market API (planned backend endpoint; mock today). */
  liveSuggestions: boolean;
  /** Notifications feed API (/api/notifications implemented on GitHub backend). */
  liveNotifications: boolean;
  /** Additional payment rails beyond MTN MoMo (planned backend endpoint; mock today). */
  liveMultiRailPayments: boolean;
  /** Server-synced watchlist preferences (planned; localStorage today). */
  liveWatchlist: boolean;
  /** Backend real-time SSE (/api/markets/stream) + planned WebSocket availability. */
  liveRealtimeStream: boolean;
  /** UI visibility flags for backend capabilities integrated into redesigned UI. */
  enableKycWorkflow: boolean;
  enableSelfExclusion: boolean;
  enableDisputes: boolean;
  enableExchangeAdminOps: boolean;
  enableAdminPortalModules: boolean;
  enablePhoneVerification: boolean;
  enablePasswordReset: boolean;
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
    liveSuggestions: isBackend, // Persisted via /api/suggestions
    liveNotifications: isBackend, // Implemented via GET /api/notifications
    liveMultiRailPayments: isBackend, // Supports MTN MoMo, Airtel Money, Bank Transfer, and Card
    liveWatchlist: isBackend, // Implemented via /api/watchlist
    liveRealtimeStream: isBackend, // Implemented via GET /api/markets/stream SSE
    enableKycWorkflow: true,
    enableSelfExclusion: true,
    enableDisputes: true,
    enableExchangeAdminOps: true,
    enableAdminPortalModules: true,
    enablePhoneVerification: true,
    enablePasswordReset: true,
    enableLiquidityBotControls: true,
    enableSuggestions: true,
    realMoneyEnabled: false,
    ...overrides,
  };
}
